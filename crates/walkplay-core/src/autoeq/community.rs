use crate::devices::DeviceProfile;
use crate::dsp::{default_flat_bands, FilterType, PeqBand};
use crate::error::CoreError;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const WALKPLAY_XOR_KEY: &str = "d2Fsa3BsYXlAMjAyNS4uLw==";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunityEqEntry {
    pub id: String,
    pub title: String,
    pub author: String,
    pub source: String, // "walkplay-share" | "walkplay-official" | "autoeq"
    pub likes: u32,
    pub preamp_db: i8,
    pub bands: Vec<PeqBand>,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutoEqIndexItem {
    pub name: String,
    pub source: String,
    pub rel_path: String,
    pub eq_url: String,
}

/// Decodes the Base64 + repeating-key XOR envelope returned by `walkplay-api.szwalkplay.com`.
pub fn decode_walkplay_envelope(raw_b64: &str) -> Result<String, CoreError> {
    let trimmed = raw_b64.trim();
    // If server ever returns plaintext JSON directly, accept it transparently.
    if trimmed.starts_with('{') || trimmed.starts_with('[') {
        return Ok(trimmed.to_string());
    }
    let decoded = STANDARD
        .decode(trimmed)
        .map_err(|e| CoreError::Parse(format!("Invalid WalkPlay base64 envelope: {e}")))?;
    let key = WALKPLAY_XOR_KEY.as_bytes();
    let xored: Vec<u8> = decoded
        .iter()
        .enumerate()
        .map(|(i, b)| b ^ key[i % key.len()])
        .collect();
    String::from_utf8(xored)
        .map_err(|e| CoreError::Parse(format!("Decoded WalkPlay envelope is not UTF-8: {e}")))
}

fn value_to_f64_vec(val: Option<&Value>) -> Vec<f64> {
    let Some(arr) = val.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| item.as_f64().or_else(|| item.as_str().and_then(|s| s.parse().ok())))
        .collect()
}

fn value_to_u8_vec(val: Option<&Value>) -> Vec<u8> {
    let Some(arr) = val.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|item| {
            item.as_u64()
                .map(|n| n as u8)
                .or_else(|| item.as_str().and_then(|s| s.parse().ok()))
        })
        .collect()
}

