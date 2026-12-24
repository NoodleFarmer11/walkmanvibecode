use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

const DEVICES_JSON: &str = include_str!("devices.json");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WriteSequenceKind {
    Trn,
    WalkPlayAdded,
    WalkPlayFourFrame,
    Tp65RamOnly,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingSupport {
    pub id: String,
    pub label: String,
    pub writable: bool,
    pub options: Vec<String>,
    pub min: i32,
    pub max: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceProfile {
    pub id: String,
    pub name: String,
    pub vendor: String,
    pub vid: u16,
    pub pid: u16,
    pub bands: usize,
    pub band_len: u8,
    pub write_sequence: WriteSequenceKind,
    pub design_rate_hz: f64,
    pub shelf_q_scale: f64,
    pub wrap_q30: bool,
    pub q_shelf_fallback: bool,
    pub gain_min: f64,
    pub gain_max: f64,
    pub q_min: f64,
    pub q_max: f64,
    pub preamp_min: i8,
    pub preamp_max: i8,
    pub preamp_whole_db: bool,
    pub requires_headphones_for_usb: bool,
    pub notes: String,
    pub settings: Vec<SettingSupport>,
}

impl DeviceProfile {
    pub fn setting(&self, id: &str) -> Option<&SettingSupport> {
        self.settings.iter().find(|s| s.id == id)
    }
}

pub fn all_profiles() -> &'static [DeviceProfile] {
    static PROFILES: OnceLock<Vec<DeviceProfile>> = OnceLock::new();
    PROFILES
        .get_or_init(|| serde_json::from_str(DEVICES_JSON).expect("valid embedded devices.json"))
        .as_slice()
}

pub fn find_profile_by_id(id: &str) -> Option<DeviceProfile> {
    all_profiles().iter().find(|p| p.id == id).cloned()
}

pub fn match_device(vid: u16, pid: u16, product_name: Option<&str>) -> Option<DeviceProfile> {
    if let Some(exact) = all_profiles()
        .iter()
        .find(|p| p.vid == vid && p.pid == pid && p.pid != 0)
    {
        return Some(exact.clone());
    }
    if let Some(name) = product_name {
        let low = name.to_ascii_lowercase();
        if low.contains("black pearl") || low.contains("te-c") {
            return find_profile_by_id("trn-black-pearl");
        }
        if low.contains("space ii") || low.contains("space 2") {
            return find_profile_by_id("tanchjim-space-ii");
        }
        if low.contains("protocol max") {
            return find_profile_by_id("crinear-protocol-max");
        }
        if low.contains("protocol micro") {
            return find_profile_by_id("crinear-protocol-micro");
        }
        if low.contains("tp65") {
            return find_profile_by_id("epz-tp65");
        }
    }
    if vid == 0x3302 {
        return find_profile_by_id("generic-walkplay");
    }
    None
}
