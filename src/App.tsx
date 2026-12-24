import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { ArrowUpCircle, Download, X } from "lucide-react";
import AbxTestPanel from "./components/AbxTestPanel";
import AutoEqLabView from "./components/AutoEqLabView";
import CommunityEqView from "./components/CommunityEqView";
import DacManagerView from "./components/DacManagerView";
import DacSettingsCard from "./components/DacSettingsCard";
import DeviceShowcaseCard from "./components/DeviceShowcaseCard";
import GraphicEqCard from "./components/GraphicEqCard";
import HeaderBar, { StudioTab } from "./components/HeaderBar";
import PeqGraph from "./components/PeqGraph";
import PeqTableCard from "./components/PeqTableCard";
import PresetModal from "./components/PresetModal";
import Titlebar from "./components/Titlebar";
import { makeDefaultFlatBands, peakPositiveDb } from "./dsp";
import {
  AppRule,
  AppSettings,
  AudioEndpointInfo,
  AudioFrame,
  BackupSnapshot,
  BundleImportResult,
  DeviceFullState,
  DeviceProfile,
  DiscoveredDevice,
  FlashResponse,
  ImportResult,
  PeqBand,
  Preset,
  SettingUpdateResponse,
  SyncDiffItem,
  TargetCurve,
  UpdateInfo,
  UpdateProgressEvent,
  WireLogEntry,
} from "./types";

interface EqSnapshot {
  bands: PeqBand[];
  preampDb: number;
}

type SlotAb = "A" | "B" | "C" | "D";