fn parse_single_walkplay_item(
    item: &Value,
    idx_fallback: usize,
    source: &str,
    profile: Option<&DeviceProfile>,
) -> Option<CommunityEqEntry> {
    let max_bands = profile.map_or(10, |p| p.bands);
    let gain_min = profile.map_or(-12.0, |p| p.gain_min);
    let gain_max = profile.map_or(10.0, |p| p.gain_max);
    let q_min = profile.map_or(0.1, |p| p.q_min);
    let q_max = profile.map_or(10.0, |p| p.q_max);
    let preamp_min = profile.map_or(-30, |p| p.preamp_min);
    let preamp_max = profile.map_or(0, |p| p.preamp_max);

    let eq_obj = item
        .get("eqParams")
        .or_else(|| item.get("eqParam"))
        .unwrap_or(item);

    let freqs = value_to_f64_vec(eq_obj.get("freqs"));
    let qs = value_to_f64_vec(eq_obj.get("qs"));
    let gains = value_to_f64_vec(eq_obj.get("gains"));
    let types = value_to_u8_vec(eq_obj.get("filterTypes"));

    if freqs.is_empty() && gains.is_empty() {
        return None;
    }

    let mut bands = default_flat_bands(max_bands);
    let count = max_bands.min(freqs.len().max(gains.len()));
    for i in 0..count {
        let f = freqs.get(i).copied().unwrap_or(bands[i].freq_hz).clamp(20.0, 20_000.0);
        let q = qs.get(i).copied().unwrap_or(0.71).clamp(q_min, q_max);
        let g = gains.get(i).copied().unwrap_or(0.0).clamp(gain_min, gain_max);
        let ft = types
            .get(i)
            .copied()
            .map(FilterType::from_wire_code)
            .unwrap_or(FilterType::Peak);
        bands[i] = PeqBand {
            index: i as u8,
            enabled: true,
            filter_type: ft,
            freq_hz: f.round(),
            gain_db: (g * 10.0).round() / 10.0,
            q: (q * 100.0).round() / 100.0,
        };
    }

    let offset_raw = eq_obj
        .get("offset")
        .or_else(|| item.get("offset"))
        .and_then(|v| v.as_f64())
        .unwrap_or(0.0);
    let preamp_db = (offset_raw.round() as i8).clamp(preamp_min, preamp_max);

    let title = item
        .get("title")
        .or_else(|| item.get("eqNameEn"))
        .or_else(|| item.get("eqNameCn"))
        .or_else(|| item.get("name"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("WalkPlay EQ")
        .to_string();

    let author = item
        .get("userName")
        .or_else(|| item.get("nickName"))
        .or_else(|| item.get("nickname"))
        .or_else(|| item.get("author"))
        .and_then(|v| v.as_str())
        .unwrap_or("Community")
        .to_string();

    let id = item
        .get("id")
        .map(|v| {
            if let Some(s) = v.as_str() {
                s.to_string()
            } else {
                v.to_string()
            }
        })
        .unwrap_or_else(|| format!("{source}-{idx_fallback}"));

    let likes = item
        .get("likeNums")
        .or_else(|| item.get("likes"))
        .or_else(|| item.get("likeNum"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;

    let notes = item
        .get("remark")
        .or_else(|| item.get("desc"))
        .or_else(|| item.get("description"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    Some(CommunityEqEntry {
        id,
        title,
        author,
        source: source.to_string(),
        likes,
        preamp_db,
        bands,
        notes,
    })
}

pub fn parse_walkplay_eq_list(
    json: &Value,
    source: &str,
    profile: Option<&DeviceProfile>,
) -> Vec<CommunityEqEntry> {
    let arr = json
        .get("data")
        .and_then(|d| {
            if d.is_array() {
                d.as_array()
            } else {
                d.get("rows")
                    .or_else(|| d.get("list"))
                    .or_else(|| d.get("records"))
                    .and_then(|x| x.as_array())
            }
        })
        .or_else(|| json.as_array());

    let Some(items) = arr else {
        return Vec::new();
    };
    items
        .iter()
        .enumerate()
        .filter_map(|(i, item)| parse_single_walkplay_item(item, i, source, profile))
        .collect()
}

fn pct_encode_segment(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{b:02X}"));
            }
        }
    }
    out
}

/// Parses `jaakkopasanen/AutoEq/master/results/INDEX.md` lines of form:
/// `- [Model Name](./rel/path) by Source ...`
pub fn parse_autoeq_index_md(md: &str) -> Vec<AutoEqIndexItem> {
    let mut out = Vec::new();
    for raw in md.lines() {
        let line = raw.trim();
        let Some(after_dash) = line.strip_prefix("- [") else {
            continue;
        };
        let Some(close_bracket) = after_dash.find("](./") else {
            continue;
        };
        let name = after_dash[..close_bracket].trim().to_string();
        let rest = &after_dash[close_bracket + 4..];
        let Some(close_paren) = rest.find(')') else {
            continue;
        };
        let rel_path = rest[..close_paren].trim().to_string();
        let source = rest[close_paren + 1..]
            .trim()
            .strip_prefix("by ")
            .unwrap_or("AutoEQ")
            .trim()
            .to_string();

        let file_name = format!("{name} ParametricEQ.txt");
        let encoded_file = pct_encode_segment(&file_name);
        let eq_url = format!(
            "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/{rel_path}/{encoded_file}"
        );
        out.push(AutoEqIndexItem {
            name,
            source,
            rel_path,
            eq_url,
        });
    }
    out
}

pub fn search_autoeq_index(
    items: &[AutoEqIndexItem],
    query: &str,
    limit: usize,
) -> Vec<AutoEqIndexItem> {
    let tokens: Vec<String> = query
        .split_whitespace()
        .map(|s| s.to_ascii_lowercase())
        .collect();
    if tokens.is_empty() {
        return items.iter().take(limit).cloned().collect();
    }
    items
        .iter()
        .filter(|it| {
            let hay = format!("{} {}", it.name, it.source).to_ascii_lowercase();
            tokens.iter().all(|t| hay.contains(t))
        })
        .take(limit)
        .cloned()
        .collect()
}
