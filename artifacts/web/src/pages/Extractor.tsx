import { useState, useEffect, useRef, useCallback } from "react";
import { Search, Copy, Play, ChevronDown, Loader2, X, Wrench } from "lucide-react";
import { useHlsPlayer } from "../lib/useHlsPlayer";

type Status = "idle" | "scanning" | "done";

interface StreamEntry { url: string; quality: string | null; detectedAt: number }
interface NetworkEntry { url: string; isStream: boolean }

const DONE_DELAY_MS = 8_000;
const HARD_TIMEOUT_MS = 45_000;
const MAX_NET_LOG = 300;

const QUALITY_STYLES: Record<string, string> = {
  "4K":    "bg-violet-500/20 text-violet-300 border-violet-500/30",
  "1080p": "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  "720p":  "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  "480p":  "bg-orange-500/20 text-orange-300 border-orange-500/30",
  "360p":  "bg-red-500/20 text-red-400 border-red-500/30",
  "240p":  "bg-gray-500/20 text-gray-400 border-gray-500/30",
};

function detectQuality(url: string): string | null {
  const tiers: [RegExp, string][] = [
    [/2160p|[^0-9]2160[^0-9p]/i, "4K"],
    [/1440p|[^0-9]1440[^0-9p]/i, "1440p"],
    [/1080p|[^0-9]1080[^0-9p]/i, "1080p"],
    [/720p|[^0-9]720[^0-9p]/i, "720p"],
    [/480p|[^0-9]480[^0-9p]/i, "480p"],
    [/360p|[^0-9]360[^0-9p]/i, "360p"],
    [/240p|[^0-9]240[^0-9p]/i, "240p"],
  ];
  for (const [re, label] of tiers) if (re.test(url)) return label;
  return null;
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      className="p-1.5 rounded-md border border-border hover:border-primary/50 hover:text-primary transition active:scale-95"
    >
      {copied ? <span className="text-emerald-400 text-xs">✓</span> : <Copy size={12} />}
    </button>
  );
}

