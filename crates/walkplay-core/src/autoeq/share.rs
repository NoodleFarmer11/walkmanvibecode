use crate::devices::DeviceProfile;
use crate::dsp::{FilterType, PeqBand};
use crate::error::CoreError;
use crate::presets::Preset;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::Utc;
use serde::{Deserialize, Serialize};

const PREFIX: &str = "WSP1:";

#[derive(Debug, Serialize, Deserialize)]
struct CompactBand {
    e: bool,
    t: FilterType,
    f: f64,
    g: f64,
    q: f64,
}

#[derive(Debug, Serialize, Deserialize)]
struct SharePayload {
    n: String,
    gear: String,
    #[serde(default)]
    notes: String,
    p: i8,
    b: Vec<CompactBand>,
}

/// Encodes a preset into a compact shareable ASCII string (`WSP1:...`).
pub fn encode_share_code(preset: &Preset) -> Result<String, CoreError> {
    let payload = SharePayload {
        n: preset.name.clone(),
        gear: preset.gear_name.clone(),
        notes: preset.notes.clone(),
        p: preset.preamp_db,
        b: preset
            .bands
            .iter()
            .map(|b| CompactBand {
                e: b.enabled,
                t: b.filter_type,
                f: b.freq_hz.round(),
                g: (b.gain_db * 10.0).round() / 10.0,
                q: (b.q * 100.0).round() / 100.0,
            })
            .collect(),
    };
    let json = serde_json::to_vec(&payload)?;
    Ok(format!("{PREFIX}{}", URL_SAFE_NO_PAD.encode(json)))
}

/// Decodes a `WSP1:...` share code into a validated Preset clamped to the active device bounds.
pub fn decode_share_code(
    code: &str,
    profile: Option<&DeviceProfile>,
) -> Result<Preset, CoreError> {
    let trimmed = code.trim();
    let Some(b64) = trimmed.strip_prefix(PREFIX) else {
        return Err(CoreError::Parse("Share code must start with 'WSP1:'".to_string()));
    };
    let bytes = URL_SAFE_NO_PAD
        .decode(b64)
        .map_err(|e| CoreError::Parse(format!("Invalid base64 share code: {e}")))?;
    let payload: SharePayload = serde_json::from_slice(&bytes)?;

    let max_bands = profile.map_or(10, |p| p.bands);
    let gain_min = profile.map_or(-12.0, |p| p.gain_min);
    let gain_max = profile.map_or(10.0, |p| p.gain_max);
    let q_min = profile.map_or(0.1, |p| p.q_min);
    let q_max = profile.map_or(10.0, |p| p.q_max);
    let preamp_min = profile.map_or(-30, |p| p.preamp_min);
    let preamp_max = profile.map_or(0, |p| p.preamp_max);

    let bands: Vec<PeqBand> = payload
        .b
        .into_iter()
        .take(max_bands)
        .enumerate()
        .map(|(i, cb)| PeqBand {
            index: i as u8,
            enabled: cb.e,
            filter_type: cb.t,
            freq_hz: cb.f.clamp(20.0, 20_000.0),
            gain_db: cb.g.clamp(gain_min, gain_max),
            q: cb.q.clamp(q_min, q_max),
        })
        .collect();

    let now = Utc::now().to_rfc3339();
    Ok(Preset {
        id: String::new(),
        name: payload.n,
        gear_name: payload.gear,
        tags: vec!["shared".to_string()],
        notes: payload.notes,
        favorite: false,
        hotkey: None,
        preamp_db: payload.p.clamp(preamp_min, preamp_max),
        bands,
        created_at: now.clone(),
        updated_at: now,
    })
}
