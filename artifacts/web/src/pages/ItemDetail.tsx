import { useEffect, useRef, useState, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import {
  ArrowLeft, Bookmark, BookmarkCheck, Star, Calendar,
  AlertCircle, Loader2, Cpu, RefreshCw, ChevronDown, ChevronUp,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import {
  useGetTmdbItem,
  useResolveStreams,
  getGetTmdbItemQueryKey,
} from "@workspace/api-client-react";
import type { StreamResult } from "@workspace/api-client-react";
import { useHlsPlayer } from "../lib/useHlsPlayer";
import { StreamPanel } from "../components/StreamPanel";
import {
  isFavorite,
  addFavorite,
  removeFavorite,
  addToHistory,
  getCachedStreams,
  setCachedStreams,
} from "../lib/storage";

/* ─── types ──────────────────────────────────────────────────────── */
interface HeadlessStream {
  url: string;
  type: "HLS" | "DASH" | "unknown";
  quality: string | null;
  provider: string;
  rank: number;
}

interface DeepScanState {
  running: boolean;
  done: boolean;
  logs: string[];
  currentProvider: string | null;
  streams: HeadlessStream[];
  logsOpen: boolean;
  blockedCount: number;
}

/* ─── helpers ────────────────────────────────────────────────────── */
const QUALITY_RANK: Record<string, number> = {
  "4K": 0, "1440p": 1, "1080p": 2, "720p": 3, "480p": 4, "360p": 5, "240p": 6,
};

function rankHeadless(streams: HeadlessStream[]): HeadlessStream[] {
  const seen = new Set<string>();
  return streams
    .filter((s) => { if (seen.has(s.url)) return false; seen.add(s.url); return true; })
    .sort((a, b) => {
      const qa = a.quality ? (QUALITY_RANK[a.quality] ?? 99) : 99;
      const qb = b.quality ? (QUALITY_RANK[b.quality] ?? 99) : 99;
      if (qa !== qb) return qa - qb;
      return (a.type === "HLS" ? 0 : 1) - (b.type === "HLS" ? 0 : 1);
    })
    .map((s, i) => ({ ...s, rank: i }));
}

function headlessToStreamResult(s: HeadlessStream): StreamResult {
  return {
    url: s.url,
    quality: s.quality ?? undefined,
    provider: `${s.provider} [deep]`,
    provider_url: s.url,
    rank: s.rank,
  };
}

async function headlessScanUrl(
  url: string,
  provider: string,
): Promise<{ streams: HeadlessStream[]; logs: string[]; blocked: boolean }> {
  const res = await fetch("/api/headless/resolve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, provider }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) return { streams: [], logs: [`[ERR] HTTP ${res.status}`], blocked: false };
  const data = await res.json() as { streams: HeadlessStream[]; logs: string[]; blocked?: boolean };
  return { streams: data.streams ?? [], logs: data.logs ?? [], blocked: data.blocked ?? false };
}

/* ─── component ──────────────────────────────────────────────────── */
export default function ItemDetail() {
  const { type, id } = useParams<{ type: string; id: string }>();
  const [, setLocation] = useLocation();
  const tmdbId = parseInt(id, 10);
  const mediaType = type as "movie" | "tv";

  const videoRef = useRef<HTMLVideoElement>(null);
  const { loadStream } = useHlsPlayer(videoRef);

  const [activeStream, setActiveStream] = useState<string | null>(null);
  const [streams, setStreams] = useState<StreamResult[]>([]);
  const [providerUrls, setProviderUrls] = useState<string[]>([]);
  const [resolveErrors, setResolveErrors] = useState<string[]>([]);
  const [isFav, setIsFav] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [resolved, setResolved] = useState(false);

  const [deep, setDeep] = useState<DeepScanState>({
    running: false,
    done: false,
    logs: [],
    currentProvider: null,
    streams: [],
    logsOpen: false,
    blockedCount: 0,
  });

  const itemQuery = useGetTmdbItem(
    tmdbId,
    { type: mediaType },
    { query: { enabled: !isNaN(tmdbId), queryKey: getGetTmdbItemQueryKey(tmdbId, { type: mediaType }) } },
  );
  const resolveStreams = useResolveStreams();

  const item = itemQuery.data;
  const title = item?.title ?? item?.name ?? "Unknown";
  const backdrop = item?.backdrop_path
    ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}`
    : null;
  const poster = item?.poster_path
    ? `https://image.tmdb.org/t/p/w500${item.poster_path}`
    : null;
  const year = (item?.release_date ?? item?.first_air_date ?? "").slice(0, 4);
  const rating = item?.vote_average ? item.vote_average.toFixed(1) : null;

  /* ── deep scan runner ─────────────────────────────────────────── */
  const runDeepScan = useCallback(
    async (urls: string[]) => {
      if (urls.length === 0) return;
      setDeep({ running: true, done: false, logs: [], streams: [], currentProvider: null, logsOpen: false, blockedCount: 0 });

      const allStreams: HeadlessStream[] = [];
      let blockedCount = 0;

      for (const url of urls) {
        let provName = url;
        try { provName = new URL(url).hostname.replace(/^www\./, ""); } catch { /* keep raw */ }

        setDeep((d) => ({ ...d, currentProvider: provName, logs: [...d.logs, `[SCAN] ${provName}…`] }));

        const { streams: found, logs, blocked } = await headlessScanUrl(url, provName);
        allStreams.push(...found);
        if (blocked) blockedCount++;

        setDeep((d) => ({
          ...d,
          blockedCount,
          streams: rankHeadless([...d.streams, ...found]),
          logs: [...d.logs, ...logs].slice(-300),
        }));

        if (found.length > 0 && !activeStream) {
          const best = rankHeadless([...allStreams])[0];
          if (best) {
            setActiveStream(best.url);
            loadStream(best.url);
            const asResult = headlessToStreamResult(best);
            setStreams((prev) => {
              const seen = new Set(prev.map((s) => s.url));
              return seen.has(asResult.url) ? prev : [...prev, asResult];
            });
          }
        }
      }

      const ranked = rankHeadless(allStreams);
      const asResults = ranked.map(headlessToStreamResult);

      setStreams((prev) => {
        const seen = new Set(prev.map((s) => s.url));
        return [...prev, ...asResults.filter((s) => !seen.has(s.url))];
      });

      setDeep((d) => ({
        ...d,
        running: false,
        done: true,
        streams: ranked,
        currentProvider: null,
        blockedCount,
        logs: [...d.logs, `[DONE] ${ranked.length} stream(s) found — ${blockedCount}/${urls.length} provider(s) blocked by bot protection`].slice(-300),
      }));

      if (ranked.length > 0 && !activeStream) {
        setActiveStream(ranked[0].url);
        loadStream(ranked[0].url);
      }
    },
    [activeStream, loadStream],
  );

  /* ── favorite sync ────────────────────────────────────────────── */
  useEffect(() => {
    if (!isNaN(tmdbId) && mediaType) setIsFav(isFavorite(tmdbId, mediaType));
  }, [tmdbId, mediaType]);

  /* ── auto-resolve on load ─────────────────────────────────────── */
  useEffect(() => {
    if (!item || resolved || resolving) return;

    const cached = getCachedStreams(tmdbId);
    if (cached) {
      setStreams(cached.streams);
      setResolved(true);
      if (cached.streams[0]) {
        setActiveStream(cached.streams[0].url);
        loadStream(cached.streams[0].url);
      }
      return;
    }

    setResolving(true);
    resolveStreams.mutate(
      { data: { tmdb_id: tmdbId, media_type: mediaType as "movie" | "tv", title } },
      {
        onSuccess: (result) => {
          const foundStreams = result.streams ?? [];
const urls = result.provider_urls ?? [];

console.log("URLS LENGTH:", urls.length);
console.log("URLS:", urls);

const errs = result.errors ?? [];

          setStreams(foundStreams);
          setProviderUrls(urls);
          setResolveErrors(errs);
          setCachedStreams(tmdbId, foundStreams);
          setResolved(true);
          setResolving(false);

          if (foundStreams[0]) {
            setActiveStream(foundStreams[0].url);
            loadStream(foundStreams[0].url);
            } else if (urls.length > 0) {
              console.log("PROVIDER URLS:", urls);
              console.log("FOUND STREAMS:", foundStreams);

              // Normal scan found nothing — start deep scan automatically
              runDeepScan(urls);
            }
        },
        onError: (err) => {
          const msg = err instanceof Error ? err.message : "Resolve failed";
          setResolveErrors([msg]);
          setResolved(true);
          setResolving(false);
        },
      },
    );
  }, [item, tmdbId, mediaType, title, resolved, resolving, resolveStreams, loadStream, runDeepScan]);

  /* ── history ──────────────────────────────────────────────────── */
  useEffect(() => {
    if (!item) return;
    addToHistory({ id: tmdbId, media_type: mediaType, title, poster_path: item.poster_path ?? null, addedAt: Date.now() });
  }, [item, tmdbId, mediaType, title]);

  /* ── handlers ─────────────────────────────────────────────────── */
  const handlePlay = (url: string) => { setActiveStream(url); loadStream(url); };

  const toggleFav = () => {
    if (!item) return;
    if (isFav) { removeFavorite(tmdbId, mediaType); setIsFav(false); }
    else { addFavorite({ id: tmdbId, media_type: mediaType, title, poster_path: item.poster_path ?? null, addedAt: Date.now() }); setIsFav(true); }
  };

  const handleRescan = () => {
    setResolved(false);
    setStreams([]);
    setResolveErrors([]);
    setProviderUrls([]);
    setDeep({ running: false, done: false, logs: [], currentProvider: null, streams: [], logsOpen: false, blockedCount: 0 });
    setActiveStream(null);
  };

  const handleRetryDeep = () => {
    if (providerUrls.length > 0) runDeepScan(providerUrls);
  };

  /* ── loading / error states ───────────────────────────────────── */
  if (itemQuery.isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 size={28} className="animate-spin text-primary" />
      </div>
    );
  }

  if (itemQuery.isError || !item) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-3 text-muted-foreground">
        <AlertCircle size={28} />
        <p className="text-sm">Failed to load this title.</p>
        <button onClick={() => setLocation("/")} className="text-xs text-primary hover:underline">Go back home</button>
      </div>
    );
  }

  /* ── render ───────────────────────────────────────────────────── */
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} className="min-h-screen">

      {/* Backdrop hero */}
      <div className="relative w-full h-52 sm:h-72 overflow-hidden">
        {backdrop ? (
          <>
            <img src={backdrop} alt="" className="w-full h-full object-cover object-top" />
            <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-r from-background/60 to-transparent" />
          </>
        ) : (
          <div className="w-full h-full bg-muted" />
        )}
        <button
          data-testid="btn-back"
          onClick={() => setLocation("/")}
          className="absolute top-4 left-4 flex items-center gap-1.5 bg-black/50 backdrop-blur-sm text-white text-xs px-3 py-2 rounded-full hover:bg-black/70 transition active:scale-95"
        >
          <ArrowLeft size={14} /> Back
        </button>
      </div>

      {/* Content */}
      <div className="px-4 pb-10 max-w-2xl mx-auto -mt-8 relative z-10">

        {/* Header: poster + meta */}
        <div className="flex gap-3 mb-4">
          {poster && (
            <div className="flex-shrink-0 w-24 sm:w-32 rounded-xl overflow-hidden border border-border shadow-xl shadow-black/50">
              <img src={poster} alt={title} className="w-full h-full object-cover" />
            </div>
          )}
          <div className="flex-1 min-w-0 pt-2">
            <h1 data-testid="text-title" className="text-lg sm:text-xl font-bold text-foreground leading-tight mb-1">{title}</h1>
            <div className="flex items-center gap-2 flex-wrap mb-2">
              {rating && (
                <span className="flex items-center gap-1 text-xs font-medium text-yellow-400">
                  <Star size={12} fill="currentColor" />{rating}
                </span>
              )}
              {year && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Calendar size={11} />{year}
                </span>
              )}
              <span className="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">
                {mediaType === "tv" ? "TV Series" : "Movie"}
              </span>
            </div>
            <button
              data-testid="btn-favorite"
              onClick={toggleFav}
              className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium transition-all active:scale-95 ${
                isFav
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/50 hover:text-primary"
              }`}
            >
              {isFav ? <BookmarkCheck size={13} /> : <Bookmark size={13} />}
              {isFav ? "Saved" : "Save"}
            </button>
          </div>
        </div>

        {item.overview && (
          <p className="text-sm text-muted-foreground leading-relaxed mb-6 line-clamp-4">{item.overview}</p>
        )}

        {/* Player */}
        {activeStream && (
          <div className="mb-6">
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium mb-2">Now Playing</p>
            <div
              className="relative w-full rounded-xl overflow-hidden border border-border bg-black shadow-lg shadow-black/50"
              style={{ aspectRatio: "16/9" }}
            >
              <video
                ref={videoRef}
                data-testid="video-player"
                controls
                autoPlay
                playsInline
                className="absolute inset-0 w-full h-full"
              />
            </div>
          </div>
        )}

        {/* Deep scan banner */}
        <AnimatePresence>
          {deep.running && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mb-4 rounded-xl border border-violet-500/30 bg-violet-500/8 p-4"
            >
              <div className="flex items-center gap-3 mb-2">
                <div className="relative flex-shrink-0">
                  <Cpu size={18} className="text-violet-400" />
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-violet-400 animate-pulse" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-violet-300">Deep Scan Running…</p>
                  {deep.currentProvider && (
                    <p className="text-xs text-violet-400/70 truncate">Scanning: {deep.currentProvider}</p>
                  )}
                </div>
                <div className="flex gap-1.5">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-violet-400 animate-bounce"
                      style={{ animationDelay: `${i * 0.15}s` }}
                    />
                  ))}
                </div>
              </div>
              {deep.streams.length > 0 && (
                <p className="text-xs text-violet-300/70 mb-2">
                  {deep.streams.length} stream(s) captured so far…
                </p>
              )}
              <button
                onClick={() => setDeep((d) => ({ ...d, logsOpen: !d.logsOpen }))}
                className="flex items-center gap-1.5 text-xs text-violet-400/70 hover:text-violet-300 transition"
              >
                {deep.logsOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                {deep.logsOpen ? "Hide" : "Show"} scanner log
              </button>
              {deep.logsOpen && (
                <div className="mt-2 rounded-lg bg-black/40 border border-violet-500/20 p-3 max-h-40 overflow-y-auto font-mono text-[10px] text-violet-300/60 space-y-0.5">
                  {deep.logs.map((line, i) => (
                    <div key={i} className={line.startsWith("[FOUND]") ? "text-emerald-400" : line.startsWith("[ERR]") || line.startsWith("[FAIL]") ? "text-red-400/70" : ""}>
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {deep.done && !deep.running && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className={`mb-4 rounded-xl border p-3 ${
                deep.blockedCount > 0 && deep.streams.length === 0
                  ? "border-amber-500/30 bg-amber-500/5"
                  : "border-border bg-card"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu size={14} className={deep.blockedCount > 0 && deep.streams.length === 0 ? "text-amber-400" : "text-muted-foreground"} />
                  <div>
                    <span className="text-xs text-muted-foreground">
                      Deep scan complete — {deep.streams.length} stream(s) found
                    </span>
                    {deep.blockedCount > 0 && (
                      <p className="text-[10px] text-amber-400/80 mt-0.5">
                        {deep.blockedCount} provider(s) blocked by bot protection (Cloudflare) on this server IP.
                        Deep scan works best with non-Cloudflare-protected pages.
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setDeep((d) => ({ ...d, logsOpen: !d.logsOpen }))}
                    className="text-[10px] text-muted-foreground/60 hover:text-muted-foreground transition"
                  >
                    {deep.logsOpen ? "Hide" : "Show"} log
                  </button>
                  <button
                    onClick={handleRetryDeep}
                    className="flex items-center gap-1 text-[10px] text-primary hover:text-primary/80 transition"
                  >
                    <RefreshCw size={10} /> Retry
                  </button>
                </div>
              </div>
              {deep.logsOpen && (
                <div className="mt-2 rounded-lg bg-muted/50 border border-border p-3 max-h-36 overflow-y-auto font-mono text-[10px] text-muted-foreground space-y-0.5">
                  {deep.logs.map((line, i) => (
                    <div key={i} className={
                      line.startsWith("[FOUND]") ? "text-emerald-400" :
                      line.startsWith("[BLOCK]") ? "text-amber-400" :
                      line.startsWith("[ERR]") || line.startsWith("[FAIL]") ? "text-red-400/70" : ""
                    }>
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Stream panel */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium">Streams</p>
            <div className="flex items-center gap-3">
              {resolved && !resolving && !deep.running && streams.length === 0 && providerUrls.length > 0 && !deep.done && (
                <button
                  data-testid="btn-deep-scan"
                  onClick={handleRetryDeep}
                  className="flex items-center gap-1.5 text-xs text-violet-400 hover:text-violet-300 border border-violet-500/30 hover:border-violet-400/50 px-2.5 py-1 rounded-lg transition"
                >
                  <Cpu size={11} /> Deep Scan
                </button>
              )}
              {resolved && !resolving && !deep.running && (
                <button
                  data-testid="btn-re-resolve"
                  onClick={handleRescan}
                  className="text-xs text-muted-foreground hover:text-foreground transition"
                >
                  Re-scan
                </button>
              )}
            </div>
          </div>
          <StreamPanel
            streams={streams}
            providerUrls={providerUrls}
            errors={resolveErrors}
            activeUrl={activeStream}
            onPlay={handlePlay}
            isLoading={resolving}
            isDeepScanning={deep.running}
            onDeepScan={providerUrls.length > 0 ? handleRetryDeep : undefined}
          />
        </div>
      </div>
    </motion.div>
  );
}
