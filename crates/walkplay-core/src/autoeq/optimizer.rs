use crate::devices::DeviceProfile;
use crate::dsp::{biquad_magnitude_db, calculate_auto_preamp, FilterType, PeqBand, DESIGN_FS};
use crate::error::CoreError;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

const TARGETS_JSON: &str = include_str!("targets.json");

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TargetCurve {
    pub id: String,
    pub name: String,
    pub points: Vec<(f64, f64)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StarterIem {
    pub id: String,
    pub name: String,
    pub points: Vec<(f64, f64)>,
}

#[derive(Debug, Deserialize)]
struct TargetsBundle {
    targets: Vec<TargetCurve>,
    starter_iems: Vec<StarterIem>,
}

fn bundle() -> &'static TargetsBundle {
    static BUNDLE: OnceLock<TargetsBundle> = OnceLock::new();
    BUNDLE.get_or_init(|| serde_json::from_str(TARGETS_JSON).expect("valid embedded targets.json"))
}

pub fn all_targets() -> &'static [TargetCurve] {
    &bundle().targets
}

pub fn all_starter_iems() -> &'static [StarterIem] {
    &bundle().starter_iems
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutoEqMatchResult {
    pub target_id: String,
    pub target_name: String,
    pub bands: Vec<PeqBand>,
    pub preamp_db: i8,
    pub rms_before: f64,
    pub rms_after: f64,
    pub match_score_pct: f64,
    pub raw_curve: Vec<(f64, f64)>,
    pub target_curve: Vec<(f64, f64)>,
    pub eqd_curve: Vec<(f64, f64)>,
}

fn log_interp(points: &[(f64, f64)], freq_hz: f64) -> f64 {
    if points.is_empty() {
        return 0.0;
    }
    if freq_hz <= points[0].0 {
        return points[0].1;
    }
    if freq_hz >= points[points.len() - 1].0 {
        return points[points.len() - 1].1;
    }
    let lf = freq_hz.ln();
    for w in points.windows(2) {
        let (f0, y0) = w[0];
        let (f1, y1) = w[1];
        if freq_hz >= f0 && freq_hz <= f1 {
            let t = (lf - f0.ln()) / (f1.ln() - f0.ln()).max(1e-9);
            return y0 + t * (y1 - y0);
        }
    }
    points[points.len() - 1].1
}

/// Parses 2-column frequency response `.txt` (Squiglink / Crinacle / AutoEQ / REW)
/// and normalizes around 1000 Hz = 0 dB.
pub fn parse_fr_measurement_text(raw: &str) -> Result<Vec<(f64, f64)>, CoreError> {
    let mut pts = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with('*')
            || trimmed.starts_with('#')
            || trimmed.starts_with(';')
        {
            continue;
        }
        let cleaned = trimmed.replace(',', " ");
        let mut iter = cleaned.split_whitespace();
        let (Some(fs), Some(ds)) = (iter.next(), iter.next()) else {
            continue;
        };
        if let (Ok(f), Ok(d)) = (fs.parse::<f64>(), ds.parse::<f64>()) {
            if f.is_finite() && d.is_finite() && (10.0..=25000.0).contains(&f) {
                pts.push((f, d));
            }
        }
    }
    if pts.len() < 8 {
        return Err(CoreError::Parse(
            "FR measurement must contain at least 8 valid (freq, dB) points".to_string(),
        ));
    }
    pts.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    pts.dedup_by(|a, b| (a.0 - b.0).abs() < 0.01);
    let ref_1k = log_interp(&pts, 1000.0);
    for p in &mut pts {
        p.1 -= ref_1k;
    }
    Ok(pts)
}

fn eval_bands(bands: &[PeqBand], freq_hz: f64) -> f64 {
    bands
        .iter()
        .map(|b| biquad_magnitude_db(b, freq_hz, DESIGN_FS))
        .sum()
}

fn weighted_rms(err: &[f64], freqs: &[f64]) -> f64 {
    let mut sum_w = 0.0;
    let mut sum_sq = 0.0;
    for (&e, &f) in err.iter().zip(freqs.iter()) {
        // De-emphasize >10 kHz coupler peaks so optimizer doesn't chase measurement artifacts
        let w = if f <= 8000.0 {
            1.0
        } else if f <= 12000.0 {
            0.6
        } else {
            0.25
        };
        sum_w += w;
        sum_sq += w * e * e;
    }
    (sum_sq / sum_w.max(1e-9)).sqrt()
}

