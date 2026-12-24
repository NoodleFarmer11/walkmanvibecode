use crate::audio_endpoint::{self, AudioEndpointInfo};
use crate::autostart;
use crate::community::{self, AutoEqSearchResponse, WalkPlayAuthStatus};
use crate::hotkeys;
use crate::state::{AppSettings, AppState};
use crate::tray;
use crate::updater::{self, UpdateInfo};
use serde::Serialize;
use tauri::{AppHandle, State};
use walkplay_core::{
    all_profiles, all_starter_iems, all_targets, calculate_auto_preamp, compute_curve,
    compute_sync_diff, decode_share_code, default_flat_bands, encode_share_code,
    export_autoeq_text, find_profile_by_id, match_device, optimize_peq_to_target,
    parse_autoeq_text, parse_fr_measurement_text, scan_walkplay_usb_devices, AppRule,
    AutoEqMatchResult, BackupSnapshot, BundleImportResult, CommunityEqEntry, DeviceFullState,
    DeviceProfile, DeviceSession, DiscoveredDevice, HidTransport, ImportResult, PeqBand, Preset,
    RealHidTransport, SettingWriteResult, SimHidTransport, StarterIem, SyncDiffItem, TargetCurve,
    VerificationResult, WireLogEntry,
};

#[derive(Debug, Serialize)]
pub struct FlashResponse {
    pub state: DeviceFullState,
    pub verification: VerificationResult,
}

#[derive(Debug, Serialize)]
pub struct CurveResponse {
    pub points: Vec<(f64, f64)>,
    pub auto_preamp_db: f64,
    pub peak_db: f64,
}

#[derive(Debug, Serialize)]
pub struct SettingUpdateResponse {
    pub result: SettingWriteResult,
    pub state: DeviceFullState,
    pub safe_volume_triggered: Option<u8>,
}

fn ensure_backup(state: &AppState, session: &mut DeviceSession, reason: &str) {
    let auto_backup = state.app_settings.lock().unwrap().auto_backup;
    if !auto_backup || !session.needs_backup() || session.is_simulator() {
        return;
    }
    if let Ok(full) = session.read_full_state() {
        let snap = BackupSnapshot {
            id: String::new(),
            device_name: full.profile.name.clone(),
            device_serial: full.serial.clone(),
            firmware: full.firmware_version.clone(),
            reason: reason.to_string(),
            created_at: String::new(),
            preamp_db: full.preamp_db,
            bands: full.bands.clone(),
            settings: full.settings.clone(),
        };
        if state.store.lock().unwrap().save_backup(snap).is_ok() {
            session.mark_backed_up();
        }
    }
}

#[tauri::command]
pub fn list_profiles() -> Vec<DeviceProfile> {
    all_profiles().to_vec()
}

#[tauri::command]
pub fn scan_devices() -> Vec<DiscoveredDevice> {
    scan_walkplay_usb_devices()
}

#[tauri::command]
pub fn connect_real(
    app: AppHandle,
    state: State<'_, AppState>,
    vid: u16,
    pid: u16,
    path: Option<String>,
) -> Result<DeviceFullState, String> {
    let transport = RealHidTransport::open(vid, pid, path.as_deref()).map_err(|e| e.to_string())?;
    let product = transport.product_name();
    let profile = match_device(vid, pid, Some(&product))
        .or_else(|| find_profile_by_id("generic-walkplay"))
        .ok_or_else(|| "Unsupported WalkPlay device".to_string())?;

    let mut session = DeviceSession::new(Box::new(transport), profile);
    let full = session.read_full_state().map_err(|e| e.to_string())?;

    // Save an initial read-only backup snapshot on first connect of real hardware
    if state.app_settings.lock().unwrap().auto_backup {
        let snap = BackupSnapshot {
            id: String::new(),
            device_name: full.profile.name.clone(),
            device_serial: full.serial.clone(),
            firmware: full.firmware_version.clone(),
            reason: "Auto backup on connect".to_string(),
            created_at: String::new(),
            preamp_db: full.preamp_db,
            bands: full.bands.clone(),
            settings: full.settings.clone(),
        };
        if state.store.lock().unwrap().save_backup(snap).is_ok() {
            session.mark_backed_up();
        }
    }

    *state.session.lock().unwrap() = Some(session);
    tray::refresh_tray_menu(&app);
    Ok(full)
}

