use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use walkplay_core::{DeviceSession, PresetStore};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub minimize_to_tray: bool,
    #[serde(default = "default_lang")]
    pub language: String, // "en" | "vi"
    pub bypass_hotkey: String,
    pub auto_backup: bool,
    pub live_preview: bool,
    #[serde(default = "default_true")]
    pub autoswitch_enabled: bool,
    #[serde(default = "default_true")]
    pub visualizer_enabled: bool,
    #[serde(default = "default_true")]
    pub auto_connect: bool,
    #[serde(default = "default_true")]
    pub safe_volume_guard: bool,
    #[serde(default = "default_safe_ceiling")]
    pub safe_volume_ceiling: u8,
    #[serde(default)]
    pub start_with_windows: bool,
    #[serde(default = "default_true")]
    pub auto_update_on_start: bool,
}

fn default_true() -> bool {
    true
}

fn default_lang() -> String {
    "en".to_string()
}

fn default_safe_ceiling() -> u8 {
    45
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            minimize_to_tray: true,
            language: "en".to_string(),
            bypass_hotkey: "Ctrl+Alt+B".to_string(),
            auto_backup: true,
            live_preview: true,
            autoswitch_enabled: true,
            visualizer_enabled: true,
            auto_connect: true,
            safe_volume_guard: true,
            safe_volume_ceiling: 45,
            start_with_windows: false,
            auto_update_on_start: true,
        }
    }
}

pub struct AppState {
    pub session: Mutex<Option<DeviceSession>>,
    pub store: Mutex<PresetStore>,
    pub app_settings: Mutex<AppSettings>,
    pub visualizer_active: AtomicBool,
    pub flashing: AtomicBool,
    settings_path: PathBuf,
}

impl AppState {
    pub fn new() -> Result<Self, String> {
        let dir = PresetStore::default_app_dir();
        let store = PresetStore::open(dir.clone()).map_err(|e| e.to_string())?;
        let settings_path = dir.join("settings.json");
        let app_settings = if settings_path.exists() {
            fs::read_to_string(&settings_path)
                .ok()
                .and_then(|raw| serde_json::from_str::<AppSettings>(&raw).ok())
                .unwrap_or_default()
        } else {
            AppSettings::default()
        };
        let viz = app_settings.visualizer_enabled;
        Ok(Self {
            session: Mutex::new(None),
            store: Mutex::new(store),
            app_settings: Mutex::new(app_settings),
            visualizer_active: AtomicBool::new(viz),
            flashing: AtomicBool::new(false),
            settings_path,
        })
    }

    pub fn set_visualizer_flag(&self, enabled: bool) {
        self.visualizer_active.store(enabled, Ordering::Relaxed);
    }

    pub fn is_visualizer_flag(&self) -> bool {
        self.visualizer_active.load(Ordering::Relaxed)
    }

    pub fn set_flashing(&self, active: bool) {
        self.flashing.store(active, Ordering::SeqCst);
    }

    pub fn is_flashing(&self) -> bool {
        self.flashing.load(Ordering::SeqCst)
    }

    pub fn persist_app_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        fs::write(&self.settings_path, json).map_err(|e| e.to_string())
    }
}
