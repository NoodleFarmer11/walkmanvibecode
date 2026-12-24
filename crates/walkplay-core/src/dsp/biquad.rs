use crate::error::CoreError;
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

pub const DESIGN_FS: f64 = 96_000.0;
const Q30_SCALE: f64 = 1_073_741_824.0; // 1 << 30

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FilterType {
    #[serde(rename = "LSQ")]
    LowShelf,
    #[serde(rename = "PK")]
    Peak,
    #[serde(rename = "HSQ")]
    HighShelf,
    #[serde(rename = "LP")]
    LowPass,
    #[serde(rename = "HP")]
    HighPass,
}

impl FilterType {
    pub fn to_wire_code(self) -> u8 {
        match self {
            FilterType::LowShelf => 1,
            FilterType::Peak => 2,
            FilterType::HighShelf => 3,
            FilterType::LowPass => 4,
            FilterType::HighPass => 5,
        }
    }

    pub fn from_wire_code(code: u8) -> Self {
        match code {
            1 => FilterType::LowShelf,
            3 => FilterType::HighShelf,
            4 => FilterType::LowPass,
            5 => FilterType::HighPass,
            _ => FilterType::Peak,
        }
    }

    pub fn to_apo_str(self) -> &'static str {
        match self {
            FilterType::Peak => "PK",
            FilterType::LowShelf => "LSC",
            FilterType::HighShelf => "HSC",
            FilterType::LowPass => "LPQ",
            FilterType::HighPass => "HPQ",
        }
    }

    pub fn is_shelf(self) -> bool {
        matches!(self, FilterType::LowShelf | FilterType::HighShelf)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PeqBand {
    pub index: u8,
    pub enabled: bool,
    pub filter_type: FilterType,
    pub freq_hz: f64,
    pub gain_db: f64,
    pub q: f64,
}

impl PeqBand {
    pub fn flat(index: u8, freq_hz: f64) -> Self {
        Self {
            index,
            enabled: true,
            filter_type: FilterType::Peak,
            freq_hz,
            gain_db: 0.0,
            q: 0.71,
        }
    }
}

/// Default flat band centers matching TRN Black Pearl factory slots.
pub fn default_flat_bands(count: usize) -> Vec<PeqBand> {
    const FREQS_10: [f64; 10] = [
        31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
    ];
    const FREQS_8: [f64; 8] = [31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0];
    let freqs: &[f64] = if count <= 8 { &FREQS_8 } else { &FREQS_10 };
    (0..count)
        .map(|i| {
            let f = freqs.get(i).copied().unwrap_or(1000.0);
            PeqBand::flat(i as u8, f)
        })
        .collect()
}

/// Matches JS `Math.round(x)` semantics (`floor(x + 0.5)`).
#[inline]
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// Matches JS `ToInt32` (`x >> 0`) wrapping semantics for finite values in |x| < 2^63.
#[inline]
pub fn to_i32_wrap(x: f64) -> i32 {
    (x as i64) as i32
}

/// Computes RBJ biquad coefficients normalized by a0, scaled to signed Q30 (1 << 30),
/// and packed as 5 little-endian i32 values: [b0, b1, b2, -a1, -a2].
///
/// Mirrors WalkPlay / devicePEQ `computeIIRFilter` bit-for-bit (including `wrap_q30`
/// and `q_shelf_fallback` validated on TRN Black Pearl).
pub fn compute_q30_biquad(
    freq_hz: f64,
    gain_db: f64,
    q: f64,
    filter_type: FilterType,
    design_fs: f64,
    wrap_q30: bool,
    q_shelf_fallback: bool,
) -> Result<[u8; 20], CoreError> {
    if freq_hz <= 0.0 || freq_hz >= design_fs * 0.5 {
        return Err(CoreError::Dsp(format!(
            "Frequency {freq_hz} Hz out of range (0, {})",
            design_fs * 0.5
        )));
    }
    if q <= 0.0 || !q.is_finite() {
        return Err(CoreError::Dsp(format!("Invalid Q value: {q}")));
    }

    if gain_db.abs() < 1e-9 && matches!(filter_type, FilterType::Peak | FilterType::LowShelf | FilterType::HighShelf) {
        let mut out = [0u8; 20];
        out[0..4].copy_from_slice(&(1i32 << 30).to_le_bytes());
        return Ok(out);
    }

    let a_amp = 10f64.powf(gain_db / 40.0);
    let w0 = 2.0 * PI * freq_hz / design_fs;
    let s = w0.sin();
    let c = w0.cos();
    let alpha = s / (2.0 * q);

    let (b0, b1, b2, a0, a1, a2) = match filter_type {
        FilterType::LowShelf | FilterType::HighShelf => {
            let rad = (a_amp + 1.0 / a_amp) * (1.0 / q - 1.0) + 2.0;
            let sa = if rad >= 0.0 {
                (s / 2.0) * rad.sqrt()
            } else if q_shelf_fallback {
                alpha
            } else {
                return Err(CoreError::Dsp(format!(
                    "Shelf discriminant negative for Q={q}, gain={gain_db} dB"
                )));
            };
            let k = 2.0 * a_amp.sqrt() * sa;
            if filter_type == FilterType::LowShelf {
                (
                    a_amp * ((a_amp + 1.0) - (a_amp - 1.0) * c + k),
                    2.0 * a_amp * ((a_amp - 1.0) - (a_amp + 1.0) * c),
                    a_amp * ((a_amp + 1.0) - (a_amp - 1.0) * c - k),
                    (a_amp + 1.0) + (a_amp - 1.0) * c + k,
                    -2.0 * ((a_amp - 1.0) + (a_amp + 1.0) * c),
                    (a_amp + 1.0) + (a_amp - 1.0) * c - k,
                )
            } else {
                (
                    a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * c + k),
                    -2.0 * a_amp * ((a_amp - 1.0) + (a_amp + 1.0) * c),
                    a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * c - k),
                    (a_amp + 1.0) - (a_amp - 1.0) * c + k,
                    2.0 * ((a_amp - 1.0) - (a_amp + 1.0) * c),
                    (a_amp + 1.0) - (a_amp - 1.0) * c - k,
                )
            }
        }
        // PK (and LP/HP wire fallback matching devicePEQ/WalkPlay firmware convention)
        FilterType::Peak | FilterType::LowPass | FilterType::HighPass => (
            1.0 + alpha * a_amp,
            -2.0 * c,
            1.0 - alpha * a_amp,
            1.0 + alpha / a_amp,
            -2.0 * c,
            1.0 - alpha / a_amp,
        ),
    };

    let raw = [
        js_round(b0 / a0 * Q30_SCALE),
        js_round(b1 / a0 * Q30_SCALE),
        js_round(b2 / a0 * Q30_SCALE),
        -js_round(a1 / a0 * Q30_SCALE),
        -js_round(a2 / a0 * Q30_SCALE),
    ];

    let mut out = [0u8; 20];
    for (i, val) in raw.iter().enumerate() {
        if !wrap_q30 && (*val < i32::MIN as f64 || *val > i32::MAX as f64) {
            return Err(CoreError::Dsp(format!(
                "Q30 coefficient overflow at index {i}: {val}"
            )));
        }
        let packed = to_i32_wrap(*val);
        out[i * 4..(i + 1) * 4].copy_from_slice(&packed.to_le_bytes());
    }
    Ok(out)
}

