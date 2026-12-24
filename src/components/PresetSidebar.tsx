import { useMemo, useState } from "react";
import { Star, Trash2, Save, Search, History, RotateCcw, Keyboard } from "lucide-react";
import { BackupSnapshot, Preset } from "../types";
import { dict, Lang } from "../i18n";

interface PresetSidebarProps {
  lang: Lang;
  presets: Preset[];
  backups: BackupSnapshot[];
  connected: boolean;
  onApplyPreset: (preset: Preset, flash: boolean) => void;
  onSaveCurrentAsPreset: (meta: {
    name: string;
    gear_name: string;
    hotkey: string;
    notes: string;
  }) => void;
  onToggleFavorite: (preset: Preset) => void;
  onDeletePreset: (id: string) => void;
  onRestoreBackup: (id: string) => void;
}

export default function PresetSidebar({
  lang,
  presets,
  backups,
  connected,
  onApplyPreset,
  onSaveCurrentAsPreset,
  onToggleFavorite,
  onDeletePreset,
  onRestoreBackup,
}: PresetSidebarProps) {
  const t = dict[lang];
  const [subTab, setSubTab] = useState<"presets" | "backups">("presets");
  const [query, setQuery] = useState("");
  const [showSave, setShowSave] = useState(false);
  const [name, setName] = useState("");
  const [gear, setGear] = useState("My IEM");
  const [hotkey, setHotkey] = useState("");
  const [notes, setNotes] = useState("");

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = presets.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.gear_name.toLowerCase().includes(q) ||
        p.notes.toLowerCase().includes(q)
    );
    const map = new Map<string, Preset[]>();
    for (const p of filtered) {
      const k = p.gear_name || "General";
      const arr = map.get(k) ?? [];
      arr.push(p);
      map.set(k, arr);
    }
    return Array.from(map.entries());
  }, [presets, query]);

  const handleSave = () => {
    if (!name.trim()) return;
    onSaveCurrentAsPreset({
      name: name.trim(),
      gear_name: gear.trim() || "General",
      hotkey: hotkey.trim(),
      notes: notes.trim(),
    });
    setName("");
    setHotkey("");
    setNotes("");
    setShowSave(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            onClick={() => setSubTab("presets")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
              subTab === "presets"
                ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-200"
                : "bg-studio-card border-studio-border text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.presets} ({presets.length})
          </button>
          <button
            onClick={() => setSubTab("backups")}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition flex items-center gap-1.5 ${
              subTab === "backups"
                ? "bg-cyan-500/20 border-cyan-400/60 text-cyan-200"
                : "bg-studio-card border-studio-border text-slate-400 hover:text-slate-200"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            {t.backups} ({backups.length})
          </button>
        </div>

        {subTab === "presets" && (
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.searchPresets}
                className="pl-8 pr-3 py-1.5 rounded-lg text-xs bg-studio-card border border-studio-border text-slate-200 outline-none focus:border-cyan-500/60 w-56"
              />
            </div>
            <button
              onClick={() => setShowSave((v) => !v)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition"
            >
              <Save className="w-3.5 h-3.5" />
              {t.saveNewPreset}
            </button>
          </div>
        )}
      </div>

      {showSave && subTab === "presets" && (
        <div className="rounded-xl border border-cyan-500/40 bg-studio-card p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t.presetName}
            className="px-3 py-2 rounded-lg text-xs bg-studio-bg border border-studio-border text-slate-100 outline-none focus:border-cyan-500/60"
          />
          <input
            value={gear}
            onChange={(e) => setGear(e.target.value)}
            placeholder={t.gearName}
            className="px-3 py-2 rounded-lg text-xs bg-studio-bg border border-studio-border text-slate-100 outline-none focus:border-cyan-500/60"
          />
          <input
            value={hotkey}
            onChange={(e) => setHotkey(e.target.value)}
            placeholder={`${t.hotkey} (e.g. Ctrl+Alt+1)`}
            className="px-3 py-2 rounded-lg text-xs font-mono bg-studio-bg border border-studio-border text-slate-100 outline-none focus:border-cyan-500/60"
          />
          <div className="flex gap-2">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t.notes}
              className="flex-1 px-3 py-2 rounded-lg text-xs bg-studio-bg border border-studio-border text-slate-100 outline-none focus:border-cyan-500/60"
            />
            <button
              onClick={handleSave}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950"
            >
              {t.confirm}
            </button>
          </div>
        </div>
      )}

      {subTab === "presets" ? (
        <div className="space-y-4">
          {grouped.map(([group, items]) => (
            <div key={group} className="space-y-2">
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold px-1">
                {group}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {items.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-studio-border bg-studio-card p-3.5 flex flex-col justify-between gap-3 hover:border-slate-600 transition"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-sm text-slate-100 truncate">
                          {p.name}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => onToggleFavorite(p)}
                            className={p.favorite ? "text-amber-400" : "text-slate-600 hover:text-amber-300"}
                            title="Pin to System Tray"
                          >
                            <Star className="w-4 h-4" fill={p.favorite ? "currentColor" : "none"} />
                          </button>
                          <button
                            onClick={() => onDeletePreset(p.id)}
                            className="text-slate-600 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                        <span className="px-1.5 py-0.5 rounded bg-studio-panel border border-studio-border">
                          Preamp {p.preamp_db} dB
                        </span>
                        {p.hotkey && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/25">
                            <Keyboard className="w-2.5 h-2.5" />
                            {p.hotkey}
                          </span>
                        )}
                      </div>
                      {p.notes && (
                        <p className="text-[11px] text-slate-400 line-clamp-2">{p.notes}</p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => onApplyPreset(p, false)}
                        className="flex-1 py-1.5 rounded-lg text-xs font-medium bg-studio-elevated hover:bg-slate-700/70 text-slate-200 border border-studio-border transition"
                      >
                        {t.applyRam}
                      </button>
                      <button
                        disabled={!connected}
                        onClick={() => onApplyPreset(p, true)}
                        className="flex-1 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 disabled:opacity-40 transition"
                      >
                        {t.applyFlash}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-studio-border bg-studio-card divide-y divide-studio-border/60">
          {backups.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">{t.noBackups}</div>
          ) : (
            backups.map((b) => (
              <div
                key={b.id}
                className="p-3.5 flex items-center justify-between gap-4 hover:bg-studio-elevated/40 transition"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-2">
                    <span>{b.device_name}</span>
                    <span className="font-mono text-[10px] text-slate-400">fw {b.firmware}</span>
                    <span className="font-mono text-[10px] text-cyan-300">
                      Preamp {b.preamp_db} dB
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {b.reason} • {new Date(b.created_at).toLocaleString()}
                  </div>
                </div>
                <button
                  disabled={!connected}
                  onClick={() => onRestoreBackup(b.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/35 disabled:opacity-40 transition shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t.restore}
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
