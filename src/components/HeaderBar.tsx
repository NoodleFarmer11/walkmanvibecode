import { useEffect, useRef, useState } from "react";
import { ChevronDown, RefreshCw, Unplug, Usb } from "lucide-react";
import { DeviceFullState, DeviceProfile, DiscoveredDevice } from "../types";

export type StudioTab = "peq" | "graphic" | "community" | "lab" | "dac";

interface HeaderBarProps {
  tab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  profiles: DeviceProfile[];
  discovered: DiscoveredDevice[];
  activeState: DeviceFullState | null;
  activePresetName: string;
  dirtyFlash: boolean;
  flashing: boolean;
  flashStatus: "idle" | "verified" | "mismatch";
  onScan: () => void;
  onConnectReal: (dev: DiscoveredDevice) => void;
  onConnectSim: (profileId: string) => void;
  onDisconnect: () => void;
  onRefresh: () => void;
  onSimulateReplug: () => void;
  onOpenPresetModal: () => void;
  onApplyFlash: () => void;
  lang: "en" | "vi";
}

export default function HeaderBar({
  tab,
  onChangeTab,
  profiles,
  discovered,
  activeState,
  activePresetName,
  dirtyFlash,
  flashing,
  flashStatus,
  onScan,
  onConnectReal,
  onConnectSim,
  onDisconnect,
  onRefresh,
  onSimulateReplug,
  onOpenPresetModal,
  onApplyFlash,
  lang,
}: HeaderBarProps) {
  const [devOpen, setDevOpen] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setDevOpen(false);
      }
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, []);

  const tabs: Array<{ id: StudioTab; label: string }> = [
    { id: "peq", label: "PEQ" },
    { id: "graphic", label: "Graphic EQ" },
    { id: "community", label: "Community" },
    { id: "lab", label: "AutoEQ & Lab" },
    { id: "dac", label: "DAC" },
  ];

  const applyLabel = flashing
    ? lang === "vi"
      ? "Đang lưu..."
      : "Applying..."
    : flashStatus === "verified" && !dirtyFlash
    ? lang === "vi"
      ? "Đã lưu"
      : "Saved"
    : lang === "vi"
    ? "Áp dụng"
    : "Apply";

  return (
    <header className="h-14 shrink-0 px-6 flex items-center justify-between gap-4">
      {/* Left: LED dot + Device Selector */}
      <div className="relative flex items-center min-w-[180px]" ref={popRef}>
        <button
          onClick={() => {
            onScan();
            setDevOpen((v) => !v);
          }}
          className="flex items-center gap-2.5 group cursor-pointer"
        >
          <span
            className={`w-2.5 h-2.5 rounded-full transition ${
              activeState
                ? activeState.is_simulator
                  ? "bg-[#F5B82E] shadow-[0_0_8px_rgba(245,184,46,0.55)]"
                  : "led-dot-green"
                : "bg-[#52493D]"
            }`}
          />
          <span className="text-[15px] font-semibold tracking-tight text-[#F3EFE6] group-hover:text-[#F5B82E] transition">
            {activeState ? activeState.profile.name : lang === "vi" ? "Chọn thiết bị" : "Select Device"}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#857A6A]" />
        </button>

        {devOpen && (
          <div className="absolute left-0 top-9 z-40 w-72 rounded-xl bg-[#1A1610] border border-[#2E251B] shadow-2xl p-2 space-y-1 text-xs">
            <div className="flex items-center justify-between px-2 py-1 text-[10px] uppercase tracking-wider text-[#857A6A]">
              <span>USB HID</span>
              <button
                onClick={onScan}
                className="flex items-center gap-1 text-[#C8BBA6] hover:text-[#F5B82E] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> {lang === "vi" ? "Quét lại" : "Rescan"}
              </button>
            </div>

            {discovered.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-[#857A6A] leading-relaxed">
                {lang === "vi"
                  ? "Chưa thấy DAC USB. Hãy cắm tai nghe vào TRN Black Pearl trước khi cắm USB."
                  : "No USB DAC detected. Plug headphones into TRN Black Pearl before connecting USB."}
              </div>
            ) : (
              discovered.map((d) => (
                <button
                  key={`${d.vid}-${d.pid}-${d.serial}`}
                  onClick={() => {
                    onConnectReal(d);
                    setDevOpen(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-[#241E16] text-[#F3EFE6] flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Usb className="w-3.5 h-3.5 text-[#84EB5E]" />
                    {d.name}
                  </span>
                  <span className="font-mono text-[10px] text-[#857A6A]">
                    {d.vid.toString(16).toUpperCase()}:{d.pid.toString(16).toUpperCase()}
                  </span>
                </button>
              ))
            )}

            <div className="my-1 h-px bg-[#2A2218]" />
            <div className="px-2 py-1 text-[10px] uppercase tracking-wider text-[#857A6A]">
              Simulator
            </div>
            {profiles
              .filter((p) => p.id !== "generic-walkplay")
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    onConnectSim(p.id);
                    setDevOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-[#241E16] text-[#D8CEBE] flex items-center justify-between cursor-pointer"
                >
                  <span>{p.name}</span>
                  <span className="font-mono text-[10px] text-[#7D7262]">{p.bands}B</span>
                </button>
              ))}

            {activeState && (
              <>
                <div className="my-1 h-px bg-[#2A2218]" />
                {activeState.is_simulator && (
                  <button
                    onClick={() => {
                      onSimulateReplug();
                      setDevOpen(false);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-[#241E16] text-[#F5B82E] cursor-pointer"
                  >
                    {lang === "vi" ? "Giả lập rút / cắm USB" : "Simulate USB replug"}
                  </button>
                )}
                <button
                  onClick={() => {
                    onRefresh();
                    setDevOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-[#241E16] text-[#D8CEBE] cursor-pointer"
                >
                  {lang === "vi" ? "Đọc lại từ DAC" : "Re-read from DAC"}
                </button>
                <button
                  onClick={() => {
                    onDisconnect();
                    setDevOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-[#2E1A18] text-[#E88B84] flex items-center gap-2 cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  {lang === "vi" ? "Ngắt kết nối" : "Disconnect"}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Center: Recessed Pill Segmented Tabs */}
      <nav className="flex items-center p-1 rounded-lg bg-[#16120D] border border-[#282118] overflow-x-auto">
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onChangeTab(item.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap ${
                active
                  ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                  : "text-[#9B9080] hover:text-[#F3EFE6]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Right: Preset Dropdown + Gold Apply Button */}
      <div className="flex items-center gap-2.5 justify-end min-w-[210px]">
        <button
          onClick={onOpenPresetModal}
          className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#16120D] hover:bg-[#1F1A13] border border-[#2C241A] text-xs text-[#D8CEBE] transition cursor-pointer max-w-[180px]"
        >
          <span className="truncate">
            Preset: <strong className="text-[#F3EFE6] font-medium">{activePresetName}</strong>
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#857A6A] shrink-0" />
        </button>

        <button
          disabled={!activeState || flashing}
          onClick={onApplyFlash}
          title="Ctrl+S"
          className="relative px-4 py-1.5 rounded-lg bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] text-xs font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {dirtyFlash && activeState && (
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#110E0A] border-2 border-[#F5B82E]" />
          )}
          {applyLabel}
        </button>
      </div>
    </header>
  );
}
