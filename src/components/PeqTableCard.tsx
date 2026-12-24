import { Download, Redo2, RotateCcw, Undo2, Upload } from "lucide-react";
import { FilterType, PeqBand } from "../types";

interface PeqTableCardProps {
  bands: PeqBand[];
  selectedIdx: number;
  preampDb: number;
  preampMin: number;
  preampMax: number;
  gainMin: number;
  gainMax: number;
  qMin: number;
  qMax: number;
  activeSlot: "A" | "B" | "C" | "D";
  canUndo: boolean;
  canRedo: boolean;
  lang: "vi" | "en";
  onSelectSlot: (slot: "A" | "B" | "C" | "D") => void;
  onUndo: () => void;
  onRedo: () => void;
  onAutoPreamp: () => void;
  onPreampChange: (val: number) => void;
  onImport: () => void;
  onExport: () => void;
  onSelectBand: (idx: number) => void;
  onChangeBand: (idx: number, patch: Partial<PeqBand>, commitHistory?: boolean) => void;
  onResetBand: (idx: number) => void;
}

export default function PeqTableCard({
  bands,
  selectedIdx,
  preampDb,
  preampMin,
  preampMax,
  gainMin,
  gainMax,
  qMin,
  qMax,
  activeSlot,
  canUndo,
  canRedo,
  lang,
  onSelectSlot,
  onUndo,
  onRedo,
  onAutoPreamp,
  onPreampChange,
  onImport,
  onExport,
  onSelectBand,
  onChangeBand,
  onResetBand,
}: PeqTableCardProps) {
  return (
    <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#261F16] flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-[#F3EFE6]">
          {lang === "vi" ? `Parametric EQ ${bands.length} băng tần` : `${bands.length}-Band Parametric EQ`}
        </h2>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-md bg-[#120F0A] border border-[#2A2218] p-0.5">
            {(["A", "B", "C", "D"] as const).map((slot) => (
              <button
                key={slot}
                onClick={() => onSelectSlot(slot)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                  activeSlot === slot
                    ? "bg-[#2C2418] text-[#F5B82E] font-semibold"
                    : "text-[#7D7364] hover:text-[#D8CEBE]"
                }`}
              >
                {slot}
              </button>
            ))}
          </div>

          <button
            disabled={!canUndo}
            onClick={onUndo}
            className="p-1 rounded hover:bg-[#241E15] text-[#9B9080] disabled:opacity-30 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            disabled={!canRedo}
            onClick={onRedo}
            className="p-1 rounded hover:bg-[#241E15] text-[#9B9080] disabled:opacity-30 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onAutoPreamp}
            className="px-2 py-1 rounded border border-[#32281C] bg-[#14100B] text-[11px] text-[#C8BBA6] hover:text-[#F5B82E] cursor-pointer"
          >
            Auto-Preamp
          </button>

          <button
            onClick={onImport}
            className="flex items-center gap-1 px-2 py-1 rounded border border-[#32281C] bg-[#14100B] text-[11px] text-[#C8BBA6] hover:text-[#F3EFE6] cursor-pointer"
          >
            <Upload className="w-3 h-3" /> Import
          </button>
          <button
            onClick={onExport}
            className="flex items-center gap-1 px-2 py-1 rounded border border-[#32281C] bg-[#14100B] text-[11px] text-[#C8BBA6] hover:text-[#F3EFE6] cursor-pointer"
          >
            <Download className="w-3 h-3" /> Export
          </button>

          <div className="flex items-center gap-2 pl-1">
            <span className="text-[#8E8272]">Preamp:</span>
            <input
              type="range"
              min={preampMin}
              max={preampMax}
              step={1}
              value={preampDb}
              onChange={(e) => onPreampChange(parseInt(e.target.value, 10))}
              className="hifi-slider w-16"
            />
            <span className="font-mono font-semibold text-[#F5B82E] tabular-nums w-12 text-right">
              {preampDb.toFixed(1)}
            </span>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-[#7D7364] border-b border-[#251E15]">
            <tr>
              <th className="py-2 px-4 text-left w-14">#</th>
              <th className="py-2 px-2 text-center w-16">{lang === "vi" ? "Bật" : "On"}</th>
              <th className="py-2 px-2 text-left w-28">{lang === "vi" ? "Loại" : "Type"}</th>
              <th className="py-2 px-2 text-left w-32">{lang === "vi" ? "Tần số (Hz)" : "Freq (Hz)"}</th>
              <th className="py-2 px-2 text-left w-32">Gain (dB)</th>
              <th className="py-2 px-2 text-left w-28">Q</th>
              <th className="py-2 px-3 text-center w-14">Reset</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#231D15] font-mono tabular-nums">
            {bands.map((b, i) => {
              const sel = i === selectedIdx;
              return (
                <tr
                  key={b.index}
                  onClick={() => onSelectBand(i)}
                  className={`transition cursor-pointer ${
                    sel ? "bg-[#241E15]" : "hover:bg-[#201A12]"
                  } ${!b.enabled ? "opacity-45" : ""}`}
                >
                  <td className="py-1.5 px-4 text-[#A89C8A] font-medium">
                    <span className={sel ? "text-[#F5B82E]" : ""}>{i + 1}</span>
                  </td>
                  <td className="py-1.5 px-2 text-center">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeBand(i, { enabled: !b.enabled }, true);
                      }}
                      className={`w-7 h-4 rounded-full relative transition cursor-pointer ${
                        b.enabled ? "bg-[#F5B82E]" : "bg-[#2E271E]"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-3 h-3 rounded-full transition-all ${
                          b.enabled ? "left-3.5 bg-[#120F0A]" : "left-0.5 bg-[#C8BBA6]"
                        }`}
                      />
                    </button>
                  </td>
                  <td className="py-1.5 px-2">
                    <select
                      value={b.filter_type}
                      onChange={(e) =>
                        onChangeBand(i, { filter_type: e.target.value as FilterType }, true)
                      }
                      className="w-20 px-2 py-1 rounded bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none focus:border-[#F5B82E]/70"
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
                      value={Math.round(b.freq_hz)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) {
                          onChangeBand(i, { freq_hz: Math.min(Math.max(v, 20), 20000) }, true);
                        }
                      }}
                      className="w-24 px-2 py-1 rounded bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none focus:border-[#F5B82E]/70"
                    />
                  </td>
                  <td className="py-1.5 px-2">
                    <input
                      type="number"
                      min={gainMin}
                      max={gainMax}
                      step={0.1}
                      value={b.gain_db}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) {
                          onChangeBand(
                            i,
                            { gain_db: Math.round(Math.min(Math.max(v, gainMin), gainMax) * 10) / 10 },
                            true
                          );
                        }
                      }}
                      className={`w-20 px-2 py-1 rounded bg-[#100D09] border border-[#2B2319] outline-none focus:border-[#F5B82E]/70 ${
                        Math.abs(b.gain_db) > 0.05 ? "text-[#F5B82E]" : "text-[#C8BBA6]"
                      }`}
                    />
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
                          onChangeBand(
                            i,
                            { q: Math.round(Math.min(Math.max(v, qMin), qMax) * 100) / 100 },
                            true
                          );
                        }
                      }}
                      className="w-20 px-2 py-1 rounded bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none focus:border-[#F5B82E]/70"
                    />
                  </td>
                  <td className="py-1.5 px-3 text-center">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onResetBand(i);
                      }}
                      className="p-1 rounded text-[#7D7364] hover:text-[#F5B82E] cursor-pointer"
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
    </section>
  );
}
