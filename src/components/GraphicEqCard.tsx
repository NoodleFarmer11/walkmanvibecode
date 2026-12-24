import React, { useRef } from "react";
import { Redo2, Undo2 } from "lucide-react";
import { PeqBand } from "../types";

interface GraphicEqCardProps {
  bands: PeqBand[];
  preampDb: number;
  preampMin: number;
  preampMax: number;
  gainMin: number;
  gainMax: number;
  activeSlot: "A" | "B" | "C" | "D";
  canUndo: boolean;
  canRedo: boolean;
  bassTilt: number;
  trebleTilt: number;
  lang: "vi" | "en";
  onSelectSlot: (slot: "A" | "B" | "C" | "D") => void;
  onUndo: () => void;
  onRedo: () => void;
  onAutoPreamp: () => void;
  onPreampChange: (val: number) => void;
  onTiltChange: (bass: number, treble: number) => void;
  onResetTilt: () => void;
  onChangeBand: (idx: number, patch: Partial<PeqBand>, commitHistory?: boolean) => void;
  onResetBand: (idx: number) => void;
}

function fmtFreq(f: number): string {
  return f >= 1000 ? `${Math.round(f / 100) / 10}k` : `${Math.round(f)}`;
}

function fmtGain(g: number): string {
  if (Math.abs(g) < 0.05) return "0";
  const rounded = Math.round(g * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

interface VerticalFaderProps {
  band: PeqBand;
  gainMin: number;
  gainMax: number;
  onChange: (gain: number, commit: boolean) => void;
  onReset: () => void;
}

function VerticalFader({ band, gainMin, gainMax, onChange, onReset }: VerticalFaderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const rangeMin = -12;
  const rangeMax = 12;

  const clientYToGain = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return band.gain_db;
    const rect = el.getBoundingClientRect();
    const t = Math.min(Math.max((clientY - rect.top) / rect.height, 0), 1);
    const raw = rangeMax - t * (rangeMax - rangeMin);
    const snapped = Math.round(raw * 2) / 2; // crisp 0.5 dB tactile step
    return Math.min(Math.max(snapped, gainMin), gainMax);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onChange(clientYToGain(e.clientY), false);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    onChange(clientYToGain(e.clientY), false);
  };

  const handlePointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onChange(band.gain_db, true);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.shiftKey ? 0.1 : 0.5;
    const next = Math.round((band.gain_db + (e.deltaY < 0 ? step : -step)) * 10) / 10;
    onChange(Math.min(Math.max(next, gainMin), gainMax), true);
  };

  const val = band.enabled ? band.gain_db : 0;
  const pct = ((rangeMax - val) / (rangeMax - rangeMin)) * 100;
  const zeroPct = 50;
  const fillTop = Math.min(pct, zeroPct);
  const fillHeight = Math.abs(pct - zeroPct);

  return (
    <div className="flex flex-col items-center gap-2.5 select-none h-full min-h-[200px]">
      <span
        className={`text-xs font-mono tabular-nums font-medium shrink-0 ${
          Math.abs(val) < 0.05 ? "text-[#A89C8A]" : "text-[#F5B82E]"
        }`}
      >
        {fmtGain(val)}
      </span>

      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={onReset}
        title={`${fmtFreq(band.freq_hz)} Hz • ${fmtGain(val)} dB (Double-click reset)`}
        className="relative w-9 flex-1 min-h-[155px] max-h-[340px] flex justify-center cursor-ns-resize touch-none"
      >
        {/* Recessed track slot */}
        <div className="relative w-[7px] h-full rounded-full bg-[#090705] border border-[#231D14]">
          {/* Subtle 0 dB center notch */}
          <div className="absolute left-1/2 -translate-x-1/2 top-1/2 -translate-y-1/2 w-3.5 h-px bg-[#3E3324]" />

          {/* Warm gold fill from 0 dB center to cap */}
          {fillHeight > 0.2 && (
            <div
              className="absolute left-0 right-0 rounded-full bg-[#D9A126]"
              style={{ top: `${fillTop}%`, height: `${fillHeight}%` }}
            />
          )}
        </div>

        {/* Tactile brushed off-white horizontal fader cap */}
        <div
          className="fader-cap absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-3.5 rounded-[3px] pointer-events-none"
          style={{ top: `${pct}%` }}
        />
      </div>

      <span className="text-[11px] font-mono text-[#7D7364]">{fmtFreq(band.freq_hz)}</span>
    </div>
  );
}

