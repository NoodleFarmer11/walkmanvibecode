use crate::state::AppState;
use serde::Serialize;
use std::collections::VecDeque;
use std::ffi::OsString;
use std::os::windows::ffi::OsStringExt;
use std::path::Path;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use walkplay_core::match_app_rule;

#[derive(Debug, Clone, Serialize)]
pub struct AutoSwitchEvent {
    pub exe_name: String,
    pub preset_id: String,
    pub preset_name: String,
}

#[cfg(windows)]
fn foreground_exe_name() -> Option<String> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return None;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buf = vec![0u16; 512];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        if ok == 0 || size == 0 {
            return None;
        }
        let full = OsString::from_wide(&buf[..size as usize]);
        Path::new(&full)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
    }
}

#[cfg(not(windows))]
fn foreground_exe_name() -> Option<String> {
    None
}

pub fn start_app_watcher(app: AppHandle) {
    let _ = VecDeque::<u8>::new();
    thread::spawn(move || {
        let mut last_applied_rule: Option<String> = None;
        loop {
            thread::sleep(Duration::from_millis(1200));
            let state = app.state::<AppState>();
            let enabled = state.app_settings.lock().unwrap().autoswitch_enabled;
            if !enabled {
                last_applied_rule = None;
                continue;
            }
            let Some(exe) = foreground_exe_name() else {
                continue;
            };
            let matched = {
                let store = state.store.lock().unwrap();
                let rules = store.list_app_rules().unwrap_or_default();
                let rule = match_app_rule(&exe, &rules).cloned();
                if let Some(r) = rule {
                    let presets = store.list_presets().unwrap_or_default();
                    presets.into_iter().find(|p| p.id == r.preset_id).map(|p| (r.id, p))
                } else {
                    None
                }
            };
            if let Some((rule_id, preset)) = matched {
                if last_applied_rule.as_deref() == Some(rule_id.as_str()) {
                    continue;
                }
                last_applied_rule = Some(rule_id);
                // Apply via live RAM preview ONLY — zero flash wear!
                if let Some(session) = state.session.lock().unwrap().as_mut() {
                    let _ = session.preview_ram(&preset.bands, Some(preset.preamp_db));
                }
                let _ = app.emit(
                    "autoswitch-applied",
                    AutoSwitchEvent {
                        exe_name: exe,
                        preset_id: preset.id,
                        preset_name: preset.name,
                    },
                );
            }
        }
    });
}