/// Computes floating-point RBJ biquad coefficients for accurate visual frequency response plotting.
fn rbj_coeffs_plot(band: &PeqBand, sample_rate: f64) -> (f64, f64, f64, f64, f64, f64) {
    if !band.enabled || (band.gain_db.abs() < 1e-6 && matches!(band.filter_type, FilterType::Peak | FilterType::LowShelf | FilterType::HighShelf)) {
        return (1.0, 0.0, 0.0, 1.0, 0.0, 0.0);
    }

    let freq = band.freq_hz.clamp(1.0, sample_rate * 0.499);
    let q = band.q.max(0.05);
    let a_amp = 10f64.powf(band.gain_db / 40.0);
    let w0 = 2.0 * PI * freq / sample_rate;
    let s = w0.sin();
    let c = w0.cos();
    let alpha = s / (2.0 * q);

    match band.filter_type {
        FilterType::Peak => (
            1.0 + alpha * a_amp,
            -2.0 * c,
            1.0 - alpha * a_amp,
            1.0 + alpha / a_amp,
            -2.0 * c,
            1.0 - alpha / a_amp,
        ),
        FilterType::LowShelf => {
            let two_sqrt_a_alpha = 2.0 * a_amp.sqrt() * alpha;
            (
                a_amp * ((a_amp + 1.0) - (a_amp - 1.0) * c + two_sqrt_a_alpha),
                2.0 * a_amp * ((a_amp - 1.0) - (a_amp + 1.0) * c),
                a_amp * ((a_amp + 1.0) - (a_amp - 1.0) * c - two_sqrt_a_alpha),
                (a_amp + 1.0) + (a_amp - 1.0) * c + two_sqrt_a_alpha,
                -2.0 * ((a_amp - 1.0) + (a_amp + 1.0) * c),
                (a_amp + 1.0) + (a_amp - 1.0) * c - two_sqrt_a_alpha,
            )
        }
        FilterType::HighShelf => {
            let two_sqrt_a_alpha = 2.0 * a_amp.sqrt() * alpha;
            (
                a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * c + two_sqrt_a_alpha),
                -2.0 * a_amp * ((a_amp - 1.0) + (a_amp + 1.0) * c),
                a_amp * ((a_amp + 1.0) + (a_amp - 1.0) * c - two_sqrt_a_alpha),
                (a_amp + 1.0) - (a_amp - 1.0) * c + two_sqrt_a_alpha,
                2.0 * ((a_amp - 1.0) - (a_amp + 1.0) * c),
                (a_amp + 1.0) - (a_amp - 1.0) * c - two_sqrt_a_alpha,
            )
        }
        FilterType::LowPass => (
            (1.0 - c) / 2.0,
            1.0 - c,
            (1.0 - c) / 2.0,
            1.0 + alpha,
            -2.0 * c,
            1.0 - alpha,
        ),
        FilterType::HighPass => (
            (1.0 + c) / 2.0,
            -(1.0 + c),
            (1.0 + c) / 2.0,
            1.0 + alpha,
            -2.0 * c,
            1.0 - alpha,
        ),
    }
}

