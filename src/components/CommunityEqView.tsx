import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, Eye, LogOut, RefreshCw, Save, Search, X } from "lucide-react";
import { totalMagnitudeDb } from "../dsp";
import {
  AutoEqIndexItem,
  AutoEqSearchResponse,
  CommunityEqEntry,
  DeviceFullState,
  ImportResult,
  PeqBand,
  WalkPlayAuthStatus,
} from "../types";

interface CommunityEqViewProps {
  lang: "en" | "vi";
  activeState: DeviceFullState | null;
  onLoadBands: (bands: PeqBand[], preampDb: number, name: string) => void;
  onSavePreset: (name: string, gear: string, bands: PeqBand[], preampDb: number, notes: string) => void;
  onToast: (msg: string) => void;
}

function MiniCurvePreview({
  bands,
  preampDb,
  label,
  onLoad,
  onSave,
}: {
  bands: PeqBand[];
  preampDb: number;
  label: string;
  onLoad: () => void;
  onSave: () => void;
}) {
  const pathD = useMemo(() => {
    const w = 360;
    const h = 76;
    const pts: string[] = [];
    for (let i = 0; i <= 72; i++) {
      const f = 20 * Math.pow(1000, i / 72);
      const db = Math.max(-12, Math.min(12, totalMagnitudeDb(bands, preampDb, f)));
      const x = (i / 72) * w;
      const y = ((12 - db) / 24) * h;
      pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(" ");
  }, [bands, preampDb]);

  return (
    <div className="px-4 pb-3 pt-2 bg-[#0F0C08] border-t border-[#221B12] space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-mono text-[#B7AA96]">
          {label} &middot; Preamp{" "}
          <span className="text-[#F5B82E]">{Math.round(preampDb)} dB</span> &middot;{" "}
          {bands.filter((b) => b.enabled).length} bands
        </span>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onLoad}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] font-semibold cursor-pointer"
          >
            <Download className="w-3 h-3" /> Load into EQ
          </button>
          <button
            onClick={onSave}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1A1610] border border-[#2B2319] text-[#C8BBA6] hover:text-[#F5B82E] cursor-pointer"
          >
            <Save className="w-3 h-3" /> Save
          </button>
        </div>
      </div>

      <svg viewBox="0 0 360 76" className="w-full h-[76px] rounded bg-[#14100B] border border-[#241D14]">
        <line x1="0" y1="38" x2="360" y2="38" stroke="#352B1E" strokeDasharray="3 3" strokeWidth="1" />
        <line x1="0" y1="19" x2="360" y2="19" stroke="#221C14" strokeWidth="0.7" />
        <line x1="0" y1="57" x2="360" y2="57" stroke="#221C14" strokeWidth="0.7" />
        <path d={pathD} fill="none" stroke="#F5B82E" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>

      <div className="flex flex-wrap gap-1.5">
        {bands.slice(0, 10).map((b) => (
          <span
            key={b.index}
            className="px-1.5 py-0.5 rounded bg-[#19150F] border border-[#261F16] text-[10px] font-mono text-[#A89C8A] tabular-nums"
          >
            {b.filter_type} {Math.round(b.freq_hz)}Hz{" "}
            <span className={Math.abs(b.gain_db) >= 0.1 ? "text-[#F5B82E]" : ""}>
              {b.gain_db > 0 ? `+${b.gain_db.toFixed(1)}` : b.gain_db.toFixed(1)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

export default function CommunityEqView({
  lang,
  activeState,
  onLoadBands,
  onSavePreset,
  onToast,
}: CommunityEqViewProps) {
  const [source, setSource] = useState<"autoeq" | "walkplay">("autoeq");

  // AutoEQ Database state (empty search query + auto-load catalog on mount)
  const [aeQuery, setAeQuery] = useState("");
  const [aeResults, setAeResults] = useState<AutoEqIndexItem[]>([]);
  const [aeTotalIndexed, setAeTotalIndexed] = useState<number>(0);
  const [aeFromCache, setAeFromCache] = useState<boolean>(false);
  const [aeLoading, setAeLoading] = useState(false);
  const [aeLoadedOnce, setAeLoadedOnce] = useState(false);

  // Inline Curve Preview cache
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewCache, setPreviewCache] = useState<Record<string, ImportResult>>({});
  const [wpPreviewId, setWpPreviewId] = useState<string | null>(null);

  // WalkPlay Community state
  const [wpAuth, setWpAuth] = useState<WalkPlayAuthStatus>({ signed_in: false, label: "" });
  const [wpAuthChecked, setWpAuthChecked] = useState(false);
  const [wpAccount, setWpAccount] = useState("");
  const [wpPassword, setWpPassword] = useState("");
  const [wpToken, setWpToken] = useState("");
  const [wpQuery, setWpQuery] = useState("");
  const [wpSort, setWpSort] = useState<"newest" | "popular">("popular");
  const [wpMode, setWpMode] = useState<"share" | "official">("share");
  const [wpItems, setWpItems] = useState<CommunityEqEntry[]>([]);
  const [wpLoading, setWpLoading] = useState(false);

  const initialLoadRef = useRef(false);

  const searchAutoEq = useCallback(
    async (q: string, forceRefresh = false) => {
      setAeLoading(true);
      try {
        const res = await invoke<AutoEqSearchResponse>("search_autoeq_community", {
          query: q,
          limit: 60,
          forceRefresh,
        });
        setAeResults(res.items);
        setAeTotalIndexed(res.total_indexed);
        setAeFromCache(res.from_cache);
        setAeLoadedOnce(true);
      } catch (e) {
        onToast(String(e));
        setAeLoadedOnce(true);
      } finally {
        setAeLoading(false);
      }
    },
    [onToast]
  );

  // Auto-load catalog immediately when Community Hub opens
  useEffect(() => {
    if (initialLoadRef.current) return;
    initialLoadRef.current = true;
    searchAutoEq("", false);
  }, [searchAutoEq]);

  // Debounced live search when query changes after initial load
  useEffect(() => {
    if (!aeLoadedOnce) return;
    const t = window.setTimeout(() => {
      searchAutoEq(aeQuery, false);
    }, 180);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aeQuery]);

  const fetchAutoEqPresetCached = async (item: AutoEqIndexItem): Promise<ImportResult | null> => {
    const cached = previewCache[item.eq_url];
    if (cached) return cached;
    const res = await invoke<ImportResult>("fetch_autoeq_community_preset", {
      eqUrl: item.eq_url,
    });
    setPreviewCache((prev) => ({ ...prev, [item.eq_url]: res }));
    return res;
  };

  const togglePreviewAutoEq = async (item: AutoEqIndexItem) => {
    if (previewUrl === item.eq_url) {
      setPreviewUrl(null);
      return;
    }
    setPreviewUrl(item.eq_url);
    if (previewCache[item.eq_url]) return;
    setPreviewLoading(true);
    try {
      await fetchAutoEqPresetCached(item);
    } catch (e) {
      onToast(String(e));
      setPreviewUrl(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const applyAutoEqItem = async (item: AutoEqIndexItem, save: boolean) => {
    setAeLoading(true);
    try {
      const res = await fetchAutoEqPresetCached(item);
      if (!res) return;
      onLoadBands(res.bands, Math.round(res.preamp_db), item.name);
      if (save) {
        onSavePreset(item.name, item.source, res.bands, Math.round(res.preamp_db), "AutoEQ Community");
      }
      onToast(res.warnings[0] ?? `Loaded ${item.name}`);
    } catch (e) {
      onToast(String(e));
    } finally {
      setAeLoading(false);
    }
  };

  const checkWalkPlayAuth = async () => {
    try {
      const st = await invoke<WalkPlayAuthStatus>("walkplay_auth_status");
      setWpAuth(st);
      setWpAuthChecked(true);
      if (st.signed_in) {
        loadWalkPlayList("share");
      }
    } catch {
      setWpAuthChecked(true);
    }
  };

  const loadWalkPlayList = async (mode: "share" | "official" = wpMode) => {
    setWpLoading(true);
    try {
      const items = await invoke<CommunityEqEntry[]>("fetch_walkplay_community_eq", {
        vid: activeState?.profile.vid ?? 0x3302,
        pid: activeState?.profile.pid ?? 0x43e8,
        query: wpQuery,
        sortBy: wpSort,
        officialOnly: mode === "official",
      });
      setWpItems(items);
    } catch (e) {
      onToast(String(e));
    } finally {
      setWpLoading(false);
    }
  };

  const handleWpSignIn = async () => {
    if (!wpAccount.trim() || !wpPassword) return;
    setWpLoading(true);
    try {
      const st = await invoke<WalkPlayAuthStatus>("walkplay_sign_in", {
        account: wpAccount,
        password: wpPassword,
      });
      setWpAuth(st);
      setWpPassword("");
      onToast(`Signed in as ${st.label}`);
      loadWalkPlayList();
    } catch (e) {
      onToast(String(e));
    } finally {
      setWpLoading(false);
    }
  };

  const handleWpSaveToken = async () => {
    if (!wpToken.trim()) return;
    try {
      const st = await invoke<WalkPlayAuthStatus>("walkplay_set_token", {
        token: wpToken,
        label: "WalkPlay Token",
      });
      setWpAuth(st);
      setWpToken("");
      onToast("WalkPlay session saved");
      loadWalkPlayList();
    } catch (e) {
      onToast(String(e));
    }
  };

  return (
    <section className="rounded-xl bg-[#1A1610] border border-[#2B2319] p-4 flex flex-col gap-3.5 h-full min-h-[500px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-[15px] font-semibold text-[#F3EFE6]">
              {lang === "vi" ? "Kho EQ Cộng Đồng" : "Community EQ Hub"}
            </h2>
            {aeTotalIndexed > 0 && source === "autoeq" && (
              <span className="px-2 py-0.5 rounded bg-[#13100B] border border-[#2B2319] text-[10px] font-mono text-[#F5B82E]">
                {aeTotalIndexed.toLocaleString()} profiles{aeFromCache ? " · cached" : ""}
              </span>
            )}
          </div>
          <p className="text-xs text-[#8E8272]">
            {lang === "vi"
              ? "AutoEQ (5,000+ mẫu miễn phí không cần đăng nhập) & WalkPlay Official"
              : "Open AutoEQ (5,000+ IEMs/headphones, no login) & WalkPlay Community"}
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-[#120F0A] border border-[#2A2218] p-0.5 text-xs">
          <button
            onClick={() => setSource("autoeq")}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              source === "autoeq"
                ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                : "text-[#9B9080] hover:text-[#F3EFE6]"
            }`}
          >
            AutoEQ (5,000+)
          </button>
          <button
            onClick={() => {
              setSource("walkplay");
              if (!wpAuthChecked) checkWalkPlayAuth();
            }}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              source === "walkplay"
                ? "bg-[#F5B82E] text-[#120F0A] font-semibold"
                : "text-[#9B9080] hover:text-[#F3EFE6]"
            }`}
          >
            WalkPlay Cloud
          </button>
        </div>
      </div>

      {source === "autoeq" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          <div className="flex flex-wrap gap-2 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#7D7364] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={aeQuery}
                onChange={(e) => setAeQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && searchAutoEq(aeQuery, false)}
                placeholder="Search IEM / headphone (e.g. Truthear Hexa, TRN Conch, HD600)..."
                className="w-full pl-9 pr-8 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none focus:border-[#F5B82E]/70"
              />
              {aeQuery && (
                <button
                  onClick={() => setAeQuery("")}
                  title="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7D7364] hover:text-[#F3EFE6] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              disabled={aeLoading}
              onClick={() => searchAutoEq(aeQuery, false)}
              className="px-4 py-2 rounded-lg bg-[#F5B82E] hover:bg-[#FACC48] text-[#120F0A] font-semibold cursor-pointer disabled:opacity-50"
            >
              {aeLoading ? "Loading..." : "Search"}
            </button>
            <button
              disabled={aeLoading}
              onClick={() => searchAutoEq(aeQuery, true)}
              className="px-2.5 py-2 rounded-lg bg-[#14100B] border border-[#2B2319] text-[#C8BBA6] hover:text-[#F5B82E] cursor-pointer"
              title="Refresh AutoEQ catalog from GitHub"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${aeLoading ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {["TRN", "Moondrop Chu", "Truthear Hexa", "Blessing 3", "Sennheiser HD 600", "7Hz Zero"].map(
              (chip) => (
                <button
                  key={chip}
                  onClick={() => {
                    setAeQuery(chip);
                    searchAutoEq(chip, false);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#13100B] border border-[#261F16] text-[#B5A996] hover:text-[#F5B82E] hover:border-[#4D3D22] cursor-pointer"
                >
                  {chip}
                </button>
              )
            )}
          </div>

          <div className="flex-1 min-h-[260px] overflow-y-auto rounded-lg border border-[#261F16] bg-[#13100B] divide-y divide-[#221B12]">
            {aeResults.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#7D7364] space-y-3">
                <p>
                  {aeLoading
                    ? "Loading AutoEQ catalog..."
                    : aeLoadedOnce
                      ? "No matching profiles found. Try another keyword."
                      : "Catalog unavailable. Click Retry to download from GitHub."}
                </p>
                {!aeLoading && (
                  <button
                    onClick={() => searchAutoEq(aeQuery, true)}
                    className="px-4 py-1.5 rounded-lg bg-[#251E15] border border-[#4D3D22] text-[#F5B82E] font-medium cursor-pointer"
                  >
                    Reload Catalog
                  </button>
                )}
              </div>
            ) : (
              aeResults.map((item) => {
                const isOpen = previewUrl === item.eq_url;
                const cached = previewCache[item.eq_url];
                return (
                  <div key={item.eq_url}>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#1D1812] text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-[#F3EFE6] truncate">{item.name}</div>
                        <div className="text-[11px] text-[#7D7364] truncate">{item.source}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => togglePreviewAutoEq(item)}
                          className={`p-1.5 rounded border cursor-pointer ${
                            isOpen
                              ? "bg-[#2C2418] border-[#F5B82E]/50 text-[#F5B82E]"
                              : "bg-[#1A1610] border-[#2B2319] text-[#C8BBA6] hover:text-[#F5B82E]"
                          }`}
                          title="Preview EQ Curve"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => applyAutoEqItem(item, false)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#251E15] hover:bg-[#31281B] border border-[#4D3D22] text-[#F5B82E] cursor-pointer"
                        >
                          <Download className="w-3 h-3" /> Load
                        </button>
                        <button
                          onClick={() => applyAutoEqItem(item, true)}
                          className="p-1.5 rounded bg-[#1A1610] border border-[#2B2319] text-[#C8BBA6] hover:text-[#F5B82E] cursor-pointer"
                          title="Load & Save to Library"
                        >
                          <Save className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      cached ? (
                        <MiniCurvePreview
                          bands={cached.bands}
                          preampDb={cached.preamp_db}
                          label={item.source}
                          onLoad={() => applyAutoEqItem(item, false)}
                          onSave={() => applyAutoEqItem(item, true)}
                        />
                      ) : (
                        <div className="px-4 py-3 text-[11px] font-mono text-[#8E8272] bg-[#0F0C08] border-t border-[#221B12]">
                          {previewLoading ? "Fetching curve preview..." : "Preview unavailable"}
                        </div>
                      )
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {source === "walkplay" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          {!wpAuth.signed_in ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-lg bg-[#13100B] border border-[#261F16] p-4 space-y-3">
                <div className="font-semibold text-[#F3EFE6]">Sign in to WalkPlay Cloud</div>
                <p className="text-[11px] text-[#8E8272] leading-relaxed">
                  peq.szwalkplay.com requires a session token to fetch community shared presets for TRN Black Pearl (3302:43E8).
                </p>
                <input
                  value={wpAccount}
                  onChange={(e) => setWpAccount(e.target.value)}
                  placeholder="Email or phone"
                  className="w-full px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
                />
                <input
                  type="password"
                  value={wpPassword}
                  onChange={(e) => setWpPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
                />
                <button
                  disabled={wpLoading}
                  onClick={handleWpSignIn}
                  className="w-full py-2 rounded-lg bg-[#F5B82E] text-[#120F0A] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {wpLoading ? "Signing in..." : "Sign In"}
                </button>
              </div>

              <div className="rounded-lg bg-[#13100B] border border-[#261F16] p-4 space-y-3">
                <div className="font-semibold text-[#F3EFE6]">Or Paste Browser Token</div>
                <p className="text-[11px] text-[#8E8272] leading-relaxed">
                  Already signed in on peq.szwalkplay.com? Copy the <span className="font-mono text-[#C8BBA6]">token</span> value from DevTools &rarr; Local Storage and paste it here. Stored locally only.
                </p>
                <textarea
                  value={wpToken}
                  onChange={(e) => setWpToken(e.target.value)}
                  rows={4}
                  placeholder="Paste WalkPlay Authorization token..."
                  className="w-full px-3 py-2 rounded-lg bg-[#100D09] border border-[#2B2319] font-mono text-[#F3EFE6] outline-none"
                />
                <button
                  onClick={handleWpSaveToken}
                  className="w-full py-2 rounded-lg bg-[#251E15] border border-[#4D3D22] text-[#F5B82E] font-medium cursor-pointer"
                >
                  Save Token &amp; Load EQs
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <input
                    value={wpQuery}
                    onChange={(e) => setWpQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && loadWalkPlayList()}
                    placeholder="Filter WalkPlay shared EQs..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6] outline-none"
                  />
                  <select
                    value={wpMode}
                    onChange={(e) => {
                      const m = e.target.value as "share" | "official";
                      setWpMode(m);
                      loadWalkPlayList(m);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6]"
                  >
                    <option value="share">Shared</option>
                    <option value="official">Official</option>
                  </select>
                  <select
                    value={wpSort}
                    onChange={(e) => setWpSort(e.target.value as "newest" | "popular")}
                    className="px-2.5 py-1.5 rounded-lg bg-[#100D09] border border-[#2B2319] text-[#F3EFE6]"
                  >
                    <option value="popular">Popular</option>
                    <option value="newest">Newest</option>
                  </select>
                  <button
                    onClick={() => loadWalkPlayList()}
                    className="px-3 py-1.5 rounded-lg bg-[#F5B82E] text-[#120F0A] font-semibold cursor-pointer"
                  >
                    Fetch
                  </button>
                </div>

                <button
                  onClick={async () => {
                    await invoke("walkplay_sign_out");
                    setWpAuth({ signed_in: false, label: "" });
                    setWpItems([]);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#14100B] border border-[#2B2319] text-[#E08A80] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>

              <div className="flex-1 min-h-[260px] overflow-y-auto rounded-lg border border-[#261F16] bg-[#13100B] divide-y divide-[#221B12]">
                {wpItems.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#7D7364]">
                    {wpLoading ? "Loading from walkplay-api.szwalkplay.com..." : "No EQs returned for this device."}
                  </div>
                ) : (
                  wpItems.map((entry) => {
                    const isOpen = wpPreviewId === entry.id;
                    return (
                      <div key={entry.id}>
                        <div className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[#1D1812] text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-[#F3EFE6] truncate">{entry.title}</div>
                            <div className="text-[11px] font-mono text-[#7D7364]">
                              {entry.author} &middot; Preamp {entry.preamp_db} dB &middot; {entry.likes} likes
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              onClick={() => setWpPreviewId(isOpen ? null : entry.id)}
                              className={`p-1.5 rounded border cursor-pointer ${
                                isOpen
                                  ? "bg-[#2C2418] border-[#F5B82E]/50 text-[#F5B82E]"
                                  : "bg-[#1A1610] border-[#2B2319] text-[#C8BBA6] hover:text-[#F5B82E]"
                              }`}
                              title="Preview EQ Curve"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onLoadBands(entry.bands, entry.preamp_db, entry.title)}
                              className="px-2.5 py-1 rounded bg-[#251E15] border border-[#4D3D22] text-[#F5B82E] cursor-pointer"
                            >
                              Load
                            </button>
                            <button
                              onClick={() =>
                                onSavePreset(entry.title, "WalkPlay Cloud", entry.bands, entry.preamp_db, entry.notes)
                              }
                              className="p-1.5 rounded bg-[#1A1610] border border-[#2B2319] text-[#C8BBA6] hover:text-[#F5B82E] cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {isOpen && (
                          <MiniCurvePreview
                            bands={entry.bands}
                            preampDb={entry.preamp_db}
                            label={entry.author}
                            onLoad={() => onLoadBands(entry.bands, entry.preamp_db, entry.title)}
                            onSave={() =>
                              onSavePreset(entry.title, "WalkPlay Cloud", entry.bands, entry.preamp_db, entry.notes)
                            }
                          />
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
