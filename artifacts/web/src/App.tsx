import { useState, useEffect, useRef, useCallback } from "react";
import Hls from "hls.js";

/* ─── types ──────────────────────────────────────────────────────── */
type Status = "idle" | "scanning" | "done";

interface StreamEntry {
  url: string;
  quality: string | null;
  detectedAt: number;
}

interface NetworkEntry {
  url: string;
  isStream: boolean;
}

/* ─── constants ──────────────────────────────────────────────────── */
const DONE_DELAY_MS   = 8_000;
const HARD_TIMEOUT_MS = 45_000;
const MAX_NET_LOG     = 300;

const QUALITY_COLORS: Record<string, string> = {
  "4K":    "bg-purple-700 text-purple-100",
  "1440p": "bg-blue-700 text-blue-100",
  "1080p": "bg-emerald-700 text-emerald-100",
  "720p":  "bg-yellow-700 text-yellow-100",
  "480p":  "bg-orange-700 text-orange-100",
  "360p":  "bg-red-800 text-red-100",
  "240p":  "bg-gray-700 text-gray-300",
};

/* ─── quality detection (mirrors proxy injection script) ─────────── */
function detectQuality(url: string): string | null {
  const tiers: [RegExp, string][] = [
    [/[^0-9](2160)[^0-9p]|2160p/i, "4K"],
    [/[^0-9](1440)[^0-9p]|1440p/i, "1440p"],
    [/[^0-9](1080)[^0-9p]|1080p/i, "1080p"],
    [/[^0-9](720)[^0-9p]|720p/i,   "720p"],
    [/[^0-9](480)[^0-9p]|480p/i,   "480p"],
    [/[^0-9](360)[^0-9p]|360p/i,   "360p"],
    [/[^0-9](240)[^0-9p]|240p/i,   "240p"],
  ];
  for (const [re, label] of tiers) if (re.test(url)) return label;
  const wh = url.match(/(\d{3,4})[x×](\d{3,4})/i);
  if (wh) {
    const h = Math.min(parseInt(wh[1]), parseInt(wh[2]));
    const map: Record<number, string> = { 240: "240p", 360: "360p", 480: "480p", 720: "720p", 1080: "1080p", 1440: "1440p", 2160: "4K" };
    if (map[h]) return map[h];
  }
  return null;
}

/* ─── HLS player hook ────────────────────────────────────────────── */
function useHlsPlayer(videoRef: React.RefObject<HTMLVideoElement | null>) {
  const hlsRef = useRef<Hls | null>(null);

  const loadStream = useCallback((url: string) => {
    const video = videoRef.current;
    if (!video) return;
    if (hlsRef.current) { hlsRef.current.destroy(); hlsRef.current = null; }
    video.removeAttribute("src");
    video.load();

    if (Hls.isSupported()) {
      const hls = new Hls({ enableWorker: false });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { video.play().catch(() => {}); });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
      video.play().catch(() => {});
    }
  }, [videoRef]);

  useEffect(() => () => { hlsRef.current?.destroy(); }, []);
  return { loadStream };
}

