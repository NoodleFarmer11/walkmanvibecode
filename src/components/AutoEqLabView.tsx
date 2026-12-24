import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Play, Square, Upload } from "lucide-react";
import { AutoEqMatchResult, PeqBand, StarterIem, TargetCurve } from "../types";

interface AutoEqLabViewProps {
  lang: "vi" | "en";
  onApplyMatched: (bands: PeqBand[], preampDb: number, label: string) => void;
  onDropNotch: (freqHz: number) => void;
  onSetHardwarePreset?: (filterIdx: number, workModeIdx: number) => void;
}

export default function AutoEqLabView({
  lang,
  onApplyMatched,
  onDropNotch,
  onSetHardwarePreset,
}: AutoEqLabViewProps) {
  const [targets, setTargets] = useState<TargetCurve[]>([]);
  const [iems, setIems] = useState<StarterIem[]>([]);
  const [selectedIem, setSelectedIem] = useState("moondrop-chu-ii");
  const [selectedTarget, setSelectedTarget] = useState("harman-ie-2019");
  const [rawFrText, setRawFrText] = useState<string | null>(null);
  const [rawFrLabel, setRawFrLabel] = useState<string | null>(null);
  const [bassTilt, setBassTilt] = useState(0);
  const [trebleTilt, setTrebleTilt] = useState(0);
  const [matchResult, setMatchResult] = useState<AutoEqMatchResult | null>(null);
  const [matching, setMatching] = useState(false);

  // WebAudio Acoustic Lab state
  const [sweepFreq, setSweepFreq] = useState(7420);
  const [playingMode, setPlayingMode] = useState<string | null>(null);
  const audioRef = useRef<{ ctx: AudioContext; osc?: OscillatorNode; src?: AudioBufferSourceNode; gain?: GainNode } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    (async () => {
      try {
        const [tg, im] = await Promise.all([
          invoke<TargetCurve[]>("list_autoeq_targets"),
          invoke<StarterIem[]>("list_starter_iems"),
        ]);
        setTargets(tg);
        setIems(im);
        if (tg.length > 0 && im.length > 0) {
          const res = await invoke<AutoEqMatchResult>("optimize_autoeq", {
            rawFrText: null,
            starterIemId: im[0].id,
            targetId: tg[0].id,
            bassTilt: 0,
            trebleTilt: 0,
          });
          setMatchResult(res);
        }
      } catch {
        /* ignore */
      }
    })();
    return () => stopAudio();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !matchResult) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 80) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = rect.width;
    const h = rect.height;
    const pad = { l: 36, r: 14, t: 12, b: 24 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    const fToX = (f: number) => pad.l + (Math.log(f / 20) / Math.log(1000)) * pw;
    const dbToY = (d: number) => pad.t + ((10 - d) / 20) * ph;

    ctx.fillStyle = "#14100B";
    ctx.fillRect(0, 0, w, h);

    ctx.font = "10px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].forEach((f) => {
      const x = Math.round(fToX(f)) + 0.5;
      ctx.strokeStyle = "#261F16";
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
      ctx.fillStyle = "#7D7364";
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, pad.t + ph + 6);
    });

    const plot = (pts: [number, number][], color: string, dash: number[] = [], lw = 2) => {
      ctx.save();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.beginPath();
      pts.forEach(([f, d], i) => {
        const x = fToX(Math.max(20, Math.min(20000, f)));
        const y = dbToY(Math.max(-10, Math.min(10, d)));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };

    plot(matchResult.raw_curve, "#9C7B5C", [], 1.6);
    plot(matchResult.target_curve, "rgba(243,239,230,0.55)", [5, 5], 1.5);
    plot(matchResult.eqd_curve, "#F5B82E", [], 2.2);
  }, [matchResult]);

  const runOptimize = async () => {
    setMatching(true);
    try {
      const res = await invoke<AutoEqMatchResult>("optimize_autoeq", {
        rawFrText,
        starterIemId: rawFrText ? null : selectedIem,
        targetId: selectedTarget,
        bassTilt,
        trebleTilt,
      });
      setMatchResult(res);
    } finally {
      setMatching(false);
    }
  };

  const loadFrFile = async () => {
    const path = await openDialog({
      multiple: false,
      filters: [{ name: "FR Measurement (.txt)", extensions: ["txt", "csv"] }],
    });
    if (!path || typeof path !== "string") return;
    const text = await invoke<string>("read_text_file", { path });
    setRawFrText(text);
    const name = path.split(/[\\/]/).pop() ?? "Custom FR";
    setRawFrLabel(name);
  };

  // ---- WebAudio API Synthesizer (safe -18 dBFS output limiter) ----
  const stopAudio = () => {
    if (audioRef.current) {
      try {
        audioRef.current.osc?.stop();
        audioRef.current.src?.stop();
        audioRef.current.ctx.close();
      } catch {
        /* ignore */
      }
      audioRef.current = null;
    }
    setPlayingMode(null);
  };

  const playSine = (freq: number) => {
    if (playingMode === "sine") {
      stopAudio();
      return;
    }
    stopAudio();
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.value = 0.12; // ~ -18 dBFS safe level
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    audioRef.current = { ctx, osc, gain };
    setPlayingMode("sine");
  };

  useEffect(() => {
    if (playingMode === "sine" && audioRef.current?.osc) {
      audioRef.current.osc.frequency.value = sweepFreq;
    }
  }, [sweepFreq, playingMode]);

  const playDreTail = () => {
    if (playingMode === "dre") {
      stopAudio();
      return;
    }
    stopAudio();
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 440;
    const now = ctx.currentTime;
    // Fade from -54 dBFS down to -90 dBFS repeatedly to expose CS43131 DRE crackling
    gain.gain.setValueAtTime(0.002, now);
    gain.gain.exponentialRampToValueAtTime(0.00003, now + 4.0);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(now + 4.2);
    osc.onended = () => setPlayingMode(null);
    audioRef.current = { ctx, osc, gain };
    setPlayingMode("dre");
  };

  const playNoise = (kind: "pink" | "white" | "left" | "right" | "phase") => {
    if (playingMode === kind) {
      stopAudio();
      return;
    }
    stopAudio();
    const ctx = new AudioContext();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const lData = buf.getChannelData(0);
    const rData = buf.getChannelData(1);

    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      let sample = w;
      if (kind !== "white") {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.04;
        b6 = w * 0.115926;
      } else {
        sample = w * 0.08;
      }
      lData[i] = kind === "right" ? 0 : sample;
      rData[i] = kind === "left" ? 0 : kind === "phase" ? -sample : sample;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(ctx.destination);
    src.start();
    audioRef.current = { ctx, src };
    setPlayingMode(kind);
  };

  return (
    <div className="space-y-4">
      {/* Top Card: AutoEQ Target Matcher */}
      <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#F3EFE6]">AutoEQ Target Matcher</h2>
            <p className="text-xs text-[#8E8272]">
              {lang === "vi"
                ? "Tối ưu 10 band PEQ bằng Rust theo đúng giới hạn phần cứng TRN Black Pearl"
                : "Pure-Rust 10-band optimizer constrained to TRN Black Pearl hardware limits"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={rawFrText ? "__custom__" : selectedIem}
              onChange={(e) => {
                setRawFrText(null);
                setRawFrLabel(null);
                setSelectedIem(e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
            >
              {rawFrLabel && <option value="__custom__">{rawFrLabel}</option>}
              {iems.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>

            <button
              onClick={loadFrFile}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#14100B] border border-[#2B2319] text-[#C8BBA6] hover:text-[#F3EFE6] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> FR .txt
            </button>

            <select
              value={selectedTarget}
              onChange={(e) => setSelectedTarget(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
            >
              {targets.map((tg) => (
                <option key={tg.id} value={tg.id}>
                  {tg.name}
                </option>
              ))}
            </select>

            <button
              disabled={matching}
              onClick={runOptimize}
              className="px-3.5 py-1.5 rounded-lg bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] font-semibold transition cursor-pointer disabled:opacity-50"
            >
              {matching
                ? lang === "vi"
                  ? "Đang tính..."
                  : "Fitting..."
                : lang === "vi"
                ? "Tự động khớp"
                : "Auto-Fit"}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_210px] gap-4 items-stretch">
          <div className="rounded-lg border border-[#261F16] bg-[#14100B] overflow-hidden h-[205px]">
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>

          <div className="flex flex-col justify-between gap-3 text-xs">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[#8E8272]">{lang === "vi" ? "Độ khớp" : "Match"}</span>
                <span className="font-mono text-base font-semibold text-[#F5B82E] tabular-nums">
                  {matchResult ? `${matchResult.match_score_pct.toFixed(1)}%` : "—"}
                </span>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#9B9080]">Bass Tilt</span>
                  <span className="font-mono text-[#F3EFE6]">{bassTilt > 0 ? `+${bassTilt}` : bassTilt} dB</span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={6}
                  step={0.5}
                  value={bassTilt}
                  onChange={(e) => setBassTilt(parseFloat(e.target.value))}
                  className="hifi-slider w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[#9B9080]">Treble Tilt</span>
                  <span className="font-mono text-[#F3EFE6]">{trebleTilt > 0 ? `+${trebleTilt}` : trebleTilt} dB</span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={6}
                  step={0.5}
                  value={trebleTilt}
                  onChange={(e) => setTrebleTilt(parseFloat(e.target.value))}
                  className="hifi-slider w-full"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-3 text-[10px] font-mono text-[#8E8272]">
                <span className="flex items-center gap-1"><span className="w-2.5 h-0.5 bg-[#9C7B5C]" />Raw</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-0.5 border-t border-dashed border-[#F3EFE6]/60" />Target</span>
                <span className="flex items-center gap-1"><span className="w-2.5 h-0.5 bg-[#F5B82E]" />EQ</span>
              </div>
              <button
                disabled={!matchResult}
                onClick={() =>
                  matchResult &&
                  onApplyMatched(matchResult.bands, matchResult.preamp_db, matchResult.target_name)
                }
                className="w-full py-2 rounded-lg bg-[#251E15] hover:bg-[#31281B] border border-[#4D3D22] text-[#F5B82E] font-medium transition cursor-pointer disabled:opacity-40"
              >
                {lang === "vi" ? "Nạp 10 band vào EQ" : "Load into EQ"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Card: Acoustic Lab */}
      <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-5 grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Resonance Hunter */}
        <div className="space-y-3">
          <div className="text-xs font-semibold text-[#F3EFE6]">
            {lang === "vi" ? "Dò đỉnh chói (Sine Sweep)" : "Resonance Hunter"}
          </div>
          <div className="text-xl font-mono font-semibold text-[#F5B82E] tabular-nums">
            {sweepFreq.toLocaleString()} Hz
          </div>
          <input
            type="range"
            min={200}
            max={16000}
            step={20}
            value={sweepFreq}
            onChange={(e) => setSweepFreq(parseInt(e.target.value, 10))}
            className="hifi-slider w-full"
          />
          <div className="flex gap-2 text-xs">
            <button
              onClick={() => playSine(sweepFreq)}
              className="flex-1 py-1.5 rounded-lg bg-[#14100B] border border-[#2E251B] text-[#F3EFE6] hover:border-[#F5B82E]/50 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {playingMode === "sine" ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              {playingMode === "sine" ? "Stop" : "Play (-18 dB)"}
            </button>
            <button
              onClick={() => onDropNotch(sweepFreq)}
              className="flex-1 py-1.5 rounded-lg bg-[#251E15] border border-[#4D3D22] text-[#F5B82E] hover:bg-[#31281B] cursor-pointer"
            >
              {lang === "vi" ? "Cắm Notch -4 dB" : "Drop Notch"}
            </button>
          </div>
        </div>

        {/* CS43131 DRE Diagnostic */}
        <div className="space-y-3 md:border-l md:border-[#261F16] md:pl-5">
          <div className="text-xs font-semibold text-[#F3EFE6]">
            {lang === "vi" ? "Test nhiễu DRE (CS43131)" : "CS43131 DRE Test"}
          </div>
          <p className="text-[11px] text-[#8E8272] leading-relaxed">
            {lang === "vi"
              ? "Phát âm suy giảm -54 → -90 dBFS để kiểm tra tiếng lách tách nền ở IEM nhạy."
              : "Plays a quiet -54 → -90 dBFS decay tail to spot CS43131 DRE artifacts."}
          </p>
          <button
            onClick={playDreTail}
            className="w-full py-1.5 rounded-lg bg-[#14100B] border border-[#2E251B] text-xs text-[#F3EFE6] hover:border-[#F5B82E]/50 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {playingMode === "dre" ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {lang === "vi" ? "Phát đuôi âm kiểm tra" : "Play Decay Tail"}
          </button>
          {onSetHardwarePreset && (
            <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
              <button
                onClick={() => onSetHardwarePreset(0, 0)}
                className="py-1 rounded bg-[#14100B] border border-[#2B2319] text-[#9B9080] hover:text-[#F3EFE6] cursor-pointer"
              >
                FAST-LL / Class-H
              </button>
              <button
                onClick={() => onSetHardwarePreset(4, 1)}
                className="py-1 rounded bg-[#251E15] border border-[#4D3D22] text-[#F5B82E] cursor-pointer"
              >
                NON-OS / Class-AB
              </button>
            </div>
          )}
        </div>

        {/* Noise & Channel Calibration */}
        <div className="space-y-3 md:border-l md:border-[#261F16] md:pl-5">
          <div className="text-xs font-semibold text-[#F3EFE6]">
            {lang === "vi" ? "Hiệu chuẩn kênh & Nhiễu" : "Noise & Calibration"}
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-xs">
            {(
              [
                { id: "pink", label: "Pink Noise" },
                { id: "white", label: "White Noise" },
                { id: "left", label: lang === "vi" ? "Kênh Trái" : "Left Only" },
                { id: "right", label: lang === "vi" ? "Kênh Phải" : "Right Only" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                onClick={() => playNoise(btn.id)}
                className={`py-1.5 rounded-lg border transition cursor-pointer ${
                  playingMode === btn.id
                    ? "bg-[#F5B82E] text-[#120F0A] border-[#F5B82E] font-semibold"
                    : "bg-[#14100B] border-[#2B2319] text-[#C8BBA6] hover:text-[#F3EFE6]"
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => playNoise("phase")}
            className={`w-full py-1.5 rounded-lg border text-xs transition cursor-pointer ${
              playingMode === "phase"
                ? "bg-[#F5B82E] text-[#120F0A] border-[#F5B82E] font-semibold"
                : "bg-[#14100B] border-[#2B2319] text-[#C8BBA6] hover:text-[#F3EFE6]"
            }`}
          >
            {lang === "vi" ? "Kiểm tra ngược pha (Out-of-Phase)" : "Out-of-Phase Check"}
          </button>
        </div>
      </section>
    </div>
  );
}
