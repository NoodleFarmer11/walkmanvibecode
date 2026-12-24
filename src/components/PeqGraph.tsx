import React, { useEffect, useRef, useState } from "react";
import { rbjMagnitudeDb, totalMagnitudeDb } from "../dsp";
import { FilterType, PeqBand, Preset } from "../types";

interface PeqGraphProps {
  bands: PeqBand[];
  preampDb: number;
  selectedIdx: number;
  bypassed: boolean;
  fftBins?: number[];
  showFft: boolean;
  showTarget: boolean;
  abOverlay?: { bands: PeqBand[]; preampDb: number } | null;
  presets?: Preset[];
  comparePresetId?: string | null;
  onSelectComparePreset?: (id: string | null) => void;
  targetCurve?: [number, number][];
  gainMin: number;
  gainMax: number;
  qMin: number;
  qMax: number;
  onToggleFft: () => void;
  onToggleTarget: () => void;
  onSelectBand: (idx: number) => void;
  onChangeBand: (idx: number, patch: Partial<PeqBand>, commitHistory?: boolean) => void;
  onResetBand: (idx: number) => void;
}

const MIN_F = 20;
const MAX_F = 20000;
const MIN_DB = -12;
const MAX_DB = 12;
const FREQ_TICKS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const DB_TICKS = [-12, -6, 0, 6, 12];

function fmtFreq(f: number): string {
  return f >= 1000 ? `${f / 1000}k` : `${f}`;
}