/// Pure-Rust multi-band PEQ optimizer respecting exact hardware limits
/// (e.g., TRN Black Pearl 10 bands, gain in [-12, +10] dB, whole-dB preamp).
pub fn optimize_peq_to_target(
    raw_fr: &[(f64, f64)],
    target_id: &str,
    bass_tilt: f64,
    treble_tilt: f64,
    profile: &DeviceProfile,
) -> Result<AutoEqMatchResult, CoreError> {
    if raw_fr.len() < 4 {
        return Err(CoreError::Parse("Insufficient FR points for AutoEQ".to_string()));
    }
    let target = all_targets()
        .iter()
        .find(|t| t.id == target_id)
        .ok_or_else(|| CoreError::Unsupported(format!("Unknown target curve: {target_id}")))?;

    let mut norm_raw = raw_fr.to_vec();
    norm_raw.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let raw_1k = log_interp(&norm_raw, 1000.0);
    for p in &mut norm_raw {
        p.1 -= raw_1k;
    }

    const GRID_N: usize = 96;
    let min_log = 20f64.ln();
    let max_log = 16000f64.ln();
    let freqs: Vec<f64> = (0..GRID_N)
        .map(|i| (min_log + (i as f64 / (GRID_N - 1) as f64) * (max_log - min_log)).exp())
        .collect();

    let raw_vals: Vec<f64> = freqs.iter().map(|&f| log_interp(&norm_raw, f)).collect();
    let raw_target_vals: Vec<f64> = freqs
        .iter()
        .map(|&f| {
            let base = log_interp(&target.points, f);
            let low_w = 1.0 / (1.0 + (f / 140.0).powf(2.0));
            let high_w = 1.0 / (1.0 + (5500.0 / f).powf(2.0));
            base + bass_tilt * low_w + treble_tilt * high_w
        })
        .collect();
    let target_1k = log_interp(
        &freqs
            .iter()
            .copied()
            .zip(raw_target_vals.iter().copied())
            .collect::<Vec<_>>(),
        1000.0,
    );
    let target_vals: Vec<f64> = raw_target_vals.iter().map(|v| v - target_1k).collect();

    let init_err: Vec<f64> = target_vals
        .iter()
        .zip(raw_vals.iter())
        .map(|(t, r)| t - r)
        .collect();
    let rms_before = weighted_rms(&init_err, &freqs);

    let count = profile.bands.max(4);
    let mut bands: Vec<PeqBand> = Vec::with_capacity(count);

    // Seed band 0 as LowShelf, last band as HighShelf, rest greedily at peak residuals
    let mut residual = init_err.clone();
    let ls_gain = (residual[4].clamp(profile.gain_min, profile.gain_max) * 10.0).round() / 10.0;
    bands.push(PeqBand {
        index: 0,
        enabled: true,
        filter_type: FilterType::LowShelf,
        freq_hz: 105.0,
        gain_db: ls_gain,
        q: 0.71,
    });
    for (i, &f) in freqs.iter().enumerate() {
        residual[i] -= biquad_magnitude_db(&bands[0], f, DESIGN_FS);
    }

    for idx in 1..count.saturating_sub(1) {
        let mut best_i = GRID_N / 2;
        let mut best_abs = -1.0;
        for (i, (&r, &f)) in residual.iter().zip(freqs.iter()).enumerate() {
            let weight = if f <= 9500.0 { 1.0 } else { 0.45 };
            let score = r.abs() * weight;
            if score > best_abs {
                best_abs = score;
                best_i = i;
            }
        }
        let g = (residual[best_i].clamp(profile.gain_min, profile.gain_max) * 10.0).round() / 10.0;
        let band = PeqBand {
            index: idx as u8,
            enabled: true,
            filter_type: FilterType::Peak,
            freq_hz: freqs[best_i].clamp(30.0, 14000.0).round(),
            gain_db: g,
            q: 1.6,
        };
        for (i, &f) in freqs.iter().enumerate() {
            residual[i] -= biquad_magnitude_db(&band, f, DESIGN_FS);
        }
        bands.push(band);
    }

    let hs_idx = count - 1;
    let hs_gain = (residual[GRID_N - 10].clamp(profile.gain_min, profile.gain_max) * 10.0).round() / 10.0;
    bands.push(PeqBand {
        index: hs_idx as u8,
        enabled: true,
        filter_type: FilterType::HighShelf,
        freq_hz: 9000.0,
        gain_db: hs_gain,
        q: 0.71,
    });

    // Coordinate descent refinement (3 passes)
    let eval_cost = |bs: &[PeqBand]| -> f64 {
        let errs: Vec<f64> = freqs
            .iter()
            .enumerate()
            .map(|(i, &f)| target_vals[i] - (raw_vals[i] + eval_bands(bs, f)))
            .collect();
        weighted_rms(&errs, &freqs)
    };

    let mut best_cost = eval_cost(&bands);
    for step_scale in [1.0f64, 0.5, 0.25] {
        for idx in 0..bands.len() {
            // Gain step
            for delta in [-2.0 * step_scale, -0.8 * step_scale, 0.8 * step_scale, 2.0 * step_scale] {
                let prev = bands[idx].gain_db;
                bands[idx].gain_db =
                    ((prev + delta).clamp(profile.gain_min, profile.gain_max) * 10.0).round() / 10.0;
                let c = eval_cost(&bands);
                if c + 1e-4 < best_cost {
                    best_cost = c;
                } else {
                    bands[idx].gain_db = prev;
                }
            }
            // Frequency ratio step
            for ratio in [1.0 - 0.22 * step_scale, 1.0 + 0.22 * step_scale] {
                let prev = bands[idx].freq_hz;
                let (f_lo, f_hi) = match bands[idx].filter_type {
                    FilterType::LowShelf => (40.0, 260.0),
                    FilterType::HighShelf => (4500.0, 14000.0),
                    _ => (25.0, 14000.0),
                };
                bands[idx].freq_hz = (prev * ratio).clamp(f_lo, f_hi).round();
                let c = eval_cost(&bands);
                if c + 1e-4 < best_cost {
                    best_cost = c;
                } else {
                    bands[idx].freq_hz = prev;
                }
            }
            // Q step (peaks only)
            if bands[idx].filter_type == FilterType::Peak {
                for ratio in [1.0 - 0.3 * step_scale, 1.0 + 0.35 * step_scale] {
                    let prev = bands[idx].q;
                    bands[idx].q = ((prev * ratio).clamp(0.5, 5.5) * 100.0).round() / 100.0;
                    let c = eval_cost(&bands);
                    if c + 1e-4 < best_cost {
                        best_cost = c;
                    } else {
                        bands[idx].q = prev;
                    }
                }
            }
        }
    }

    // Re-sort peaks nicely by frequency while keeping LSQ first & HSQ last
    let ls = bands.remove(0);
    let hs = bands.pop().unwrap();
    bands.sort_by(|a, b| a.freq_hz.partial_cmp(&b.freq_hz).unwrap_or(std::cmp::Ordering::Equal));
    bands.insert(0, ls);
    bands.push(hs);
    for (i, b) in bands.iter_mut().enumerate() {
        b.index = i as u8;
    }

    let eqd_vals: Vec<f64> = freqs
        .iter()
        .enumerate()
        .map(|(i, &f)| raw_vals[i] + eval_bands(&bands, f))
        .collect();
    let final_err: Vec<f64> = target_vals
        .iter()
        .zip(eqd_vals.iter())
        .map(|(t, e)| t - e)
        .collect();
    let rms_after = weighted_rms(&final_err, &freqs);

    let preamp_db = calculate_auto_preamp(
        &bands,
        profile.preamp_min as f64,
        profile.preamp_max as f64,
        profile.preamp_whole_db,
    ) as i8;

    let match_score_pct = ((1.0 - (rms_after / 6.0).min(1.0)) * 1000.0).round() / 10.0;

    let raw_curve = freqs.iter().copied().zip(raw_vals).collect();
    let target_curve = freqs.iter().copied().zip(target_vals).collect();
    let eqd_curve = freqs.iter().copied().zip(eqd_vals).collect();

    Ok(AutoEqMatchResult {
        target_id: target.id.clone(),
        target_name: target.name.clone(),
        bands,
        preamp_db,
        rms_before: (rms_before * 100.0).round() / 100.0,
        rms_after: (rms_after * 100.0).round() / 100.0,
        match_score_pct,
        raw_curve,
        target_curve,
        eqd_curve,
    })
}
