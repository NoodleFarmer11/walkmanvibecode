use crate::state::AppState;
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const GITHUB_REPO: &str = "NoodleFarmer11/walkmanvibecode";
pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/NoodleFarmer11/walkmanvibecode/releases/latest";
const USER_AGENT: &str = "WalkManStudioUnofficial/2.3";
const MIN_PE_SIZE_BYTES: u64 = 1_000_000;
const PROGRESS_EMIT_STEP_BYTES: u64 = 128 * 1024;

static UPDATE_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
static AUTO_UPDATE_CANCELLED: AtomicBool = AtomicBool::new(false);

pub fn cancel_auto_update() {
    AUTO_UPDATE_CANCELLED.store(true, Ordering::SeqCst);
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub published_at: String,
    pub download_url: String,
    pub asset_name: String,
    pub asset_size: u64,
    pub sha256_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgressEvent {
    pub stage: String, // "downloading" | "verifying" | "installing" | "restarting" | "error"
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub message: String,
    pub target_version: Option<String>,
}

struct InProgressGuard;

impl Drop for InProgressGuard {
    fn drop(&mut self) {
        UPDATE_IN_PROGRESS.store(false, Ordering::SeqCst);
    }
}

fn emit_progress(
    app: &AppHandle,
    stage: &str,
    downloaded_bytes: u64,
    total_bytes: u64,
    message: impl Into<String>,
    target_version: Option<&str>,
) {
    let percent = if total_bytes > 0 {
        ((downloaded_bytes as f64 / total_bytes as f64) * 100.0).clamp(0.0, 100.0)
    } else if stage == "verifying" || stage == "installing" || stage == "restarting" {
        100.0
    } else {
        0.0
    };
    let _ = app.emit(
        "ota-progress",
        UpdateProgressEvent {
            stage: stage.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
            message: message.into(),
            target_version: target_version.map(|s| s.to_string()),
        },
    );
}

fn sibling_path_with_suffix(exe: &Path, suffix: &str) -> PathBuf {
    let mut os = exe.as_os_str().to_os_string();
    os.push(suffix);
    PathBuf::from(os)
}

pub fn cleanup_old_binary() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let old_exe = sibling_path_with_suffix(&exe, ".old");
    let part_exe = sibling_path_with_suffix(&exe, ".part");

    if part_exe.exists() {
        let _ = fs::remove_file(&part_exe);
    }
    if old_exe.exists() && fs::remove_file(&old_exe).is_err() {
        thread::spawn(move || {
            for _ in 0..6 {
                thread::sleep(Duration::from_millis(400));
                if !old_exe.exists() || fs::remove_file(&old_exe).is_ok() {
                    break;
                }
            }
        });
    }
}

fn parse_semver(raw: &str) -> Option<((u64, u64, u64), bool)> {
    let trimmed = raw.trim();
    let stripped = trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed);
    let no_build = stripped.split('+').next().unwrap_or(stripped);
    let (core, is_prerelease) = match no_build.split_once('-') {
        Some((c, _)) => (c, true),
        None => (no_build, false),
    };
    let mut parts = core.split('.');
    let major: u64 = parts.next()?.parse().ok()?;
    let minor: u64 = parts.next().unwrap_or("0").parse().ok()?;
    let patch: u64 = parts.next().unwrap_or("0").parse().ok()?;
    Some(((major, minor, patch), is_prerelease))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    let (Some((cur_core, cur_pre)), Some((lat_core, lat_pre))) =
        (parse_semver(current), parse_semver(latest))
    else {
        return false;
    };
    if lat_core > cur_core {
        true
    } else if lat_core == cur_core {
        cur_pre && !lat_pre
    } else {
        false
    }
}

fn is_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn parse_sha256_for_asset(text: &str, asset_name: &str) -> Option<String> {
    let target_lower = asset_name.trim().to_ascii_lowercase();
    let mut single_bare: Option<String> = None;
    let mut non_empty_lines = 0usize;

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        non_empty_lines += 1;

        if is_hex64(line) {
            single_bare = Some(line.to_ascii_lowercase());
            continue;
        }

        // Standard sha256sum format: "<64-hex>  <filename>" or "<64-hex> *<filename>"
        let mut iter = line.splitn(2, char::is_whitespace);
        let hash = iter.next().unwrap_or("").trim();
        let rest = iter.next().unwrap_or("").trim();
        let fname = rest.strip_prefix('*').unwrap_or(rest).trim();
        let fname_base = fname
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or(fname)
            .to_ascii_lowercase();

        if is_hex64(hash) && fname_base == target_lower {
            return Some(hash.to_ascii_lowercase());
        }
    }

    if non_empty_lines == 1 {
        single_bare
    } else {
        None
    }
}