export default function GraphicEqCard({
  bands,
  preampDb,
  preampMin,
  preampMax,
  gainMin,
  gainMax,
  activeSlot,
  canUndo,
  canRedo,
  bassTilt,
  trebleTilt,
  lang,
  onSelectSlot,
  onUndo,
  onRedo,
  onAutoPreamp,
  onPreampChange,
  onTiltChange,
  onResetTilt,
  onChangeBand,
  onResetBand,
}: GraphicEqCardProps) {
  return (
    <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-4 flex flex-col gap-3.5 flex-1 min-h-[260px]">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <h2 className="text-[15px] font-semibold text-[#F3EFE6] tracking-tight">
          {lang === "vi" ? `Graphic EQ ${bands.length} băng tần` : `${bands.length}-Band Graphic EQ`}
        </h2>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* Compact 4-slot A/B/C/D */}
          <div className="inline-flex rounded-md bg-[#120F0A] border border-[#2A2218] p-0.5">
            {(["A", "B", "C", "D"] as const).map((slot) => (
              <button
                key={slot}
                onClick={() => onSelectSlot(slot)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono transition cursor-pointer ${
                  activeSlot === slot
                    ? "bg-[#2C2418] text-[#F5B82E] font-semibold"
                    : "text-[#7D7364] hover:text-[#D8CEBE]"
                }`}
              >
                {slot}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              disabled={!canUndo}
              onClick={onUndo}
              className="p-1 rounded hover:bg-[#241E15] text-[#9B9080] disabled:opacity-30 cursor-pointer"
              title="Undo"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              disabled={!canRedo}
              onClick={onRedo}
              className="p-1 rounded hover:bg-[#241E15] text-[#9B9080] disabled:opacity-30 cursor-pointer"
              title="Redo"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={onAutoPreamp}
            className="text-[11px] px-2 py-1 rounded border border-[#32281C] bg-[#14100B] text-[#C8BBA6] hover:text-[#F5B82E] hover:border-[#5C4820] transition cursor-pointer"
          >
            Auto-Preamp
          </button>

          <div className="flex items-center gap-2">
            <span className="text-[#8E8272]">Preamp:</span>
            <input
              type="range"
              min={preampMin}
              max={preampMax}
              step={1}
              value={preampDb}
              onChange={(e) => onPreampChange(parseInt(e.target.value, 10))}
              className="hifi-slider w-20"
            />
            <span className="font-mono font-semibold text-[#F5B82E] tabular-nums w-14 text-right">
              {preampDb.toFixed(1)} dB
            </span>
          </div>
        </div>
      </div>

      {/* ONE clean physical mixer row that scales smoothly on maximize */}
      <div
        className="grid gap-2 pt-1 pb-1 flex-1 min-h-[180px]"
        style={{ gridTemplateColumns: `repeat(${bands.length}, minmax(0, 1fr))` }}
      >
        {bands.map((b, i) => (
          <VerticalFader
            key={b.index}
            band={b}
            gainMin={gainMin}
            gainMax={gainMax}
            onChange={(gain, commit) => onChangeBand(i, { gain_db: gain, enabled: true }, commit)}
            onReset={() => onResetBand(i)}
          />
        ))}
      </div>

      {/* Quick Bass / Treble Tilt Macros */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#261F16] text-[11px] shrink-0">
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2">
            <span className="text-[#8E8272]">Sub-Bass</span>
            <input
              type="range"
              min={-4}
              max={4}
              step={0.5}
              value={bassTilt}
              onChange={(e) => onTiltChange(parseFloat(e.target.value), trebleTilt)}
              className="hifi-slider w-24"
            />
            <span className={`font-mono tabular-nums w-11 ${Math.abs(bassTilt) > 0.05 ? "text-[#F5B82E]" : "text-[#7D7364]"}`}>
              {bassTilt > 0 ? `+${bassTilt.toFixed(1)}` : bassTilt.toFixed(1)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[#8E8272]">Air / Treble</span>
            <input
              type="range"
              min={-4}
              max={4}
              step={0.5}
              value={trebleTilt}
              onChange={(e) => onTiltChange(bassTilt, parseFloat(e.target.value))}
              className="hifi-slider w-24"
            />
            <span className={`font-mono tabular-nums w-11 ${Math.abs(trebleTilt) > 0.05 ? "text-[#F5B82E]" : "text-[#7D7364]"}`}>
              {trebleTilt > 0 ? `+${trebleTilt.toFixed(1)}` : trebleTilt.toFixed(1)}
            </span>
          </div>
        </div>

        {(Math.abs(bassTilt) > 0.05 || Math.abs(trebleTilt) > 0.05) && (
          <button
            onClick={onResetTilt}
            className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#14100B] border border-[#32281C] text-[#C8BBA6] hover:text-[#F5B82E] cursor-pointer"
          >
            Reset Tilt
          </button>
        )}
      </div>
    </section>
  );
}
