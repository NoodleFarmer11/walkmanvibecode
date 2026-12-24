import { RotateCcw } from "lucide-react";
import { FilterType, PeqBand } from "../types";
import { dict, Lang } from "../i18n";

interface BandTableProps {
  lang: Lang;
  bands: PeqBand[];
  selectedIdx: number;
  gainMin: number;
  gainMax: number;
  qMin: number;
  qMax: number;
  onSelect: (idx: number) => void;
  onChange: (idx: number, patch: Partial<PeqBand>, commitHistory?: boolean) => void;
  onReset: (idx: number) => void;
}

const BAND_COLORS = [
  "#22D3EE",
  "#38BDF8",
  "#818CF8",
  "#A78BFA",
  "#E879F9",
  "#F472B6",
  "#FB7185",
  "#FB923C",
  "#FACC15",
  "#34D399",
];

export default function BandTable({
  lang,
  bands,
  selectedIdx,
  gainMin,
  gainMax,
  qMin,
  qMax,
  onSelect,
  onChange,
  onReset,
}: BandTableProps) {
  const t = dict[lang];

  return (
    <div className="rounded-xl border border-studio-border bg-studio-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-studio-panel/80 text-slate-400 uppercase tracking-wider text-[10px] border-b border-studio-border">
            <tr>
              <th className="py-2 px-3 text-left w-16">{t.band}</th>
              <th className="py-2 px-2 text-center w-14">{t.on}</th>
              <th className="py-2 px-2 text-left w-28">{t.type}</th>
              <th className="py-2 px-2 text-left w-36">{t.freq}</th>
              <th className="py-2 px-2 text-left w-40">{t.gain}</th>
              <th className="py-2 px-2 text-left w-32">{t.qFactor}</th>
              <th className="py-2 px-2 text-center w-16">{t.reset}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-studio-border/60 font-mono tabular-nums">
            {bands.map((b, i) => {
              const selected = i === selectedIdx;
              const col = BAND_COLORS[i % BAND_COLORS.length];
              return (
                <tr
                  key={b.index}
                  onClick={() => onSelect(i)}
                  className={`transition cursor-pointer ${
                    selected ? "bg-studio-elevated/90" : "hover:bg-studio-elevated/40"
                  } ${!b.enabled ? "opacity-55" : ""}`}
                >
                  <td className="py-1.5 px-3">
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: b.enabled ? col : "#475569" }}
                      />
                      #{i + 1}
                    </span>
                  </td>

                  <td className="py-1.5 px-2 text-center">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onChange(i, { enabled: !b.enabled }, true);
                      }}
                      className={`w-8 h-4 rounded-full relative transition ${
                        b.enabled ? "bg-cyan-500/80" : "bg-slate-700"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${
                          b.enabled ? "left-4" : "left-0.5"
                        }`}
                      />
                    </button>
                  </td>

                  <td className="py-1.5 px-2">
                    <select
                      value={b.filter_type}
                      onChange={(e) =>
                        onChange(i, { filter_type: e.target.value as FilterType }, true)
                      }
                      className="w-24 px-2 py-1 rounded bg-studio-bg border border-studio-border text-slate-100 outline-none focus:border-cyan-500/60"
                    >
                      <option value="PK">PK</option>
                      <option value="LSQ">LSQ</option>
                      <option value="HSQ">HSQ</option>
                    </select>
                  </td>

                  <td className="py-1.5 px-2">
                    <input
                      type="number"
                      min={20}
                      max={20000}
                      step={1}
                      value={Math.round(b.freq_hz)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) {
                          onChange(i, { freq_hz: Math.min(Math.max(v, 20), 20000) }, true);
                        }
                      }}
                      className="w-24 px-2 py-1 rounded bg-studio-bg border border-studio-border text-slate-100 outline-none focus:border-cyan-500/60"
                    />
                  </td>

                  <td className="py-1.5 px-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={gainMin}
                        max={gainMax}
                        step={0.1}
                        value={b.gain_db}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isNaN(v)) {
                            onChange(
                              i,
                              {
                                gain_db:
                                  Math.round(Math.min(Math.max(v, gainMin), gainMax) * 10) / 10,
                              },
                              true
                            );
                          }
                        }}
                        className={`w-20 px-2 py-1 rounded bg-studio-bg border border-studio-border outline-none focus:border-cyan-500/60 ${
                          b.gain_db > 0
                            ? "text-cyan-300"
                            : b.gain_db < 0
                            ? "text-amber-300"
                            : "text-slate-300"
                        }`}
                      />
                      <span className="text-[10px] text-slate-500">dB</span>
                    </div>
                  </td>

                  <td className="py-1.5 px-2">
                    <input
                      type="number"
                      min={qMin}
                      max={qMax}
                      step={0.05}
                      value={b.q}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) {
                          onChange(
                            i,
                            {
                              q: Math.round(Math.min(Math.max(v, qMin), qMax) * 100) / 100,
                            },
                            true
                          );
                        }
                      }}
                      className="w-20 px-2 py-1 rounded bg-studio-bg border border-studio-border text-slate-100 outline-none focus:border-cyan-500/60"
                    />
                  </td>

                  <td className="py-1.5 px-2 text-center">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onReset(i);
                      }}
                      className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 transition"
                      title={`Reset Band #${i + 1}`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