fn select_assets(assets: &[Value]) -> (Option<(String, String, u64)>, Option<String>) {
    let mut preferred_exe: Option<(String, String, u64)> = None;
    let mut fallback_exe: Option<(String, String, u64)> = None;
    let mut sha_url: Option<String> = None;

    for asset in assets {
        let name = asset
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let url = asset
            .get("browser_download_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let size = asset.get("size").and_then(Value::as_u64).unwrap_or(0);
        if name.is_empty() || url.is_empty() {
            continue;
        }
        let lower = name.to_ascii_lowercase();

        if lower == "walkman-studio-unofficial.exe" {
            preferred_exe = Some((name.to_string(), url.to_string(), size));
        } else if lower.ends_with(".exe") && fallback_exe.is_none() {
            fallback_exe = Some((name.to_string(), url.to_string(), size));
        } else if lower == "sha256.txt"
            || lower == "checksums.txt"
            || lower.ends_with(".sha256")
        {
            if sha_url.is_none() || lower == "sha256.txt" {
                sha_url = Some(url.to_string());
            }
        }
    }

    (preferred_exe.or(fallback_exe), sha_url)
}

fn build_client(timeout_secs: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(USER_AGENT)
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

pub fn check_for_update() -> Result<UpdateInfo, String> {
    let client = build_client(15)?;
    let resp = client
        .get(LATEST_RELEASE_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .map_err(|e| format!("Failed to reach GitHub Releases: {e}"))?;

    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateInfo {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: CURRENT_VERSION.to_string(),
            update_available: false,
            release_name: String::new(),
            release_notes: String::new(),
            release_url: format!("https://github.com/{GITHUB_REPO}/releases"),
            published_at: String::new(),
            download_url: String::new(),
            asset_name: String::new(),
            asset_size: 0,
            sha256_url: None,
        });
    }

    let resp = resp
        .error_for_status()
        .map_err(|e| format!("GitHub API error: {e}"))?;
    let json: Value = resp
        .json()
        .map_err(|e| format!("Invalid GitHub release JSON: {e}"))?;

    let tag_name = json
        .get("tag_name")
        .and_then(Value::as_str)
        .unwrap_or(CURRENT_VERSION);
    let latest_version = tag_name
        .trim()
        .strip_prefix('v')
        .or_else(|| tag_name.trim().strip_prefix('V'))
        .unwrap_or(tag_name.trim())
        .to_string();
    let release_name = json
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or(tag_name)
        .to_string();
    let release_notes = json
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let release_url = json
        .get("html_url")
        .and_then(Value::as_str)
        .unwrap_or(&format!("https://github.com/{GITHUB_REPO}/releases"))
        .to_string();
    let published_at = json
        .get("published_at")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let assets = json
        .get("assets")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let (exe_asset, sha256_url) = select_assets(assets);
    let (asset_name, download_url, asset_size) = exe_asset.unwrap_or_default();

    let update_available =
        is_newer_version(CURRENT_VERSION, &latest_version) && !download_url.is_empty();

    Ok(UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version,
        update_available,
        release_name,
        release_notes,
        release_url,
        published_at,
        download_url,
        asset_name,
        asset_size,
        sha256_url,
    })
}

