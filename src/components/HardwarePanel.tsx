import { useState } from "react";
import {
  Cpu,
  Eye,
  EyeOff,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Mic,
  Volume2,
  Sliders,
} from "lucide-react";
import { DeviceFullState } from "../types";
import { dict, Lang } from "../i18n";

interface HardwarePanelProps {
  lang: Lang;
  state: DeviceFullState;
  lastVerified: Record<string, boolean>;
  onSetSetting: (id: string, value: number) => void;
  onSafeReset: () => void;
}

export default function HardwarePanel({
  lang,
  state,
  lastVerified,
  onSetSetting,
  onSafeReset,
}: HardwarePanelProps) {
  const t = dict[lang];
  const [showSerial, setShowSerial] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const { profile, settings } = state;
  const filterMeta = profile.settings.find((s) => s.id === "dac-filter");
  const workMeta = profile.settings.find((s) => s.id === "work-mode");
  const gainMeta = profile.settings.find((s) => s.id === "gain-mode");
  const balMeta = profile.settings.find((s) => s.id === "balance");
  const micMeta = profile.settings.find((s) => s.id === "mic");
  const dreMeta = profile.settings.find((s) => s.id === "dre");
  const volMeta = profile.settings.find((s) => s.id === "volume");

  const renderVerify = (id: string) => {
    if (lastVerified[id] === undefined) return null;
    return lastVerified[id] ? (
      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-300">
        <CheckCircle2 className="w-3 h-3" /> Verified
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-amber-300">
        <AlertTriangle className="w-3 h-3" /> Mismatch
      </span>
    );
  };

  const bal = settings.balance ?? 0;
  const balLabel = bal < 0 ? `L ${Math.abs(bal)}` : bal > 0 ? `R ${bal}` : "Center (0)";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Left column: Hardware Info + Safe Reset */}
      <div className="space-y-4">
        <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Cpu className="w-4 h-4 text-cyan-400" />
            {t.hwInfo}
          </div>
          <div className="space-y-2 text-xs font-mono">
            <div className="flex justify-between py-1 border-b border-studio-border/60">
              <span className="text-slate-400">{t.model}</span>
              <span className="text-slate-100 font-semibold">{profile.name}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-studio-border/60">
              <span className="text-slate-400">VID : PID</span>
              <span className="text-cyan-300">
                0x{profile.vid.toString(16).toUpperCase().padStart(4, "0")} : 0x
                {profile.pid.toString(16).toUpperCase().padStart(4, "0")}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-studio-border/60">
              <span className="text-slate-400">{t.firmware}</span>
              <span className="text-slate-200">{state.firmware_version}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-studio-border/60">
              <span className="text-slate-400">{t.serial}</span>
              <span className="flex items-center gap-1.5 text-slate-200">
                {showSerial ? state.serial : "••••••••••••"}
                <button
                  onClick={() => setShowSerial((v) => !v)}
                  className="text-slate-400 hover:text-cyan-300"
                >
                  {showSerial ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-400">{t.mode}</span>
              <span
                className={
                  state.is_simulator ? "text-amber-300 font-semibold" : "text-emerald-300 font-semibold"
                }
              >
                {state.is_simulator ? "Simulator" : "USB HID Native"}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed pt-1">{profile.notes}</p>
        </div>

        {/* Safe Flat Reset */}
        <div className="rounded-xl border border-rose-500/25 bg-studio-card p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-rose-200">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            {t.safeResetTitle}
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">{t.safeResetDesc}</p>
          <button
            onClick={() => setConfirmReset(true)}
            className="w-full py-2 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-500/35 transition"
          >
            {t.safeResetBtn}
          </button>
        </div>
      </div>

      {/* Right columns: Controls */}
      <div className="lg:col-span-2 space-y-4">
        {/* DAC Digital Filters */}
        {filterMeta && (
          <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <Sliders className="w-4 h-4 text-cyan-400" />
                {t.dacFilter}
              </div>
              {renderVerify("dac-filter")}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {filterMeta.options.map((opt, idx) => {
                const active = settings.dac_filter === idx;
                const isNonOs = opt.toUpperCase().includes("NON-OS");
                return (
                  <button
                    key={opt}
                    onClick={() => onSetSetting("dac-filter", idx)}
                    title={isNonOs ? t.dreTooltip : undefined}
                    className={`p-3 rounded-lg border text-left transition flex flex-col justify-between gap-2 ${
                      active
                        ? "bg-cyan-500/15 border-cyan-400/70 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.12)]"
                        : "bg-studio-panel border-studio-border hover:border-slate-600 text-slate-300"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="text-xs font-mono font-semibold">{opt}</div>
                      {isNonOs && (
                        <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                          <Sparkles className="w-2.5 h-2.5" />
                          {t.dreHint}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 leading-snug">
                      {t.filterDesc[opt] ?? ""}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Amp Mode & Output Gain */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workMeta && (
            <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-100">{t.ampMode}</span>
                {renderVerify("work-mode")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {workMeta.options.map((opt, idx) => {
                  const active = settings.work_mode === idx;
                  return (
                    <button
                      key={opt}
                      onClick={() => onSetSetting("work-mode", idx)}
                      className={`py-2.5 px-3 rounded-lg text-xs font-mono font-semibold border transition ${
                        active
                          ? "bg-cyan-500/20 border-cyan-400/70 text-cyan-200"
                          : "bg-studio-panel border-studio-border text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {gainMeta && (
            <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-100">{t.outputGain}</span>
                {renderVerify("gain-mode")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {gainMeta.options.map((opt, idx) => {
                  const active = settings.gain_mode === idx;
                  return (
                    <button
                      key={opt}
                      onClick={() => onSetSetting("gain-mode", idx)}
                      className={`py-2.5 px-3 rounded-lg text-xs font-mono font-semibold border transition ${
                        active
                          ? "bg-cyan-500/20 border-cyan-400/70 text-cyan-200"
                          : "bg-studio-panel border-studio-border text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Channel Balance */}
        {balMeta && (
          <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-100">{t.balance}</span>
              <div className="flex items-center gap-3">
                {renderVerify("balance")}
                <span className="text-xs font-mono text-cyan-300 tabular-nums w-20 text-right">
                  {balLabel}
                </span>
                <button
                  onClick={() => onSetSetting("balance", 0)}
                  className="px-2.5 py-1 rounded text-xs bg-studio-elevated hover:bg-slate-700/70 text-slate-200 border border-studio-border transition"
                >
                  {t.center}
                </button>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
              <span>L 15</span>
              <input
                type="range"
                min={-15}
                max={15}
                step={1}
                value={bal}
                onChange={(e) => onSetSetting("balance", parseInt(e.target.value, 10))}
                className="studio-slider flex-1"
              />
              <span>R 15</span>
            </div>
          </div>
        )}

        {/* Mic Gain, DRE, HW Volume */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {micMeta && (
            <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Mic className="w-4 h-4 text-slate-400" />
                  {t.micGain}
                </span>
                {!micMeta.writable ? (
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                    {t.readOnlyFw}
                  </span>
                ) : (
                  renderVerify("mic")
                )}
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  disabled={!micMeta.writable}
                  min={micMeta.min}
                  max={micMeta.max}
                  step={1}
                  value={settings.mic_gain ?? 0}
                  onChange={(e) => onSetSetting("mic", parseInt(e.target.value, 10))}
                  className="studio-slider flex-1 disabled:opacity-40"
                />
                <span className="text-xs font-mono text-slate-300 w-12 text-right">
                  {(settings.mic_gain ?? 0) > 0 ? `+${settings.mic_gain}` : settings.mic_gain ?? 0} dB
                </span>
              </div>
            </div>
          )}

          {dreMeta && (
            <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-100">{t.dreToggle}</span>
                {renderVerify("dre")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {["OFF", "ON"].map((lbl, idx) => {
                  const active = (settings.dre ? 1 : 0) === idx;
                  return (
                    <button
                      key={lbl}
                      onClick={() => onSetSetting("dre", idx)}
                      className={`py-2 rounded-lg text-xs font-mono border ${
                        active
                          ? "bg-cyan-500/20 border-cyan-400/70 text-cyan-200"
                          : "bg-studio-panel border-studio-border text-slate-400"
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {volMeta && (
            <div className="rounded-xl border border-studio-border bg-studio-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Volume2 className="w-4 h-4 text-cyan-400" />
                  {t.hwVolume}
                </span>
                {renderVerify("volume")}
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={volMeta.min}
                  max={volMeta.max}
                  step={1}
                  value={settings.hw_volume ?? 0}
                  onChange={(e) => onSetSetting("volume", parseInt(e.target.value, 10))}
                  className="studio-slider flex-1"
                />
                <span className="text-xs font-mono text-cyan-300 w-10 text-right">
                  {settings.hw_volume ?? 0}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Modal */}
      {confirmReset && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-rose-500/40 bg-studio-panel p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-semibold text-rose-200 flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-400" />
              {t.safeResetTitle}
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">{t.safeResetDesc}</p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg text-xs bg-studio-elevated text-slate-300 border border-studio-border"
              >
                {t.cancel}
              </button>
              <button
                onClick={() => {
                  setConfirmReset(false);
                  onSafeReset();
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white"
              >
                {t.confirm}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
