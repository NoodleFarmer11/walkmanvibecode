use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use walkplay_core::{
    decode_walkplay_envelope, parse_autoeq_index_md, parse_autoeq_text, parse_walkplay_eq_list,
    search_autoeq_index, AutoEqIndexItem, CommunityEqEntry, DeviceProfile, ImportResult,
    PresetStore,
};

const AUTOEQ_INDEX_URL: &str =
    "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/INDEX.md";
const WALKPLAY_API_BASE: &str = "https://walkplay-api.szwalkplay.com";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WalkPlayAuthFile {
    pub token: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WalkPlayAuthStatus {
    pub signed_in: bool,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AutoEqSearchResponse {
    pub items: Vec<AutoEqIndexItem>,
    pub total_indexed: usize,
    pub from_cache: bool,
}

fn http_client() -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("WalkManStudioUnofficial/2.3")
        .build()
        .map_err(|e| e.to_string())
}

fn app_dir() -> PathBuf {
    let dir = PresetStore::default_app_dir();
    let _ = fs::create_dir_all(&dir);
    dir
}

fn auth_path() -> PathBuf {
    app_dir().join("walkplay_auth.json")
}

fn autoeq_cache_path() -> PathBuf {
    app_dir().join("autoeq_index.md")
}

pub fn load_auth() -> Option<WalkPlayAuthFile> {
    let p = auth_path();
    if !p.exists() {
        return None;
    }
    fs::read_to_string(p)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .filter(|a: &WalkPlayAuthFile| !a.token.trim().is_empty())
}

pub fn save_auth(token: String, label: String) -> Result<WalkPlayAuthStatus, String> {
    let clean = token.trim().to_string();
    if clean.is_empty() {
        return Err("Token cannot be empty".to_string());
    }
    let rec = WalkPlayAuthFile {
        token: clean,
        label: if label.trim().is_empty() {
            "WalkPlay Account".to_string()
        } else {
            label.trim().to_string()
        },
    };
    fs::write(auth_path(), serde_json::to_string_pretty(&rec).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    Ok(WalkPlayAuthStatus {
        signed_in: true,
        label: rec.label,
    })
}

pub fn sign_out() {
    let _ = fs::remove_file(auth_path());
}

pub fn auth_status() -> WalkPlayAuthStatus {
    match load_auth() {
        Some(a) => WalkPlayAuthStatus {
            signed_in: true,
            label: a.label,
        },
        None => WalkPlayAuthStatus {
            signed_in: false,
            label: String::new(),
        },
    }
}

pub fn search_autoeq_community(
    query: &str,
    limit: usize,
    force_refresh: bool,
) -> Result<AutoEqSearchResponse, String> {
    let cache = autoeq_cache_path();
    let (md, from_cache) = if force_refresh || !cache.exists() {
        let client = http_client()?;
        let text = client
            .get(AUTOEQ_INDEX_URL)
            .send()
            .map_err(|e| format!("Failed to fetch AutoEQ index: {e}"))?
            .error_for_status()
            .map_err(|e| format!("AutoEQ index HTTP error: {e}"))?
            .text()
            .map_err(|e| e.to_string())?;
        let _ = fs::write(&cache, &text);
        (text, false)
    } else {
        (fs::read_to_string(&cache).map_err(|e| e.to_string())?, true)
    };

    let all_items = parse_autoeq_index_md(&md);
    let total_indexed = all_items.len();
    let items = search_autoeq_index(&all_items, query, limit.clamp(1, 100));
    Ok(AutoEqSearchResponse {
        items,
        total_indexed,
        from_cache,
    })
}

pub fn fetch_autoeq_community_preset(
    eq_url: &str,
    profile: Option<&DeviceProfile>,
) -> Result<ImportResult, String> {
    let client = http_client()?;
    let text = client
        .get(eq_url)
        .send()
        .map_err(|e| format!("Failed to download AutoEQ preset: {e}"))?
        .error_for_status()
        .map_err(|e| format!("AutoEQ preset HTTP error: {e}"))?
        .text()
        .map_err(|e| e.to_string())?;
    Ok(parse_autoeq_text(&text, profile))
}

fn post_walkplay(path: &str, payload: Value, token: Option<&str>) -> Result<Value, String> {
    let client = http_client()?;
    let url = format!("{WALKPLAY_API_BASE}{path}");
    let mut req = client
        .post(&url)
        .header("client", "PC")
        .header("lang", "en")
        .json(&payload);
    if let Some(tok) = token {
        req = req.header("Authorization", tok);
    }
    let resp = req
        .send()
        .map_err(|e| format!("WalkPlay API request failed: {e}"))?;
    let body = resp.text().map_err(|e| e.to_string())?;
    let decoded = decode_walkplay_envelope(&body).map_err(|e| e.to_string())?;
    serde_json::from_str::<Value>(&decoded)
        .map_err(|e| format!("Invalid WalkPlay JSON response: {e}"))
}

pub fn walkplay_sign_in(account: &str, password: &str) -> Result<WalkPlayAuthStatus, String> {
    let payload = json!({
        "userName": account.trim(),
        "password": password,
        "account": account.trim(),
        "email": account.trim(),
    });
    let val = post_walkplay("/api/v3/user/sign-in-pc", payload, None)?;
    let code = val.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
    if code != 0 && code != 200 {
        let msg = val
            .get("msgEn")
            .or_else(|| val.get("msg"))
            .and_then(|m| m.as_str())
            .unwrap_or("WalkPlay login failed");
        return Err(msg.to_string());
    }
    let token = val
        .get("data")
        .and_then(|d| {
            d.get("token")
                .or_else(|| d.get("accessToken"))
                .or_else(|| d.get("authorization"))
                .or(Some(d))
        })
        .and_then(|t| t.as_str())
        .map(|s| s.to_string())
        .or_else(|| val.get("token").and_then(|t| t.as_str()).map(|s| s.to_string()))
        .ok_or_else(|| "WalkPlay login succeeded but no token was returned".to_string())?;
    save_auth(token, account.trim().to_string())
}

pub fn fetch_walkplay_community_eq(
    vid: u16,
    pid: u16,
    query: &str,
    sort_by: &str,
    official_only: bool,
    profile: Option<&DeviceProfile>,
) -> Result<Vec<CommunityEqEntry>, String> {
    let auth = load_auth().ok_or_else(|| {
        "WalkPlay Community requires signing in with your WalkPlay account or pasting your session token.".to_string()
    })?;
    let vid_hex = format!("{vid:04X}");
    let pid_hex = format!("{pid:04X}");
    let (path, payload, source) = if official_only {
        (
            "/api/v3/eq/queryEQListByPidAndVid",
            json!({
                "vid": vid_hex,
                "pid": pid_hex,
            }),
            "walkplay-official",
        )
    } else {
        (
            "/api/v3/eq/queryAllEQShareInfoList",
            json!({
                "vid": vid_hex,
                "pid": pid_hex,
                "title": query.trim(),
                "sortValue": if sort_by == "popular" { "likeNums" } else { "dateTime" },
                "pageNum": 1,
                "pageSize": 30,
            }),
            "walkplay-share",
        )
    };

    let val = post_walkplay(path, payload, Some(&auth.token))?;
    let code = val.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
    if code == 400 || code == 401 {
        let msg = val
            .get("msgEn")
            .or_else(|| val.get("msg"))
            .and_then(|m| m.as_str())
            .unwrap_or("WalkPlay session expired. Please sign in again.");
        return Err(msg.to_string());
    }
    Ok(parse_walkplay_eq_list(&val, source, profile))
}
