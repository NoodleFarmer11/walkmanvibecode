use crate::state::AppState;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

const TRAY_ID: &str = "walkman-studio-tray";

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let state = app.state::<AppState>();
    let status_label = {
        let guard = state.session.lock().unwrap();
        match guard.as_ref() {
            Some(s) if s.is_simulator() => format!("SIM: {}", s.profile().name),
            Some(s) => format!("● {}", s.profile().name),
            None => "○ No DAC connected".to_string(),
        }
    };

    let menu = Menu::new(app)?;
    let header = MenuItem::with_id(app, "status", status_label, false, None::<&str>)?;
    menu.append(&header)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;

    let favorites: Vec<_> = state
        .store
        .lock()
        .unwrap()
        .list_presets()
        .unwrap_or_default()
        .into_iter()
        .filter(|p| p.favorite)
        .take(8)
        .collect();

    for preset in favorites {
        let item = MenuItem::with_id(
            app,
            format!("preset:{}", preset.id),
            format!("Preset: {}", preset.name),
            true,
            None::<&str>,
        )?;
        menu.append(&item)?;
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "bypass", "Toggle EQ Bypass", true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "show",
        "Open WalkMan Studio Unofficial",
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?)?;
    Ok(menu)
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("WalkMan Studio Unofficial")
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == "show" {
                show_main_window(app);
            } else if id == "quit" {
                app.exit(0);
            } else if id == "bypass" {
                let _ = app.emit("tray-toggle-bypass", ());
            } else if let Some(preset_id) = id.strip_prefix("preset:") {
                let _ = app.emit("tray-apply-preset", preset_id.to_string());
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _ = builder.build(app)?;
    Ok(())
}

pub fn refresh_tray_menu(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_menu(app) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}