/// Evaluates magnitude response in dB for a single band at `freq_hz`.
pub fn biquad_magnitude_db(band: &PeqBand, freq_hz: f64, sample_rate: f64) -> f64 {
    let (b0, b1, b2, a0, a1, a2) = rbj_coeffs_plot(band, sample_rate);
    let nb0 = b0 / a0;
    let nb1 = b1 / a0;
    let nb2 = b2 / a0;
    let na1 = a1 / a0;
    let na2 = a2 / a0;

    let w = 2.0 * PI * freq_hz / sample_rate;
    let cos1 = w.cos();
    let sin1 = w.sin();
    let cos2 = (2.0 * w).cos();
    let sin2 = (2.0 * w).sin();

    let num_re = nb0 + nb1 * cos1 + nb2 * cos2;
    let num_im = -(nb1 * sin1 + nb2 * sin2);
    let den_re = 1.0 + na1 * cos1 + na2 * cos2;
    let den_im = -(na1 * sin1 + na2 * sin2);

    let num_sq = num_re * num_re + num_im * num_im;
    let den_sq = (den_re * den_re + den_im * den_im).max(1e-24);
    10.0 * (num_sq / den_sq).max(1e-24).log10()
}

/// Evaluates combined EQ + preamp response across `num_points` logarithmically spaced
/// frequencies from 20 Hz to 20,000 Hz.
pub fn compute_curve(bands: &[PeqBand], preamp_db: f64, num_points: usize) -> Vec<(f64, f64)> {
    let n = num_points.max(2);
    let min_log = 20f64.ln();
    let max_log = 20_000f64.ln();
    (0..n)
        .map(|i| {
            let t = i as f64 / (n - 1) as f64;
            let f = (min_log + t * (max_log - min_log)).exp();
            let total = preamp_db
                + bands
                    .iter()
                    .map(|b| biquad_magnitude_db(b, f, DESIGN_FS))
                    .sum::<f64>();
            (f, total)
        })
        .collect()
}

/// Scans 512 log-spaced frequencies (20..20000 Hz) to find the highest positive peak
/// and computes the safe preamp gain that keeps peak output at or below 0 dB.
pub fn calculate_auto_preamp(bands: &[PeqBand], min_db: f64, max_db: f64, whole_db: bool) -> f64 {
    let curve = compute_curve(bands, 0.0, 512);
    let peak = curve
        .iter()
        .map(|(_, db)| *db)
        .fold(0.0f64, |acc, v| acc.max(v));
    let raw = if peak <= 0.001 { 0.0 } else { -peak };
    let rounded = if whole_db { raw.floor() } else { (raw * 10.0).floor() / 10.0 };
    rounded.clamp(min_db, max_db)
}
