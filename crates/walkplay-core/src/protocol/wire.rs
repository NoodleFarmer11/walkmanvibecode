use crate::devices::{DeviceProfile, WriteSequenceKind};
use crate::dsp::{compute_q30_biquad, js_round, FilterType, PeqBand};
use crate::error::CoreError;
use serde::{Deserialize, Serialize};

pub const REPORT_ID: u8 = 0x4B;
pub const REPORT_SIZE: usize = 64;
pub const READ: u8 = 0x80;
pub const WRITE: u8 = 0x01;
pub const END: u8 = 0x00;

pub const CMD_FLASH_EQ: u8 = 0x01;
pub const CMD_MIC: u8 = 0x02;
pub const CMD_GLOBAL_GAIN: u8 = 0x03;
pub const CMD_FLASH_OFFSET: u8 = 0x04;
pub const CMD_ERASE_FLASH_FORBIDDEN: u8 = 0x05;
pub const CMD_PEQ: u8 = 0x09;
pub const CMD_TEMP_WRITE: u8 = 0x0A;
pub const CMD_VERSION: u8 = 0x0C;
pub const CMD_DAC_FILTER: u8 = 0x11;
pub const CMD_BALANCE: u8 = 0x16;
pub const CMD_RESTORE_FACTORY_FORBIDDEN: u8 = 0x17;
pub const CMD_GAIN_MODE: u8 = 0x19;
pub const CMD_WORK_MODE: u8 = 0x1D;
pub const CMD_DRE: u8 = 0x32;
pub const CMD_VOLUME: u8 = 0x85;

