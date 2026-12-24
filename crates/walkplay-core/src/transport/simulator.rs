use crate::devices::DeviceProfile;
use crate::dsp::{default_flat_bands, FilterType, PeqBand};
use crate::error::CoreError;
use crate::protocol::{
    decode_frame_summary, report, WriteGuard, CMD_BALANCE, CMD_DAC_FILTER, CMD_DRE,
    CMD_FLASH_EQ, CMD_FLASH_OFFSET, CMD_GAIN_MODE, CMD_GLOBAL_GAIN, CMD_MIC, CMD_PEQ,
    CMD_TEMP_WRITE, CMD_VERSION, CMD_VOLUME, CMD_WORK_MODE, END, READ, REPORT_ID, REPORT_SIZE,
    WRITE,
};
use crate::transport::{HidTransport, WireDirection, WireLogBuffer, WireLogEntry};
use std::collections::VecDeque;

mod sim_math {
    pub fn round_i16(x: f64) -> i16 {
        (x + 0.5).floor().clamp(-32768.0, 32767.0) as i16
    }
    pub fn round_u16(x: f64) -> u16 {
        (x + 0.5).floor().clamp(0.0, 65535.0) as u16
    }
}

#[derive(Debug, Clone)]
struct SimBandState {
    biquad: [u8; 20],
    freq_raw: u16,
    q256: u16,
    gain256: i16,
    type_code: u8,
    slot_byte: u8,
}

impl SimBandState {
    fn from_band(b: &PeqBand, shelf_q_scale: f64, slot_byte: u8) -> Self {
        let q_wire = if b.filter_type.is_shelf() {
            b.q * shelf_q_scale
        } else {
            b.q
        };
        let mut biquad = [0u8; 20];
        biquad[0..4].copy_from_slice(&(1i32 << 30).to_le_bytes());
        Self {
            biquad,
            freq_raw: b.freq_hz as u16,
            q256: sim_math::round_u16(q_wire * 256.0),
            gain256: sim_math::round_i16(b.gain_db * 256.0),
            type_code: b.filter_type.to_wire_code(),
            slot_byte,
        }
    }

    fn to_reply(&self, index: u8) -> [u8; REPORT_SIZE] {
        let mut buf = [0u8; REPORT_SIZE];
        buf[0] = REPORT_ID;
        buf[1] = READ;
        buf[2] = CMD_PEQ;
        buf[3] = 0x21;
        buf[4] = 0x00;
        buf[5] = index;
        buf[6] = 0x00;
        buf[7] = 0x00;
        buf[8..28].copy_from_slice(&self.biquad);
        buf[28..30].copy_from_slice(&self.freq_raw.to_le_bytes());
        buf[30..32].copy_from_slice(&self.q256.to_le_bytes());
        buf[32..34].copy_from_slice(&self.gain256.to_le_bytes());
        buf[34] = self.type_code;
        buf[35] = 0x00;
        buf[36] = self.slot_byte;
        buf
    }
}

/// Stateful WalkPlay / TRN Black Pearl USB HID emulator with separate RAM & Flash banks
/// and instant-persisting hardware settings so users can safely verify every feature
/// (including `simulate_replug()`) before connecting real hardware.
pub struct SimHidTransport {
    profile: DeviceProfile,
    firmware: String,
    serial: String,
    ram_bands: Vec<SimBandState>,
    staging_bands: Vec<SimBandState>,
    flash_bands: Vec<SimBandState>,
    ram_preamp: i8,
    flash_preamp: i8,
    dac_filter: u8, // 1..=5
    work_mode: u8,  // 0=Class-H, 1=Class-AB (or reversed on Space II)
    gain_mode: u8,  // 0=Low, 1=High
    bal_ch0_att: u8,
    bal_ch1_att: u8,
    mic_gain: i8,
    dre_raw: u8, // 0=ON, 1=OFF
    hw_volume: u8,
    rx_queue: VecDeque<[u8; REPORT_SIZE]>,
    logs: WireLogBuffer,
}