export default function Extractor() {
  const [inputUrl, setInputUrl] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [streams, setStreams] = useState<StreamEntry[]>([]);
  const [networkLog, setNetworkLog] = useState<NetworkEntry[]>([]);
  const [activeStream, setActive] = useState<string | null>(null);
  const [iframeSrc, setIframeSrc] = useState<string | null>(null);
  const [scanLog, setScanLog] = useState<string[]>([]);
  const [showNet, setShowNet] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const netEndRef = useRef<HTMLDivElement>(null);
  const hardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { loadStream } = useHlsPlayer(videoRef);

  const pushLog = useCallback((msg: string) => {
    setScanLog((p) => [...p, `[${new Date().toLocaleTimeString()}] ${msg}`]);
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
        pushLog(`Stream: ${url}${quality ? ` [${quality}]` : ""}`);
        setStreams((p) => p.some((s) => s.url === url) ? p : [...p, { url, quality: quality ?? null, detectedAt: Date.now() }]);
      }
      if (type === "M3U8_PAGE_LOADED") {
        pushLog("Page loaded. Watching for dynamic requests...");
        if (doneTimer.current) clearTimeout(doneTimer.current);
        doneTimer.current = setTimeout(markDone, DONE_DELAY_MS);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [markDone, pushLog]);

  useEffect(() => {
    if (showNet) netEndRef.current?.scrollIntoView({ block: "nearest" });
  }, [networkLog, showNet]);

  useEffect(() => { if (activeStream) loadStream(activeStream); }, [activeStream, loadStream]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const url = inputUrl.trim();
    if (!url) return;
    clearTimers();
    setStreams([]); setNetworkLog([]); setActive(null); setScanLog([]); setStatus("scanning"); setIframeSrc(null);
    pushLog(`Scanning: ${url}`);
    const pathname = (() => { try { return new URL(url).pathname; } catch { return url; } })();
    if (/\.(m3u8|mpd)$/i.test(pathname)) {
      const quality = detectQuality(url);
      setStreams([{ url, quality, detectedAt: Date.now() }]);
      setStatus("done");
      pushLog("Direct stream URL detected.");
      return;
    }
    pushLog("Static HTML scan...");
    fetch(`/api/extract?url=${encodeURIComponent(url)}`)
      .then((r) => r.json())
      .then((d: { m3u8_urls?: string[]; error?: string }) => {
        if (d.error) { pushLog(`Static scan error: ${d.error}`); return; }
        if (d.m3u8_urls?.length) {
          pushLog(`Static scan: ${d.m3u8_urls.length} URL(s) found.`);
          d.m3u8_urls.forEach((u) => setStreams((p) => p.some((s) => s.url === u) ? p : [...p, { url: u, quality: detectQuality(u), detectedAt: Date.now() }]));
        } else pushLog("Static scan: none found.");
      })
      .catch((err) => pushLog(`Static scan failed: ${String(err)}`));
    pushLog("Dynamic sandbox started...");
    setTimeout(() => setIframeSrc(`/api/proxy?url=${encodeURIComponent(url)}`), 0);
    hardTimer.current = setTimeout(() => { pushLog("Hard timeout reached."); markDone(); }, HARD_TIMEOUT_MS);
  };

  const openStream = (url: string) => {
    setActive(url);
    setTimeout(() => playerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  };

  return (
    <div className="min-h-screen px-4 py-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-6">
        <Wrench size={20} className="text-primary" />
        <div>
          <h1 className="text-lg font-bold text-foreground leading-tight">Stream Extractor</h1>
          <p className="text-xs text-muted-foreground">Intercepts fetch, XHR, video.src in real time</p>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit} className="flex gap-2 mb-5">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            type="url"
            data-testid="input-extractor-url"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="https://example.com/watch  or  stream.m3u8"
            required
            disabled={status === "scanning"}
            className="w-full bg-card border border-border rounded-xl pl-9 pr-3 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition disabled:opacity-50"
          />
        </div>
        <button
          type="submit"
          data-testid="btn-extract"
          disabled={status === "scanning"}
          className="bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl px-5 py-2.5 text-sm font-semibold text-primary-foreground transition active:scale-95 flex-shrink-0"
        >
          {status === "scanning" ? <Loader2 size={16} className="animate-spin" /> : "Extract"}
        </button>
      </form>

      {/* Status bar */}
      {status === "scanning" && (
        <div className="flex items-center gap-2.5 mb-4 px-3 py-2 bg-card rounded-xl border border-border text-xs text-muted-foreground">
          <span className="relative flex h-2 w-2 flex-shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary/60" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
          </span>
          <span className="flex-1 truncate">
            {networkLog.length} requests intercepted
            {streams.length > 0 && <span className="text-primary font-medium"> · {streams.length} stream{streams.length !== 1 ? "s" : ""}</span>}
          </span>
          <button onClick={markDone} className="text-muted-foreground/60 hover:text-muted-foreground transition">
            <X size={13} />
          </button>
        </div>
      )}

      {/* Streams */}
      {(streams.length > 0 || status === "scanning") && (
        <div className="mb-5">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium">
              {streams.length} stream{streams.length !== 1 ? "s" : ""} detected
            </p>
            {streams.length > 1 && (
              <button onClick={() => navigator.clipboard.writeText(streams.map((s) => s.url).join("\n")).catch(() => {})}
                className="text-xs text-muted-foreground hover:text-foreground transition">Copy all</button>
            )}
          </div>
          {streams.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
              Watching for streams...
            </div>
          ) : (
            <div className="space-y-2">
              {streams.map((s, i) => {
                const isActive = activeStream === s.url;
                const qs = s.quality ? (QUALITY_STYLES[s.quality] ?? QUALITY_STYLES["240p"]) : null;
                return (
                  <div key={s.url} className={`rounded-xl border p-3 transition-all ${isActive ? "border-primary/60 bg-primary/5" : "border-border bg-card"}`}>
                    <div className="flex items-start gap-2 mb-2">
                      <span className="flex-shrink-0 w-5 h-5 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center mt-0.5">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        {qs && s.quality && <span className={`inline-block text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border mb-0.5 ${qs}`}>{s.quality}</span>}
                        <p className="text-[11px] font-mono text-muted-foreground break-all leading-relaxed">{s.url}</p>
                      </div>
                    </div>
                    <div className="flex gap-2 pl-7">
                      <button
                        data-testid={`btn-play-extracted-${i}`}
                        onClick={() => openStream(s.url)}
                        className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium transition active:scale-95 ${isActive ? "bg-primary border-primary text-primary-foreground" : "border-primary/50 text-primary hover:bg-primary/10"}`}
                      >
                        <Play size={11} fill={isActive ? "currentColor" : "none"} />
                        {isActive ? "Playing" : "Play"}
                      </button>
                      <CopyBtn text={s.url} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Player */}
      <div ref={playerRef} className={activeStream ? "mb-5" : "hidden"}>
        <div className="relative w-full rounded-xl overflow-hidden border border-border bg-black" style={{ aspectRatio: "16/9" }}>
          <video ref={videoRef} data-testid="video-player-extractor" controls autoPlay playsInline className="absolute inset-0 w-full h-full" />
        </div>
      </div>

      {/* Network log */}
      {networkLog.length > 0 && (
        <div className="mb-4">
          <button
            onClick={() => setShowNet((v) => !v)}
            className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition w-full mb-2"
          >
            <ChevronDown size={12} className={`transition-transform ${showNet ? "rotate-180" : ""}`} />
            <span className="flex-1 text-left uppercase tracking-widest">
              Network log ({networkLog.length}{networkLog.length >= MAX_NET_LOG ? "+" : ""})
            </span>
          </button>
          {showNet && (
            <div className="rounded-xl border border-border bg-card/60 overflow-hidden">
              <div className="max-h-56 overflow-y-auto font-mono text-[10px] divide-y divide-border/50">
                {networkLog.map((entry, i) => (
                  <div key={i} className={`flex items-center gap-2 px-3 py-1.5 ${entry.isStream ? "text-primary/80 bg-primary/5" : "text-muted-foreground"}`}>
                    <span className={`flex-shrink-0 w-1.5 h-1.5 rounded-full ${entry.isStream ? "bg-primary" : "bg-muted-foreground/30"}`} />
                    <span className="flex-1 truncate">{entry.url}</span>
                  </div>
                ))}
                <div ref={netEndRef} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Scan log when no streams */}
      {status === "done" && streams.length === 0 && scanLog.length > 0 && (
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-widest mb-2">Scan log</p>
          <div className="rounded-xl border border-border bg-card/60 px-4 py-3 space-y-1 font-mono text-xs text-muted-foreground max-h-52 overflow-y-auto">
            {scanLog.map((line, i) => <div key={i}>{line}</div>)}
          </div>
        </div>
      )}

      {iframeSrc && (
        <iframe key={iframeSrc} src={iframeSrc} title="extractor-sandbox" className="hidden" sandbox="allow-scripts allow-same-origin allow-forms" />
      )}
    </div>
  );
}