#[derive(Debug, Clone)]
pub struct WireStep {
    pub report: [u8; REPORT_SIZE],
    pub delay_after_ms: u64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationResult {
    pub verified: bool,
    pub mismatches: Vec<String>,
}

/// Hardware safety guard preventing destructive WalkPlay opcodes (0x05 ERASE_FLASH,
/// 0x17 RESTORE_FACTORY) from ever being emitted during normal PEQ/setting operations.
pub struct WriteGuard;

impl WriteGuard {
    pub fn validate_report(buf: &[u8; REPORT_SIZE]) -> Result<(), CoreError> {
        if buf[0] != REPORT_ID {
            return Err(CoreError::Protocol(format!(
                "Invalid report ID: 0x{:02X} (expected 0x{REPORT_ID:02X})",
                buf[0]
            )));
        }
        if buf[1] == WRITE
            && (buf[2] == CMD_ERASE_FLASH_FORBIDDEN || buf[2] == CMD_RESTORE_FACTORY_FORBIDDEN)
        {
            return Err(CoreError::ForbiddenCommand(buf[2]));
        }
        Ok(())
    }
}

/// Packs a payload slice into a 64-byte HID output report prefixed with `REPORT_ID` (0x4B).
pub fn report(payload: &[u8]) -> [u8; REPORT_SIZE] {
    let mut buf = [0u8; REPORT_SIZE];
    buf[0] = REPORT_ID;
    let copy_len = payload.len().min(REPORT_SIZE - 1);
    buf[1..1 + copy_len].copy_from_slice(&payload[..copy_len]);
    buf
}

pub fn version_request() -> [u8; REPORT_SIZE] {
    report(&[READ, CMD_VERSION, END])
}

pub fn slot_request() -> [u8; REPORT_SIZE] {
    report(&[READ, CMD_PEQ, END])
}

pub fn band_request(index: u8) -> [u8; REPORT_SIZE] {
    report(&[READ, CMD_PEQ, 0x00, 0x00, index, END])
}

pub fn preamp_request() -> [u8; REPORT_SIZE] {
    report(&[READ, CMD_GLOBAL_GAIN, END])
}

pub fn is_reply(buf: &[u8], cmd: u8) -> bool {
    buf.len() >= 3 && buf[0] == REPORT_ID && buf[2] == cmd
}

pub fn is_band_reply(buf: &[u8], index: u8) -> bool {
    is_reply(buf, CMD_PEQ) && buf.len() >= 37 && buf[5] == index
}

pub fn parse_version(buf: &[u8]) -> Result<String, CoreError> {
    if buf.len() < 7 {
        return Err(CoreError::Protocol(format!(
            "Version reply too short: {} bytes",
            buf.len()
        )));
    }
    let slice = &buf[4..];
    let end = slice.iter().position(|&b| b == 0).unwrap_or(slice.len().min(16));
    let s = String::from_utf8_lossy(&slice[..end]).trim().to_string();
    Ok(if s.is_empty() { "Unknown".to_string() } else { s })
}

pub fn parse_slot(buf: &[u8]) -> Result<u8, CoreError> {
    if buf.len() < 37 {
        return Err(CoreError::Protocol(format!(
            "Slot reply too short: {} bytes",
            buf.len()
        )));
    }
    Ok(buf[36])
}

pub fn parse_preamp(buf: &[u8]) -> Result<i8, CoreError> {
    if buf.len() < 6 {
        return Err(CoreError::Protocol(format!(
            "Preamp reply too short: {} bytes",
            buf.len()
        )));
    }
    Ok(buf[5] as i8)
}

#[derive(Debug, Clone)]
pub struct ParsedBand {
    pub band: PeqBand,
    pub slot_byte: u8,
    pub raw_freq: u16,
    pub raw_q256: u16,
    pub raw_gain256: i16,
    pub type_code: u8,
}

pub fn parse_band(buf: &[u8], profile: &DeviceProfile) -> Result<ParsedBand, CoreError> {
    if buf.len() < 37 {
        return Err(CoreError::Protocol(format!(
            "Band reply too short: {} bytes",
            buf.len()
        )));
    }
    let idx = buf[5];
    let raw_freq = u16::from_le_bytes([buf[28], buf[29]]);
    let raw_q256 = u16::from_le_bytes([buf[30], buf[31]]);
    let raw_gain256 = i16::from_le_bytes([buf[32], buf[33]]);
    let type_code = buf[34];
    let slot_byte = buf[36];

    let filter_type = FilterType::from_wire_code(type_code);
    let uninit = raw_freq == 0xFFFF && raw_q256 == 0xFFFF && raw_gain256 == -1;
    let disabled = uninit || raw_freq == 0 || raw_freq == 0xFFFF || raw_q256 == 0;

    let freq_hz = if raw_freq == 0 || raw_freq == 0xFFFF {
        1000.0
    } else {
        raw_freq as f64
    };

    let q_reg = if raw_q256 == 0 || raw_q256 == 0xFFFF {
        0.71
    } else {
        raw_q256 as f64 / 256.0
    };
    let q = if filter_type.is_shelf() && profile.shelf_q_scale > 0.0 {
        ((q_reg / profile.shelf_q_scale) * 1000.0).round() / 1000.0
    } else {
        (q_reg * 1000.0).round() / 1000.0
    };

    let gain_db = if uninit {
        0.0
    } else {
        ((raw_gain256 as f64 / 256.0) * 100.0).round() / 100.0
    };

    Ok(ParsedBand {
        band: PeqBand {
            index: idx,
            enabled: !disabled,
            filter_type,
            freq_hz,
            gain_db,
            q,
        },
        slot_byte,
        raw_freq,
        raw_q256,
        raw_gain256,
        type_code,
    })
}

pub fn band_write_report(
    band: &PeqBand,
    profile: &DeviceProfile,
    slot_byte: u8,
) -> Result<[u8; REPORT_SIZE], CoreError> {
    let eff_gain = if band.enabled {
        band.gain_db.clamp(profile.gain_min, profile.gain_max)
    } else {
        0.0
    };
    let freq = band.freq_hz.clamp(20.0, 20_000.0);
    let q_intended = band.q.clamp(profile.q_min, profile.q_max);
    let q_wire = if band.filter_type.is_shelf() {
        q_intended * profile.shelf_q_scale
    } else {
        q_intended
    };

    let biquad = compute_q30_biquad(
        freq,
        eff_gain,
        q_wire,
        band.filter_type,
        profile.design_rate_hz,
        profile.wrap_q30,
        profile.q_shelf_fallback,
    )?;

    let f_u16 = (freq as u16).to_le_bytes();
    let q_u16 = (js_round(q_wire * 256.0).clamp(1.0, 65535.0) as u16).to_le_bytes();
    let g_i16 = (js_round(eff_gain * 256.0).clamp(-32768.0, 32767.0) as i16).to_le_bytes();

    let mut payload = Vec::with_capacity(37);
    payload.extend_from_slice(&[WRITE, CMD_PEQ, profile.band_len, 0x00, band.index, 0x00, 0x00]);
    payload.extend_from_slice(&biquad);
    payload.extend_from_slice(&f_u16);
    payload.extend_from_slice(&q_u16);
    payload.extend_from_slice(&g_i16);
    payload.extend_from_slice(&[band.filter_type.to_wire_code(), 0x00, slot_byte, END]);

    let pkt = report(&payload);
    WriteGuard::validate_report(&pkt)?;
    Ok(pkt)
}

pub fn preamp_write_report(db: i8) -> [u8; REPORT_SIZE] {
    report(&[WRITE, CMD_GLOBAL_GAIN, 0x02, 0x00, db as u8])
}

pub fn temp_apply_report() -> [u8; REPORT_SIZE] {
    report(&[WRITE, CMD_TEMP_WRITE, 0x04, 0x00, 0x00, 0xFF, 0xFF, END])
}

/// Verified TRN Black Pearl (Scheme 16) full flash write sequence:
/// - Every band with len byte 0x21 (33), 25 ms pause after each
/// - Coefficient commit `01 0A 04 00 00 FF FF` (50 ms)
/// - Preamp write `01 03 02 00 g` (50 ms)
/// - `01 01 00` EQ flash (200 ms)
/// - `01 04 00` offset & preamp flash (200 ms)
/// Never emits `01 05` or `01 17`.
pub fn build_trn_write_sequence(
    bands: &[PeqBand],
    preamp_db: i8,
    slot_byte: u8,
    profile: &DeviceProfile,
) -> Result<Vec<WireStep>, CoreError> {
    let clamped_preamp = preamp_db.clamp(profile.preamp_min, profile.preamp_max);
    let mut steps = Vec::with_capacity(bands.len() + 4);
    for band in bands {
        let pkt = band_write_report(band, profile, slot_byte)?;
        steps.push(WireStep {
            report: pkt,
            delay_after_ms: 25,
            label: format!("Write band {} ({:.0}Hz {:.1}dB)", band.index + 1, band.freq_hz, band.gain_db),
        });
    }
    let commit = temp_apply_report();
    WriteGuard::validate_report(&commit)?;
    steps.push(WireStep {
        report: commit,
        delay_after_ms: 50,
        label: "Apply coefficients (RAM latch)".to_string(),
    });
    let preamp = preamp_write_report(clamped_preamp);
    WriteGuard::validate_report(&preamp)?;
    steps.push(WireStep {
        report: preamp,
        delay_after_ms: 50,
        label: format!("Write preamp ({clamped_preamp} dB)"),
    });
    let flash_eq = report(&[WRITE, CMD_FLASH_EQ, END]);
    WriteGuard::validate_report(&flash_eq)?;
    steps.push(WireStep {
        report: flash_eq,
        delay_after_ms: 200,
        label: "Flash EQ bank (0x01)".to_string(),
    });
    let flash_off = report(&[WRITE, CMD_FLASH_OFFSET, END]);
    WriteGuard::validate_report(&flash_off)?;
    steps.push(WireStep {
        report: flash_off,
        delay_after_ms: 200,
        label: "Flash preamp & offset (0x04)".to_string(),
    });
    Ok(steps)
}

/// Safe RAM-only preview sequence: writes changed bands + TEMP_WRITE (+ optional preamp).
/// Does NOT touch flash memory.
pub fn build_ram_preview_sequence(
    changed_bands: &[PeqBand],
    preamp_opt: Option<i8>,
    slot_byte: u8,
    profile: &DeviceProfile,
) -> Result<Vec<WireStep>, CoreError> {
    let mut steps = Vec::with_capacity(changed_bands.len() + 2);
    for band in changed_bands {
        let pkt = band_write_report(band, profile, slot_byte)?;
        steps.push(WireStep {
            report: pkt,
            delay_after_ms: 20,
            label: format!("Preview band {} (RAM)", band.index + 1),
        });
    }
    let commit = temp_apply_report();
    WriteGuard::validate_report(&commit)?;
    steps.push(WireStep {
        report: commit,
        delay_after_ms: 25,
        label: "TEMP_WRITE (apply RAM)".to_string(),
    });
    if let Some(p) = preamp_opt {
        if profile.write_sequence != WriteSequenceKind::Tp65RamOnly {
            let clamped = p.clamp(profile.preamp_min, profile.preamp_max);
            let pkt = preamp_write_report(clamped);
            WriteGuard::validate_report(&pkt)?;
            steps.push(WireStep {
                report: pkt,
                delay_after_ms: 25,
                label: format!("Preview preamp ({clamped} dB, RAM)"),
            });
        }
    }
    Ok(steps)
}

/// Standard added WalkPlay flash sequence (no 0x05 / 0x17).
pub fn build_added_write_sequence(
    bands: &[PeqBand],
    preamp_db: i8,
    slot_byte: u8,
    profile: &DeviceProfile,
) -> Result<Vec<WireStep>, CoreError> {
    let clamped = preamp_db.clamp(profile.preamp_min, profile.preamp_max);
    let mut steps = Vec::with_capacity(bands.len() + 3);
    for (i, band) in bands.iter().enumerate() {
        let pkt = band_write_report(band, profile, slot_byte)?;
        steps.push(WireStep {
            report: pkt,
            delay_after_ms: if i + 1 == bands.len() { 120 } else { 20 },
            label: format!("Write band {}", band.index + 1),
        });
    }
    let preamp = preamp_write_report(clamped);
    WriteGuard::validate_report(&preamp)?;
    steps.push(WireStep {
        report: preamp,
        delay_after_ms: 50,
        label: format!("Write preamp ({clamped} dB)"),
    });
    let commit = temp_apply_report();
    WriteGuard::validate_report(&commit)?;
    steps.push(WireStep {
        report: commit,
        delay_after_ms: 50,
        label: "TEMP_WRITE".to_string(),
    });
    let flash = report(&[WRITE, CMD_FLASH_EQ, 0x01, END]);
    WriteGuard::validate_report(&flash)?;
    steps.push(WireStep {
        report: flash,
        delay_after_ms: 200,
        label: "FLASH_EQ (0x01 0x01)".to_string(),
    });
    Ok(steps)
}

/// EPZ TP65 RAM-only sequence: only changed bands + TEMP_WRITE.
pub fn build_tp65_write_sequence(
    changed_bands: &[PeqBand],
    slot_byte: u8,
    profile: &DeviceProfile,
) -> Result<Vec<WireStep>, CoreError> {
    let mut steps = Vec::with_capacity(changed_bands.len() + 1);
    for (i, band) in changed_bands.iter().enumerate() {
        let pkt = band_write_report(band, profile, slot_byte)?;
        steps.push(WireStep {
            report: pkt,
            delay_after_ms: if i + 1 == changed_bands.len() { 120 } else { 20 },
            label: format!("TP65 band {}", band.index + 1),
        });
    }
    let commit = temp_apply_report();
    WriteGuard::validate_report(&commit)?;
    steps.push(WireStep {
        report: commit,
        delay_after_ms: 250,
        label: "TP65 TEMP_WRITE".to_string(),
    });
    Ok(steps)
}

pub fn build_flash_sequence_for_profile(
    bands: &[PeqBand],
    changed_bands: &[PeqBand],
    preamp_db: i8,
    slot_byte: u8,
    profile: &DeviceProfile,
) -> Result<Vec<WireStep>, CoreError> {
    match profile.write_sequence {
        WriteSequenceKind::Trn => build_trn_write_sequence(bands, preamp_db, slot_byte, profile),
        WriteSequenceKind::WalkPlayAdded | WriteSequenceKind::WalkPlayFourFrame => {
            build_added_write_sequence(bands, preamp_db, slot_byte, profile)
        }
        WriteSequenceKind::Tp65RamOnly => {
            build_tp65_write_sequence(changed_bands, slot_byte, profile)
        }
    }
}

/// Human-readable summary of a 64-byte WalkPlay HID frame for the Wire Inspector.
pub fn decode_frame_summary(buf: &[u8]) -> String {
    if buf.len() < 3 || buf[0] != REPORT_ID {
        return "Raw HID frame".to_string();
    }
    let dir = match buf[1] {
        READ => "READ",
        WRITE => "WRITE",
        other => return format!("OP 0x{other:02X} CMD 0x{:02X}", buf[2]),
    };
    match (buf[1], buf[2]) {
        (_, CMD_VERSION) => "Version (0x0C)".to_string(),
        (READ, CMD_PEQ) if buf.len() >= 6 => format!("{dir} PEQ band #{} (0x09)", buf[5]),
        (WRITE, CMD_PEQ) if buf.len() >= 6 => {
            format!("{dir} PEQ band #{} len=0x{:02X} (0x09)", buf[5], buf[3])
        }
        (_, CMD_GLOBAL_GAIN) => format!("{dir} Preamp (0x03) val={}", buf[5] as i8),
        (WRITE, CMD_TEMP_WRITE) => "TEMP_WRITE apply RAM (0x0A)".to_string(),
        (WRITE, CMD_FLASH_EQ) => format!("FLASH_EQ save (0x01 arg=0x{:02X})", buf[3]),
        (WRITE, CMD_FLASH_OFFSET) => "FLASH_OFFSET preamp save (0x04)".to_string(),
        (_, CMD_DAC_FILTER) => format!("{dir} DAC Filter (0x11) raw={}", buf[4]),
        (_, CMD_WORK_MODE) => format!("{dir} Amp Mode (0x1D) raw={}", buf[4]),
        (_, CMD_GAIN_MODE) => format!("{dir} Output Gain (0x19) raw={}", buf[4]),
        (READ, CMD_BALANCE) => format!("READ Balance ch={} (0x16)", buf[4]),
        (WRITE, CMD_BALANCE) => {
            format!("WRITE Balance ch={} raw={} (0x16)", buf[4], buf[6])
        }
        (_, CMD_MIC) => format!("{dir} Mic Gain (0x02)"),
        (_, CMD_DRE) => format!("{dir} DRE (0x32) raw={}", buf[4]),
        (_, CMD_VOLUME) => format!("{dir} HW Volume (0x85) val={}", buf[4]),
        _ => format!("{dir} CMD 0x{:02X}", buf[2]),
    }
}
