use crate::devices::DeviceProfile;
use crate::dsp::{default_flat_bands, PeqBand};
use crate::error::CoreError;
use crate::protocol::{
    band_request, build_flash_sequence_for_profile, build_ram_preview_sequence,
    build_setting_read_requests, build_setting_write_reports, decode_balance, decode_setting,
    is_band_reply, is_reply, is_setting_reply, parse_band, parse_preamp, parse_slot,
    parse_version, preamp_request, slot_request, version_request, HardwareSettings,
    SettingWriteResult, VerificationResult, CMD_GLOBAL_GAIN, CMD_PEQ, CMD_VERSION, REPORT_SIZE,
};
use crate::transport::{HidTransport, WireLogEntry};
use serde::{Deserialize, Serialize};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredDevice {
    pub profile_id: String,
    pub name: String,
    pub vendor: String,
    pub vid: u16,
    pub pid: u16,
    pub serial: String,
    pub path: Option<String>,
    pub is_simulator: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceFullState {
    pub profile: DeviceProfile,
    pub is_simulator: bool,
    pub manufacturer: String,
    pub product: String,
    pub serial: String,
    pub firmware_version: String,
    pub slot_byte: u8,
    pub preamp_db: i8,
    pub bands: Vec<PeqBand>,
    pub settings: HardwareSettings,
}

pub struct DeviceSession {
    transport: Box<dyn HidTransport>,
    profile: DeviceProfile,
    slot_byte: u8,
    firmware_version: String,
    last_bands: Vec<PeqBand>,
    last_preamp: i8,
    backed_up_this_session: bool,
}

impl DeviceSession {
    pub fn new(transport: Box<dyn HidTransport>, profile: DeviceProfile) -> Self {
        let count = profile.bands;
        Self {
            transport,
            profile,
            slot_byte: 0,
            firmware_version: "Unknown".to_string(),
            last_bands: default_flat_bands(count),
            last_preamp: 0,
            backed_up_this_session: false,
        }
    }

    pub fn profile(&self) -> &DeviceProfile {
        &self.profile
    }

    pub fn is_simulator(&self) -> bool {
        self.transport.is_simulator()
    }

    pub fn needs_backup(&self) -> bool {
        !self.backed_up_this_session
    }

    pub fn mark_backed_up(&mut self) {
        self.backed_up_this_session = true;
    }

    pub fn wire_logs(&self) -> Vec<WireLogEntry> {
        self.transport.wire_logs()
    }

    pub fn clear_wire_logs(&mut self) {
        self.transport.clear_wire_logs();
    }

    pub fn simulate_replug(&mut self) -> Result<DeviceFullState, CoreError> {
        self.transport.simulate_replug()?;
        self.read_full_state()
    }

    fn drain_stale(&mut self) {
        let timeout = if self.transport.is_simulator() { 0 } else { 15 };
        for _ in 0..16 {
            match self.transport.read_report_timeout(timeout) {
                Ok(Some(_)) => continue,
                _ => break,
            }
        }
    }

    fn sleep_ms(&self, ms: u64) {
        if !self.transport.is_simulator() && ms > 0 {
            thread::sleep(Duration::from_millis(ms));
        }
    }

    fn request_matching<F>(
        &mut self,
        req: &[u8; REPORT_SIZE],
        cmd: u8,
        timeout_ms: u64,
        attempts: usize,
        matcher: F,
    ) -> Result<[u8; REPORT_SIZE], CoreError>
    where
        F: Fn(&[u8]) -> bool,
    {
        for _ in 0..attempts {
            self.transport.write_report(req)?;
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            while Instant::now() < deadline {
                let left = deadline
                    .saturating_duration_since(Instant::now())
                    .as_millis()
                    .clamp(1, 200) as i32;
                if let Some(reply) = self.transport.read_report_timeout(left)? {
                    if matcher(&reply) {
                        return Ok(reply);
                    }
                } else if self.transport.is_simulator() {
                    break;
                }
            }
        }
        Err(CoreError::Timeout(cmd))
    }

    /// Reads complete device state WITHOUT writing anything to hardware.
    /// Fixes the WalkPlay webapp bug that overwrites preamp to 0 dB on every connect.
    pub fn read_full_state(&mut self) -> Result<DeviceFullState, CoreError> {
        self.drain_stale();

        let fw = match self.request_matching(
            &version_request(),
            CMD_VERSION,
            800,
            2,
            |b| is_reply(b, CMD_VERSION),
        ) {
            Ok(pkt) => parse_version(&pkt).unwrap_or_else(|_| "Unknown".to_string()),
            Err(_) => "Unknown".to_string(),
        };
        self.firmware_version = fw.clone();

        let slot = match self.request_matching(
            &slot_request(),
            CMD_PEQ,
            800,
            2,
            |b| is_reply(b, CMD_PEQ) && b.len() >= 37,
        ) {
            Ok(pkt) => parse_slot(&pkt).unwrap_or(0),
            Err(_) => 0,
        };
        self.slot_byte = slot;

        let mut bands = default_flat_bands(self.profile.bands);
        for i in 0..self.profile.bands {
            let idx = i as u8;
            if let Ok(pkt) = self.request_matching(
                &band_request(idx),
                CMD_PEQ,
                400,
                2,
                |b| is_band_reply(b, idx),
            ) {
                if let Ok(parsed) = parse_band(&pkt, &self.profile) {
                    bands[i] = parsed.band;
                    self.slot_byte = parsed.slot_byte;
                }
            }
            self.sleep_ms(10);
        }

        let preamp = match self.request_matching(
            &preamp_request(),
            CMD_GLOBAL_GAIN,
            600,
            2,
            |b| is_reply(b, CMD_GLOBAL_GAIN),
        ) {
            Ok(pkt) => parse_preamp(&pkt).unwrap_or(0),
            Err(_) => 0,
        };

        let settings = self.read_hardware_settings();

        self.last_bands = bands.clone();
        self.last_preamp = preamp;

        Ok(DeviceFullState {
            profile: self.profile.clone(),
            is_simulator: self.transport.is_simulator(),
            manufacturer: self.transport.manufacturer_name(),
            product: self.transport.product_name(),
            serial: self.transport.serial_number(),
            firmware_version: fw,
            slot_byte: self.slot_byte,
            preamp_db: preamp,
            bands,
            settings,
        })
    }

    pub fn read_hardware_settings(&mut self) -> HardwareSettings {
        let mut s = HardwareSettings::default();
        for meta in &self.profile.settings.clone() {
            match meta.id.as_str() {
                "balance" => {
                    if let Ok(val) = self.read_balance_value() {
                        s.balance = Some(val as i8);
                    }
                }
                id => {
                    if let Ok(val) = self.read_single_setting(id) {
                        match id {
                            "dac-filter" => s.dac_filter = Some(val as u8),
                            "work-mode" => s.work_mode = Some(val as u8),
                            "gain-mode" => s.gain_mode = Some(val as u8),
                            "mic" => s.mic_gain = Some(val as i8),
                            "dre" => s.dre = Some(val != 0),
                            "volume" => s.hw_volume = Some(val as u8),
                            _ => {}
                        }
                    }
                }
            }
        }
        s
    }

    fn read_single_setting(&mut self, id: &str) -> Result<i32, CoreError> {
        let reqs = build_setting_read_requests(id)?;
        let req = reqs[0];
        let cmd = req[2];
        let reply = self.request_matching(&req, cmd, 500, 2, |b| is_setting_reply(id, b, None))?;
        decode_setting(id, &reply)
            .ok_or_else(|| CoreError::Protocol(format!("Failed to decode setting '{id}'")))
    }

    fn read_balance_value(&mut self) -> Result<i32, CoreError> {
        let reqs = build_setting_read_requests("balance")?;
        let ch0 = self.request_matching(&reqs[0], reqs[0][2], 500, 2, |b| {
            is_setting_reply("balance", b, Some(0))
        })?;
        let ch1 = self.request_matching(&reqs[1], reqs[1][2], 500, 2, |b| {
            is_setting_reply("balance", b, Some(1))
        })?;
        decode_balance(&ch0, &ch1)
            .ok_or_else(|| CoreError::Protocol("Failed to decode channel balance".to_string()))
    }

    /// Writes only changed bands (+ optional preamp) to RAM using TEMP_WRITE so live slider
    /// dragging never wears out the DAC flash memory.
    pub fn preview_ram(
        &mut self,
        bands: &[PeqBand],
        preamp_db: Option<i8>,
    ) -> Result<(), CoreError> {
        let mut changed = Vec::new();
        for band in bands.iter().take(self.profile.bands) {
            let prev = self.last_bands.get(band.index as usize);
            let same = prev.is_some_and(|p| {
                p.enabled == band.enabled
                    && p.filter_type == band.filter_type
                    && (p.freq_hz - band.freq_hz).abs() < 0.5
                    && (p.gain_db - band.gain_db).abs() < 0.05
                    && (p.q - band.q).abs() < 0.005
            });
            if !same {
                changed.push(band.clone());
            }
        }
        let preamp_changed = preamp_db.filter(|&p| p != self.last_preamp);
        if changed.is_empty() && preamp_changed.is_none() {
            return Ok(());
        }

        let steps =
            build_ram_preview_sequence(&changed, preamp_changed, self.slot_byte, &self.profile)?;
        for step in steps {
            self.transport.write_report(&step.report)?;
            self.sleep_ms(step.delay_after_ms);
        }

        for b in changed {
            if let Some(slot) = self.last_bands.get_mut(b.index as usize) {
                *slot = b;
            }
        }
        if let Some(p) = preamp_changed {
            self.last_preamp = p;
        }
        Ok(())
    }

    /// Commits full PEQ bank + preamp to persistent DAC flash according to the device profile
    /// and reads back every band & preamp to verify the write succeeded.
    pub fn commit_flash(
        &mut self,
        bands: &[PeqBand],
        preamp_db: i8,
    ) -> Result<(DeviceFullState, VerificationResult), CoreError> {
        let bounded: Vec<PeqBand> = bands
            .iter()
            .take(self.profile.bands)
            .cloned()
            .collect();
        let changed: Vec<PeqBand> = bounded
            .iter()
            .filter(|b| {
                self.last_bands
                    .get(b.index as usize)
                    .map_or(true, |p| {
                        p.enabled != b.enabled
                            || p.filter_type != b.filter_type
                            || (p.freq_hz - b.freq_hz).abs() >= 0.5
                            || (p.gain_db - b.gain_db).abs() >= 0.05
                            || (p.q - b.q).abs() >= 0.005
                    })
            })
            .cloned()
            .collect();

        let clamped_preamp = preamp_db.clamp(self.profile.preamp_min, self.profile.preamp_max);
        let steps = build_flash_sequence_for_profile(
            &bounded,
            &changed,
            clamped_preamp,
            self.slot_byte,
            &self.profile,
        )?;
        for step in steps {
            self.transport.write_report(&step.report)?;
            self.sleep_ms(step.delay_after_ms);
        }

        let state = self.read_full_state()?;
        let mut mismatches = Vec::new();
        for exp in &bounded {
            if let Some(got) = state.bands.iter().find(|b| b.index == exp.index) {
                let exp_gain = if exp.enabled {
                    exp.gain_db.clamp(self.profile.gain_min, self.profile.gain_max)
                } else {
                    0.0
                };
                if (got.freq_hz - exp.freq_hz.clamp(20.0, 20_000.0)).abs() > 1.5 {
                    mismatches.push(format!(
                        "Band {} freq: expected {:.0}, read {:.0}",
                        exp.index + 1,
                        exp.freq_hz,
                        got.freq_hz
                    ));
                }
                if (got.gain_db - exp_gain).abs() > 0.15 {
                    mismatches.push(format!(
                        "Band {} gain: expected {:.2}, read {:.2}",
                        exp.index + 1,
                        exp_gain,
                        got.gain_db
                    ));
                }
                if got.filter_type != exp.filter_type {
                    mismatches.push(format!(
                        "Band {} type: expected {:?}, read {:?}",
                        exp.index + 1,
                        exp.filter_type,
                        got.filter_type
                    ));
                }
            }
        }
        if state.preamp_db != clamped_preamp
            && self.profile.write_sequence != crate::devices::WriteSequenceKind::Tp65RamOnly
        {
            mismatches.push(format!(
                "Preamp: expected {clamped_preamp} dB, read {} dB",
                state.preamp_db
            ));
        }

        let result = VerificationResult {
            verified: mismatches.is_empty(),
            mismatches,
        };
        Ok((state, result))
    }

    pub fn write_hardware_setting(
        &mut self,
        setting_id: &str,
        value: i32,
    ) -> Result<SettingWriteResult, CoreError> {
        let frames = build_setting_write_reports(setting_id, value, &self.profile)?;
        for (pkt, delay_ms) in frames {
            self.transport.write_report(&pkt)?;
            self.sleep_ms(delay_ms);
        }
        let readback = if setting_id == "balance" {
            self.read_balance_value().ok()
        } else {
            self.read_single_setting(setting_id).ok()
        };
        let verified = readback == Some(value);
        Ok(SettingWriteResult {
            setting_id: setting_id.to_string(),
            requested: value,
            readback,
            verified,
        })
    }
}