fn is_allowed_download_url(url: &str) -> bool {
    url.starts_with("https://github.com/")
        || url.starts_with("https://objects.githubusercontent.com/")
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn download_and_apply_update(app: &AppHandle, info: &UpdateInfo) -> Result<(), String> {
    if UPDATE_IN_PROGRESS
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("An update is already in progress".to_string());
    }
    let _guard = InProgressGuard;

    if !is_allowed_download_url(&info.download_url) {
        let msg = "Refused untrusted update download URL".to_string();
        emit_progress(app, "error", 0, 0, &msg, Some(&info.latest_version));
        return Err(msg);
    }

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Failed to locate running executable: {e}"))?;
    let parent_dir = current_exe
        .parent()
        .ok_or_else(|| "Unable to resolve application directory".to_string())?;
    let part_exe = sibling_path_with_suffix(&current_exe, ".part");
    let old_exe = sibling_path_with_suffix(&current_exe, ".old");

    // Verify application directory is writable before downloading ~12+ MB
    let probe_path = parent_dir.join(".walkman_update_probe");
    if let Err(e) = fs::write(&probe_path, b"ok") {
        let msg = format!("Application folder is not writable: {e}");
        emit_progress(app, "error", 0, 0, &msg, Some(&info.latest_version));
        return Err(msg);
    }
    let _ = fs::remove_file(&probe_path);

    let client = build_client(180)?;

    // Fetch optional SHA-256 checksum file
    let expected_sha256 = if let Some(sha_url) = info.sha256_url.as_deref() {
        if is_allowed_download_url(sha_url) {
            client
                .get(sha_url)
                .send()
                .ok()
                .filter(|r| r.status().is_success())
                .and_then(|r| r.text().ok())
                .and_then(|txt| parse_sha256_for_asset(&txt, &info.asset_name))
        } else {
            None
        }
    } else {
        None
    };

    emit_progress(
        app,
        "downloading",
        0,
        info.asset_size,
        format!("Downloading v{}...", info.latest_version),
        Some(&info.latest_version),
    );

    let mut resp = client
        .get(&info.download_url)
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| {
            let msg = format!("Download failed: {e}");
            emit_progress(app, "error", 0, info.asset_size, &msg, Some(&info.latest_version));
            msg
        })?;

    let total_bytes = resp.content_length().unwrap_or(info.asset_size);
    let mut file = File::create(&part_exe).map_err(|e| {
        let msg = format!("Failed to create temporary update file: {e}");
        emit_progress(app, "error", 0, total_bytes, &msg, Some(&info.latest_version));
        msg
    })?;

    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    let mut downloaded = 0u64;
    let mut last_emitted = 0u64;
    let mut first_two = [0u8; 2];
    let mut header_captured = 0usize;

    loop {
        let n = match resp.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                drop(file);
                let _ = fs::remove_file(&part_exe);
                let msg = format!("Download interrupted: {e}");
                emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
                return Err(msg);
            }
        };

        if header_captured < 2 {
            let take = (2 - header_captured).min(n);
            first_two[header_captured..header_captured + take].copy_from_slice(&buf[..take]);
            header_captured += take;
        }

        hasher.update(&buf[..n]);
        if let Err(e) = file.write_all(&buf[..n]) {
            drop(file);
            let _ = fs::remove_file(&part_exe);
            let msg = format!("Failed to write update file: {e}");
            emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
            return Err(msg);
        }

        downloaded += n as u64;
        if downloaded - last_emitted >= PROGRESS_EMIT_STEP_BYTES
            || (total_bytes > 0 && downloaded >= total_bytes)
        {
            last_emitted = downloaded;
            emit_progress(
                app,
                "downloading",
                downloaded,
                total_bytes,
                format!("Downloading v{}...", info.latest_version),
                Some(&info.latest_version),
            );
        }
    }

    if let Err(e) = file.flush() {
        drop(file);
        let _ = fs::remove_file(&part_exe);
        let msg = format!("Failed to flush update file: {e}");
        emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
        return Err(msg);
    }
    drop(file);

    emit_progress(
        app,
        "verifying",
        downloaded,
        total_bytes.max(downloaded),
        "Verifying executable integrity...",
        Some(&info.latest_version),
    );

    if downloaded < MIN_PE_SIZE_BYTES || &first_two != b"MZ" {
        let _ = fs::remove_file(&part_exe);
        let msg = "Downloaded file is not a valid Windows executable".to_string();
        emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
        return Err(msg);
    }

    if let Some(expected) = expected_sha256 {
        let digest = hasher.finalize();
        let actual = bytes_to_hex(digest.as_slice());
        if !actual.eq_ignore_ascii_case(&expected) {
            let _ = fs::remove_file(&part_exe);
            let msg = "SHA-256 verification failed; update aborted".to_string();
            emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
            return Err(msg);
        }
    }

    emit_progress(
        app,
        "installing",
        downloaded,
        total_bytes.max(downloaded),
        format!("Installing v{}...", info.latest_version),
        Some(&info.latest_version),
    );

    if old_exe.exists() {
        let _ = fs::remove_file(&old_exe);
    }
    if let Err(e) = fs::rename(&current_exe, &old_exe) {
        let _ = fs::remove_file(&part_exe);
        let msg = format!("Failed to swap current executable: {e}");
        emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
        return Err(msg);
    }
    if let Err(e) = fs::rename(&part_exe, &current_exe) {
        let _ = fs::rename(&old_exe, &current_exe);
        let _ = fs::remove_file(&part_exe);
        let msg = format!("Failed to finalize new executable (rolled back): {e}");
        emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
        return Err(msg);
    }

    emit_progress(
        app,
        "restarting",
        downloaded,
        total_bytes.max(downloaded),
        format!("Restarting into v{}...", info.latest_version),
        Some(&info.latest_version),
    );
    thread::sleep(Duration::from_millis(250));

    let mut cmd = Command::new(&current_exe);
    if std::env::args().any(|a| a == "--minimized") {
        cmd.arg("--minimized");
    }
    if let Err(e) = cmd.spawn() {
        let msg = format!(
            "Update installed, but failed to relaunch automatically: {e}"
        );
        emit_progress(app, "error", downloaded, total_bytes, &msg, Some(&info.latest_version));
        return Err(msg);
    }

    app.exit(0);
    Ok(())
}

