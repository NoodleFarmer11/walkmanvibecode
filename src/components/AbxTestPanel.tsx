import { useState } from "react";
import { PeqBand, Preset } from "../types";

interface AbxTestPanelProps {
  presets: Preset[];
  slotA: { bands: PeqBand[]; preampDb: number };
  slotB: { bands: PeqBand[]; preampDb: number };
  onAudition: (bands: PeqBand[], preampDb: number) => void;
}

// Exact one-tailed binomial probability P(X >= k | n, p=0.5)
function binomialPValue(k: number, n: number): number {
  const comb = (nn: number, rr: number) => {
    let res = 1;
    for (let i = 1; i <= rr; i++) {
      res = (res * (nn - rr + i)) / i;
    }
    return res;
  };
  let sum = 0;
  for (let i = k; i <= n; i++) {
    sum += comb(n, i);
  }
  return sum / Math.pow(2, n);
}

export default function AbxTestPanel({ presets, slotA, slotB, onAudition }: AbxTestPanelProps) {
  const [pickA, setPickA] = useState("slot-a");
  const [pickB, setPickB] = useState("slot-b");
  const [trials, setTrials] = useState<5 | 10>(5);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [round, setRound] = useState(1);
  const [correct, setCorrect] = useState(0);
  const [secretX, setSecretX] = useState<"A" | "B">("A");
  const [activeAud, setActiveAud] = useState<"A" | "B" | "X" | null>(null);

  const resolve = (id: string) => {
    if (id === "slot-a") return slotA;
    if (id === "slot-b") return slotB;
    const p = presets.find((x) => x.id === id);
    return p ? { bands: p.bands, preampDb: p.preamp_db } : slotA;
  };

  const start = () => {
    setCorrect(0);
    setRound(1);
    setDone(false);
    setRunning(true);
    setSecretX(Math.random() < 0.5 ? "A" : "B");
    setActiveAud(null);
  };

  const audition = (which: "A" | "B" | "X") => {
    setActiveAud(which);
    const key = which === "X" ? secretX : which;
    const cfg = resolve(key === "A" ? pickA : pickB);
    onAudition(cfg.bands, cfg.preampDb);
  };

  const guess = (choice: "A" | "B") => {
    const isHit = choice === secretX;
    if (isHit) setCorrect((c) => c + 1);
    if (round >= trials) {
      setRunning(false);
      setDone(true);
      setActiveAud(null);
    } else {
      setRound((r) => r + 1);
      setSecretX(Math.random() < 0.5 ? "A" : "B");
      setActiveAud(null);
    }
  };

  const pVal = binomialPValue(correct, trials);

  return (
    <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-5 space-y-4 text-xs">
      <div>
        <h3 className="text-[15px] font-semibold text-[#F3EFE6]">Blind ABX Test</h3>
        <p className="text-[#8E8272] mt-0.5">
          Compare two EQ profiles without bias using live RAM switching (zero flash wear).
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-[#9B9080]">Profile A</label>
          <select
            disabled={running}
            value={pickA}
            onChange={(e) => setPickA(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6]"
          >
            <option value="slot-a">Editor Slot A</option>
            <option value="slot-b">Editor Slot B</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[#9B9080]">Profile B</label>
          <select
            disabled={running}
            value={pickB}
            onChange={(e) => setPickB(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6]"
          >
            <option value="slot-a">Editor Slot A</option>
            <option value="slot-b">Editor Slot B</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-[#9B9080]">Trials</label>
          <div className="grid grid-cols-2 gap-2">
            {([5, 10] as const).map((n) => (
              <button
                key={n}
                disabled={running}
                onClick={() => setTrials(n)}
                className={`py-2 rounded-lg border font-mono cursor-pointer ${
                  trials === n
                    ? "bg-[#F5B82E] text-[#120F0A] border-[#F5B82E] font-semibold"
                    : "bg-[#100D09] border-[#2B2319] text-[#C8BBA6]"
                }`}
              >
                {n} rounds
              </button>
            ))}
          </div>
        </div>
      </div>

      {!running ? (
        <button
          onClick={start}
          className="px-5 py-2 rounded-lg bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] font-semibold cursor-pointer"
        >
          {done ? "Run Again" : "Start Blind ABX"}
        </button>
      ) : (
        <div className="rounded-lg bg-[#13100B] border border-[#261F16] p-4 space-y-4">
          <div className="flex justify-between font-mono text-[#9B9080]">
            <span>
              Round <strong className="text-[#F3EFE6]">{round}</strong> / {trials}
            </span>
            <span>Score so far: {correct}</span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {(["A", "B", "X"] as const).map((w) => (
              <button
                key={w}
                onClick={() => audition(w)}
                className={`py-3 rounded-lg border font-semibold cursor-pointer transition ${
                  activeAud === w
                    ? "bg-[#F5B82E] text-[#120F0A] border-[#F5B82E]"
                    : "bg-[#1A1610] border-[#2E251B] text-[#F3EFE6] hover:border-[#F5B82E]/50"
                }`}
              >
                Listen {w}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              onClick={() => guess("A")}
              className="py-2.5 rounded-lg bg-[#251E15] hover:bg-[#31281B] border border-[#4D3D22] text-[#F5B82E] font-semibold cursor-pointer"
            >
              X is A
            </button>
            <button
              onClick={() => guess("B")}
              className="py-2.5 rounded-lg bg-[#251E15] hover:bg-[#31281B] border border-[#4D3D22] text-[#F5B82E] font-semibold cursor-pointer"
            >
              X is B
            </button>
          </div>
        </div>
      )}

      {done && (
        <div className="rounded-lg bg-[#13100B] border border-[#3E3220] p-4 flex items-center justify-between">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-[#F3EFE6]">
              Result: {correct} / {trials} ({Math.round((correct / trials) * 100)}%)
            </div>
            <div className="text-[11px] text-[#9B9080]">
              {pVal < 0.05
                ? "Statistically significant difference detected (p < 0.05)."
                : "Not statistically conclusive — differences may be subtle."}
            </div>
          </div>
          <span className="font-mono text-sm font-semibold text-[#F5B82E]">
            p = {pVal.toFixed(3)}
          </span>
        </div>
      )}
    </section>
  );
}
