import { ChevronDown, ChevronUp, Terminal, Trash2, Copy } from "lucide-react";
import { WireLogEntry } from "../types";
import { dict, Lang } from "../i18n";

interface WireInspectorProps {
  lang: Lang;
  open: boolean;
  logs: WireLogEntry[];
  onToggle: () => void;
  onClear: () => void;
}

export default function WireInspector({
  lang,
  open,
  logs,
  onToggle,
  onClear,
}: WireInspectorProps) {
  const t = dict[lang];

  const handleCopy = () => {
    const txt = logs
      .map((l) => `[${l.timestamp_ms}ms] ${l.direction} ${l.decoded} | ${l.hex}`)
      .join("\n");
    navigator.clipboard.writeText(txt).catch(() => {});
  };

  return (
    <div className="shrink-0 border-t border-studio-border bg-studio-panel">
      <div
        onClick={onToggle}
        className="h-8 px-4 flex items-center justify-between cursor-pointer hover:bg-studio-elevated/60 transition"
      >
        <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
          <Terminal className="w-3.5 h-3.5 text-cyan-400" />
          <span>{t.wireInspector}</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-studio-bg border border-studio-border text-slate-400">
            {logs.length}
          </span>
        </div>
        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
          {open && (
            <>
              <button
                onClick={handleCopy}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-slate-300 hover:bg-studio-elevated border border-studio-border"
              >
                <Copy className="w-3 h-3" />
                {t.copy}
              </button>
              <button
                onClick={onClear}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-rose-300 hover:bg-rose-500/20 border border-rose-500/30"
              >
                <Trash2 className="w-3 h-3" />
                {t.clear}
              </button>
            </>
          )}
          <button onClick={onToggle} className="text-slate-400">
            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="h-44 overflow-y-auto bg-[#080B10] px-4 py-2 font-mono text-[11px] space-y-1">
          {logs.length === 0 ? (
            <div className="text-slate-500 italic py-4 text-center">
              No HID frames captured yet.
            </div>
          ) : (
            [...logs].reverse().map((entry, idx) => (
              <div
                key={`${entry.timestamp_ms}-${idx}`}
                className="flex items-start gap-2.5 leading-snug border-b border-slate-900 pb-0.5"
              >
                <span className="text-slate-500 w-16 shrink-0 text-right tabular-nums">
                  {entry.timestamp_ms}ms
                </span>
                <span
                  className={`px-1 rounded text-[10px] font-bold shrink-0 ${
                    entry.direction === "TX"
                      ? "bg-cyan-500/20 text-cyan-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {entry.direction}
                </span>
                <span className="text-slate-200 w-60 shrink-0 truncate" title={entry.decoded}>
                  {entry.decoded}
                </span>
                <span className="text-slate-500 truncate">{entry.hex}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
