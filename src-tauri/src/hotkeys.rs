use crate::state::AppState;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub fn register_configured_hotkeys(app: &AppHandle) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let state = app.state::<AppState>();
    let bypass_hotkey = state.app_settings.lock().unwrap().bypass_hotkey.clone();
    if !bypass_hotkey.trim().is_empty() {
        let handle = app.clone();
        let _ = gs.on_shortcut(bypass_hotkey.as_str(), move |_app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let _ = handle.emit("hotkey-toggle-bypass", ());
            }
        });
    }

    let presets = state
        .store
        .lock()
        .unwrap()
        .list_presets()
        .unwrap_or_default();

    for preset in presets {
        if let Some(hk) = preset.hotkey {
            let trimmed = hk.trim().to_string();
            if trimmed.is_empty() {
                continue;
            }
            let handle = app.clone();
            let pid = preset.id.clone();
            let _ = gs.on_shortcut(trimmed.as_str(), move |_app, _shortcut, event| {
                if event.state() == ShortcutState::Pressed {
                    let _ = handle.emit("hotkey-apply-preset", pid.clone());
                }
            });
        }
    }
}