/* ─── small reusable components ──────────────────────────────────── */
function QualityBadge({ quality }: { quality: string | null }) {
  if (!quality) return null;
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${QUALITY_COLORS[quality] ?? "bg-gray-700 text-gray-300"}`}>
      {quality}
    </span>
  );
}

function CopyBtn({ text, label = "Copy URL" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      className="flex-1 sm:flex-none text-xs px-3 py-1.5 rounded-md border border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 active:scale-95 transition whitespace-nowrap"
    >
      {copied ? "✓ Copied" : label}
    </button>
  );
}

/* ─── main component ─────────────────────────────────────────────── */
export default function App() {
  const [inputUrl, setInputUrl]       = useState("");
  const [status, setStatus]           = useState<Status>("idle");
  const [streams, setStreams]          = useState<StreamEntry[]>([]);
  const [networkLog, setNetworkLog]   = useState<NetworkEntry[]>([]);
  const [activeStream, setActive]     = useState<string | null>(null);
  const [iframeSrc, setIframeSrc]     = useState<string | null>(null);
  const [scanLog, setScanLog]         = useState<string[]>([]);
  const [showNetPanel, setShowNet]    = useState(false);

  const videoRef  = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const netEndRef = useRef<HTMLDivElement>(null);
  const hardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { loadStream } = useHlsPlayer(videoRef);

  const pushLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString();
    setScanLog((p) => [...p, `[${ts}] ${msg}`]);
  }, []);

  const clearTimers = () => {
    if (hardTimer.current) clearTimeout(hardTimer.current);
    if (doneTimer.current) clearTimeout(doneTimer.current);
  };

  const markDone = useCallback(() => {
    clearTimers();
    setStatus("done");
    pushLog("Scan complete.");
  }, [pushLog]);

  /* postMessage handler */
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (!ev.data || typeof ev.data !== "object") return;
      const { type, url, quality } = ev.data as { type: string; url?: string; quality?: string | null };

      if (type === "NETWORK_REQUEST" && url) {
        const isStream = /\.m3u8|\.mpd|[/_-](hls|playlist|manifest|master)[/_\-.?]/i.test(url);
        setNetworkLog((p) => {
          if (p.some((e) => e.url === url)) return p;
          const next = [...p, { url, isStream }];
          return next.length > MAX_NET_LOG ? next.slice(-MAX_NET_LOG) : next;
        });
      }

      if (type === "STREAM_FOUND" && url) {
        pushLog(`Stream detected: ${url}${quality ? ` [${quality}]` : ""}`);
        setStreams((p) => p.some((s) => s.url === url) ? p : [...p, { url, quality: quality ?? null, detectedAt: Date.now() }]);
      }

      if (type === "M3U8_PAGE_LOADED") {
        pushLog("Page loaded — watching for late dynamic requests…");
        if (doneTimer.current) clearTimeout(doneTimer.current);
        doneTimer.current = setTimeout(markDone, DONE_DELAY_MS);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [markDone, pushLog]);

  /* auto-scroll network log */
  useEffect(() => {
    if (showNetPanel) netEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [networkLog, showNetPanel]);

  /* load stream into player */
  useEffect(() => { if (activeStream) loadStream(activeStream); }, [activeStream, loadStream]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const url = inputUrl.trim();
    if (!url) return;

    clearTimers();
    setStreams([]);
    setNetworkLog([]);
    setActive(null);
    setScanLog([]);
    setStatus("scanning");
    setIframeSrc(null);
    pushLog(`Starting scan: ${url}`);

    /* direct stream URL fast path */
    const pathname = (() => { try { return new URL(url).pathname; } catch { return url; } })();
    if (/\.(m3u8|mpd)$/i.test(pathname)) {
      pushLog("Direct stream URL — skipping HTML fetch.");
      const quality = detectQuality(url);
      setStreams([{ url, quality, detectedAt: Date.now() }]);
      setStatus("done");
      pushLog("Scan complete.");
      return;
    }

    /* static regex scan */
    pushLog("Fetching HTML for static scan…");
    fetch(`/api/extract?url=${encodeURIComponent(url)}`)
      .then((r) => r.json())
      .then((d: { m3u8_urls?: string[]; error?: string }) => {
        if (d.error) { pushLog(`Static scan error: ${d.error}`); return; }
        if (d.m3u8_urls?.length) {
          pushLog(`Static scan found ${d.m3u8_urls.length} URL(s).`);
          d.m3u8_urls.forEach((u) => {
            const quality = detectQuality(u);
            setStreams((p) => p.some((s) => s.url === u) ? p : [...p, { url: u, quality, detectedAt: Date.now() }]);
          });
        } else {
          pushLog("Static scan: no streams found in HTML source.");
        }
      })
      .catch((err) => pushLog(`Static scan failed: ${String(err)}`));

    /* dynamic iframe */
    pushLog("Launching background sandbox for dynamic interception…");
    setTimeout(() => setIframeSrc(`/api/proxy?url=${encodeURIComponent(url)}`), 0);

    hardTimer.current = setTimeout(() => { pushLog("Hard timeout reached."); markDone(); }, HARD_TIMEOUT_MS);
  };

  const openStream = (url: string) => {
    setActive(url);
    setTimeout(() => playerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  };

  const noStreams = status === "done" && streams.length === 0;

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex flex-col items-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-2xl">

        {/* Header */}
        <div className="mb-8 text-center">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-1.5">M3U8 Extractor</h1>
          <p className="text-gray-400 text-sm">Intercepts fetch, XHR, and video src — detects HLS & DASH streams in real time.</p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2 mb-6">
          <input
            type="url"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="https://example.com/watch  or  stream.m3u8"
            required
            disabled={status === "scanning"}
            className="flex-1 rounded-lg bg-gray-800 border border-gray-700 px-4 py-3 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={status === "scanning"}
            className="rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed px-6 py-3 text-sm font-semibold text-white transition active:scale-95"
          >
            {status === "scanning" ? "Scanning…" : "Extract"}
          </button>
        </form>

        {/* Status bar */}
        {status === "scanning" && (
          <div className="flex items-center gap-3 mb-5 text-sm text-gray-400">
            <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-violet-500" />
            </span>
            <span className="flex-1 min-w-0 truncate">
              Intercepting network calls · {networkLog.length} requests
              {streams.length > 0 && <> · <span className="text-violet-400 font-medium">{streams.length} stream{streams.length !== 1 ? "s" : ""}</span></>}
            </span>
            <button type="button" onClick={markDone} className="flex-shrink-0 text-xs text-gray-600 hover:text-gray-300 transition">Stop</button>
          </div>
        )}

        {/* ── Real-time stream detection panel ────────────────── */}
        {(streams.length > 0 || status === "scanning") && (
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm text-gray-400">
                <span className="font-semibold text-violet-400">{streams.length}</span>{" "}
                {streams.length === 1 ? "stream" : "streams"} detected
                {status === "done" && " · scan complete"}
              </p>
              {streams.length > 0 && (
                <button
                  onClick={() => navigator.clipboard.writeText(streams.map((s) => s.url).join("\n")).catch(() => {})}
                  className="text-xs text-gray-500 hover:text-gray-300 transition"
                >
                  Copy all
                </button>
              )}
            </div>

            {streams.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-800 px-4 py-5 text-center text-xs text-gray-600">
                Watching for streams…
              </div>
            ) : (
              <ul className="space-y-2">
                {streams.map((s, i) => (
                  <li
                    key={s.url}
                    className={`rounded-lg border px-3 py-3 transition ${activeStream === s.url ? "border-violet-600 bg-violet-950/30" : "border-gray-800 bg-gray-900"}`}
                  >
                    <div className="flex items-start gap-2 mb-2">
                      <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full bg-violet-900/60 text-violet-400 text-xs flex items-center justify-center font-mono">{i + 1}</span>
                      <span className="flex-1 font-mono text-xs text-gray-300 break-all leading-relaxed">{s.url}</span>
                      <QualityBadge quality={s.quality} />
                    </div>
                    <div className="flex gap-2 pl-7">
                      <CopyBtn text={s.url} label="Copy URL" />
                      <button
                        onClick={() => openStream(s.url)}
                        className={`flex-1 sm:flex-none text-xs px-3 py-1.5 rounded-md border transition whitespace-nowrap active:scale-95 ${
                          activeStream === s.url
                            ? "border-violet-500 bg-violet-600 text-white"
                            : "border-violet-700 text-violet-400 hover:bg-violet-700 hover:text-white"
                        }`}
                      >
                        {activeStream === s.url ? "▶ Playing" : "Open Stream"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ── HLS Video Player ─────────────────────────────────── */}
        <div ref={playerRef} className={activeStream ? "mb-6" : "hidden"}>
          {activeStream && (
            <div className="flex items-center gap-2 mb-2 px-1">
              <p className="text-xs text-gray-500 font-mono truncate flex-1">{activeStream}</p>
              <QualityBadge quality={detectQuality(activeStream)} />
            </div>
          )}
          <div className="relative w-full rounded-xl overflow-hidden border border-gray-800 bg-black" style={{ aspectRatio: "16/9" }}>
            <video ref={videoRef} controls autoPlay playsInline className="absolute inset-0 w-full h-full" />
          </div>
        </div>

        {/* ── Network request log panel ─────────────────────────── */}
        {networkLog.length > 0 && (
          <div className="mb-6">
            <button
              onClick={() => setShowNet((v) => !v)}
              className="flex items-center gap-2 text-xs text-gray-500 hover:text-gray-300 transition mb-2 w-full"
            >
              <span className="flex-1 text-left uppercase tracking-widest">
                Network log ({networkLog.length}{networkLog.length >= MAX_NET_LOG ? "+" : ""} requests)
              </span>
              <span>{showNetPanel ? "▲ Hide" : "▼ Show"}</span>
            </button>

            {showNetPanel && (
              <div className="rounded-lg border border-gray-800 bg-gray-900/60 overflow-hidden">
                {/* legend */}
                <div className="flex items-center gap-4 px-3 py-2 border-b border-gray-800 text-[10px] text-gray-600 uppercase tracking-wide">
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-violet-500 inline-block" />Stream</span>
                  <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-700 inline-block" />Other</span>
                </div>
                <div className="max-h-60 overflow-y-auto font-mono text-[11px] divide-y divide-gray-800/50">
                  {networkLog.map((entry, i) => (
                    <div
                      key={i}
                      className={`flex items-center gap-2 px-3 py-1.5 ${entry.isStream ? "bg-violet-950/20 text-violet-300" : "text-gray-500"}`}
                    >
                      <span className={`flex-shrink-0 w-1.5 h-1.5 rounded-full ${entry.isStream ? "bg-violet-400" : "bg-gray-700"}`} />
                      <span className="flex-1 truncate">{entry.url}</span>
                      {entry.isStream && <span className="flex-shrink-0 text-[9px] text-violet-500 uppercase">stream</span>}
                    </div>
                  ))}
                  <div ref={netEndRef} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* No streams found */}
        {noStreams && (
          <div className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-8 mb-6 text-center text-sm text-gray-500">
            No streams detected on that page.
          </div>
        )}

        {/* Scan log — only shown when no streams found */}
        {noStreams && scanLog.length > 0 && (
          <div>
            <p className="text-xs text-gray-600 mb-2 uppercase tracking-widest px-1">Scan log</p>
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 px-4 py-3 space-y-1 font-mono text-xs text-gray-500 max-h-56 overflow-y-auto">
              {scanLog.map((line, i) => <div key={i}>{line}</div>)}
            </div>
          </div>
        )}
      </div>

      {/* Hidden proxy iframe */}
      {iframeSrc && (
        <iframe
          key={iframeSrc}
          src={iframeSrc}
          title="extractor-sandbox"
          className="hidden"
          sandbox="allow-scripts allow-same-origin allow-forms"
        />
      )}
    </div>
  );
}