impl SimHidTransport {
    pub fn new(profile: DeviceProfile) -> Self {
        let mut init_bands = default_flat_bands(profile.bands);
        // Seed a realistic initial EQ curve on TRN Black Pearl so read-only connect
        // visibly proves PearlEQ does NOT overwrite preamp/EQ on connect.
        let init_preamp: i8 = if profile.id == "trn-black-pearl" {
            if let Some(b0) = init_bands.get_mut(0) {
                b0.filter_type = FilterType::LowShelf;
                b0.freq_hz = 105.0;
                b0.gain_db = 3.0;
                b0.q = 0.71;
            }
            if let Some(b5) = init_bands.get_mut(5) {
                b5.freq_hz = 3200.0;
                b5.gain_db = -2.0;
                b5.q = 2.0;
            }
            -3
        } else {
            0
        };

        let states: Vec<SimBandState> = init_bands
            .iter()
            .map(|b| SimBandState::from_band(b, profile.shelf_q_scale, 0))
            .collect();

        let firmware = if profile.id == "trn-black-pearl" {
            "0.6".to_string()
        } else {
            "0.4".to_string()
        };

        Self {
            serial: format!("SIM-{:04X}-{:04X}", profile.vid, profile.pid),
            profile,
            firmware,
            ram_bands: states.clone(),
            staging_bands: states.clone(),
            flash_bands: states,
            ram_preamp: init_preamp,
            flash_preamp: init_preamp,
            dac_filter: 1, // FAST-LL
            work_mode: 1,  // Class-AB on TRN
            gain_mode: 1,  // High Gain
            bal_ch0_att: 0,
            bal_ch1_att: 0,
            mic_gain: 0,
            dre_raw: 0,
            hw_volume: 42,
            rx_queue: VecDeque::new(),
            logs: WireLogBuffer::new(400),
        }
    }

    fn encode_balance_byte(steps: u8) -> u8 {
        if steps == 0 {
            0
        } else {
            256u16.wrapping_sub(steps as u16) as u8
        }
    }

    fn push_reply(&mut self, buf: [u8; REPORT_SIZE]) {
        self.rx_queue.push_back(buf);
    }

    fn handle_read(&mut self, req: &[u8; REPORT_SIZE]) {
        let cmd = req[2];
        match cmd {
            CMD_VERSION => {
                let mut payload = vec![READ, CMD_VERSION, 0x00];
                payload.extend_from_slice(self.firmware.as_bytes());
                payload.push(0x00);
                self.push_reply(report(&payload));
            }
            CMD_PEQ => {
                let idx = req[5] as usize;
                if let Some(b) = self.ram_bands.get(idx) {
                    self.push_reply(b.to_reply(idx as u8));
                }
            }
            CMD_GLOBAL_GAIN => {
                self.push_reply(report(&[READ, CMD_GLOBAL_GAIN, 0x02, 0x00, self.ram_preamp as u8]));
            }
            CMD_DAC_FILTER => {
                self.push_reply(report(&[READ, CMD_DAC_FILTER, 0x02, self.dac_filter]));
            }
            CMD_WORK_MODE => {
                self.push_reply(report(&[READ, CMD_WORK_MODE, 0x02, self.work_mode]));
            }
            CMD_GAIN_MODE => {
                self.push_reply(report(&[READ, CMD_GAIN_MODE, 0x02, self.gain_mode]));
            }
            CMD_BALANCE => {
                let ch = req[4];
                let att = if ch == 0 { self.bal_ch0_att } else { self.bal_ch1_att };
                self.push_reply(report(&[
                    READ,
                    CMD_BALANCE,
                    0x04,
                    ch,
                    0x00,
                    Self::encode_balance_byte(att),
                    0x00,
                ]));
            }
            CMD_MIC => {
                self.push_reply(report(&[READ, CMD_MIC, 0x02, 0x00, self.mic_gain as u8]));
            }
            CMD_DRE => {
                self.push_reply(report(&[READ, CMD_DRE, 0x02, self.dre_raw]));
            }
            CMD_VOLUME => {
                self.push_reply(report(&[READ, CMD_VOLUME, 0x02, self.hw_volume]));
            }
            _ => {}
        }
    }

