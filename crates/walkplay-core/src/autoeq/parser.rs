use crate::devices::DeviceProfile;
use crate::dsp::{default_flat_bands, FilterType, PeqBand};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportResult {
    pub preamp_db: f64,
    pub bands: Vec<PeqBand>,
    pub warnings: Vec<String>,
}

fn parse_filter_type(tok: &str) -> Option<FilterType> {
    match tok.to_ascii_uppercase().as_str() {
        "PK" | "PEQ" | "PEAK" => Some(FilterType::Peak),
        "LS" | "LSC" | "LSQ" | "LOW_SHELF" | "LOWSHELF" => Some(FilterType::LowShelf),
        "HS" | "HSC" | "HSQ" | "HIGH_SHELF" | "HIGHSHELF" => Some(FilterType::HighShelf),
        "LP" | "LPQ" | "LOW_PASS" => Some(FilterType::LowPass),
        "HP" | "HPQ" | "HIGH_PASS" => Some(FilterType::HighPass),
        _ => None,
    }
}

fn parse_number_after<'a>(tokens: &[&'a str], key: &str) -> Option<f64> {
    tokens
        .windows(2)
        .find(|w| w[0].eq_ignore_ascii_case(key))
        .and_then(|w| w[1].replace(',', ".").parse::<f64>().ok())
}

/// Parses Equalizer APO / AutoEQ / Squiglink `.txt` parametric EQ files and adapts
/// them safely to the active device profile (clamping bounds and reporting warnings).
pub fn parse_autoeq_text(content: &str, profile: Option<&DeviceProfile>) -> ImportResult {
    let max_bands = profile.map_or(10, |p| p.bands);
    let gain_min = profile.map_or(-12.0, |p| p.gain_min);
    let gain_max = profile.map_or(10.0, |p| p.gain_max);
    let q_min = profile.map_or(0.1, |p| p.q_min);
    let q_max = profile.map_or(10.0, |p| p.q_max);
    let preamp_min = profile.map_or(-30.0, |p| p.preamp_min as f64);
    let preamp_max = profile.map_or(0.0, |p| p.preamp_max as f64);
    let whole_preamp = profile.map_or(true, |p| p.preamp_whole_db);

    let mut preamp_db = 0.0f64;
    let mut parsed_bands: Vec<PeqBand> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();
    let mut skipped_overflow = 0usize;

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }

        if line.to_ascii_lowercase().starts_with("preamp:") {
            let after = line[7..].trim();
            if let Some(num_tok) = after.split_whitespace().next() {
                if let Ok(v) = num_tok.replace(',', ".").parse::<f64>() {
                    preamp_db = v;
                }
            }
            continue;
        }

        if line.to_ascii_lowercase().starts_with("filter") {
            let tokens: Vec<&str> = line.split_whitespace().collect();
            let colon_idx = tokens.iter().position(|t| t.ends_with(':'));
            let start = colon_idx.map_or(1, |i| i + 1);
            if start + 1 >= tokens.len() {
                continue;
            }

            let enabled = match tokens[start].to_ascii_uppercase().as_str() {
                "ON" => true,
                "OFF" => false,
                _ => {
                    warnings.push(format!("Skipped unrecognized filter state: {line}"));
                    continue;
                }
            };

            let Some(filter_type) = parse_filter_type(tokens[start + 1]) else {
                warnings.push(format!(
                    "Unsupported filter type '{}' skipped",
                    tokens[start + 1]
                ));
                continue;
            };

            let freq = match parse_number_after(&tokens[start..], "Fc") {
                Some(f) => f,
                None => {
                    warnings.push(format!("Missing Fc frequency in line: {line}"));
                    continue;
                }
            };

            let raw_gain = parse_number_after(&tokens[start..], "Gain").unwrap_or(0.0);
            let raw_q = parse_number_after(&tokens[start..], "Q").unwrap_or(0.71);

            if parsed_bands.len() >= max_bands {
                skipped_overflow += 1;
                continue;
            }

            let freq_clamped = freq.clamp(20.0, 20_000.0);
            let gain_clamped = raw_gain.clamp(gain_min, gain_max);
            let q_clamped = raw_q.clamp(q_min, q_max);

            if (gain_clamped - raw_gain).abs() > 0.01 {
                warnings.push(format!(
                    "Band {} gain clamped from {raw_gain:.1} dB to {gain_clamped:.1} dB (device limit [{gain_min:.0}, {gain_max:.0}] dB)",
                    parsed_bands.len() + 1
                ));
            }
            if (q_clamped - raw_q).abs() > 0.01 {
                warnings.push(format!(
                    "Band {} Q clamped from {raw_q:.2} to {q_clamped:.2}",
                    parsed_bands.len() + 1
                ));
            }

            let idx = parsed_bands.len() as u8;
            parsed_bands.push(PeqBand {
                index: idx,
                enabled,
                filter_type,
                freq_hz: freq_clamped,
                gain_db: (gain_clamped * 10.0).round() / 10.0,
                q: (q_clamped * 100.0).round() / 100.0,
            });
        }
    }

    if skipped_overflow > 0 {
        warnings.push(format!(
            "File contained {} extra band(s) beyond device maximum ({max_bands}); extras ignored.",
            skipped_overflow
        ));
    }

    let mut adjusted_preamp = if whole_preamp {
        preamp_db.floor()
    } else {
        (preamp_db * 10.0).round() / 10.0
    };
    if adjusted_preamp < preamp_min || adjusted_preamp > preamp_max {
        let clamped = adjusted_preamp.clamp(preamp_min, preamp_max);
        warnings.push(format!(
            "Preamp adjusted from {preamp_db:.1} dB to {clamped:.1} dB (device limit [{preamp_min:.0}, {preamp_max:.0}] dB)"
        ));
        adjusted_preamp = clamped;
    }

    let mut final_bands = default_flat_bands(max_bands);
    for (i, b) in parsed_bands.into_iter().enumerate() {
        final_bands[i] = b;
    }

    ImportResult {
        preamp_db: adjusted_preamp,
        bands: final_bands,
        warnings,
    }
}

/// Exports a PEQ preset to clean Equalizer APO / AutoEQ `.txt` format.
pub fn export_autoeq_text(preamp_db: f64, bands: &[PeqBand], title: Option<&str>) -> String {
    let mut lines = Vec::new();
    if let Some(t) = title {
        lines.push(format!("# PearlEQ Preset: {t}"));
    }
    lines.push(format!("Preamp: {preamp_db:.1} dB"));
    for (i, b) in bands.iter().enumerate() {
        let state = if b.enabled { "ON" } else { "OFF" };
        let typ = b.filter_type.to_apo_str();
        if matches!(b.filter_type, FilterType::LowPass | FilterType::HighPass) {
            lines.push(format!(
                "Filter {}: {state} {typ} Fc {:.0} Hz Q {:.2}",
                i + 1,
                b.freq_hz,
                b.q
            ));
        } else {
            lines.push(format!(
                "Filter {}: {state} {typ} Fc {:.0} Hz Gain {:.1} dB Q {:.2}",
                i + 1,
                b.freq_hz,
                b.gain_db,
                b.q
            ));
        }
    }
    lines.join("\n") + "\n"
}
