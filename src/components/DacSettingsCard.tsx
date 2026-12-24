import { Volume2, VolumeX } from "lucide-react";
import { AudioEndpointInfo, DeviceFullState } from "../types";

interface DacSettingsCardProps {
  state: DeviceFullState | null;
  endpoint: AudioEndpointInfo | null;
  bypassed: boolean;
  liveRam: boolean;
  safeVolumeGuard: boolean;
  lang: "en" | "vi";
  onSetSetting: (id: string, value: number) => void;
  onSetVolume: (pct: number) => void;
  onToggleMute: () => void;
  onToggleBypass: () => void;
  onToggleLiveRam: () => void;
}

function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: () => void; disabled?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={onChange}
      className={`w-10 h-5 rounded-full relative transition cursor-pointer disabled:opacity-40 ${
        checked ? "bg-[#F5B82E]" : "bg-[#2C251C] border border-[#3E3529]"
      }`}
    >
      <span
        className={`absolute top-0.5 w-4 h-4 rounded-full transition-all ${
          checked ? "left-[21px] bg-[#14100B]" : "left-0.5 bg-[#E5E2DC]"
        }`}
      />
    </button>
  );
}

export default function DacSettingsCard({
  state,
  endpoint,
  bypassed,
  liveRam,
  safeVolumeGuard,
  lang,
  onSetSetting,
  onSetVolume,
  onToggleMute,
  onToggleBypass,
  onToggleLiveRam,
}: DacSettingsCardProps) {
  const profile = state?.profile;
  const settings = state?.settings;

  const filterMeta = profile?.settings.find((s) => s.id === "dac-filter");
  const gainMeta = profile?.settings.find((s) => s.id === "gain-mode");
  const workMeta = profile?.settings.find((s) => s.id === "work-mode");
  const balMeta = profile?.settings.find((s) => s.id === "balance");
  const micMeta = profile?.settings.find((s) => s.id === "mic");
  const dreMeta = profile?.settings.find((s) => s.id === "dre");
  const volMeta = profile?.settings.find((s) => s.id === "volume");

  const bal = settings?.balance ?? 0;
  const balLabel = bal < 0 ? `L ${Math.abs(bal)}` : bal > 0 ? `R ${bal}` : "0";

  return (
    <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-4 space-y-3 shrink-0 max-h-[58%] overflow-y-auto">
      <h2 className="text-[14px] font-semibold text-[#F3EFE6]">
        {lang === "vi" ? "Cài đặt DAC" : "DAC Settings"}
      </h2>

      <div className="space-y-2.5 text-xs">
        {/* Live Windows Endpoint Volume */}
        {endpoint && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <button
                onClick={onToggleMute}
                className="flex items-center gap-1.5 text-[#9B9080] hover:text-[#F3EFE6] cursor-pointer"
                title={endpoint.muted ? "Unmute" : "Mute"}
              >
                {endpoint.muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-[#E08A80]" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[#F5B82E]" />
                )}
                <span>Volume</span>
              </button>
              <span className="font-mono tabular-nums text-[#F3EFE6]">
                {endpoint.muted ? "Muted" : `${endpoint.volume_pct}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={endpoint.muted ? 0 : endpoint.volume_pct}
              onChange={(e) => onSetVolume(parseInt(e.target.value, 10))}
              className="hifi-slider w-full"
            />
          </div>
        )}

        {/* Digital filter */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#9B9080] shrink-0">Digital filter</span>
          {filterMeta && state ? (
            <div className="flex items-center gap-1.5">
              {settings?.dac_filter === 4 && (
                <span className="text-[10px] text-[#7CE85B] font-mono">DRE</span>
              )}
              <select
                value={settings?.dac_filter ?? 0}
                onChange={(e) => onSetSetting("dac-filter", parseInt(e.target.value, 10))}
                className="bg-transparent text-right font-medium text-[#F3EFE6] outline-none cursor-pointer hover:text-[#F5B82E]"
              >
                {filterMeta.options.map((opt, idx) => (
                  <option key={opt} value={idx} className="bg-[#1A1610] text-[#F3EFE6]">
                    {opt === "NON-OS" ? "NON-OS (Low DRE)" : opt}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span className="text-[#6D6457]">—</span>
          )}
        </div>

        {/* Gain segmented pill */}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[#9B9080] flex items-center gap-1.5">
            Gain
            {safeVolumeGuard && (
              <span
                className="text-[9px] font-mono text-[#7D7364]"
                title="Safe Volume Guard active when switching to High Gain"
              >
                (Safe)
              </span>
            )}
          </span>
          {gainMeta && state ? (
            <div className="inline-flex rounded-md overflow-hidden border border-[#2D251B] bg-[#120F0A] p-0.5">
              {gainMeta.options.map((opt, idx) => {
                const active = (settings?.gain_mode ?? 0) === idx;
                const label = lang === "vi" ? (opt === "Low" ? "Thấp" : "Cao") : opt;
                return (
                  <button
                    key={opt}
                    onClick={() => onSetSetting("gain-mode", idx)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                        : "text-[#9B9080] hover:text-[#F3EFE6]"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="text-[#6D6457]">—</span>
          )}
        </div>

        {/* Amp Mode */}
        {workMeta && state && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#9B9080]">Amp mode</span>
            <div className="inline-flex rounded-md overflow-hidden border border-[#2D251B] bg-[#120F0A] p-0.5">
              {workMeta.options.map((opt, idx) => {
                const active = (settings?.work_mode ?? 0) === idx;
                return (
                  <button
                    key={opt}
                    onClick={() => onSetSetting("work-mode", idx)}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                        : "text-[#9B9080] hover:text-[#F3EFE6]"
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Channel Balance */}
        {balMeta && state && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#9B9080]">
                {lang === "vi" ? "Cân bằng L/R" : "Balance L/R"}
              </span>
              <button
                onClick={() => onSetSetting("balance", 0)}
                className="font-mono text-[#F3EFE6] hover:text-[#F5B82E] cursor-pointer"
                title={lang === "vi" ? "Bấm để đưa về 0" : "Click to center"}
              >
                {balLabel}
              </button>
            </div>
            <input
              type="range"
              min={-15}
              max={15}
              step={1}
              value={bal}
              onChange={(e) => onSetSetting("balance", parseInt(e.target.value, 10))}
              className="hifi-slider w-full"
            />
          </div>
        )}

        {/* Mic Gain */}
        {micMeta && state && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#9B9080]">Mic gain</span>
            {micMeta.writable ? (
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={micMeta.min}
                  max={micMeta.max}
                  value={settings?.mic_gain ?? 0}
                  onChange={(e) => onSetSetting("mic", parseInt(e.target.value, 10))}
                  className="hifi-slider w-20"
                />
                <span className="font-mono text-[#F3EFE6] w-10 text-right">
                  {settings?.mic_gain ?? 0} dB
                </span>
              </div>
            ) : (
              <span className="font-mono text-[#7D7364]">
                {settings?.mic_gain ?? 0} dB ({lang === "vi" ? "chỉ đọc" : "RO"})
              </span>
            )}
          </div>
        )}

        {/* Dynamic DRE toggle */}
        {dreMeta && state && (
          <div className="flex items-center justify-between">
            <span className="text-[#9B9080]">DRE</span>
            <Switch
              checked={!!settings?.dre}
              onChange={() => onSetSetting("dre", settings?.dre ? 0 : 1)}
            />
          </div>
        )}

        {/* Dynamic HW Volume */}
        {volMeta && state && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#9B9080]">{lang === "vi" ? "Âm lượng HW" : "HW Volume"}</span>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={volMeta.min}
                max={volMeta.max}
                value={settings?.hw_volume ?? 0}
                onChange={(e) => onSetSetting("volume", parseInt(e.target.value, 10))}
                className="hifi-slider w-20"
              />
              <span className="font-mono text-[#F3EFE6] w-7 text-right">
                {settings?.hw_volume ?? 0}
              </span>
            </div>
          </div>
        )}

        <div className="h-px bg-[#261F16]" />

        <div className="flex items-center justify-between">
          <span className="text-[#9B9080]">Live RAM</span>
          <Switch checked={liveRam} onChange={onToggleLiveRam} />
        </div>

        <div className="flex items-center justify-between">
          <span className="text-[#9B9080]">Bypass EQ</span>
          <Switch checked={bypassed} onChange={onToggleBypass} />
        </div>
      </div>
    </section>
  );
}
