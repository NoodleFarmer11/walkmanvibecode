import { useState } from "react";
import { Copy, Download, ExternalLink, RefreshCw, Save, Star, Trash2, X } from "lucide-react";
import { AppSettings, Preset, UpdateInfo, UpdateProgressEvent } from "../types";

interface PresetModalProps {
  lang: "vi" | "en";
  presets: Preset[];
  appSettings: AppSettings;
  appVersion: string;
  updateInfo: UpdateInfo | null;
  updateProgress: UpdateProgressEvent | null;
  checkingUpdate: boolean;
  initialTab?: "list" | "share" | "settings";
  onClose: () => void;
  onLoadPreset: (p: Preset) => void;
  onSaveNew: (meta: { name: string; gear_name: string; hotkey: string }) => void;
  onToggleFavorite: (p: Preset) => void;
  onDeletePreset: (id: string) => void;
  onSharePreset: (p: Preset) => void;
  onImportShareCode: (code: string) => void;
  onSaveSettings: (s: AppSettings) => void;
  onCheckUpdate: () => void;
  onInstallUpdate: (info: UpdateInfo) => void;
  onOpenReleasePage: (url: string) => void;
}

export default function PresetModal({
  lang,
  presets,
  appSettings,
  appVersion,
  updateInfo,
  updateProgress,
  checkingUpdate,
  initialTab = "list",
  onClose,
  onLoadPreset,
  onSaveNew,
  onToggleFavorite,
  onDeletePreset,
  onSharePreset,
  onImportShareCode,
  onSaveSettings,
  onCheckUpdate,
  onInstallUpdate,
  onOpenReleasePage,
}: PresetModalProps) {
  const [name, setName] = useState("");
  const [gear, setGear] = useState("TRN Black Pearl");
  const [hotkey, setHotkey] = useState("");
  const [shareInput, setShareInput] = useState("");
  const [tab, setTab] = useState<"list" | "share" | "settings">(initialTab);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-xl bg-[#1A1610] border border-[#2E251B] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-3.5 border-b border-[#261F16] flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs">
            {(
              [
                { id: "list", label: lang === "vi" ? "Thư viện Preset" : "Presets" },
                { id: "share", label: "Share Code (WSP1)" },
                { id: "settings", label: lang === "vi" ? "Cài đặt App" : "Settings" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                  tab === t.id
                    ? "bg-[#F5B82E] text-[#120F0A]"
                    : "text-[#9B9080] hover:text-[#F3EFE6]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button onClick={onClose} className="text-[#8E8272] hover:text-[#F3EFE6] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {tab === "list" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={lang === "vi" ? "Tên preset mới..." : "New preset name..."}
                  className="px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
                />
                <input
                  value={gear}
                  onChange={(e) => setGear(e.target.value)}
                  placeholder="IEM / DAC"
                  className="px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
                />
                <input
                  value={hotkey}
                  onChange={(e) => setHotkey(e.target.value)}
                  placeholder="Ctrl+Alt+1"
                  className="px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] font-mono text-[#F3EFE6] outline-none"
                />
                <button
                  onClick={() => {
                    if (!name.trim()) return;
                    onSaveNew({ name: name.trim(), gear_name: gear.trim() || "General", hotkey: hotkey.trim() });
                    setName("");
                    setHotkey("");
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {lang === "vi" ? "Lưu hiện tại" : "Save"}
                </button>
              </div>

              <div className="divide-y divide-[#251E15] border border-[#261F16] rounded-lg overflow-hidden bg-[#13100B]">
                {presets.map((p) => (
                  <div
                    key={p.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-[#1E1912]"
                  >
                    <button
                      onClick={() => {
                        onLoadPreset(p);
                        onClose();
                      }}
                      className="text-left flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="font-medium text-[#F3EFE6] truncate">{p.name}</div>
                      <div className="text-[11px] font-mono text-[#7D7364]">
                        {p.gear_name} &middot; Preamp {p.preamp_db} dB
                        {p.hotkey ? ` · ${p.hotkey}` : ""}
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => onSharePreset(p)}
                        className="text-[#8E8272] hover:text-[#F5B82E] cursor-pointer"
                        title="Copy WSP1 Share Code"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onToggleFavorite(p)}
                        className={p.favorite ? "text-[#F5B82E] cursor-pointer" : "text-[#544A3C] hover:text-[#F5B82E] cursor-pointer"}
                      >
                        <Star className="w-3.5 h-3.5" fill={p.favorite ? "currentColor" : "none"} />
                      </button>
                      <button
                        onClick={() => onDeletePreset(p.id)}
                        className="text-[#544A3C] hover:text-[#E08A80] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === "share" && (
            <div className="space-y-3">
              <p className="text-[#9B9080]">
                {lang === "vi"
                  ? "Dán mã chia sẻ WSP1:... để nhập nhanh bộ EQ của bạn bè."
                  : "Paste a WSP1:... share code to load a shared EQ preset."}
              </p>
              <textarea
                value={shareInput}
                onChange={(e) => setShareInput(e.target.value)}
                rows={4}
                placeholder="WSP1:..."
                className="w-full rounded-lg bg-[#100D09] border border-[#2B2319] p-3 font-mono text-[#F3EFE6] outline-none"
              />
              <button
                onClick={() => {
                  if (!shareInput.trim()) return;
                  onImportShareCode(shareInput.trim());
                  setShareInput("");
                  onClose();
                }}
                className="px-4 py-2 rounded-lg bg-[#F5B82E] text-[#120F0A] font-semibold cursor-pointer"
              >
                {lang === "vi" ? "Nhập mã WSP1" : "Import Share Code"}
              </button>
            </div>
          )}

          {tab === "settings" && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-[#D8CEBE]">{lang === "vi" ? "Ngôn ngữ" : "Language"}</span>
                <div className="inline-flex rounded-md bg-[#120F0A] border border-[#2A2218] p-0.5">
                  {(["vi", "en"] as const).map((l) => (
                    <button
                      key={l}
                      onClick={() => onSaveSettings({ ...appSettings, language: l })}
                      className={`px-3 py-1 rounded text-[11px] font-mono cursor-pointer ${
                        appSettings.language === l
                          ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                          : "text-[#9B9080]"
                      }`}
                    >
                      {l.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              {(
                [
                  { key: "auto_update_on_start", label: lang === "vi" ? "Tự động cập nhật OTA khi khởi động" : "Auto-update on startup (OTA)" },
                  { key: "auto_connect", label: lang === "vi" ? "Tự động kết nối USB DAC (Plug & Play)" : "Auto-connect USB DAC (Plug & Play)" },
                  { key: "start_with_windows", label: lang === "vi" ? "Khởi động cùng Windows (chạy ngầm khay hệ thống)" : "Start with Windows (minimized to tray)" },
                  { key: "minimize_to_tray", label: lang === "vi" ? "Thu gọn xuống System Tray khi đóng" : "Minimize to System Tray on close" },
                  { key: "auto_backup", label: lang === "vi" ? "Tự động sao lưu khi kết nối & trước khi Flash" : "Auto-backup on connect & before flash" },
                  { key: "visualizer_enabled", label: lang === "vi" ? "Bật phổ âm thanh WASAPI FFT & VU Meter" : "Enable WASAPI FFT & VU Meter" },
                  { key: "safe_volume_guard", label: lang === "vi" ? "Safe Volume Guard khi chuyển sang High Gain" : "Safe Volume Guard when enabling High Gain" },
                ] as const
              ).map((item) => (
                <label key={item.key} className="flex items-center justify-between cursor-pointer text-[#D8CEBE]">
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={appSettings[item.key]}
                    onChange={(e) =>
                      onSaveSettings({ ...appSettings, [item.key]: e.target.checked })
                    }
                  />
                </label>
              ))}

              {appSettings.safe_volume_guard && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[#9B9080]">
                    <span>{lang === "vi" ? "Giới hạn âm lượng High Gain" : "High Gain Volume Ceiling"}</span>
                    <span className="font-mono text-[#F5B82E]">{appSettings.safe_volume_ceiling}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={85}
                    step={5}
                    value={appSettings.safe_volume_ceiling}
                    onChange={(e) =>
                      onSaveSettings({
                        ...appSettings,
                        safe_volume_ceiling: parseInt(e.target.value, 10),
                      })
                    }
                    className="hifi-slider w-full"
                  />
                </div>
              )}

              <div className="space-y-1">
                <span className="text-[#9B9080]">{lang === "vi" ? "Phím tắt Bypass toàn cục" : "Global Bypass Hotkey"}</span>
                <input
                  value={appSettings.bypass_hotkey}
                  onChange={(e) => onSaveSettings({ ...appSettings, bypass_hotkey: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] font-mono text-[#F3EFE6] outline-none"
                />
              </div>

              <div className="rounded-lg bg-[#13100B] border border-[#261F16] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[#F3EFE6] font-medium">
                      {lang === "vi" ? "Cập nhật phần mềm (OTA)" : "Software Update (OTA)"}
                    </div>
                    <div className="text-[11px] font-mono text-[#7D7364]">
                      {lang === "vi" ? "Phiên bản hiện tại" : "Current version"}: v{appVersion}
                    </div>
                  </div>
                  <button
                    onClick={onCheckUpdate}
                    disabled={
                      checkingUpdate ||
                      (updateProgress !== null &&
                        updateProgress.stage !== "error")
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#251E15] hover:bg-[#31271B] border border-[#382E20] text-[#E6DDD0] font-medium disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? "animate-spin" : ""}`} />
                    {checkingUpdate
                      ? lang === "vi"
                        ? "Đang kiểm tra..."
                        : "Checking..."
                      : lang === "vi"
                        ? "Kiểm tra cập nhật"
                        : "Check for Updates"}
                  </button>
                </div>

                {updateInfo && !updateInfo.update_available && !updateProgress && (
                  <div className="text-[11px] font-mono text-[#88C287]">
                    {lang === "vi"
                      ? `Bạn đang dùng phiên bản mới nhất (v${updateInfo.latest_version}).`
                      : `You are up to date (v${updateInfo.latest_version}).`}
                  </div>
                )}

                {updateInfo?.update_available && (
                  <div className="rounded-md bg-[#1B160F] border border-[#4D3D22] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[#F5B82E] font-medium">
                        {lang === "vi"
                          ? `Đã có bản v${updateInfo.latest_version}`
                          : `v${updateInfo.latest_version} available`}
                        {updateInfo.asset_size > 0
                          ? ` · ${(updateInfo.asset_size / (1024 * 1024)).toFixed(1)} MB`
                          : ""}
                      </span>
                      <div className="flex items-center gap-2">
                        {updateInfo.release_url && (
                          <button
                            onClick={() => onOpenReleasePage(updateInfo.release_url)}
                            className="inline-flex items-center gap-1 text-[11px] text-[#B7AA96] hover:text-[#F3EFE6] cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                            {lang === "vi" ? "Ghi chú" : "Release Notes"}
                          </button>
                        )}
                        <button
                          onClick={() => onInstallUpdate(updateInfo)}
                          disabled={
                            updateProgress !== null && updateProgress.stage !== "error"
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          {lang === "vi" ? "Cập nhật & Khởi động lại" : "Update & Restart"}
                        </button>
                      </div>
                    </div>
                    {updateInfo.release_notes && (
                      <pre className="text-[10px] font-mono text-[#9B9080] whitespace-pre-wrap max-h-24 overflow-y-auto">
                        {updateInfo.release_notes}
                      </pre>
                    )}
                  </div>
                )}

                {updateProgress && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span
                        className={
                          updateProgress.stage === "error"
                            ? "text-[#E08A80]"
                            : "text-[#F5B82E]"
                        }
                      >
                        {updateProgress.message}
                      </span>
                      {updateProgress.stage !== "error" && (
                        <span className="text-[#9B9080]">
                          {Math.round(updateProgress.percent)}%
                        </span>
                      )}
                    </div>
                    {updateProgress.stage !== "error" && (
                      <div className="h-1.5 rounded-full bg-[#241D14] overflow-hidden">
                        <div
                          className="h-full bg-[#F5B82E] transition-all duration-150"
                          style={{ width: `${Math.min(100, Math.max(2, updateProgress.percent))}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