export default function App() {
  const [tab, setTab] = useState<StudioTab>("graphic");
  const [labMode, setLabMode] = useState<"autoeq" | "abx">("autoeq");
  const [profiles, setProfiles] = useState<DeviceProfile[]>([]);
  const [discovered, setDiscovered] = useState<DiscoveredDevice[]>([]);
  const [activeState, setActiveState] = useState<DeviceFullState | null>(null);
  const [endpoint, setEndpoint] = useState<AudioEndpointInfo | null>(null);

  // Editor state
  const [bands, setBands] = useState<PeqBand[]>(() => makeDefaultFlatBands(10));
  const [preampDb, setPreampDb] = useState<number>(0);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [bypassed, setBypassed] = useState<boolean>(false);
  const [activePresetName, setActivePresetName] = useState<string>("Flat");

  // 4-slot A/B/C/D compare buffers
  const [activeSlot, setActiveSlot] = useState<SlotAb>("A");
  const [slots, setSlots] = useState<Record<SlotAb, EqSnapshot>>(() => {
    const flat = { bands: makeDefaultFlatBands(10), preampDb: 0 };
    return { A: flat, B: flat, C: flat, D: flat };
  });

  // Feature #2: Quick Bass / Treble Tilt Macros
  const [bassTilt, setBassTilt] = useState<number>(0);
  const [trebleTilt, setTrebleTilt] = useState<number>(0);
  const tiltBaseRef = useRef<PeqBand[] | null>(null);

  // Feature #4: Preset Overlay Compare on Graph
  const [comparePresetId, setComparePresetId] = useState<string | null>(null);

  // Undo / Redo
  const [history, setHistory] = useState<EqSnapshot[]>([]);
  const [future, setFuture] = useState<EqSnapshot[]>([]);

  // Graph overlays & audio stream
  const [showFft, setShowFft] = useState(true);
  const [showTarget, setShowTarget] = useState(false);
  const [targetCurve, setTargetCurve] = useState<[number, number][]>([]);
  const [audioFrame, setAudioFrame] = useState<AudioFrame>({ fft: [], vu_l: 0, vu_r: 0, live: false });

  // Flash / verify / diff
  const [dirtyFlash, setDirtyFlash] = useState(false);
  const [flashing, setFlashing] = useState(false);
  const [flashStatus, setFlashStatus] = useState<"idle" | "verified" | "mismatch">("idle");
  const [diffs, setDiffs] = useState<SyncDiffItem[]>([]);

  // Library, rules, logs, settings
  const [presets, setPresets] = useState<Preset[]>([]);
  const [backups, setBackups] = useState<BackupSnapshot[]>([]);
  const [rules, setRules] = useState<AppRule[]>([]);
  const [wireLogs, setWireLogs] = useState<WireLogEntry[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings>({
    minimize_to_tray: true,
    language: "en",
    bypass_hotkey: "Ctrl+Alt+B",
    auto_backup: true,
    live_preview: true,
    autoswitch_enabled: true,
    visualizer_enabled: true,
    auto_connect: true,
    safe_volume_guard: true,
    safe_volume_ceiling: 45,
    start_with_windows: false,
    auto_update_on_start: true,
  });

  // OTA updates
  const [appVersion, setAppVersion] = useState("2.3.0");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [autoUpdateBanner, setAutoUpdateBanner] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [presetModalInitialTab, setPresetModalInitialTab] = useState<"list" | "share" | "settings">("list");

  // Modals & toast
  const [presetModalOpen, setPresetModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const lang = appSettings.language === "vi" ? "vi" : "en";
  const previewTimerRef = useRef<number | null>(null);
  const manualDisconnectRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      const [p, b, r] = await Promise.all([
        invoke<Preset[]>("list_presets"),
        invoke<BackupSnapshot[]>("list_backups"),
        invoke<AppRule[]>("list_app_rules"),
      ]);
      setPresets(p);
      setBackups(b);
      setRules(r);
    } catch {
      /* ignore */
    }
  }, []);

  const refreshLogs = useCallback(async () => {
    try {
      setWireLogs(await invoke<WireLogEntry[]>("get_wire_logs"));
    } catch {
      /* ignore */
    }
  }, []);

  const refreshEndpoint = useCallback(async () => {
    try {
      setEndpoint(await invoke<AudioEndpointInfo>("get_audio_endpoint_info"));
    } catch {
      /* ignore */
    }
  }, []);

  const scanDevices = useCallback(async () => {
    try {
      const devs = await invoke<DiscoveredDevice[]>("scan_devices");
      setDiscovered(devs);
      return devs;
    } catch {
      return [];
    }
  }, []);

  const loadDeviceState = useCallback((full: DeviceFullState) => {
    setActiveState(full);
    setBands(full.bands);
    setPreampDb(full.preamp_db);
    const snap = { bands: full.bands, preampDb: full.preamp_db };
    setSlots({ A: snap, B: snap, C: snap, D: snap });
    setActiveSlot("A");
    setHistory([]);
    setFuture([]);
    setBypassed(false);
    setDirtyFlash(false);
    setFlashStatus("idle");
    setActivePresetName(full.profile.name);
  }, []);

  const handleConnectReal = useCallback(
    async (dev: DiscoveredDevice) => {
      try {
        manualDisconnectRef.current = false;
        const full = await invoke<DeviceFullState>("connect_real", {
          vid: dev.vid,
          pid: dev.pid,
          path: dev.path,
        });
        loadDeviceState(full);
        refreshLibrary();
        refreshEndpoint();
        showToast(`${full.profile.name} (FW ${full.firmware_version})`);
      } catch (e) {
        showToast(String(e));
      }
    },
    [loadDeviceState, refreshLibrary, refreshEndpoint, showToast]
  );

  // Initial load & Tauri listeners
  useEffect(() => {
    (async () => {
      let settings = appSettings;
      try {
        const [profs, loadedSettings, targets, ver] = await Promise.all([
          invoke<DeviceProfile[]>("list_profiles"),
          invoke<AppSettings>("get_app_settings"),
          invoke<TargetCurve[]>("list_autoeq_targets"),
          invoke<string>("get_app_version"),
        ]);
        settings = loadedSettings;
        setProfiles(profs);
        setAppSettings(loadedSettings);
        setAppVersion(ver);
        if (targets.length > 0) setTargetCurve(targets[0].points);
      } catch {
        /* browser fallback */
      }
      const [devs] = await Promise.all([scanDevices(), refreshLibrary(), refreshEndpoint()]);
      if (settings.auto_connect && devs.length > 0) {
        handleConnectReal(devs[0]);
      }
    })();

    const unlisteners = [
      listen<DiscoveredDevice[]>("usb-devices-changed", (e) => {
        setDiscovered(e.payload);
      }),
      listen<AudioFrame>("audio-frame", (e) => setAudioFrame(e.payload)),
      listen("hotkey-toggle-bypass", () => setBypassed((v) => !v)),
      listen("tray-toggle-bypass", () => setBypassed((v) => !v)),
      listen<{ exe_name: string; preset_id: string; preset_name: string }>(
        "autoswitch-applied",
        (e) => showToast(`${e.payload.exe_name} → ${e.payload.preset_name}`)
      ),
      listen<string>("tray-apply-preset", async (e) => {
        const all = await invoke<Preset[]>("list_presets");
        const found = all.find((p) => p.id === e.payload);
        if (found) {
          setBands(found.bands);
          setPreampDb(found.preamp_db);
          setActivePresetName(found.name);
          setBypassed(false);
          setDirtyFlash(true);
        }
      }),
      listen<string>("hotkey-apply-preset", async (e) => {
        const all = await invoke<Preset[]>("list_presets");
        const found = all.find((p) => p.id === e.payload);
        if (found) {
          setBands(found.bands);
          setPreampDb(found.preamp_db);
          setActivePresetName(found.name);
          setBypassed(false);
          setDirtyFlash(true);
        }
      }),
      listen<UpdateInfo>("ota-update-available", (e) => {
        setUpdateInfo(e.payload);
        setAutoUpdateBanner(true);
      }),
      listen<UpdateProgressEvent>("ota-progress", (e) => {
        setUpdateProgress(e.payload);
        if (e.payload.stage !== "error") {
          setAutoUpdateBanner(false);
        } else {
          showToast(e.payload.message);
        }
      }),
    ];

    const poll = window.setInterval(() => refreshEndpoint(), 2200);
    return () => {
      window.clearInterval(poll);
      unlisteners.forEach((u) => u.then((fn) => fn()));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Plug & Play Auto-Connect on newly attached USB DAC
  useEffect(() => {
    if (
      !activeState &&
      appSettings.auto_connect &&
      !manualDisconnectRef.current &&
      discovered.length > 0
    ) {
      handleConnectReal(discovered[0]);
    }
  }, [discovered, activeState, appSettings.auto_connect, handleConnectReal]);

  // Compute Hardware Sync Diff
  useEffect(() => {
    if (!activeState) {
      setDiffs([]);
      return;
    }
    invoke<SyncDiffItem[]>("compute_sync_diff_cmd", {
      flashBands: activeState.bands,
      flashPreamp: activeState.preamp_db,
      editorBands: bands,
      editorPreamp: preampDb,
    })
      .then(setDiffs)
      .catch(() => {});
  }, [activeState, bands, preampDb]);

  // Debounced Live RAM Preview
  useEffect(() => {
    if (!activeState || !appSettings.live_preview) return;
    if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(async () => {
      const effBands = bypassed ? bands.map((b) => ({ ...b, gain_db: 0 })) : bands;
      const effPreamp = bypassed ? 0 : preampDb;
      try {
        await invoke("preview_ram", { bands: effBands, preampDb: effPreamp });
        refreshLogs();
      } catch {
        /* ignore */
      }
    }, 85);
    return () => {
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current);
    };
  }, [bands, preampDb, bypassed, activeState, appSettings.live_preview, refreshLogs]);

  const gainMin = activeState?.profile.gain_min ?? -12;
  const gainMax = activeState?.profile.gain_max ?? 10;
  const qMin = activeState?.profile.q_min ?? 0.1;
  const qMax = activeState?.profile.q_max ?? 10;
  const preampMin = activeState?.profile.preamp_min ?? -30;
  const preampMax = activeState?.profile.preamp_max ?? 0;

  const pushHistory = useCallback(() => {
    setHistory((h) => [...h.slice(-49), { bands, preampDb }]);
    setFuture([]);
  }, [bands, preampDb]);

  const resetTiltAnchor = useCallback(() => {
    tiltBaseRef.current = null;
    setBassTilt(0);
    setTrebleTilt(0);
  }, []);

  const handleTiltChange = useCallback(
    (nextBass: number, nextTreble: number) => {
      if (!tiltBaseRef.current) {
        tiltBaseRef.current = bands.map((b) => ({ ...b }));
      }
      const base = tiltBaseRef.current;
      const gMin = activeState?.profile.gain_min ?? -12;
      const gMax = activeState?.profile.gain_max ?? 10;
      setBassTilt(nextBass);
      setTrebleTilt(nextTreble);
      setBands(
        base.map((b) => {
          const bw = b.freq_hz <= 90 ? 1.0 : b.freq_hz <= 180 ? 0.65 : b.freq_hz <= 300 ? 0.3 : 0.0;
          const tw = b.freq_hz >= 8000 ? 1.0 : b.freq_hz >= 4000 ? 0.65 : b.freq_hz >= 2500 ? 0.3 : 0.0;
          const g = Math.min(Math.max(b.gain_db + nextBass * bw + nextTreble * tw, gMin), gMax);
          return { ...b, enabled: true, gain_db: Math.round(g * 10) / 10 };
        })
      );
      setDirtyFlash(true);
      setFlashStatus("idle");
    },
    [bands, activeState]
  );

  const handleResetTilt = useCallback(() => {
    if (tiltBaseRef.current) {
      setBands(tiltBaseRef.current.map((b) => ({ ...b })));
    }
    resetTiltAnchor();
  }, [resetTiltAnchor]);

  const handleChangeBand = useCallback(
    (idx: number, patch: Partial<PeqBand>, commit = true) => {
      resetTiltAnchor();
      if (commit && Object.keys(patch).length > 0) pushHistory();
      setBands((prev) => prev.map((b, i) => (i === idx ? { ...b, ...patch } : b)));
      setDirtyFlash(true);
      setFlashStatus("idle");
    },
    [pushHistory, resetTiltAnchor]
  );

  const handleResetBand = useCallback(
    (idx: number) => {
      resetTiltAnchor();
      pushHistory();
      setBands((prev) =>
        prev.map((b, i) => (i === idx ? { ...b, enabled: true, filter_type: "PK", gain_db: 0, q: 0.71 } : b))
      );
      setDirtyFlash(true);
      setFlashStatus("idle");
    },
    [pushHistory, resetTiltAnchor]
  );

  const handleSelectSlot = useCallback(
    (next: SlotAb) => {
      if (next === activeSlot) return;
      resetTiltAnchor();
      setSlots((prev) => ({ ...prev, [activeSlot]: { bands, preampDb } }));
      const target = slots[next];
      setBands(target.bands);
      setPreampDb(target.preampDb);
      setActiveSlot(next);
      setDirtyFlash(true);
      setFlashStatus("idle");
    },
    [activeSlot, bands, preampDb, slots, resetTiltAnchor]
  );

  const handleAutoPreamp = () => {
    pushHistory();
    const peak = peakPositiveDb(bands);
    const val = Math.min(Math.max(peak <= 0.05 ? 0 : Math.floor(-peak), preampMin), preampMax);
    setPreampDb(val);
    setDirtyFlash(true);
    showToast(`Auto-Preamp: ${val} dB`);
  };

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [{ bands, preampDb }, ...f.slice(0, 49)]);
    setBands(prev.bands);
    setPreampDb(prev.preampDb);
    setDirtyFlash(true);
  }, [history, bands, preampDb]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setHistory((h) => [...h.slice(-49), { bands, preampDb }]);
    setBands(next.bands);
    setPreampDb(next.preampDb);
    setDirtyFlash(true);
  }, [future, bands, preampDb]);

  const handleConnectSim = async (profileId: string) => {
    try {
      manualDisconnectRef.current = false;
      const full = await invoke<DeviceFullState>("connect_simulator", { profileId });
      loadDeviceState(full);
      showToast(`Simulator: ${full.profile.name}`);
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleApplyFlash = useCallback(async () => {
    if (!activeState || flashing) return;
    setFlashing(true);
    try {
      const res = await invoke<FlashResponse>("commit_flash", { bands, preampDb });
      setActiveState(res.state);
      setDirtyFlash(false);
      setFlashStatus(res.verification.verified ? "verified" : "mismatch");
      refreshLibrary();
      refreshLogs();
      showToast(
        res.verification.verified
          ? lang === "vi"
            ? "Đã lưu & xác minh Flash"
            : "Saved & verified on DAC flash"
          : res.verification.mismatches[0] ?? "Readback mismatch"
      );
    } catch (e) {
      showToast(String(e));
    } finally {
      setFlashing(false);
    }
  }, [activeState, flashing, bands, preampDb, lang, refreshLibrary, refreshLogs, showToast]);

  // In-app keyboard shortcuts: Ctrl+S, Ctrl+Z/Y, 1-4 (Slots A-D), Space (Bypass)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing =
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleApplyFlash();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y" && !typing) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!typing && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (e.key === "1") handleSelectSlot("A");
        else if (e.key === "2") handleSelectSlot("B");
        else if (e.key === "3") handleSelectSlot("C");
        else if (e.key === "4") handleSelectSlot("D");
        else if (e.code === "Space" && el?.tagName !== "BUTTON") {
          e.preventDefault();
          setBypassed((v) => !v);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleApplyFlash, handleUndo, handleRedo, handleSelectSlot]);

  const handleSetHwSetting = async (id: string, value: number) => {
    try {
      const res = await invoke<SettingUpdateResponse>("set_hw_setting", { settingId: id, value });
      setActiveState(res.state);
      refreshLogs();
      if (res.safe_volume_triggered !== null) {
        refreshEndpoint();
        showToast(`Safe Volume Guard: lowered volume to ${res.safe_volume_triggered}%`);
      }
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleCheckUpdate = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const info = await invoke<UpdateInfo>("check_for_update");
      setUpdateInfo(info);
      setUpdateProgress(null);
      if (info.update_available) {
        showToast(
          lang === "vi"
            ? `Có bản cập nhật mới: v${info.latest_version}`
            : `Update available: v${info.latest_version}`
        );
      } else {
        showToast(
          lang === "vi"
            ? `Đang dùng bản mới nhất (v${info.latest_version})`
            : `Up to date (v${info.latest_version})`
        );
      }
    } catch (e) {
      showToast(String(e));
    } finally {
      setCheckingUpdate(false);
    }
  }, [lang, showToast]);

  const handleInstallUpdate = useCallback(
    async (info: UpdateInfo) => {
      setAutoUpdateBanner(false);
      try {
        await invoke("install_ota_update", { info });
      } catch (e) {
        showToast(String(e));
      }
    },
    [showToast]
  );

  const handleCancelAutoUpdate = useCallback(async () => {
    setAutoUpdateBanner(false);
    await invoke("cancel_auto_update").catch(() => {});
    showToast(lang === "vi" ? "Đã hoãn tự động cập nhật" : "Auto-update deferred");
  }, [lang, showToast]);

  const handleOpenReleasePage = useCallback(
    async (url: string) => {
      await invoke("open_release_page", { url }).catch((e) => showToast(String(e)));
    },
    [showToast]
  );

  const handleSaveSettings = async (next: AppSettings) => {
    const prevAuto = appSettings.start_with_windows;
    setAppSettings(next);
    try {
      if (next.start_with_windows !== prevAuto) {
        await invoke("set_autostart", { enabled: next.start_with_windows });
      }
      await invoke("set_app_settings", { settings: next });
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleImportSubmit = async () => {
    if (!importText.trim()) return;
    try {
      const res = await invoke<ImportResult>("import_autoeq", { content: importText });
      pushHistory();
      setBands(res.bands);
      setPreampDb(Math.round(res.preamp_db));
      setBypassed(false);
      setDirtyFlash(true);
      setImportModalOpen(false);
      setImportText("");
      showToast(res.warnings[0] ?? "Imported AutoEQ .txt");
    } catch (e) {
      showToast(String(e));
    }
  };

  const handleExport = async () => {
    try {
      const txt = await invoke<string>("export_autoeq", {
        preampDb,
        bands,
        title: activePresetName,
      });
      await navigator.clipboard.writeText(txt).catch(() => {});
      const out = await saveDialog({
        defaultPath: `${activePresetName.toLowerCase().replace(/\s+/g, "-")}.txt`,
        filters: [{ name: "AutoEQ Text", extensions: ["txt"] }],
      }).catch(() => null);
      if (out && typeof out === "string") {
        await invoke("write_text_file", { path: out, content: txt });
        showToast("Saved AutoEQ .txt");
      } else {
        showToast("Copied AutoEQ .txt");
      }
    } catch (e) {
      showToast(String(e));
    }
  };

  const otherSlot: SlotAb = activeSlot === "A" ? "B" : "A";
  const abOverlay = useMemo(() => {
    const o = slots[otherSlot];
    return JSON.stringify(o.bands) !== JSON.stringify(bands) ? o : null;
  }, [slots, otherSlot, bands]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#110E0A] text-[#F3EFE6] overflow-hidden">
      <Titlebar
        version={appVersion}
        updateInfo={updateInfo}
        onClickUpdate={() => {
          setPresetModalInitialTab("settings");
          setPresetModalOpen(true);
        }}
      />

      {(autoUpdateBanner ||
        (updateProgress &&
          updateProgress.stage !== "error")) && (
        <div className="shrink-0 bg-[#1A150E] border-b border-[#4D3D22] px-5 py-2 flex items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <ArrowUpCircle className="w-4 h-4 text-[#F5B82E] shrink-0" />
            {updateProgress && updateProgress.stage !== "error" ? (
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="font-mono text-[#F5B82E] truncate">
                  {updateProgress.message}
                </span>
                <div className="w-44 h-1.5 rounded-full bg-[#2A2218] overflow-hidden shrink-0">
                  <div
                    className="h-full bg-[#F5B82E] transition-all duration-150"
                    style={{ width: `${Math.min(100, Math.max(2, updateProgress.percent))}%` }}
                  />
                </div>
                <span className="font-mono text-[#B7AA96] tabular-nums shrink-0">
                  {Math.round(updateProgress.percent)}%
                  {updateProgress.total_bytes > 0
                    ? ` · ${(updateProgress.downloaded_bytes / (1024 * 1024)).toFixed(1)}/${(updateProgress.total_bytes / (1024 * 1024)).toFixed(1)} MB`
                    : ""}
                </span>
              </div>
            ) : (
              <span className="font-mono text-[#F3EFE6] truncate">
                {lang === "vi"
                  ? `Phát hiện bản cập nhật v${updateInfo?.latest_version} — đang tự động cập nhật...`
                  : `Update v${updateInfo?.latest_version} available — auto-updating...`}
              </span>
            )}
          </div>

          {autoUpdateBanner && (!updateProgress || updateProgress.stage === "error") && updateInfo && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleCancelAutoUpdate}
                className="px-2.5 py-1 rounded bg-[#251E15] hover:bg-[#31271B] text-[#D8CEBE] cursor-pointer"
              >
                {lang === "vi" ? "Hủy" : "Cancel"}
              </button>
              <button
                onClick={() => handleInstallUpdate(updateInfo)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] font-semibold cursor-pointer"
              >
                <Download className="w-3 h-3" />
                {lang === "vi" ? "Cập nhật ngay" : "Install Now"}
              </button>
            </div>
          )}
        </div>
      )}

      <HeaderBar
        tab={tab}
        onChangeTab={setTab}
        profiles={profiles}
        discovered={discovered}
        activeState={activeState}
        activePresetName={activePresetName}
        dirtyFlash={dirtyFlash}
        flashing={flashing}
        flashStatus={flashStatus}
        lang={lang}
        onScan={scanDevices}
        onConnectReal={handleConnectReal}
        onConnectSim={handleConnectSim}
        onDisconnect={async () => {
          manualDisconnectRef.current = true;
          await invoke("disconnect");
          setActiveState(null);
          setWireLogs([]);
        }}
        onRefresh={async () => {
          const full = await invoke<DeviceFullState>("refresh_device");
          loadDeviceState(full);
          showToast(lang === "vi" ? "Đã đọc lại từ DAC" : "Re-read from DAC");
        }}
        onSimulateReplug={async () => {
          const full = await invoke<DeviceFullState>("simulate_replug");
          loadDeviceState(full);
          showToast(lang === "vi" ? "Đã giả lập rút/cắm USB" : "Simulated USB replug");
        }}
        onOpenPresetModal={() => {
          setPresetModalInitialTab("list");
          setPresetModalOpen(true);
        }}
        onApplyFlash={handleApplyFlash}
      />

      {/* Full-viewport responsive 2-column studio workspace */}
      <main className="flex-1 min-h-0 overflow-y-auto px-5 pb-4 pt-1">
        <div className="w-full h-full min-h-[540px] grid grid-cols-1 lg:grid-cols-[1fr_clamp(290px,22vw,365px)] gap-4">
          {/* Left Dominant Column */}
          <div className="flex flex-col gap-4 h-full min-h-0 min-w-0">
            {(tab === "peq" || tab === "graphic") && (
              <PeqGraph
                bands={bands}
                preampDb={preampDb}
                selectedIdx={selectedIdx}
                bypassed={bypassed}
                fftBins={audioFrame.fft}
                showFft={showFft && appSettings.visualizer_enabled}
                showTarget={showTarget}
                abOverlay={abOverlay}
                presets={presets}
                comparePresetId={comparePresetId}
                onSelectComparePreset={setComparePresetId}
                targetCurve={targetCurve}
                gainMin={gainMin}
                gainMax={gainMax}
                qMin={qMin}
                qMax={qMax}
                onToggleFft={() => setShowFft((v) => !v)}
                onToggleTarget={() => setShowTarget((v) => !v)}
                onSelectBand={setSelectedIdx}
                onChangeBand={handleChangeBand}
                onResetBand={handleResetBand}
              />
            )}

            {tab === "graphic" && (
              <GraphicEqCard
                bands={bands}
                preampDb={preampDb}
                preampMin={preampMin}
                preampMax={preampMax}
                gainMin={gainMin}
                gainMax={gainMax}
                activeSlot={activeSlot}
                canUndo={history.length > 0}
                canRedo={future.length > 0}
                bassTilt={bassTilt}
                trebleTilt={trebleTilt}
                lang={lang}
                onSelectSlot={handleSelectSlot}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onAutoPreamp={handleAutoPreamp}
                onPreampChange={(v) => {
                  setPreampDb(v);
                  setDirtyFlash(true);
                  setFlashStatus("idle");
                }}
                onTiltChange={handleTiltChange}
                onResetTilt={handleResetTilt}
                onChangeBand={handleChangeBand}
                onResetBand={handleResetBand}
              />
            )}

            {tab === "peq" && (
              <div className="flex-1 min-h-0 overflow-y-auto">
                <PeqTableCard
                  bands={bands}
                  selectedIdx={selectedIdx}
                  preampDb={preampDb}
                  preampMin={preampMin}
                  preampMax={preampMax}
                  gainMin={gainMin}
                  gainMax={gainMax}
                  qMin={qMin}
                  qMax={qMax}
                  activeSlot={activeSlot}
                  canUndo={history.length > 0}
                  canRedo={future.length > 0}
                  lang={lang}
                  onSelectSlot={handleSelectSlot}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onAutoPreamp={handleAutoPreamp}
                  onPreampChange={(v) => {
                    setPreampDb(v);
                    setDirtyFlash(true);
                    setFlashStatus("idle");
                  }}
                  onImport={() => setImportModalOpen(true)}
                  onExport={handleExport}
                  onSelectBand={setSelectedIdx}
                  onChangeBand={handleChangeBand}
                  onResetBand={handleResetBand}
                />
              </div>
            )}

            {tab === "community" && (
              <CommunityEqView
                lang={lang}
                activeState={activeState}
                onLoadBands={(nextBands, nextPreamp, label) => {
                  resetTiltAnchor();
                  pushHistory();
                  setBands(nextBands);
                  setPreampDb(nextPreamp);
                  setActivePresetName(label);
                  setBypassed(false);
                  setDirtyFlash(true);
                  setTab("graphic");
                }}
                onSavePreset={async (name, gear, nextBands, nextPreamp, notes) => {
                  await invoke("save_preset", {
                    preset: {
                      id: "",
                      name,
                      gear_name: gear,
                      tags: ["community"],
                      notes,
                      favorite: false,
                      hotkey: null,
                      preamp_db: nextPreamp,
                      bands: nextBands,
                      created_at: "",
                      updated_at: "",
                    },
                  });
                  refreshLibrary();
                  showToast(`Saved: ${name}`);
                }}
                onToast={showToast}
              />
            )}

            {tab === "lab" && (
              <div className="space-y-4 overflow-y-auto flex-1 min-h-0 pr-1">
                <div className="inline-flex rounded-lg bg-[#16120D] border border-[#282118] p-1 text-xs">
                  <button
                    onClick={() => setLabMode("autoeq")}
                    className={`px-3.5 py-1 rounded-md font-medium cursor-pointer ${
                      labMode === "autoeq"
                        ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                        : "text-[#9B9080] hover:text-[#F3EFE6]"
                    }`}
                  >
                    AutoEQ &amp; Acoustic Lab
                  </button>
                  <button
                    onClick={() => setLabMode("abx")}
                    className={`px-3.5 py-1 rounded-md font-medium cursor-pointer ${
                      labMode === "abx"
                        ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                        : "text-[#9B9080] hover:text-[#F3EFE6]"
                    }`}
                  >
                    Blind ABX Test
                  </button>
                </div>

                {labMode === "autoeq" ? (
                  <AutoEqLabView
                    lang={lang}
                    onApplyMatched={(matchedBands, matchedPreamp, label) => {
                      pushHistory();
                      setBands(matchedBands);
                      setPreampDb(matchedPreamp);
                      setActivePresetName(label);
                      setDirtyFlash(true);
                      setTab("graphic");
                      showToast(`AutoEQ: ${label}`);
                    }}
                    onDropNotch={(freqHz) => {
                      pushHistory();
                      const flatIdx = bands.findIndex((b) => Math.abs(b.gain_db) < 0.1);
                      const targetIdx = flatIdx >= 0 ? flatIdx : bands.length - 1;
                      handleChangeBand(
                        targetIdx,
                        { enabled: true, filter_type: "PK", freq_hz: freqHz, gain_db: -4.0, q: 4.5 },
                        true
                      );
                      showToast(`Notch -4 dB @ ${freqHz} Hz → Band #${targetIdx + 1}`);
                    }}
                    onSetHardwarePreset={
                      activeState
                        ? async (filterIdx, workModeIdx) => {
                            await handleSetHwSetting("dac-filter", filterIdx);
                            await handleSetHwSetting("work-mode", workModeIdx);
                            showToast(filterIdx === 4 ? "NON-OS + Class-AB" : "FAST-LL + Class-H");
                          }
                        : undefined
                    }
                  />
                ) : (
                  <AbxTestPanel
                    presets={presets}
                    slotA={slots.A}
                    slotB={slots.B}
                    onAudition={async (b, p) => {
                      if (activeState) {
                        await invoke("preview_ram", { bands: b, preampDb: p }).catch(() => {});
                      }
                    }}
                  />
                )}
              </div>
            )}

            {tab === "dac" && (
              <div className="overflow-y-auto flex-1 min-h-0 pr-1">
                <DacManagerView
                  lang={lang}
                  state={activeState}
                  diffs={diffs}
                  backups={backups}
                  presets={presets}
                  rules={rules}
                  autoswitchEnabled={appSettings.autoswitch_enabled}
                  wireLogs={wireLogs}
                  onToggleAutoswitch={() =>
                    handleSaveSettings({
                      ...appSettings,
                      autoswitch_enabled: !appSettings.autoswitch_enabled,
                    })
                  }
                  onSaveRule={async (rule) => {
                    await invoke("save_app_rule", { rule });
                    refreshLibrary();
                  }}
                  onDeleteRule={async (id) => {
                    await invoke("delete_app_rule", { id });
                    refreshLibrary();
                  }}
                  onRestoreBackup={async (backupId) => {
                    const res = await invoke<FlashResponse>("restore_backup", { backupId });
                    loadDeviceState(res.state);
                    showToast(lang === "vi" ? "Đã khôi phục bản sao lưu" : "Backup restored");
                  }}
                  onSafeReset={async () => {
                    const res = await invoke<FlashResponse>("safe_flat_reset");
                    loadDeviceState(res.state);
                    showToast("Safe Flat Reset");
                  }}
                  onRefreshLogs={refreshLogs}
                  onClearLogs={async () => {
                    await invoke("clear_wire_logs");
                    setWireLogs([]);
                  }}
                />
              </div>
            )}
          </div>

          {/* Right Persistent Hardware Column (scales vertically to match window height) */}
          <aside className="flex flex-col gap-4 h-full min-h-0">
            <DeviceShowcaseCard
              state={activeState}
              endpoint={endpoint}
              vuL={audioFrame.vu_l}
              vuR={audioFrame.vu_r}
              lang={lang}
              onLaunchSim={() => handleConnectSim("trn-black-pearl")}
              onOpenSoundSettings={() => {
                invoke("open_windows_sound_settings").catch(() => {});
              }}
            />

            <DacSettingsCard
              state={activeState}
              endpoint={endpoint}
              bypassed={bypassed}
              liveRam={appSettings.live_preview}
              safeVolumeGuard={appSettings.safe_volume_guard}
              lang={lang}
              onSetSetting={handleSetHwSetting}
              onSetVolume={async (pct) => {
                setEndpoint((prev) => (prev ? { ...prev, volume_pct: pct, muted: false } : prev));
                await invoke("set_endpoint_volume", { volumePct: pct }).catch(() => {});
              }}
              onToggleMute={async () => {
                if (!endpoint) return;
                const next = !endpoint.muted;
                setEndpoint({ ...endpoint, muted: next });
                await invoke("set_endpoint_mute", { muted: next }).catch(() => {});
              }}
              onToggleBypass={() => setBypassed((v) => !v)}
              onToggleLiveRam={() =>
                handleSaveSettings({ ...appSettings, live_preview: !appSettings.live_preview })
              }
            />
          </aside>
        </div>
      </main>

      {/* Subtle status toast */}
      {toast && (
        <div className="fixed bottom-4 right-5 z-50 px-3.5 py-2 rounded-lg bg-[#1F1A13] border border-[#4D3D22] text-xs font-mono text-[#F5B82E] shadow-2xl">
          {toast}
        </div>
      )}

      {/* Preset & Settings Modal */}
      {presetModalOpen && (
        <PresetModal
          lang={lang}
          presets={presets}
          appSettings={appSettings}
          appVersion={appVersion}
          updateInfo={updateInfo}
          updateProgress={updateProgress}
          checkingUpdate={checkingUpdate}
          initialTab={presetModalInitialTab}
          onClose={() => setPresetModalOpen(false)}
          onCheckUpdate={handleCheckUpdate}
          onInstallUpdate={handleInstallUpdate}
          onOpenReleasePage={handleOpenReleasePage}
          onLoadPreset={(p) => {
            resetTiltAnchor();
            pushHistory();
            const count = activeState?.profile.bands ?? 10;
            setBands(p.bands.slice(0, count).map((b, i) => ({ ...b, index: i })));
            setPreampDb(p.preamp_db);
            setActivePresetName(p.name);
            setBypassed(false);
            setDirtyFlash(true);
            showToast(`Preset: ${p.name}`);
          }}
          onSaveNew={async (meta) => {
            await invoke("save_preset", {
              preset: {
                id: "",
                name: meta.name,
                gear_name: meta.gear_name,
                tags: [],
                notes: "",
                favorite: false,
                hotkey: meta.hotkey || null,
                preamp_db: preampDb,
                bands,
                created_at: "",
                updated_at: "",
              },
            });
            setActivePresetName(meta.name);
            refreshLibrary();
            showToast(`Saved: ${meta.name}`);
          }}
          onToggleFavorite={async (p) => {
            await invoke("save_preset", { preset: { ...p, favorite: !p.favorite } });
            refreshLibrary();
          }}
          onDeletePreset={async (id) => {
            await invoke("delete_preset", { id });
            refreshLibrary();
          }}
          onSharePreset={async (p) => {
            const code = await invoke<string>("encode_share_code_cmd", { preset: p });
            await navigator.clipboard.writeText(code).catch(() => {});
            showToast("Copied WSP1 share code");
          }}
          onGetShareCode={async (p) => {
            return invoke<string>("encode_share_code_cmd", { preset: p });
          }}
          onGetCurrentShareCode={async () => {
            return invoke<string>("encode_share_code_cmd", {
              preset: {
                id: "",
                name: activePresetName || "Current EQ",
                gear_name: activeState?.profile.name ?? "TRN Black Pearl",
                tags: [],
                notes: "",
                favorite: false,
                hotkey: null,
                preamp_db: preampDb,
                bands,
                created_at: "",
                updated_at: "",
              },
            });
          }}
          onExportBundle={async () => {
            try {
              const json = await invoke<string>("export_profile_bundle");
              const out = await saveDialog({
                defaultPath: "walkman-studio-backup.json",
                filters: [{ name: "JSON Backup Bundle", extensions: ["json"] }],
              });
              if (out && typeof out === "string") {
                await invoke("write_text_file", { path: out, content: json });
                showToast(lang === "vi" ? "Đã xuất bản sao lưu JSON" : "Exported backup bundle");
              }
            } catch (e) {
              showToast(String(e));
            }
          }}
          onImportBundle={async () => {
            try {
              const path = await openDialog({
                multiple: false,
                filters: [{ name: "JSON Backup Bundle", extensions: ["json"] }],
              });
              if (path && typeof path === "string") {
                const raw = await invoke<string>("read_text_file", { path });
                const res = await invoke<BundleImportResult>("import_profile_bundle", { rawJson: raw });
                refreshLibrary();
                showToast(
                  `Imported ${res.presets_added} presets, ${res.rules_added} rules, ${res.backups_added} backups`
                );
              }
            } catch (e) {
              showToast(String(e));
            }
          }}
          onImportShareCode={async (code) => {
            try {
              const p = await invoke<Preset>("decode_share_code_cmd", { code });
              pushHistory();
              setBands(p.bands);
              setPreampDb(p.preamp_db);
              setActivePresetName(p.name);
              setDirtyFlash(true);
              showToast(`Loaded shared: ${p.name}`);
            } catch (e) {
              showToast(String(e));
            }
          }}
          onSaveSettings={handleSaveSettings}
        />
      )}

      {/* AutoEQ Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-[#1A1610] border border-[#2E251B] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F3EFE6]">Import AutoEQ / Equalizer APO</h3>
              <button onClick={() => setImportModalOpen(false)} className="text-[#8E8272] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              rows={8}
              placeholder="Preamp: -4.2 dB&#10;Filter 1: ON LSC Fc 105 Hz Gain 4.0 dB Q 0.71"
              className="w-full rounded-lg bg-[#100D09] border border-[#2B2319] p-3 font-mono text-xs text-[#F3EFE6] outline-none"
            />
            <div className="flex items-center justify-between text-xs">
              <button
                onClick={async () => {
                  const p = await openDialog({
                    multiple: false,
                    filters: [{ name: "AutoEQ Text", extensions: ["txt"] }],
                  });
                  if (p && typeof p === "string") {
                    setImportText(await invoke<string>("read_text_file", { path: p }));
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[#251E15] text-[#D8CEBE] cursor-pointer"
              >
                Open .txt
              </button>
              <button
                onClick={handleImportSubmit}
                className="px-4 py-1.5 rounded-lg bg-[#F5B82E] text-[#120F0A] font-semibold cursor-pointer"
              >
                Load into EQ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
