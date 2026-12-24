use crate::dsp::{default_flat_bands, FilterType, PeqBand};
use crate::error::CoreError;
use crate::protocol::HardwareSettings;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Preset {
    pub id: String,
    pub name: String,
    pub gear_name: String,
    pub tags: Vec<String>,
    pub notes: String,
    pub favorite: bool,
    pub hotkey: Option<String>,
    pub preamp_db: i8,
    pub bands: Vec<PeqBand>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupSnapshot {
    pub id: String,
    pub device_name: String,
    pub device_serial: String,
    pub firmware: String,
    pub reason: String,
    pub created_at: String,
    pub preamp_db: i8,
    pub bands: Vec<PeqBand>,
    pub settings: HardwareSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppRule {
    pub id: String,
    pub exe_name: String,
    pub preset_id: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProfileBundle {
    pub version: u32,
    pub exported_at: String,
    #[serde(default)]
    pub presets: Vec<Preset>,
    #[serde(default)]
    pub app_rules: Vec<AppRule>,
    #[serde(default)]
    pub backups: Vec<BackupSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BundleImportResult {
    pub presets_added: usize,
    pub rules_added: usize,
    pub backups_added: usize,
}

pub fn match_app_rule<'a>(exe_name: &str, rules: &'a [AppRule]) -> Option<&'a AppRule> {
    let target = exe_name.trim().to_ascii_lowercase();
    if target.is_empty() {
        return None;
    }
    rules
        .iter()
        .find(|r| r.enabled && r.exe_name.trim().to_ascii_lowercase() == target)
}

pub struct PresetStore {
    root_dir: PathBuf,
}

impl PresetStore {
    pub fn default_app_dir() -> PathBuf {
        let base = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        base.join("WalkManStudioUnofficial")
    }

    pub fn open(root_dir: PathBuf) -> Result<Self, CoreError> {
        fs::create_dir_all(&root_dir)?;
        fs::create_dir_all(root_dir.join("backups"))?;
        let store = Self { root_dir };

        // Migrate presets & backups seamlessly from legacy PearlEQ directory if present
        if !store.presets_path().exists() {
            if let Some(appdata) = std::env::var_os("APPDATA").map(PathBuf::from) {
                let legacy = appdata.join("PearlEQ");
                let legacy_presets = legacy.join("presets.json");
                if legacy_presets.exists() {
                    let _ = fs::copy(&legacy_presets, store.presets_path());
                    if let Ok(entries) = fs::read_dir(legacy.join("backups")) {
                        for entry in entries.flatten() {
                            let src = entry.path();
                            if src.extension().and_then(|e| e.to_str()) == Some("json") {
                                if let Some(name) = src.file_name() {
                                    let _ = fs::copy(&src, store.backups_dir().join(name));
                                }
                            }
                        }
                    }
                }
            }
        }

        if !store.presets_path().exists() {
            let seeded = Self::default_presets();
            store.write_presets(&seeded)?;
        } else if let Ok(mut existing) = store.list_presets() {
            // Merge any newly added curated built-in presets without overwriting user presets
            let mut changed = false;
            for seed in Self::default_presets() {
                if !existing.iter().any(|p| p.id == seed.id) {
                    existing.push(seed);
                    changed = true;
                }
            }
            if changed {
                let _ = store.write_presets(&existing);
            }
        }
        if !store.app_rules_path().exists() {
            let seeded_rules = Self::default_app_rules();
            store.write_app_rules(&seeded_rules)?;
        }
        Ok(store)
    }

    pub fn root_dir(&self) -> &PathBuf {
        &self.root_dir
    }

    fn presets_path(&self) -> PathBuf {
        self.root_dir.join("presets.json")
    }

    fn app_rules_path(&self) -> PathBuf {
        self.root_dir.join("app_rules.json")
    }

    fn backups_dir(&self) -> PathBuf {
        self.root_dir.join("backups")
    }

    fn write_app_rules(&self, rules: &[AppRule]) -> Result<(), CoreError> {
        let json = serde_json::to_string_pretty(rules)?;
        fs::write(self.app_rules_path(), json)?;
        Ok(())
    }

    pub fn list_app_rules(&self) -> Result<Vec<AppRule>, CoreError> {
        if !self.app_rules_path().exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(self.app_rules_path())?;
        Ok(serde_json::from_str(&raw)?)
    }

    pub fn save_app_rule(&self, mut rule: AppRule) -> Result<AppRule, CoreError> {
        let mut rules = self.list_app_rules()?;
        if rule.id.trim().is_empty() {
            rule.id = Uuid::new_v4().to_string();
        }
        rule.exe_name = rule.exe_name.trim().to_string();
        if let Some(pos) = rules.iter().position(|r| r.id == rule.id) {
            rules[pos] = rule.clone();
        } else {
            rules.push(rule.clone());
        }
        self.write_app_rules(&rules)?;
        Ok(rule)
    }

    pub fn delete_app_rule(&self, id: &str) -> Result<Vec<AppRule>, CoreError> {
        let mut rules = self.list_app_rules()?;
        rules.retain(|r| r.id != id);
        self.write_app_rules(&rules)?;
        Ok(rules)
    }

    fn default_app_rules() -> Vec<AppRule> {
        vec![
            AppRule {
                id: "rule-spotify".to_string(),
                exe_name: "Spotify.exe".to_string(),
                preset_id: "seed-vocal-clarity".to_string(),
                enabled: true,
            },
            AppRule {
                id: "rule-foobar".to_string(),
                exe_name: "foobar2000.exe".to_string(),
                preset_id: "seed-harman-iem".to_string(),
                enabled: true,
            },
            AppRule {
                id: "rule-valorant".to_string(),
                exe_name: "VALORANT-Win64-Shipping.exe".to_string(),
                preset_id: "seed-vocal-clarity".to_string(),
                enabled: false,
            },
        ]
    }

    fn write_presets(&self, presets: &[Preset]) -> Result<(), CoreError> {
        let json = serde_json::to_string_pretty(presets)?;
        fs::write(self.presets_path(), json)?;
        Ok(())
    }

    pub fn list_presets(&self) -> Result<Vec<Preset>, CoreError> {
        if !self.presets_path().exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(self.presets_path())?;
        let presets: Vec<Preset> = serde_json::from_str(&raw)?;
        Ok(presets)
    }

    pub fn save_preset(&self, mut preset: Preset) -> Result<Preset, CoreError> {
        let mut presets = self.list_presets()?;
        let now = Utc::now().to_rfc3339();
        if preset.id.trim().is_empty() {
            preset.id = Uuid::new_v4().to_string();
            preset.created_at = now.clone();
        }
        preset.updated_at = now;
        if let Some(pos) = presets.iter().position(|p| p.id == preset.id) {
            preset.created_at = presets[pos].created_at.clone();
            presets[pos] = preset.clone();
        } else {
            presets.push(preset.clone());
        }
        self.write_presets(&presets)?;
        Ok(preset)
    }

    pub fn delete_preset(&self, id: &str) -> Result<Vec<Preset>, CoreError> {
        let mut presets = self.list_presets()?;
        presets.retain(|p| p.id != id);
        self.write_presets(&presets)?;
        Ok(presets)
    }

    pub fn save_backup(&self, mut snapshot: BackupSnapshot) -> Result<BackupSnapshot, CoreError> {
        if snapshot.id.trim().is_empty() {
            snapshot.id = Uuid::new_v4().to_string();
        }
        if snapshot.created_at.trim().is_empty() {
            snapshot.created_at = Utc::now().to_rfc3339();
        }
        let ts = Utc::now().format("%Y%m%d-%H%M%S");
        let file = self
            .backups_dir()
            .join(format!("backup-{ts}-{}.json", &snapshot.id[..8.min(snapshot.id.len())]));
        fs::write(file, serde_json::to_string_pretty(&snapshot)?)?;
        Ok(snapshot)
    }

    pub fn list_backups(&self) -> Result<Vec<BackupSnapshot>, CoreError> {
        let mut out = Vec::new();
        for entry in fs::read_dir(self.backups_dir())? {
            let path = entry?.path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(snap) = serde_json::from_str::<BackupSnapshot>(&raw) {
                        out.push(snap);
                    }
                }
            }
        }
        out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        Ok(out)
    }

    pub fn get_backup(&self, id: &str) -> Result<Option<BackupSnapshot>, CoreError> {
        Ok(self.list_backups()?.into_iter().find(|b| b.id == id))
    }

    pub fn export_bundle(&self) -> Result<String, CoreError> {
        let bundle = ProfileBundle {
            version: 1,
            exported_at: Utc::now().to_rfc3339(),
            presets: self.list_presets()?,
            app_rules: self.list_app_rules()?,
            backups: self.list_backups()?,
        };
        Ok(serde_json::to_string_pretty(&bundle)?)
    }

    pub fn import_bundle(&self, raw_json: &str) -> Result<BundleImportResult, CoreError> {
        let bundle: ProfileBundle = serde_json::from_str(raw_json)?;
        let mut presets = self.list_presets()?;
        let mut presets_added = 0usize;
        for mut p in bundle.presets {
            if p.id.trim().is_empty() {
                p.id = Uuid::new_v4().to_string();
            }
            if !presets.iter().any(|ex| ex.id == p.id) {
                presets.push(p);
                presets_added += 1;
            }
        }
        if presets_added > 0 {
            self.write_presets(&presets)?;
        }

        let mut rules = self.list_app_rules()?;
        let mut rules_added = 0usize;
        for mut r in bundle.app_rules {
            if r.id.trim().is_empty() {
                r.id = Uuid::new_v4().to_string();
            }
            if !rules.iter().any(|ex| ex.id == r.id) {
                rules.push(r);
                rules_added += 1;
            }
        }
        if rules_added > 0 {
            self.write_app_rules(&rules)?;
        }

        let existing_backups = self.list_backups()?;
        let mut backups_added = 0usize;
        for mut b in bundle.backups {
            if b.id.trim().is_empty() {
                b.id = Uuid::new_v4().to_string();
            }
            if !existing_backups.iter().any(|ex| ex.id == b.id) {
                self.save_backup(b)?;
                backups_added += 1;
            }
        }

        Ok(BundleImportResult {
            presets_added,
            rules_added,
            backups_added,
        })
    }

    fn default_presets() -> Vec<Preset> {
        let now = Utc::now().to_rfc3339();
        let make = |id: &str, name: &str, gear: &str, tags: &[&str], notes: &str, fav: bool, preamp: i8, tweaks: &[(usize, FilterType, f64, f64, f64)]| {
            let mut bands = default_flat_bands(10);
            for &(idx, ft, freq, gain, q) in tweaks {
                if let Some(b) = bands.get_mut(idx) {
                    b.filter_type = ft;
                    b.freq_hz = freq;
                    b.gain_db = gain;
                    b.q = q;
                }
            }
            Preset {
                id: id.to_string(),
                name: name.to_string(),
                gear_name: gear.to_string(),
                tags: tags.iter().map(|s| s.to_string()).collect(),
                notes: notes.to_string(),
                favorite: fav,
                hotkey: None,
                preamp_db: preamp,
                bands,
                created_at: now.clone(),
                updated_at: now.clone(),
            }
        };

        vec![
            make(
                "seed-flat-reference",
                "Flat Reference",
                "General",
                &["reference", "flat"],
                "Neutral flat 0 dB across all 10 bands.",
                true,
                0,
                &[],
            ),
            make(
                "seed-harman-iem",
                "Harman IE 2019",
                "IEMs",
                &["harman", "balanced"],
                "Clean sub-bass shelf, decluttered lower mids, crisp pinna presence.",
                true,
                -5,
                &[
                    (0, FilterType::LowShelf, 105.0, 4.5, 0.71),
                    (2, FilterType::Peak, 250.0, -1.5, 1.0),
                    (6, FilterType::Peak, 3200.0, 2.0, 1.8),
                    (8, FilterType::HighShelf, 9000.0, 1.5, 0.71),
                ],
            ),
            make(
                "seed-ief-neutral",
                "IEF Neutral 2023",
                "IEMs",
                &["neutral", "studio"],
                "Uncolored reference tuning with modest sub-bass extension.",
                true,
                -2,
                &[
                    (0, FilterType::LowShelf, 90.0, 1.5, 0.71),
                    (5, FilterType::Peak, 1800.0, 0.8, 1.4),
                    (7, FilterType::Peak, 5500.0, -1.0, 2.5),
                ],
            ),
            make(
                "seed-meta-jm1",
                "Meta / JM-1",
                "IEMs",
                &["jm1", "natural"],
                "Relaxed upper-mids and smooth natural treble slope.",
                true,
                -3,
                &[
                    (0, FilterType::LowShelf, 110.0, 3.0, 0.71),
                    (3, FilterType::Peak, 400.0, -0.5, 1.1),
                    (6, FilterType::Peak, 3500.0, -1.0, 1.6),
                    (9, FilterType::HighShelf, 10000.0, 1.0, 0.71),
                ],
            ),
            make(
                "seed-warm-analog",
                "Warm Analog",
                "IEMs",
                &["warm", "relaxing"],
                "Lush mid-bass warmth and gentle treble roll-off for long sessions.",
                false,
                -4,
                &[
                    (0, FilterType::LowShelf, 125.0, 3.5, 0.71),
                    (2, FilterType::Peak, 250.0, 1.5, 0.9),
                    (6, FilterType::Peak, 3500.0, -1.5, 1.6),
                    (8, FilterType::HighShelf, 8000.0, -2.0, 0.71),
                ],
            ),
            make(
                "seed-vocal-clarity",
                "Vocal Clarity",
                "IEMs",
                &["vocal", "acoustic"],
                "Forward intelligible vocals with reduced 6.5 kHz sibilance.",
                true,
                -3,
                &[
                    (0, FilterType::LowShelf, 120.0, -2.0, 0.71),
                    (5, FilterType::Peak, 1800.0, 2.5, 1.2),
                    (6, FilterType::Peak, 3500.0, 1.5, 1.6),
                    (7, FilterType::Peak, 6500.0, -2.2, 3.0),
                ],
            ),
            make(
                "seed-sub-bass-punch",
                "Sub-Bass Punch",
                "IEMs",
                &["bass", "edm"],
                "Deep impactful sub-bass rumble with controlled mid-bass bleed.",
                false,
                -7,
                &[
                    (0, FilterType::LowShelf, 80.0, 6.5, 0.71),
                    (1, FilterType::Peak, 160.0, -1.5, 1.4),
                    (8, FilterType::HighShelf, 10000.0, 2.0, 0.71),
                ],
            ),
            make(
                "seed-acoustic-jazz",
                "Acoustic & Jazz",
                "Audiophile",
                &["jazz", "acoustic"],
                "Natural instrument timbre, open staging, airy upper treble.",
                false,
                -3,
                &[
                    (1, FilterType::Peak, 65.0, 1.5, 1.0),
                    (3, FilterType::Peak, 500.0, 0.5, 1.2),
                    (6, FilterType::Peak, 4000.0, 1.5, 1.8),
                    (9, FilterType::HighShelf, 12000.0, 2.0, 0.71),
                ],
            ),
            make(
                "seed-cinema-movie",
                "Cinema & Movie",
                "Media",
                &["movie", "dialogue"],
                "Full cinematic low-end impact paired with clear center dialogue.",
                false,
                -5,
                &[
                    (0, FilterType::LowShelf, 70.0, 4.5, 0.71),
                    (5, FilterType::Peak, 1500.0, 2.0, 1.1),
                    (6, FilterType::Peak, 3000.0, 1.5, 1.5),
                    (8, FilterType::HighShelf, 9000.0, -1.0, 0.71),
                ],
            ),
            make(
                "seed-fps-footsteps",
                "FPS Footsteps",
                "Gaming",
                &["gaming", "fps"],
                "Trims low-end explosions and boosts directional cue frequencies.",
                true,
                -4,
                &[
                    (0, FilterType::LowShelf, 110.0, -4.5, 0.71),
                    (2, FilterType::Peak, 250.0, -2.0, 1.2),
                    (5, FilterType::Peak, 2000.0, 3.0, 1.3),
                    (6, FilterType::Peak, 4000.0, 3.5, 1.6),
                    (8, FilterType::Peak, 8000.0, -1.5, 2.2),
                ],
            ),
        ]
    }
}
