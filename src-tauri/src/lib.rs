mod app_watcher;
mod audio_endpoint;
mod audio_stream;
mod autostart;
mod commands;
mod community;
mod hotkeys;
mod hotplug;
mod state;
mod tray;
mod updater;

use state::AppState;
use tauri::{Manager, WindowEvent};

pub fn run() {
    let app_state = AppState::new().expect("failed to initialize WalkMan Studio Unofficial state");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(app_state)
        .setup(|app| {
            tray::setup_tray(app.handle())?;
            hotkeys::register_configured_hotkeys(app.handle());
            hotplug::start_hotplug_watcher(app.handle().clone());
            app_watcher::start_app_watcher(app.handle().clone());
            audio_stream::start_audio_stream(app.handle().clone());
            updater::cleanup_old_binary();
            updater::start_auto_updater(app.handle().clone());

            // Start hidden in System Tray when launched by Windows autostart (--minimized)
            let minimized = std::env::args().any(|a| a == "--minimized");
            if minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let minimize = state.app_settings.lock().unwrap().minimize_to_tray;
                if minimize {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_profiles,
            commands::scan_devices,
            commands::connect_real,
            commands::connect_simulator,
            commands::disconnect,
            commands::refresh_device,
            commands::preview_ram,
            commands::commit_flash,
            commands::set_hw_setting,
            commands::safe_flat_reset,
            commands::compute_curve_and_preamp,
            commands::import_autoeq,
            commands::export_autoeq,
            commands::read_text_file,
            commands::write_text_file,
            commands::list_autoeq_targets,
            commands::list_starter_iems,
            commands::optimize_autoeq,
            commands::encode_share_code_cmd,
            commands::decode_share_code_cmd,
            commands::compute_sync_diff_cmd,
            commands::list_presets,
            commands::save_preset,
            commands::delete_preset,
            commands::list_app_rules,
            commands::save_app_rule,
            commands::delete_app_rule,
            commands::list_backups,
            commands::restore_backup,
            commands::get_wire_logs,
            commands::clear_wire_logs,
            commands::simulate_replug,
            commands::get_app_settings,
            commands::set_app_settings,
            commands::set_visualizer_enabled,
            commands::update_hotkeys,
            commands::get_audio_endpoint_info,
            commands::set_endpoint_volume,
            commands::set_endpoint_mute,
            commands::open_windows_sound_settings,
            commands::set_autostart,
            commands::search_autoeq_community,
            commands::fetch_autoeq_community_preset,
            commands::export_profile_bundle,
            commands::import_profile_bundle,
            commands::walkplay_auth_status,
            commands::walkplay_sign_in,
            commands::walkplay_set_token,
            commands::walkplay_sign_out,
            commands::fetch_walkplay_community_eq,
            commands::get_app_version,
            commands::check_for_update,
            commands::install_ota_update,
            commands::cancel_auto_update,
            commands::open_release_page,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WalkMan Studio Unofficial");
}
