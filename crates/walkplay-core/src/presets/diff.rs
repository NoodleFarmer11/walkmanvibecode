use crate::dsp::PeqBand;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncDiffItem {
    pub label: String,
    pub band_index: Option<u8>,
    pub flash_value: String,
    pub editor_value: String,
}

/// Compares the state stored on DAC flash with the current editor state so the user
/// sees exact differences before committing a flash write.
pub fn compute_sync_diff(
    flash_bands: &[PeqBand],
    flash_preamp: i8,
    editor_bands: &[PeqBand],
    editor_preamp: i8,
) -> Vec<SyncDiffItem> {
    let mut diffs = Vec::new();
    for eb in editor_bands {
        let Some(fb) = flash_bands.iter().find(|b| b.index == eb.index) else {
            continue;
        };
        let changed = fb.enabled != eb.enabled
            || fb.filter_type != eb.filter_type
            || (fb.freq_hz - eb.freq_hz).abs() >= 1.0
            || (fb.gain_db - eb.gain_db).abs() >= 0.05
            || (fb.q - eb.q).abs() >= 0.02;
        if changed {
            let f_state = if fb.enabled { "ON" } else { "OFF" };
            let e_state = if eb.enabled { "ON" } else { "OFF" };
            diffs.push(SyncDiffItem {
                label: format!("Band #{}", eb.index + 1),
                band_index: Some(eb.index),
                flash_value: format!(
                    "{f_state} {:?} {:.0}Hz {:+.1}dB Q{:.2}",
                    fb.filter_type, fb.freq_hz, fb.gain_db, fb.q
                ),
                editor_value: format!(
                    "{e_state} {:?} {:.0}Hz {:+.1}dB Q{:.2}",
                    eb.filter_type, eb.freq_hz, eb.gain_db, eb.q
                ),
            });
        }
    }
    if flash_preamp != editor_preamp {
        diffs.push(SyncDiffItem {
            label: "Preamp".to_string(),
            band_index: None,
            flash_value: format!("{flash_preamp} dB"),
            editor_value: format!("{editor_preamp} dB"),
        });
    }
    diffs
}
