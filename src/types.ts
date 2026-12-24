export type FilterType = "LSQ" | "PK" | "HSQ" | "LP" | "HP";

export interface PeqBand {
  index: number;
  enabled: boolean;
  filter_type: FilterType;
  freq_hz: number;
  gain_db: number;
  q: number;
}

export interface SettingSupport {
  id: string;
  label: string;
  writable: boolean;
  options: string[];
  min: number;
  max: number;
}

export interface DeviceProfile {
  id: string;
  name: string;
  vendor: string;
  vid: number;
  pid: number;
  bands: number;
  band_len: number;
  write_sequence: string;
  design_rate_hz: number;
  shelf_q_scale: number;
  wrap_q30: boolean;
  q_shelf_fallback: boolean;
  gain_min: number;
  gain_max: number;
  q_min: number;
  q_max: number;
  preamp_min: number;
  preamp_max: number;
  preamp_whole_db: boolean;
  requires_headphones_for_usb: boolean;
  notes: string;
  settings: SettingSupport[];
}

export interface HardwareSettings {
  dac_filter: number | null;
  work_mode: number | null;
  gain_mode: number | null;
  balance: number | null;
  mic_gain: number | null;
  dre: boolean | null;
  hw_volume: number | null;
}

export interface DeviceFullState {
  profile: DeviceProfile;
  is_simulator: boolean;
  manufacturer: string;
  product: string;
  serial: string;
  firmware_version: string;
  slot_byte: number;
  preamp_db: number;
  bands: PeqBand[];
  settings: HardwareSettings;
}

export interface DiscoveredDevice {
  profile_id: string;
  name: string;
  vendor: string;
  vid: number;
  pid: number;
  serial: string;
  path: string | null;
  is_simulator: boolean;
}

export interface VerificationResult {
  verified: boolean;
  mismatches: string[];
}

export interface FlashResponse {
  state: DeviceFullState;
  verification: VerificationResult;
}

export interface SettingWriteResult {
  setting_id: string;
  requested: number;
  readback: number | null;
  verified: boolean;
}

export interface SettingUpdateResponse {
  result: SettingWriteResult;
  state: DeviceFullState;
  safe_volume_triggered: number | null;
}

export interface ImportResult {
  preamp_db: number;
  bands: PeqBand[];
  warnings: string[];
}

export interface Preset {
  id: string;
  name: string;
  gear_name: string;
  tags: string[];
  notes: string;
  favorite: boolean;
  hotkey: string | null;
  preamp_db: number;
  bands: PeqBand[];
  created_at: string;
  updated_at: string;
}

export interface BackupSnapshot {
  id: string;
  device_name: string;
  device_serial: string;
  firmware: string;
  reason: string;
  created_at: string;
  preamp_db: number;
  bands: PeqBand[];
  settings: HardwareSettings;
}

export interface WireLogEntry {
  timestamp_ms: number;
  direction: "TX" | "RX";
  hex: string;
  decoded: string;
}

export interface AppSettings {
  minimize_to_tray: boolean;
  language: "en" | "vi";
  bypass_hotkey: string;
  auto_backup: boolean;
  live_preview: boolean;
  autoswitch_enabled: boolean;
  visualizer_enabled: boolean;
  auto_connect: boolean;
  safe_volume_guard: boolean;
  safe_volume_ceiling: number;
  start_with_windows: boolean;
  auto_update_on_start: boolean;
}

export interface TargetCurve {
  id: string;
  name: string;
  points: [number, number][];
}

export interface StarterIem {
  id: string;
  name: string;
  points: [number, number][];
}

export interface AutoEqMatchResult {
  target_id: string;
  target_name: string;
  bands: PeqBand[];
  preamp_db: number;
  rms_before: number;
  rms_after: number;
  match_score_pct: number;
  raw_curve: [number, number][];
  target_curve: [number, number][];
  eqd_curve: [number, number][];
}

export interface SyncDiffItem {
  label: string;
  band_index: number | null;
  flash_value: string;
  editor_value: string;
}

export interface AppRule {
  id: string;
  exe_name: string;
  preset_id: string;
  enabled: boolean;
}

export interface AudioFrame {
  fft: number[];
  vu_l: number;
  vu_r: number;
  live: boolean;
}

export interface AudioEndpointInfo {
  device_name: string;
  sample_rate_hz: number;
  bits_per_sample: number;
  channels: number;
  volume_pct: number;
  muted: boolean;
}

export interface AutoEqIndexItem {
  name: string;
  source: string;
  rel_path: string;
  eq_url: string;
}

export interface AutoEqSearchResponse {
  items: AutoEqIndexItem[];
  total_indexed: number;
  from_cache: boolean;
}

export interface BundleImportResult {
  presets_added: number;
  rules_added: number;
  backups_added: number;
}

export interface CommunityEqEntry {
  id: string;
  title: string;
  author: string;
  source: string;
  likes: number;
  preamp_db: number;
  bands: PeqBand[];
  notes: string;
}

export interface WalkPlayAuthStatus {
  signed_in: boolean;
  label: string;
}

export interface UpdateInfo {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_name: string;
  release_notes: string;
  release_url: string;
  published_at: string;
  download_url: string;
  asset_name: string;
  asset_size: number;
  sha256_url: string | null;
}

export interface UpdateProgressEvent {
  stage: "downloading" | "verifying" | "installing" | "restarting" | "error";
  downloaded_bytes: number;
  total_bytes: number;
  percent: number;
  message: string;
  target_version: string | null;
}
