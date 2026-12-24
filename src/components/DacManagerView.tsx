import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, RotateCcw, Shield, Trash2 } from "lucide-react";
import {
  AppRule,
  BackupSnapshot,
  DeviceFullState,
  Preset,
  SyncDiffItem,
  WireLogEntry,
} from "../types";

interface DacManagerViewProps {
  lang: "vi" | "en";
  state: DeviceFullState | null;
  diffs: SyncDiffItem[];
  backups: BackupSnapshot[];
  presets: Preset[];
  rules: AppRule[];
  autoswitchEnabled: boolean;
  wireLogs: WireLogEntry[];
  onToggleAutoswitch: () => void;
  onSaveRule: (rule: AppRule) => void;
  onDeleteRule: (id: string) => void;
  onRestoreBackup: (id: string) => void;
  onSafeReset: () => void;
  onRefreshLogs: () => void;
  onClearLogs: () => void;
}

export default function DacManagerView({
  lang,
  state,
  diffs,
  backups,
  presets,
  rules,
  autoswitchEnabled,
  wireLogs,
  onToggleAutoswitch,
  onSaveRule,
  onDeleteRule,
  onRestoreBackup,
  onSafeReset,
  onRefreshLogs,
  onClearLogs,
}: DacManagerViewProps) {
  const [newExe, setNewExe] = useState("");
  const [newPresetId, setNewPresetId] = useState(presets[0]?.id ?? "");
  const [wireOpen, setWireOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const filterName =
    state?.profile.settings
      .find((s) => s.id === "dac-filter")
      ?.options[state.settings.dac_filter ?? 0] ?? "—";
  const ampName =
    state?.profile.settings
      .find((s) => s.id === "work-mode")
      ?.options[state.settings.work_mode ?? 0] ?? "—";

  const handleAddRule = () => {
    if (!newExe.trim() || !newPresetId) return;
    onSaveRule({
      id: "",
      exe_name: newExe.trim(),
      preset_id: newPresetId,
      enabled: true,
    });
    setNewExe("");
  };

  return (
    <div className="space-y-4">
      {/* Top Card: Signal Chain + Hardware Sync Diff */}
      <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F3EFE6]">
              {lang === "vi" ? "Chuỗi tín hiệu & Đồng bộ Flash" : "Signal Chain & Flash Sync"}
            </h2>
            <p className="text-xs font-mono text-[#7D7364]">
              {state
                ? `VID 0x${state.profile.vid.toString(16).toUpperCase().padStart(4, "0")} : PID 0x${state.profile.pid.toString(16).toUpperCase().padStart(4, "0")} · FW ${state.firmware_version}`
                : lang === "vi"
                ? "Chưa kết nối thiết bị"
                : "No device connected"}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-md bg-[#13100B] border border-[#2E251B] text-[#C8BBA6]">
            <Shield className="w-3.5 h-3.5 text-[#7CE85B]" />
            WriteGuard ON (0x05/0x17)
          </span>
        </div>

        {/* Clean 5-stage horizontal signal path */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          {[
            { k: "INPUT", v: "WASAPI PCM" },
            { k: "DSP", v: `${state?.profile.bands ?? 10}-Band PEQ` },
            { k: "PREAMP", v: `${state?.preamp_db ?? 0} dB` },
            { k: "DAC FILTER", v: filterName },
            { k: "OUTPUT", v: ampName },
          ].map((stage) => (
            <div
              key={stage.k}
              className="rounded-lg bg-[#13100B] border border-[#261F16] px-3 py-2.5 text-center"
            >
              <div className="text-[10px] font-mono text-[#7D7364]">{stage.k}</div>
              <div className="font-medium text-[#F3EFE6] mt-0.5 truncate">{stage.v}</div>
            </div>
          ))}
        </div>

        {/* Sync Diff Table */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
          <div className="rounded-lg border border-[#261F16] bg-[#13100B] overflow-hidden">
            <div className="px-3.5 py-2 border-b border-[#261F16] flex justify-between text-xs">
              <span className="font-medium text-[#D8CEBE]">
                {lang === "vi" ? "So sánh Flash vs Editor" : "Flash vs Editor Diff"}
              </span>
              <span className="font-mono text-[#F5B82E]">{diffs.length}</span>
            </div>
            {diffs.length === 0 ? (
              <div className="p-4 text-xs text-[#7D7364] text-center">
                {lang === "vi" ? "Đồng bộ 100% với bộ nhớ DAC" : "In sync with DAC flash"}
              </div>
            ) : (
              <div className="divide-y divide-[#221B12] max-h-40 overflow-y-auto text-[11px] font-mono">
                {diffs.map((d) => (
                  <div key={d.label} className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span className="text-[#C8BBA6] shrink-0">{d.label}</span>
                    <span className="text-[#7D7364] truncate">{d.flash_value}</span>
                    <span className="text-[#F5B82E] truncate">&rarr; {d.editor_value}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#261F16] bg-[#13100B] overflow-hidden flex flex-col">
            <div className="px-3.5 py-2 border-b border-[#261F16] flex justify-between items-center text-xs">
              <span className="font-medium text-[#D8CEBE]">
                {lang === "vi" ? `Bản sao lưu (${backups.length})` : `Backups (${backups.length})`}
              </span>
              <button
                disabled={!state}
                onClick={() => setConfirmReset(true)}
                className="text-[11px] text-[#E08A80] hover:text-[#F4A59D] cursor-pointer disabled:opacity-40"
              >
                {lang === "vi" ? "Reset phẳng an toàn" : "Safe Flat Reset"}
              </button>
            </div>
            {backups.length === 0 ? (
              <div className="p-4 text-xs text-[#7D7364] text-center">
                {lang === "vi" ? "Chưa có bản sao lưu tự động" : "No automatic backups yet"}
              </div>
            ) : (
              <div className="divide-y divide-[#221B12] max-h-40 overflow-y-auto text-xs">
                {backups.slice(0, 8).map((b) => (
                  <div key={b.id} className="px-3.5 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[#E6DEC8] truncate">{b.device_name} &middot; {b.preamp_db} dB</div>
                      <div className="text-[10px] text-[#7D7364]">{b.reason}</div>
                    </div>
                    <button
                      disabled={!state}
                      onClick={() => onRestoreBackup(b.id)}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-[#221C14] border border-[#32281C] text-[11px] text-[#F5B82E] cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" /> {lang === "vi" ? "Khôi phục" : "Restore"}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Bottom Card: Per-App Auto-Switch + Collapsible Wire Lab */}
      <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F3EFE6]">
              {lang === "vi" ? "Tự động đổi Preset theo ứng dụng" : "Per-App Auto-Switch"}
            </h2>
            <p className="text-xs text-[#8E8272]">
              {lang === "vi"
                ? "Áp dụng qua Live RAM khi chuyển cửa sổ Windows (không mòn bộ nhớ Flash)"
                : "Switches presets via live RAM when changing foreground apps (zero flash wear)"}
            </p>
          </div>
          <button
            onClick={onToggleAutoswitch}
            className={`w-10 h-5 rounded-full relative transition cursor-pointer ${
              autoswitchEnabled ? "bg-[#F5B82E]" : "bg-[#2C251C] border border-[#3E3529]"
            }`}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full transition-all ${
                autoswitchEnabled ? "left-[21px] bg-[#14100B]" : "left-0.5 bg-[#E5E2DC]"
              }`}
            />
          </button>
        </div>

        <div className="space-y-1.5 text-xs">
          {rules.map((r) => {
            const pName = presets.find((p) => p.id === r.preset_id)?.name ?? "Preset";
            return (
              <div
                key={r.id}
                className="px-3 py-2 rounded-lg bg-[#13100B] border border-[#261F16] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    onClick={() => onSaveRule({ ...r, enabled: !r.enabled })}
                    className={`w-2.5 h-2.5 rounded-full shrink-0 cursor-pointer ${
                      r.enabled ? "bg-[#84EB5E]" : "bg-[#4A4135]"
                    }`}
                  />
                  <span className="font-mono text-[#F3EFE6] truncate">{r.exe_name}</span>
                  <span className="text-[#6D6457]">&rarr;</span>
                  <span className="text-[#F5B82E] truncate">{pName}</span>
                </div>
                <button
                  onClick={() => onDeleteRule(r.id)}
                  className="text-[#6D6457] hover:text-[#E08A80] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <input
            value={newExe}
            onChange={(e) => setNewExe(e.target.value)}
            placeholder="e.g. Spotify.exe"
            className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] font-mono text-[#F3EFE6] outline-none focus:border-[#F5B82E]/70"
          />
          <select
            value={newPresetId}
            onChange={(e) => setNewPresetId(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            onClick={handleAddRule}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#251E15] border border-[#4D3D22] text-[#F5B82E] font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> {lang === "vi" ? "Thêm" : "Add"}
          </button>
        </div>

        {/* Collapsible HID Wire Inspector */}
        <div className="pt-2 border-t border-[#261F16]">
          <button
            onClick={() => {
              const next = !wireOpen;
              setWireOpen(next);
              if (next) onRefreshLogs();
            }}
            className="w-full flex items-center justify-between text-xs font-mono text-[#8E8272] hover:text-[#F3EFE6] cursor-pointer py-1"
          >
            <span>HID Wire Inspector (0x4B) &middot; {wireLogs.length} frames</span>
            {wireOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
          {wireOpen && (
            <div className="mt-2 rounded-lg bg-[#0C0A07] border border-[#261F16] p-3 space-y-1.5">
              <div className="flex justify-end">
                <button
                  onClick={onClearLogs}
                  className="text-[10px] font-mono text-[#E08A80] hover:underline cursor-pointer"
                >
                  Clear log
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto font-mono text-[11px] space-y-1">
                {[...wireLogs].reverse().map((l, idx) => (
                  <div key={`${l.timestamp_ms}-${idx}`} className="flex gap-2.5">
                    <span className="text-[#6D6457] w-14 text-right shrink-0">{l.timestamp_ms}ms</span>
                    <span className={l.direction === "TX" ? "text-[#F5B82E] w-6 shrink-0" : "text-[#84EB5E] w-6 shrink-0"}>
                      {l.direction}
                    </span>
                    <span className="text-[#D8CEBE] w-52 truncate shrink-0">{l.decoded}</span>
                    <span className="text-[#5C5346] truncate">{l.hex}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {confirmReset && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#1A1610] border border-[#3C2D22] p-5 space-y-3 shadow-2xl">
            <h3 className="text-sm font-semibold text-[#F3EFE6]">
              {lang === "vi" ? "Khôi phục EQ về phẳng (Safe Flat Reset)" : "Safe Flat Reset"}
            </h3>
            <p className="text-xs text-[#9B9080] leading-relaxed">
              {lang === "vi"
                ? "Tự động sao lưu Snapshot trước khi đưa tất cả band và Preamp về 0 dB. Không gửi lệnh xóa nguy hiểm 0x05/0x17."
                : "Automatically backs up current settings before flattening all bands and preamp to 0 dB. Never sends 0x05/0x17."}
            </p>
            <div className="flex justify-end gap-2 pt-1 text-xs">
              <button
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg bg-[#251E15] text-[#C8BBA6] cursor-pointer"
              >
                {lang === "vi" ? "Hủy" : "Cancel"}
              </button>
              <button
                onClick={() => {
                  setConfirmReset(false);
                  onSafeReset();
                }}
                className="px-3 py-1.5 rounded-lg bg-[#F5B82E] text-[#120F0A] font-semibold cursor-pointer"
              >
                {lang === "vi" ? "Xác nhận" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