export default function PeqGraph({
  bands,
  preampDb,
  selectedIdx,
  bypassed,
  fftBins,
  showFft,
  showTarget,
  abOverlay,
  presets,
  comparePresetId,
  onSelectComparePreset,
  targetCurve,
  gainMin,
  gainMax,
  qMin,
  qMax,
  onToggleFft,
  onToggleTarget,
  onSelectBand,
  onChangeBand,
  onResetBand,
}: PeqGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{
    idx: number;
    startX: number;
    startY: number;
    startF: number;
    startG: number;
  } | null>(null);
  const [size, setSize] = useState({ w: 800, h: 250 });
  const [menu, setMenu] = useState<{ x: number; y: number; idx: number } | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const pad = { left: 40, right: 18, top: 14, bottom: 26 };

  const fToX = (f: number, w: number) =>
    pad.left + (Math.log(f / MIN_F) / Math.log(MAX_F / MIN_F)) * (w - pad.left - pad.right);
  const xToF = (x: number, w: number) => {
    const t = Math.min(Math.max((x - pad.left) / (w - pad.left - pad.right), 0), 1);
    return MIN_F * Math.pow(MAX_F / MIN_F, t);
  };
  const dbToY = (db: number, h: number) =>
    pad.top + ((MAX_DB - db) / (MAX_DB - MIN_DB)) * (h - pad.top - pad.bottom);
  const yToDb = (y: number, h: number) => {
    const t = Math.min(Math.max((y - pad.top) / (h - pad.top - pad.bottom), 0), 1);
    return MAX_DB - t * (MAX_DB - MIN_DB);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 120 && rect.height > 100) {
        setSize({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const { w, h } = size;
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    ctx.fillStyle = "#1A1610";
    ctx.fillRect(0, 0, w, h);

    // Subtle matte hairline grid matching reference
    ctx.font = "11px Inter, 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const f of FREQ_TICKS) {
      const x = Math.round(fToX(f, w)) + 0.5;
      ctx.strokeStyle = "#2A2319";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
      ctx.fillStyle = "#7D7364";
      ctx.fillText(fmtFreq(f), x, pad.top + plotH + 8);
    }

    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const db of DB_TICKS) {
      const y = Math.round(dbToY(db, h)) + 0.5;
      ctx.strokeStyle = db === 0 ? "#3A3022" : "#241E15";
      ctx.lineWidth = db === 0 ? 1.1 : 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
      ctx.fillStyle = db === 0 ? "#A89C8A" : "#756B5C";
      ctx.fillText(`${db}`, pad.left - 10, y);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.left, pad.top, plotW, plotH);
    ctx.clip();

    const zeroY = dbToY(0, h);

    // Optional live WASAPI FFT spectrum (whisper-soft warm gold bars)
    if (showFft && fftBins && fftBins.length > 0) {
      const bw = plotW / fftBins.length;
      for (let i = 0; i < fftBins.length; i++) {
        const val = Math.min(Math.max(fftBins[i], 0), 1);
        const bh = val * plotH * 0.78;
        ctx.fillStyle = "rgba(245, 184, 46, 0.085)";
        ctx.fillRect(pad.left + i * bw + 1, pad.top + plotH - bh, Math.max(1, bw - 2), bh);
      }
    }

    // Optional Target Curve overlay (subtle dashed ivory)
    if (showTarget && targetCurve && targetCurve.length >= 2) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(243, 239, 230, 0.42)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      targetCurve.forEach(([f, d], i) => {
        const x = fToX(f, w);
        const y = dbToY(d, h);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Optional A/B ghost curve
    if (abOverlay) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(180, 165, 140, 0.45)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const samples = Math.max(180, Math.floor(plotW / 3));
      for (let i = 0; i <= samples; i++) {
        const x = pad.left + (i / samples) * plotW;
        const f = xToF(x, w);
        const y = dbToY(totalMagnitudeDb(abOverlay.bands, abOverlay.preampDb, f), h);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Optional Preset Compare overlay (muted sage dashed curve)
    const comparePreset = comparePresetId
      ? presets?.find((p) => p.id === comparePresetId)
      : undefined;
    if (comparePreset) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "rgba(136, 194, 135, 0.72)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const samples = Math.max(180, Math.floor(plotW / 3));
      for (let i = 0; i <= samples; i++) {
        const x = pad.left + (i / samples) * plotW;
        const f = xToF(x, w);
        const y = dbToY(totalMagnitudeDb(comparePreset.bands, comparePreset.preamp_db, f), h);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Selected band subtle response
    const sel = bands[selectedIdx];
    if (sel && sel.enabled && !bypassed && Math.abs(sel.gain_db) > 0.05) {
      const samples = Math.max(180, Math.floor(plotW / 3));
      ctx.beginPath();
      ctx.moveTo(pad.left, zeroY);
      for (let i = 0; i <= samples; i++) {
        const x = pad.left + (i / samples) * plotW;
        const f = xToF(x, w);
        ctx.lineTo(x, dbToY(rbjMagnitudeDb(sel, f), h));
      }
      ctx.lineTo(pad.left + plotW, zeroY);
      ctx.closePath();
      ctx.fillStyle = "rgba(245, 184, 46, 0.06)";
      ctx.fill();
    }

    // Main smooth gold curve + warm translucent fill to 0 dB (matching reference)
    const samples = Math.max(240, Math.floor(plotW / 2));
    const effectiveBands = bypassed ? [] : bands;
    const effectivePreamp = bypassed ? 0 : preampDb;
    const pts: Array<{ x: number; y: number; db: number }> = [];
    let clipping = false;
    for (let i = 0; i <= samples; i++) {
      const x = pad.left + (i / samples) * plotW;
      const f = xToF(x, w);
      const db = totalMagnitudeDb(effectiveBands, effectivePreamp, f);
      if (db > 0.05) clipping = true;
      pts.push({ x, y: dbToY(db, h), db });
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, zeroY);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(pts[pts.length - 1].x, zeroY);
    ctx.closePath();
    ctx.fillStyle = bypassed ? "rgba(155,144,128,0.06)" : "rgba(245, 184, 46, 0.13)";
    ctx.fill();

    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = bypassed ? "#7D7262" : "#F5B82E";
    ctx.lineWidth = 2.3;
    ctx.stroke();

    // Subtle warning tint if curve exceeds 0 dB ceiling
    if (!bypassed && clipping) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(pad.left, pad.top, plotW, zeroY - pad.top);
      ctx.clip();
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = "#E06C5D";
      ctx.lineWidth = 2.3;
      ctx.stroke();
      ctx.restore();
    }

    // Hollow circular nodes matching reference screenshot
    bands.forEach((b, i) => {
      const cx = fToX(Math.min(Math.max(b.freq_hz, MIN_F), MAX_F), w);
      const cy = dbToY(bypassed ? 0 : b.gain_db, h);
      const active = i === selectedIdx || i === hoverIdx;

      if (active) {
        ctx.beginPath();
        ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(245, 184, 46, 0.18)";
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, active ? 5.2 : 4.2, 0, Math.PI * 2);
      ctx.fillStyle = b.enabled ? "#1A1610" : "#25201A";
      ctx.fill();
      ctx.lineWidth = active ? 2.2 : 1.8;
      ctx.strokeStyle = b.enabled ? (bypassed ? "#7D7262" : "#F5B82E") : "#584E40";
      ctx.stroke();
    });

    ctx.restore();
  }, [bands, preampDb, selectedIdx, bypassed, fftBins, showFft, showTarget, abOverlay, presets, comparePresetId, targetCurve, size, hoverIdx]);

  const hitTest = (x: number, y: number): number | null => {
    let best: number | null = null;
    let bestDist = 16 * 16;
    bands.forEach((b, i) => {
      const cx = fToX(b.freq_hz, size.w);
      const cy = dbToY(bypassed ? 0 : b.gain_db, size.h);
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return best;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setMenu(null);
    if (e.button === 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hitTest(x, y);
    if (hit !== null) {
      onSelectBand(hit);
      dragRef.current = {
        idx: hit,
        startX: x,
        startY: y,
        startF: bands[hit].freq_hz,
        startG: bands[hit].gain_db,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const drag = dragRef.current;
    if (!drag) {
      setHoverIdx(hitTest(x, y));
      return;
    }
    let nextF = xToF(x, size.w);
    let nextG = yToDb(y, size.h);
    if (e.shiftKey) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      nextF = xToF(fToX(drag.startF, size.w) + dx * 0.25, size.w);
      nextG = yToDb(dbToY(drag.startG, size.h) + dy * 0.25, size.h);
    }
    const clampedF = Math.round(Math.min(Math.max(nextF, MIN_F), MAX_F));
    const clampedG = Math.round(Math.min(Math.max(nextG, gainMin), gainMax) * 10) / 10;
    onChangeBand(drag.idx, { freq_hz: clampedF, gain_db: clampedG }, false);
  };

  const handlePointerUp = () => {
    if (dragRef.current) {
      const idx = dragRef.current.idx;
      dragRef.current = null;
      onChangeBand(idx, {}, true);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    const idx = hit !== null ? hit : selectedIdx;
    const b = bands[idx];
    if (!b) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    const nextQ = Math.round(Math.min(Math.max(b.q + delta, qMin), qMax) * 100) / 100;
    onChangeBand(idx, { q: nextQ }, true);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    if (hit !== null) onChangeBand(hit, { enabled: !bands[hit].enabled }, true);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = hitTest(x, y);
    if (hit !== null) {
      onSelectBand(hit);
      setMenu({ x, y, idx: hit });
    }
  };

  const selBand = bands[selectedIdx];
  let maxPeak = -99;
  for (let i = 0; i <= 120; i++) {
    const f = MIN_F * Math.pow(MAX_F / MIN_F, i / 120);
    const d = bypassed ? 0 : totalMagnitudeDb(bands, preampDb, f);
    if (d > maxPeak) maxPeak = d;
  }
  const peakOk = maxPeak <= 0.05;

  return (
    <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-4 flex flex-col gap-2 flex-[1.08] min-h-[250px]">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="uppercase tracking-wider text-[#9B9080] font-medium">GRAPH</span>
          {comparePresetId && (
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-[#88C287]">
              <span className="w-3 border-t border-dashed border-[#88C287]" />
              {presets?.find((p) => p.id === comparePresetId)?.name ?? "Compare"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          {presets && onSelectComparePreset && (
            <select
              value={comparePresetId ?? ""}
              onChange={(e) => onSelectComparePreset(e.target.value || null)}
              className="px-2 py-0.5 rounded border border-[#2B2319] bg-[#120F0A] text-[10px] font-mono text-[#C8BBA6] outline-none cursor-pointer max-w-[140px]"
              title="Overlay another preset on graph"
            >
              <option value="">Compare: Off</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={onToggleFft}
            className={`px-2 py-0.5 rounded border text-[10px] font-mono transition cursor-pointer ${
              showFft
                ? "border-[#5D4921] text-[#F5B82E] bg-[#282012]"
                : "border-[#2B2319] text-[#7D7262] hover:text-[#C8BBA6]"
            }`}
          >
            FFT
          </button>
          <button
            onClick={onToggleTarget}
            className={`px-2 py-0.5 rounded border text-[10px] font-mono transition cursor-pointer ${
              showTarget
                ? "border-[#5D4921] text-[#F3EFE6] bg-[#282012]"
                : "border-[#2B2319] text-[#7D7262] hover:text-[#C8BBA6]"
            }`}
          >
            Target
          </button>
          <span className="font-mono text-[#7D7262] tabular-nums">+12 / -12 dB</span>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full flex-1 min-h-[180px]">
        <canvas
          ref={canvasRef}
          style={{ width: size.w, height: size.h }}
          className={hoverIdx !== null || dragRef.current ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair"}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          onDoubleClick={handleDoubleClick}
          onContextMenu={handleContextMenu}
        />

        {menu && (
          <div
            style={{ left: Math.min(menu.x, size.w - 140), top: Math.min(menu.y, size.h - 130) }}
            className="absolute z-20 w-32 rounded-lg border border-[#32281D] bg-[#16120D] shadow-2xl py-1 text-xs"
            onMouseLeave={() => setMenu(null)}
          >
            {(["PK", "LSQ", "HSQ"] as FilterType[]).map((ft) => (
              <button
                key={ft}
                onClick={() => {
                  onChangeBand(menu.idx, { filter_type: ft }, true);
                  setMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[#231D15] text-[#F3EFE6] flex items-center justify-between cursor-pointer"
              >
                <span>{ft}</span>
                {bands[menu.idx]?.filter_type === ft && (
                  <span className="text-[#F5B82E]">•</span>
                )}
              </button>
            ))}
            <div className="my-1 h-px bg-[#2B2319]" />
            <button
              onClick={() => {
                onResetBand(menu.idx);
                setMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[#2E1A18] text-[#E88B84] cursor-pointer"
            >
              Reset #{menu.idx + 1}
            </button>
          </div>
        )}
      </div>

      {/* Compact Active Band & Headroom Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#261F16] text-[11px] font-mono text-[#8A7F6E] shrink-0">
        {selBand ? (
          <div className="flex items-center gap-2.5 tabular-nums">
            <span className="text-[#F5B82E] font-semibold">Band #{selBand.index + 1}</span>
            <span className="text-[#D8CEBE]">{selBand.filter_type}</span>
            <span>{Math.round(selBand.freq_hz)} Hz</span>
            <span className={Math.abs(selBand.gain_db) > 0.05 ? "text-[#F5B82E]" : "text-[#A89C8A]"}>
              {selBand.gain_db > 0 ? `+${selBand.gain_db.toFixed(1)}` : selBand.gain_db.toFixed(1)} dB
            </span>
            <span>Q {selBand.q.toFixed(2)}</span>
          </div>
        ) : (
          <span />
        )}
        <span className={peakOk ? "text-[#84EB5E]" : "text-[#E06C5D]"}>
          {peakOk ? `Headroom OK (${maxPeak.toFixed(1)} dB)` : `Clipping (+${maxPeak.toFixed(1)} dB)`}
        </span>
      </div>
    </section>
  );
}