    fn handle_write(&mut self, req: &[u8; REPORT_SIZE]) {
        let cmd = req[2];
        match cmd {
            CMD_PEQ => {
                let idx = req[5] as usize;
                if let Some(slot) = self.staging_bands.get_mut(idx) {
                    slot.biquad.copy_from_slice(&req[8..28]);
                    slot.freq_raw = u16::from_le_bytes([req[28], req[29]]);
                    slot.q256 = u16::from_le_bytes([req[30], req[31]]);
                    slot.gain256 = i16::from_le_bytes([req[32], req[33]]);
                    slot.type_code = req[34];
                    slot.slot_byte = req[36];
                }
            }
            CMD_TEMP_WRITE => {
                self.ram_bands = self.staging_bands.clone();
            }
            CMD_GLOBAL_GAIN => {
                self.ram_preamp = req[5] as i8;
            }
            CMD_FLASH_EQ => {
                self.flash_bands = self.ram_bands.clone();
                if req[3] == 0x01 {
                    // Standard WalkPlay 01 01 01 persists preamp too
                    self.flash_preamp = self.ram_preamp;
                }
            }
            CMD_FLASH_OFFSET => {
                self.flash_preamp = self.ram_preamp;
            }
            CMD_DAC_FILTER => {
                let v = req[4];
                if (1..=5).contains(&v) {
                    self.dac_filter = v;
                }
            }
            CMD_WORK_MODE => {
                if req[4] <= 1 {
                    self.work_mode = req[4];
                }
            }
            CMD_GAIN_MODE => {
                if req[4] <= 1 {
                    self.gain_mode = req[4];
                }
            }
            CMD_BALANCE => {
                let ch = req[4];
                let raw = req[6];
                let steps = if raw == 0 { 0 } else { 256u16.saturating_sub(raw as u16) as u8 };
                if ch == 0 {
                    self.bal_ch0_att = steps.min(15);
                } else if ch == 1 {
                    self.bal_ch1_att = steps.min(15);
                }
            }
            CMD_MIC => {
                if self.profile.setting("mic").is_some_and(|s| s.writable) {
                    self.mic_gain = (req[5] as i8).clamp(-15, 15);
                }
            }
            CMD_DRE => {
                if req[4] <= 1 {
                    self.dre_raw = req[4];
                }
            }
            CMD_VOLUME => {
                self.hw_volume = req[4].min(60);
            }
            _ => {}
        }
        let _ = END;
    }
}

impl HidTransport for SimHidTransport {
    fn write_report(&mut self, req: &[u8; REPORT_SIZE]) -> Result<(), CoreError> {
        WriteGuard::validate_report(req)?;
        self.logs
            .push(WireDirection::Tx, req, decode_frame_summary(req));
        if req[1] == READ {
            self.handle_read(req);
        } else if req[1] == WRITE {
            self.handle_write(req);
        }
        Ok(())
    }

    fn read_report_timeout(
        &mut self,
        _timeout_ms: i32,
    ) -> Result<Option<[u8; REPORT_SIZE]>, CoreError> {
        let Some(pkt) = self.rx_queue.pop_front() else {
            return Ok(None);
        };
        self.logs
            .push(WireDirection::Rx, &pkt, decode_frame_summary(&pkt));
        Ok(Some(pkt))
    }

    fn is_simulator(&self) -> bool {
        true
    }

    fn serial_number(&self) -> String {
        self.serial.clone()
    }

    fn product_name(&self) -> String {
        format!("{} (Simulator)", self.profile.name)
    }

    fn manufacturer_name(&self) -> String {
        self.profile.vendor.clone()
    }

    fn vid(&self) -> u16 {
        self.profile.vid
    }

    fn pid(&self) -> u16 {
        self.profile.pid
    }

    fn wire_logs(&self) -> Vec<WireLogEntry> {
        self.logs.snapshot()
    }

    fn clear_wire_logs(&mut self) {
        self.logs.clear();
    }

    fn simulate_replug(&mut self) -> Result<(), CoreError> {
        // Any RAM-only EQ changes not committed to Flash are discarded on replug!
        // Hardware settings (filter, work_mode, gain_mode, balance) persist immediately.
        self.ram_bands = self.flash_bands.clone();
        self.staging_bands = self.flash_bands.clone();
        self.ram_preamp = self.flash_preamp;
        self.rx_queue.clear();
        self.logs.push(
            WireDirection::Rx,
            &[],
            "USB REPLUG simulated — RAM reloaded from Flash".to_string(),
        );
        Ok(())
    }
}