#[tauri::command]
pub fn connect_simulator(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<DeviceFullState, String> {
    let profile = find_profile_by_id(&profile_id)
        .ok_or_else(|| format!("Unknown simulator profile: {profile_id}"))?;
    let sim = SimHidTransport::new(profile.clone());
    let mut session = DeviceSession::new(Box::new(sim), profile);
    let full = session.read_full_state().map_err(|e| e.to_string())?;
    *state.session.lock().unwrap() = Some(session);
    tray::refresh_tray_menu(&app);
    Ok(full)
}

#[tauri::command]
pub fn disconnect(app: AppHandle, state: State<'_, AppState>) {
    *state.session.lock().unwrap() = None;
    tray::refresh_tray_menu(&app);
}

#[tauri::command]
pub fn refresh_device(state: State<'_, AppState>) -> Result<DeviceFullState, String> {
    let mut guard = state.session.lock().unwrap();
    let session = guard.as_mut().ok_or_else(|| "No device connected".to_string())?;
    session.read_full_state().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn preview_ram(
    state: State<'_, AppState>,
    bands: Vec<PeqBand>,
    preamp_db: Option<i8>,
) -> Result<(), String> {
    let mut guard = state.session.lock().unwrap();
    let session = guard.as_mut().ok_or_else(|| "No device connected".to_string())?;
    session
        .preview_ram(&bands, preamp_db)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn commit_flash(
    state: State<'_, AppState>,
    bands: Vec<PeqBand>,
    preamp_db: i8,
) -> Result<FlashResponse, String> {
    state.set_flashing(true);
    let result = (|| {
        let mut guard = state.session.lock().unwrap();
        let session = guard.as_mut().ok_or_else(|| "No device connected".to_string())?;
        ensure_backup(&state, session, "Before flash commit");
        let (full, verification) = session
            .commit_flash(&bands, preamp_db)
            .map_err(|e| e.to_string())?;
        Ok(FlashResponse {
            state: full,
            verification,
        })
    })();
    state.set_flashing(false);
    result
}

#[tauri::command]
pub fn set_hw_setting(
    state: State<'_, AppState>,
    setting_id: String,
    value: i32,
) -> Result<SettingUpdateResponse, String> {
    let mut safe_volume_triggered = None;
    if setting_id == "gain-mode" && value == 1 {
        let (guard_on, ceiling) = {
            let s = state.app_settings.lock().unwrap();
            (s.safe_volume_guard, s.safe_volume_ceiling)
        };
        if guard_on {
            if let Ok(info) = audio_endpoint::get_audio_endpoint_info() {
                if info.volume_pct > ceiling {
                    if audio_endpoint::set_volume_pct(ceiling).is_ok() {
                        safe_volume_triggered = Some(ceiling);
                    }
                }
            }
        }
    }

    let mut guard = state.session.lock().unwrap();
    let session = guard.as_mut().ok_or_else(|| "No device connected".to_string())?;
    let result = session
        .write_hardware_setting(&setting_id, value)
        .map_err(|e| e.to_string())?;
    let full = session.read_full_state().map_err(|e| e.to_string())?;
    Ok(SettingUpdateResponse {
        result,
        state: full,
        safe_volume_triggered,
    })
}

#[tauri::command]
pub fn safe_flat_reset(state: State<'_, AppState>) -> Result<FlashResponse, String> {
    state.set_flashing(true);
    let result = (|| {
        let mut guard = state.session.lock().unwrap();
        let session = guard.as_mut().ok_or_else(|| "No device connected".to_string())?;
        ensure_backup(&state, session, "Before Safe Flat Reset");
        let count = session.profile().bands;
        let flat = default_flat_bands(count);
        let (full, verification) = session.commit_flash(&flat, 0).map_err(|e| e.to_string())?;
        Ok(FlashResponse {
            state: full,
            verification,
        })
    })();
    state.set_flashing(false);
    result
}

#[tauri::command]
pub fn compute_curve_and_preamp(
    bands: Vec<PeqBand>,
    preamp_db: f64,
    min_preamp: Option<f64>,
    max_preamp: Option<f64>,
    whole_db: Option<bool>,
) -> CurveResponse {
    let points = compute_curve(&bands, preamp_db, 384);
    let peak_db = points
        .iter()
        .map(|(_, db)| *db)
        .fold(f64::NEG_INFINITY, f64::max);
    let auto_preamp_db = calculate_auto_preamp(
        &bands,
        min_preamp.unwrap_or(-30.0),
        max_preamp.unwrap_or(0.0),
        whole_db.unwrap_or(true),
    );
    CurveResponse {
        points,
        auto_preamp_db,
        peak_db,
    }
}

#[tauri::command]
pub fn import_autoeq(state: State<'_, AppState>, content: String) -> ImportResult {
    let profile = state
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.profile().clone());
    parse_autoeq_text(&content, profile.as_ref())
}

#[tauri::command]
pub fn export_autoeq(preamp_db: f64, bands: Vec<PeqBand>, title: Option<String>) -> String {
    export_autoeq_text(preamp_db, &bands, title.as_deref())
}

#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_presets(state: State<'_, AppState>) -> Result<Vec<Preset>, String> {
    state.store.lock().unwrap().list_presets().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_preset(
    app: AppHandle,
    state: State<'_, AppState>,
    preset: Preset,
) -> Result<Preset, String> {
    let saved = state
        .store
        .lock()
        .unwrap()
        .save_preset(preset)
        .map_err(|e| e.to_string())?;
    tray::refresh_tray_menu(&app);
    hotkeys::register_configured_hotkeys(&app);
    Ok(saved)
}

#[tauri::command]
pub fn delete_preset(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<Preset>, String> {
    let remaining = state
        .store
        .lock()
        .unwrap()
        .delete_preset(&id)
        .map_err(|e| e.to_string())?;
    tray::refresh_tray_menu(&app);
    hotkeys::register_configured_hotkeys(&app);
    Ok(remaining)
}

#[tauri::command]
pub fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupSnapshot>, String> {
    state.store.lock().unwrap().list_backups().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restore_backup(
    state: State<'_, AppState>,
    backup_id: String,
) -> Result<FlashResponse, String> {
    let snap = state
        .store
        .lock()
        .unwrap()
        .get_backup(&backup_id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Backup snapshot not found".to_string())?;

    state.set_flashing(true);
    let result = (|| {
        let mut guard = state.session.lock().unwrap();
        let session = guard.as_mut().ok_or_else(|| "No device connected".to_string())?;
        let (full, verification) = session
            .commit_flash(&snap.bands, snap.preamp_db)
            .map_err(|e| e.to_string())?;
        Ok(FlashResponse {
            state: full,
            verification,
        })
    })();
    state.set_flashing(false);
    result
}

#[tauri::command]
pub fn get_wire_logs(state: State<'_, AppState>) -> Vec<WireLogEntry> {
    state
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.wire_logs())
        .unwrap_or_default()
}

#[tauri::command]
pub fn clear_wire_logs(state: State<'_, AppState>) {
    if let Some(session) = state.session.lock().unwrap().as_mut() {
        session.clear_wire_logs();
    }
}

#[tauri::command]
pub fn simulate_replug(state: State<'_, AppState>) -> Result<DeviceFullState, String> {
    let mut guard = state.session.lock().unwrap();
    let session = guard.as_mut().ok_or_else(|| "No device connected".to_string())?;
    session.simulate_replug().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_app_settings(state: State<'_, AppState>) -> AppSettings {
    state.app_settings.lock().unwrap().clone()
}

#[tauri::command]
pub fn set_app_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let next = settings.clone();
    state.persist_app_settings(&next)?;
    state.set_visualizer_flag(next.visualizer_enabled);
    *state.app_settings.lock().unwrap() = next.clone();
    hotkeys::register_configured_hotkeys(&app);
    Ok(next)
}

#[tauri::command]
pub fn update_hotkeys(app: AppHandle) {
    hotkeys::register_configured_hotkeys(&app);
}

#[tauri::command]
pub fn list_autoeq_targets() -> Vec<TargetCurve> {
    all_targets().to_vec()
}

#[tauri::command]
pub fn list_starter_iems() -> Vec<StarterIem> {
    all_starter_iems().to_vec()
}

#[tauri::command]
pub fn optimize_autoeq(
    state: State<'_, AppState>,
    raw_fr_text: Option<String>,
    starter_iem_id: Option<String>,
    target_id: String,
    bass_tilt: f64,
    treble_tilt: f64,
) -> Result<AutoEqMatchResult, String> {
    let profile = state
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.profile().clone())
        .or_else(|| find_profile_by_id("trn-black-pearl"))
        .ok_or_else(|| "Missing default profile".to_string())?;

    let raw_pts = if let Some(txt) = raw_fr_text.filter(|s| !s.trim().is_empty()) {
        parse_fr_measurement_text(&txt).map_err(|e| e.to_string())?
    } else if let Some(id) = starter_iem_id {
        all_starter_iems()
            .iter()
            .find(|m| m.id == id)
            .map(|m| m.points.clone())
            .ok_or_else(|| format!("Unknown starter IEM: {id}"))?
    } else {
        all_starter_iems()[0].points.clone()
    };

    optimize_peq_to_target(&raw_pts, &target_id, bass_tilt, treble_tilt, &profile)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn encode_share_code_cmd(preset: Preset) -> Result<String, String> {
    encode_share_code(&preset).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn decode_share_code_cmd(
    state: State<'_, AppState>,
    code: String,
) -> Result<Preset, String> {
    let profile = state
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.profile().clone());
    decode_share_code(&code, profile.as_ref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn compute_sync_diff_cmd(
    flash_bands: Vec<PeqBand>,
    flash_preamp: i8,
    editor_bands: Vec<PeqBand>,
    editor_preamp: i8,
) -> Vec<SyncDiffItem> {
    compute_sync_diff(&flash_bands, flash_preamp, &editor_bands, editor_preamp)
}

#[tauri::command]
pub fn list_app_rules(state: State<'_, AppState>) -> Result<Vec<AppRule>, String> {
    state
        .store
        .lock()
        .unwrap()
        .list_app_rules()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_app_rule(state: State<'_, AppState>, rule: AppRule) -> Result<AppRule, String> {
    state
        .store
        .lock()
        .unwrap()
        .save_app_rule(rule)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_app_rule(state: State<'_, AppState>, id: String) -> Result<Vec<AppRule>, String> {
    state
        .store
        .lock()
        .unwrap()
        .delete_app_rule(&id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_visualizer_enabled(state: State<'_, AppState>, enabled: bool) {
    state.set_visualizer_flag(enabled);
}

#[tauri::command]
pub fn get_audio_endpoint_info() -> Result<AudioEndpointInfo, String> {
    audio_endpoint::get_audio_endpoint_info()
}

#[tauri::command]
pub fn set_endpoint_volume(volume_pct: u8) -> Result<u8, String> {
    audio_endpoint::set_volume_pct(volume_pct)
}

#[tauri::command]
pub fn set_endpoint_mute(muted: bool) -> Result<bool, String> {
    audio_endpoint::set_muted(muted)
}

#[tauri::command]
pub fn open_windows_sound_settings() -> Result<(), String> {
    audio_endpoint::open_windows_sound_settings()
}

#[tauri::command]
pub fn set_autostart(state: State<'_, AppState>, enabled: bool) -> Result<AppSettings, String> {
    autostart::set_autostart(enabled)?;
    let mut s = state.app_settings.lock().unwrap();
    s.start_with_windows = enabled;
    let clone = s.clone();
    state.persist_app_settings(&clone)?;
    Ok(clone)
}

#[tauri::command]
pub async fn search_autoeq_community(
    query: String,
    limit: Option<usize>,
    force_refresh: Option<bool>,
) -> Result<AutoEqSearchResponse, String> {
    let lim = limit.unwrap_or(60);
    let force = force_refresh.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        community::search_autoeq_community(&query, lim, force)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn fetch_autoeq_community_preset(
    state: State<'_, AppState>,
    eq_url: String,
) -> Result<ImportResult, String> {
    let profile = state
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.profile().clone());
    tauri::async_runtime::spawn_blocking(move || {
        community::fetch_autoeq_community_preset(&eq_url, profile.as_ref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn export_profile_bundle(state: State<'_, AppState>) -> Result<String, String> {
    state
        .store
        .lock()
        .unwrap()
        .export_bundle()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_profile_bundle(
    app: AppHandle,
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<BundleImportResult, String> {
    let res = state
        .store
        .lock()
        .unwrap()
        .import_bundle(&raw_json)
        .map_err(|e| e.to_string())?;
    tray::refresh_tray_menu(&app);
    hotkeys::register_configured_hotkeys(&app);
    Ok(res)
}

#[tauri::command]
pub fn walkplay_auth_status() -> WalkPlayAuthStatus {
    community::auth_status()
}

#[tauri::command]
pub fn walkplay_sign_in(account: String, password: String) -> Result<WalkPlayAuthStatus, String> {
    community::walkplay_sign_in(&account, &password)
}

#[tauri::command]
pub fn walkplay_set_token(token: String, label: String) -> Result<WalkPlayAuthStatus, String> {
    community::save_auth(token, label)
}

#[tauri::command]
pub fn walkplay_sign_out() {
    community::sign_out();
}

#[tauri::command]
pub fn fetch_walkplay_community_eq(
    state: State<'_, AppState>,
    vid: Option<u16>,
    pid: Option<u16>,
    query: String,
    sort_by: String,
    official_only: bool,
) -> Result<Vec<CommunityEqEntry>, String> {
    let profile = state
        .session
        .lock()
        .unwrap()
        .as_ref()
        .map(|s| s.profile().clone());
    let target_vid = vid.unwrap_or_else(|| profile.as_ref().map_or(0x3302, |p| p.vid));
    let target_pid = pid.unwrap_or_else(|| profile.as_ref().map_or(0x43E8, |p| p.pid));
    community::fetch_walkplay_community_eq(
        target_vid,
        target_pid,
        &query,
        &sort_by,
        official_only,
        profile.as_ref(),
    )
}

#[tauri::command]
pub fn get_app_version() -> String {
    updater::CURRENT_VERSION.to_string()
}

#[tauri::command]
pub async fn check_for_update() -> Result<UpdateInfo, String> {
    tauri::async_runtime::spawn_blocking(updater::check_for_update)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn install_ota_update(app: AppHandle, info: UpdateInfo) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || updater::download_and_apply_update(&app, &info))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_auto_update() {
    updater::cancel_auto_update();
}

#[tauri::command]
pub fn open_release_page(url: String) -> Result<(), String> {
    if !url.starts_with("https://github.com/NoodleFarmer11/walkmanvibecode") {
        return Err("Refused to open non-repository URL".to_string());
    }
    std::process::Command::new("cmd")
        .args(["/C", "start", "", &url])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
