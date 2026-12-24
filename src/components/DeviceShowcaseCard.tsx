import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import trnBlackPearlImg from "../assets/trn-black-pearl.png";
import { AudioEndpointInfo, DeviceFullState } from "../types";

interface DeviceShowcaseCardProps {
  state: DeviceFullState | null;
  endpoint: AudioEndpointInfo | null;
  vuL: number;
  vuR: number;
  lang: "en" | "vi";
  onLaunchSim: () => void;
  onOpenSoundSettings: () => void;
}

export default function DeviceShowcaseCard({
  state,
  endpoint,
  vuL,
  vuR,
  lang,
  onLaunchSim,
  onOpenSoundSettings,
}: DeviceShowcaseCardProps) {
  const [showSerial, setShowSerial] = useState(false);

  const serialText = state
    ? showSerial
      ? state.serial
      : state.serial.length > 6
      ? `${state.serial.slice(0, 4)}••••`
      : "••••"
    : "";

  const isTrn = !state || state.profile.id === "trn-black-pearl";
  const formatBadge = endpoint
    ? `${endpoint.bits_per_sample}-bit · ${(endpoint.sample_rate_hz / 1000).toFixed(
        endpoint.sample_rate_hz % 1000 === 0 ? 0 : 1
      )} kHz · PCM`
    : null;

  return (
    <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-4 flex flex-col items-center justify-between flex-1 min-h-0 overflow-hidden gap-2.5">
      {/* Studio Product Showcase */}
      <div className="relative flex-1 min-h-[108px] w-full flex items-center justify-center overflow-hidden px-3 py-1">
        {isTrn ? (
          <img
            src={trnBlackPearlImg}
            alt="TRN Black Pearl Dual CS43131"
            draggable={false}
            className="h-full w-auto max-w-full max-h-[190px] object-contain drop-shadow-[0_14px_22px_rgba(0,0,0,0.68)] select-none"
          />
        ) : (
          <div className="w-32 h-20 rounded-xl bg-[#120F0B] border border-[#342A1E] flex flex-col items-center justify-center gap-1 shadow-xl">
            <span className="text-[10px] font-mono text-[#7D7364]">WALKPLAY DAC</span>
            <span className="text-xs font-semibold text-[#F5B82E]">{state?.profile.vendor}</span>
          </div>
        )}
      </div>

      {/* Centered Model Identity & Live Audio Format */}
      <div className="shrink-0 relative z-10 text-center space-y-1 w-full">
        <div className="text-sm font-semibold text-[#F3EFE6] tracking-tight">
          {state ? state.profile.name : "TRN Black Pearl"}
        </div>

        {state ? (
          <button
            onClick={() => setShowSerial((v) => !v)}
            className="text-[11px] font-mono text-[#8A7F6E] hover:text-[#D8CEBE] transition cursor-pointer"
            title={lang === "vi" ? "Bấm để ẩn/hiện Serial" : "Click to toggle Serial"}
          >
            FW {state.firmware_version} &middot; S/N {serialText}
            {state.is_simulator ? " · SIM" : ""}
          </button>
        ) : (
          <div className="space-y-2 pt-0.5">
            <div className="text-[11px] text-[#7D7364]">
              {lang === "vi" ? "Cắm tai nghe trước khi kết nối USB" : "Plug headphones before USB"}
            </div>
            <button
              onClick={onLaunchSim}
              className="px-3.5 py-1.5 rounded-md text-[11px] font-medium bg-[#251E15] hover:bg-[#31281B] text-[#F5B82E] border border-[#3E3220] transition cursor-pointer"
            >
              {lang === "vi" ? "Mở chế độ giả lập" : "Launch Simulator"}
            </button>
          </div>
        )}

        {formatBadge && (
          <div className="flex items-center justify-center gap-2 pt-1">
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#120F0A] border border-[#2B2319] text-[#C8BBA6]">
              {formatBadge}
            </span>
            <button
              onClick={onOpenSoundSettings}
              title={lang === "vi" ? "Mở Cài đặt âm thanh Windows" : "Open Windows Sound Settings"}
              className="p-1 rounded bg-[#120F0A] border border-[#2B2319] text-[#8A7F6E] hover:text-[#F5B82E] transition cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Subtle stereo level bar */}
      <div className="w-full space-y-1 pt-1">
        <div className="h-[2px] w-full rounded-full bg-[#0A0806] overflow-hidden">
          <div
            className="h-full bg-[#F5B82E]/85 transition-all duration-75"
            style={{ width: `${Math.min(100, Math.round(vuL * 100))}%` }}
          />
        </div>
        <div className="h-[2px] w-full rounded-full bg-[#0A0806] overflow-hidden">
          <div
            className="h-full bg-[#F5B82E]/85 transition-all duration-75"
            style={{ width: `${Math.min(100, Math.round(vuR * 100))}%` }}
          />
        </div>
      </div>
    </section>
  );
}