pub fn start_auto_updater(app: AppHandle) {
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(3));
        let enabled = app
            .state::<AppState>()
            .app_settings
            .lock()
            .unwrap()
            .auto_update_on_start;
        if !enabled {
            return;
        }

        let Ok(info) = check_for_update() else {
            return;
        };
        if !info.update_available {
            return;
        }

        AUTO_UPDATE_CANCELLED.store(false, Ordering::SeqCst);
        let _ = app.emit("ota-update-available", &info);

        // 3.5s grace window so the user can cancel if needed
        for _ in 0..14 {
            thread::sleep(Duration::from_millis(250));
            if AUTO_UPDATE_CANCELLED.load(Ordering::SeqCst) {
                return;
            }
        }

        // Wait up to 15s so an active DAC flash operation is never interrupted
        for _ in 0..60 {
            if !app.state::<AppState>().is_flashing() {
                break;
            }
            if AUTO_UPDATE_CANCELLED.load(Ordering::SeqCst) {
                return;
            }
            thread::sleep(Duration::from_millis(250));
        }

        if AUTO_UPDATE_CANCELLED.load(Ordering::SeqCst) {
            return;
        }

        let _ = download_and_apply_update(&app, &info);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer_version("2.1.0", "2.2.0"));
        assert!(is_newer_version("v2.1.0", "v2.2.0"));
        assert!(is_newer_version("2.9.0", "2.10.0"));
        assert!(is_newer_version("2.2.0-beta.1", "2.2.0"));
        assert!(is_newer_version("2.2.0", "3.0.0"));
        assert!(!is_newer_version("2.2.0", "2.2.0"));
        assert!(!is_newer_version("v2.2.0", "2.2.0"));
        assert!(!is_newer_version("2.2.0", "2.1.9"));
        assert!(!is_newer_version("2.2.0", "2.2.0-rc.1"));
        assert!(!is_newer_version("invalid", "2.2.0"));
    }

    #[test]
    fn parse_sha256_formats() {
        let hash = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
        let sum_txt = format!("{hash}  walkman-studio-unofficial.exe\n");
        assert_eq!(
            parse_sha256_for_asset(&sum_txt, "walkman-studio-unofficial.exe").as_deref(),
            Some(hash)
        );

        let bin_txt = format!("{} *WalkMan-Studio-Unofficial.exe\n", hash.to_ascii_uppercase());
        assert_eq!(
            parse_sha256_for_asset(&bin_txt, "walkman-studio-unofficial.exe").as_deref(),
            Some(hash)
        );

        assert_eq!(
            parse_sha256_for_asset(hash, "walkman-studio-unofficial.exe").as_deref(),
            Some(hash)
        );

        assert_eq!(
            parse_sha256_for_asset("abcd1234  walkman-studio-unofficial.exe", "walkman-studio-unofficial.exe"),
            None
        );

        let multi = format!("deadbeef  other.exe\n{hash}  target.exe\n");
        assert_eq!(parse_sha256_for_asset(&multi, "target.exe").as_deref(), Some(hash));
        assert_eq!(parse_sha256_for_asset(&multi, "missing.exe"), None);
    }

    #[test]
    fn select_assets_prefers_exact_exe_and_sha256() {
        let assets = vec![
            json!({
                "name": "other-tool.exe",
                "browser_download_url": "https://github.com/NoodleFarmer11/walkmanvibecode/releases/download/v2.2.0/other-tool.exe",
                "size": 100
            }),
            json!({
                "name": "walkman-studio-unofficial.exe",
                "browser_download_url": "https://github.com/NoodleFarmer11/walkmanvibecode/releases/download/v2.2.0/walkman-studio-unofficial.exe",
                "size": 12500000
            }),
            json!({
                "name": "sha256.txt",
                "browser_download_url": "https://github.com/NoodleFarmer11/walkmanvibecode/releases/download/v2.2.0/sha256.txt",
                "size": 96
            }),
        ];
        let (exe, sha) = select_assets(&assets);
        assert_eq!(exe.as_ref().map(|x| x.0.as_str()), Some("walkman-studio-unofficial.exe"));
        assert_eq!(exe.as_ref().map(|x| x.2), Some(12500000));
        assert!(sha.unwrap().ends_with("sha256.txt"));
    }
}
