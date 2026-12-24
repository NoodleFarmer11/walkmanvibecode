import {
  Undo2,
  Redo2,
  Sparkles,
  Power,
  Upload,
  Download,
  Save,
  CheckCircle2,
  AlertTriangle,
  Zap,
  SplitSquareHorizontal,
} from "lucide-react";
import { dict, Lang } from "../i18n";

interface ToolbarProps {
  lang: Lang;
  preampDb: number;
  preampMin: number;
  preampMax: number;
  peakAfterPreamp: number;
  bypassed: boolean;
  activeSlotAb: "A" | "B";
  liveRam: boolean;
  canUndo: boolean;
  canRedo: boolean;
  dirtyFlash: boolean;
  flashing: boolean;
  flashStatus: "idle" | "verified" | "mismatch";
  connected: boolean;
  onPreampChange: (val: number) => void;
  onAutoPreamp: () => void;
  onToggleBypass: () => void;
  onToggleAb: () => void;
  onToggleLiveRam: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onImport: () => void;
  onExport: () => void;
  onSaveFlash: () => void;
}

export default function Toolbar({
  lang,
  preampDb,
  preampMin,
  preampMax,
  peakAfterPreamp,
  bypassed,
  activeSlotAb,
  liveRam,
  canUndo,
  canRedo,
  dirtyFlash,
  flashing,
  flashStatus,
  connected,
  onPreampChange,
  onAutoPreamp,
  onToggleBypass,
  onToggleAb,
  onToggleLiveRam,
  onUndo,
  onRedo,
  onImport,
  onExport,
  onSaveFlash,
}: ToolbarProps) {
  const t = dict[lang];
  const isClipping = !bypassed && peakAfterPreamp > 0.05;

  return (
    <div className="rounded-xl border border-studio-border bg-studio-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
      {/* Preamp & Auto-Preamp */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
            {t.preamp}
          </span>
          <input
            type="range"
            min={preampMin}
            max={preampMax}
            step={1}
            value={preampDb}
            onChange={(e) => onPreampChange(parseInt(e.target.value, 10))}
            className="studio-slider w-28"
          />
          <span
            className={`text-xs font-mono w-12 text-right tabular-nums ${
              isClipping ? "text-rose-400 font-semibold" : "text-cyan-300"
            }`}
          >
            {preampDb > 0 ? `+${preampDb}` : preampDb} dB
          </span>
        </div>

        <button
          onClick={onAutoPreamp}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-500/30 transition"
          title="Auto-calculate safe negative preamp to prevent clipping"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {t.autoPreamp}
        </button>

        {isClipping && (
          <span className="flex items-center gap-1 text-[11px] font-mono px-2 py-1 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
            <AlertTriangle className="w-3.5 h-3.5" />
            +{peakAfterPreamp.toFixed(1)} dB
          </span>
        )}
      </div>

      {/* Mode actions */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          onClick={onToggleAb}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-mono border transition ${
            activeSlotAb === "B"
              ? "bg-amber-500/20 border-amber-500/50 text-amber-200"
              : "bg-studio-elevated border-studio-border text-slate-200 hover:bg-slate-700/70"
          }`}
          title="Instant A/B blind compare"
        >
          <SplitSquareHorizontal className="w-3.5 h-3.5" />
          Slot {activeSlotAb}
        </button>

        <button
          onClick={onToggleBypass}
          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border transition ${
            bypassed
              ? "bg-rose-500/20 border-rose-500/50 text-rose-200"
              : "bg-studio-elevated border-studio-border text-slate-200 hover:bg-slate-700/70"
          }`}
        >
          <Power className="w-3.5 h-3.5" />
          {bypassed ? t.bypassOn : t.bypass}
        </button>

        <button
          onClick={onUndo}
          disabled={!canUndo}
          className="p-1.5 rounded-md bg-studio-elevated border border-studio-border text-slate-300 hover:bg-slate-700/70 disabled:opacity-35 transition"
          title={t.undo}
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onRedo}
          disabled={!canRedo}
          className="p-1.5 rounded-md bg-studio-elevated border border-studio-border text-slate-300 hover:bg-slate-700/70 disabled:opacity-35 transition"
          title={t.redo}
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="h-5 w-px bg-studio-border mx-1" />

        <button
          onClick={onImport}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-studio-elevated hover:bg-slate-700/70 text-slate-200 border border-studio-border transition"
        >
          <Upload className="w-3.5 h-3.5" />
          {t.importEq}
        </button>
        <button
          onClick={onExport}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs bg-studio-elevated hover:bg-slate-700/70 text-slate-200 border border-studio-border transition"
        >
          <Download className="w-3.5 h-3.5" />
          {t.exportEq}
        </button>

        <div className="h-5 w-px bg-studio-border mx-1" />

        <button
          onClick={onToggleLiveRam}
          className={`flex items-center gap-1 px-2 py-1.5 rounded-md text-xs border transition ${
            liveRam
              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
              : "bg-studio-elevated border-studio-border text-slate-400"
          }`}
          title="Send live RAM preview while dragging without wearing out DAC flash"
        >
          <Zap className="w-3.5 h-3.5" />
          {t.liveRam}
        </button>

        <button
          onClick={onSaveFlash}
          disabled={!connected || flashing}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition disabled:opacity-45 ${
            dirtyFlash
              ? "bg-cyan-400 hover:bg-cyan-300 text-slate-950 shadow-[0_0_16px_rgba(34,211,238,0.35)]"
              : "bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40"
          }`}
        >
          <Save className="w-3.5 h-3.5" />
          {flashing ? t.savingFlash : t.saveFlash}
        </button>

        {flashStatus === "verified" && !dirtyFlash && (
          <span className="flex items-center gap-1 text-[11px] font-mono text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {t.verified}
          </span>
        )}
        {flashStatus === "mismatch" && (
          <span className="flex items-center gap-1 text-[11px] font-mono text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5" />
            {t.mismatch}
          </span>
        )}
      </div>
    </div>
  );
}
