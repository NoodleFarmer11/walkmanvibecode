pub mod autoeq;
pub mod devices;
pub mod dsp;
pub mod error;
pub mod presets;
pub mod protocol;
pub mod session;
pub mod transport;

pub use autoeq::{
    all_starter_iems, all_targets, decode_share_code, decode_walkplay_envelope, encode_share_code,
    export_autoeq_text, optimize_peq_to_target, parse_autoeq_index_md, parse_autoeq_text,
    parse_fr_measurement_text, parse_walkplay_eq_list, search_autoeq_index, AutoEqIndexItem,
    AutoEqMatchResult, CommunityEqEntry, ImportResult, StarterIem, TargetCurve, WALKPLAY_XOR_KEY,
};
pub use devices::{
    all_profiles, find_profile_by_id, match_device, DeviceProfile, SettingSupport,
    WriteSequenceKind,
};
pub use dsp::{
    biquad_magnitude_db, calculate_auto_preamp, compute_curve, compute_q30_biquad,
    default_flat_bands, FilterType, PeqBand, DESIGN_FS,
};
pub use error::CoreError;
pub use presets::{
    compute_sync_diff, match_app_rule, AppRule, BackupSnapshot, BundleImportResult, Preset,
    PresetStore, ProfileBundle, SyncDiffItem,
};
pub use protocol::{
    HardwareSettingValue, HardwareSettings, SettingWriteResult, VerificationResult, WireStep,
    WriteGuard, REPORT_ID, REPORT_SIZE,
};
pub use session::{DeviceFullState, DeviceSession, DiscoveredDevice};
pub use transport::{
    scan_walkplay_usb_devices, HidTransport, RealHidTransport, SimHidTransport, WireDirection,
    WireLogEntry,
};
