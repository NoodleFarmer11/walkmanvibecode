use crate::devices::DeviceProfile;
use crate::error::CoreError;
use crate::protocol::wire::{
    is_reply, report, WriteGuard, CMD_BALANCE, CMD_DAC_FILTER, CMD_DRE, CMD_GAIN_MODE, CMD_MIC,
    CMD_VOLUME, CMD_WORK_MODE, END, READ, REPORT_SIZE, WRITE,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HardwareSettings {
    pub dac_filter: Option<u8>,
    pub work_mode: Option<u8>,
    pub gain_mode: Option<u8>,
    pub balance: Option<i8>,
    pub mic_gain: Option<i8>,
    pub dre: Option<bool>,
    pub hw_volume: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum HardwareSettingValue {
    Bool(bool),
    Int(i32),
}

impl HardwareSettingValue {
    pub fn as_i32(&self) -> i32 {
        match *self {
            HardwareSettingValue::Bool(b) => i32::from(b),
            HardwareSettingValue::Int(v) => v,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingWriteResult {
    pub setting_id: String,
    pub requested: i32,
    pub readback: Option<i32>,
    pub verified: bool,
}

pub fn build_setting_read_requests(setting_id: &str) -> Result<Vec<[u8; REPORT_SIZE]>, CoreError> {
    match setting_id {
        "dac-filter" => Ok(vec![report(&[READ, CMD_DAC_FILTER, END])]),
        "work-mode" => Ok(vec![report(&[READ, CMD_WORK_MODE, END])]),
        "gain-mode" => Ok(vec![report(&[READ, CMD_GAIN_MODE, END])]),
        "balance" => Ok(vec![
            report(&[READ, CMD_BALANCE, 0x02, 0x00, 0x00]),
            report(&[READ, CMD_BALANCE, 0x02, 0x01, 0x00]),
        ]),
        "mic" => Ok(vec![report(&[READ, CMD_MIC, END])]),
        "dre" => Ok(vec![report(&[READ, CMD_DRE, END])]),
        "volume" => Ok(vec![report(&[READ, CMD_VOLUME, END])]),
        other => Err(CoreError::Unsupported(format!("Unknown setting: {other}"))),
    }
}

pub fn is_setting_reply(setting_id: &str, buf: &[u8], channel: Option<u8>) -> bool {
    if buf.len() < 7 {
        return false;
    }
    let ok = match setting_id {
        "dac-filter" => is_reply(buf, CMD_DAC_FILTER),
        "work-mode" => is_reply(buf, CMD_WORK_MODE),
        "gain-mode" => is_reply(buf, CMD_GAIN_MODE),
        "balance" => {
            is_reply(buf, CMD_BALANCE) && channel.map_or(true, |ch| buf[4] == ch)
        }
        "mic" => is_reply(buf, CMD_MIC),
        "dre" => is_reply(buf, CMD_DRE),
        "volume" => is_reply(buf, CMD_VOLUME),
        _ => false,
    };
    ok && buf[1] == READ
}

pub fn decode_setting(setting_id: &str, buf: &[u8]) -> Option<i32> {
    if buf.len() < 6 {
        return None;
    }
    match setting_id {
        "dac-filter" => {
            let v = buf[4] as i32 - 1;
            (0..=4).contains(&v).then_some(v)
        }
        "work-mode" | "gain-mode" => {
            let v = buf[4] as i32;
            (0..=1).contains(&v).then_some(v)
        }
        "mic" => Some((buf[5] as i8) as i32),
        "dre" => {
            let v = buf[4];
            (v <= 1).then_some(1 - v as i32)
        }
        "volume" => {
            let v = buf[4] as i32;
            (0..=60).contains(&v).then_some(v)
        }
        _ => None,
    }
}

fn decode_balance_channel_steps(buf: &[u8]) -> Option<i32> {
    if buf.len() < 7 {
        return None;
    }
    let raw = buf[6];
    let steps = if raw == 0 { 0 } else { 256 - raw as i32 };
    (0..=15).contains(&steps).then_some(steps)
}

/// Decodes channel 0 (left attenuation) and channel 1 (right attenuation) into `-15..=15`,
/// where negative shifts balance Left (attenuating right ear) and positive shifts Right.
pub fn decode_balance(ch0_reply: &[u8], ch1_reply: &[u8]) -> Option<i32> {
    let left_att = decode_balance_channel_steps(ch0_reply)?;
    let right_att = decode_balance_channel_steps(ch1_reply)?;
    Some(left_att - right_att)
}

fn encode_balance_step(steps: u8) -> u8 {
    if steps == 0 {
        0
    } else {
        256u16.wrapping_sub(steps as u16) as u8
    }
}

fn balance_frame(channel: u8, steps: u8) -> [u8; REPORT_SIZE] {
    report(&[WRITE, CMD_BALANCE, 0x04, channel, 0x00, encode_balance_step(steps), 0x00])
}

/// Builds write report(s) for a hardware setting, validating against `profile` capabilities.
/// Note: Channel balance ALWAYS emits two explicit frames so centering clears both channels
/// (fixing the bug in `peq.szwalkplay.com`).
pub fn build_setting_write_reports(
    setting_id: &str,
    value: i32,
    profile: &DeviceProfile,
) -> Result<Vec<([u8; REPORT_SIZE], u64)>, CoreError> {
    let meta = profile
        .setting(setting_id)
        .ok_or_else(|| CoreError::Unsupported(format!("{} does not expose '{setting_id}'", profile.name)))?;
    if !meta.writable {
        return Err(CoreError::Unsupported(format!(
            "'{setting_id}' is read-only on {}",
            profile.name
        )));
    }
    if value < meta.min || value > meta.max {
        return Err(CoreError::Protocol(format!(
            "Value {value} out of bounds [{}, {}] for '{setting_id}'",
            meta.min, meta.max
        )));
    }

    let frames = match setting_id {
        "dac-filter" => vec![(report(&[WRITE, CMD_DAC_FILTER, 0x01, (value + 1) as u8]), 20)],
        "work-mode" => vec![(report(&[WRITE, CMD_WORK_MODE, 0x01, value as u8]), 20)],
        "gain-mode" => vec![(report(&[WRITE, CMD_GAIN_MODE, 0x01, value as u8]), 20)],
        "balance" => {
            // Negative value => sound to LEFT => attenuate right channel (1)
            // Positive value => sound to RIGHT => attenuate left channel (0)
            let right_att = (-value).max(0) as u8;
            let left_att = value.max(0) as u8;
            vec![
                (balance_frame(0x01, right_att), 15),
                (balance_frame(0x00, left_att), 20),
            ]
        }
        "mic" => vec![(report(&[WRITE, CMD_MIC, 0x02, 0x80, value as i8 as u8]), 20)],
        "dre" => vec![(report(&[WRITE, CMD_DRE, 0x01, (1 - value) as u8]), 20)],
        "volume" => vec![(report(&[WRITE, CMD_VOLUME, 0x01, value as u8]), 20)],
        other => return Err(CoreError::Unsupported(format!("Unknown setting: {other}"))),
    };

    for (pkt, _) in &frames {
        WriteGuard::validate_report(pkt)?;
    }
    Ok(frames)
}
