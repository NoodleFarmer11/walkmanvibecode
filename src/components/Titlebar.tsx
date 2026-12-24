import { ArrowUpCircle, Minus, Square, X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { UpdateInfo } from "../types";

interface TitlebarProps {
  version?: string;
  updateInfo?: UpdateInfo | null;
  onClickUpdate?: () => void;
}

export default function Titlebar({ version, updateInfo, onClickUpdate }: TitlebarProps) {
  const handleMinimize = () => {
    try {
      getCurrentWindow().minimize();
    } catch {
      /* browser preview */
    }
  };
  const handleMaximize = () => {
    try {
      getCurrentWindow().toggleMaximize();
    } catch {
      /* browser preview */
    }
  };
  const handleClose = () => {
    try {
      getCurrentWindow().close();
    } catch {
      /* browser preview */
    }
  };

  return (
    <div
      data-tauri-drag-region
      className="h-9 shrink-0 bg-[#0C0A07] border-b border-[#211B13] px-4 flex items-center justify-between select-none"
    >
      <div className="flex items-center gap-2.5">
        <div data-tauri-drag-region className="flex items-center gap-2 pointer-events-none">
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
            <path
              d="M2 12h4.5V6.5h5v11h5V12H22"
              stroke="#F5B82E"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="text-[11px] font-medium tracking-wide text-[#B7AA96]">
            WalkMan Studio Unofficial
          </span>
          {version && (
            <span className="text-[10px] font-mono text-[#7D7364]">v{version}</span>
          )}
        </div>
        {updateInfo?.update_available && onClickUpdate && (
          <button
            onClick={onClickUpdate}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F5B82E]/15 border border-[#F5B82E]/40 text-[10px] font-mono text-[#F5B82E] hover:bg-[#F5B82E] hover:text-[#120F0A] transition cursor-pointer"
          >
            <ArrowUpCircle className="w-3 h-3" />
            Update v{updateInfo.latest_version}
          </button>
        )}
      </div>

      <div className="flex items-center gap-1">
        <button
          onClick={handleMinimize}
          aria-label="Minimize"
          className="w-8 h-6 rounded flex items-center justify-center text-[#9B9080] hover:text-[#F3EFE6] hover:bg-[#1E1912] transition cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={handleMaximize}
          aria-label="Maximize"
          className="w-8 h-6 rounded flex items-center justify-center text-[#9B9080] hover:text-[#F3EFE6] hover:bg-[#1E1912] transition cursor-pointer"
        >
          <Square className="w-2.5 h-2.5" />
        </button>
        <button
          onClick={handleClose}
          aria-label="Close"
          className="w-8 h-6 rounded flex items-center justify-center text-[#9B9080] hover:text-[#F3EFE6] hover:bg-[#5E2323] transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
