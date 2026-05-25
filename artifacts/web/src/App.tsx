import { useState, useEffect, useRef, useCallback } from "react";
import Hls from "hls.js";

type Status = "idle" | "scanning" | "done";

const DONE_DELAY_MS = 8_000;
const HARD_TIMEOUT_MS = 45_000;

/* ─── HLS player hook ─────────────────────────────────────────────── */
function useHlsPlayer(videoRef: React.RefObject<HTMLVideoElement | null>) {
  const hlsRef = useRef<Hls | null>(null);

  const loadStream = useCallback(
    (url: string) => {
      const video = videoRef.current;
      if (!video) return;

      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute("src");
      video.load();

      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: false });
        hlsRef.current = hls;
        hls.loadSource(url);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          video.play().catch(() => {});
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        // Native HLS — Safari / iOS
        video.src = url;
        video.play().catch(() => {});
      }
    },
    [videoRef],
  );

  useEffect(() => () => { hlsRef.current?.destroy(); }, []);

  return { loadStream };
}

/* ─── Copy button ─────────────────────────────────────────────────── */
function CopyBtn({ text, label = "Copy URL" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="flex-1 sm:flex-none text-xs px-3 py-1.5 rounded-md border border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 active:scale-95 transition whitespace-nowrap"
    >
      {copied ? "✓ Copied" : label}
    </button>
  );
}

/* ─── Main component ──────────────────────────────────────────────── */
export default function App() {
  const [inputUrl, setInputUrl]     = useState("");
  const [status, setStatus]         = useState<Status>("idle");
  const [foundUrls, setFoundUrls]   = useState<string[]>([]);
  const [activeStream, setActive]   = useState<string | null>(null);
  const [iframeSrc, setIframeSrc]   = useState<string | null>(null);
  const [log, setLog]               = useState<string[]>([]);

  const videoRef   = useRef<HTMLVideoElement>(null);
  const playerRef  = useRef<HTMLDivElement>(null);
  const hardTimer  = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneTimer  = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { loadStream } = useHlsPlayer(videoRef);

  const pushLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString();
    setLog((p) => [...p, `[${ts}] ${msg}`]);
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

  /* postMessage from proxy iframe */
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (!ev.data || typeof ev.data !== "object") return;
      if (ev.data.type === "M3U8_FOUND" && typeof ev.data.url === "string") {
        const url: string = ev.data.url;
        pushLog(`Stream detected: ${url}`);
        setFoundUrls((p) => (p.includes(url) ? p : [...p, url]));
      }
      if (ev.data.type === "M3U8_PAGE_LOADED") {
        pushLog("Page loaded — waiting for late dynamic requests…");
        if (doneTimer.current) clearTimeout(doneTimer.current);
        doneTimer.current = setTimeout(markDone, DONE_DELAY_MS);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [markDone, pushLog]);

  /* Load stream into player */
  useEffect(() => {
    if (activeStream) loadStream(activeStream);
  }, [activeStream, loadStream]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const url = inputUrl.trim();
    if (!url) return;

    clearTimers();
    setFoundUrls([]);
    setActive(null);
    setLog([]);
    setStatus("scanning");
    setIframeSrc(null);
    pushLog(`Starting scan: ${url}`);

    /* Direct .m3u8 fast path */
    const pathname = (() => { try { return new URL(url).pathname; } catch { return url; } })();
    if (pathname.toLowerCase().endsWith(".m3u8")) {
      pushLog("Direct .m3u8 URL — skipping HTML fetch.");
      setFoundUrls([url]);
      setStatus("done");
      pushLog("Scan complete.");
      return;
    }

    /* Static regex scan */
    pushLog("Fetching HTML for static scan…");
    fetch(`/api/extract?url=${encodeURIComponent(url)}`)
      .then((r) => r.json())
      .then((d: { m3u8_urls?: string[]; error?: string }) => {
        if (d.error) { pushLog(`Static scan error: ${d.error}`); return; }
        if (d.m3u8_urls?.length) {
          pushLog(`Static scan found ${d.m3u8_urls.length} URL(s).`);
          d.m3u8_urls.forEach((u) =>
            setFoundUrls((p) => (p.includes(u) ? p : [...p, u])),
          );
        } else {
          pushLog("Static scan: no .m3u8 found in HTML source.");
        }
      })
      .catch((err) => pushLog(`Static scan failed: ${String(err)}`));

    /* Dynamic proxy iframe */
    pushLog("Loading page in background sandbox for dynamic interception…");
    setTimeout(() => setIframeSrc(`/api/proxy?url=${encodeURIComponent(url)}`), 0);

    hardTimer.current = setTimeout(() => {
      pushLog("Hard timeout reached.");
      markDone();
    }, HARD_TIMEOUT_MS);
  };

  const openStream = (url: string) => {
    setActive(url);
    setTimeout(() => playerRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  };

  const noStreams = status === "done" && foundUrls.length === 0;

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex flex-col items-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-2xl">

        {/* Header */}
        <div className="mb-8 sm:mb-10 text-center">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-1.5">
            M3U8 Extractor
          </h1>
          <p className="text-gray-400 text-sm">
            Detects HLS streams from static HTML and dynamic JavaScript players.
          </p>
        </div>

        {/* Form — stacks on mobile, row on sm+ */}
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
              Intercepting network calls
              {foundUrls.length > 0 && (
                <> — <span className="text-violet-400 font-medium">{foundUrls.length} found</span></>
              )}
            </span>
            <button
              type="button"
              onClick={markDone}
              className="flex-shrink-0 text-xs text-gray-600 hover:text-gray-300 transition"
            >
              Stop
            </button>
          </div>
        )}

        {/* Results list */}
        {foundUrls.length > 0 && (
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm text-gray-400">
                <span className="font-semibold text-violet-400">{foundUrls.length}</span>{" "}
                {foundUrls.length === 1 ? "stream" : "streams"} detected
                {status === "done" && " · scan complete"}
              </p>
              <button
                onClick={() => navigator.clipboard.writeText(foundUrls.join("\n")).catch(() => {})}
                className="text-xs text-gray-500 hover:text-gray-300 transition"
              >
                Copy all
              </button>
            </div>

            <ul className="space-y-2">
              {foundUrls.map((url, i) => (
                <li
                  key={url}
                  className={`rounded-lg border px-3 py-3 transition ${
                    activeStream === url
                      ? "border-violet-600 bg-violet-950/30"
                      : "border-gray-800 bg-gray-900"
                  }`}
                >
                  {/* Row 1: index + URL */}
                  <div className="flex items-start gap-2 mb-2">
                    <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full bg-violet-900/60 text-violet-400 text-xs flex items-center justify-center font-mono">
                      {i + 1}
                    </span>
                    <span className="flex-1 font-mono text-xs text-gray-300 break-all leading-relaxed">
                      {url}
                    </span>
                  </div>
                  {/* Row 2: action buttons */}
                  <div className="flex gap-2 pl-7">
                    <CopyBtn text={url} label="Copy URL" />
                    <button
                      onClick={() => openStream(url)}
                      className={`flex-1 sm:flex-none text-xs px-3 py-1.5 rounded-md border transition whitespace-nowrap active:scale-95 ${
                        activeStream === url
                          ? "border-violet-500 bg-violet-600 text-white"
                          : "border-violet-700 text-violet-400 hover:bg-violet-700 hover:text-white"
                      }`}
                    >
                      {activeStream === url ? "▶ Playing" : "Open Stream"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* ── HLS Video Player ───────────────────────────────────── */}
        <div ref={playerRef} className={activeStream ? "mb-6" : "hidden"}>
          {activeStream && (
            <p className="text-xs text-gray-500 mb-2 font-mono truncate px-1">
              {activeStream}
            </p>
          )}
          <div className="relative w-full rounded-xl overflow-hidden border border-gray-800 bg-black" style={{ aspectRatio: "16/9" }}>
            <video
              ref={videoRef}
              controls
              autoPlay
              playsInline
              className="absolute inset-0 w-full h-full"
            />
          </div>
        </div>

        {/* No streams found */}
        {noStreams && (
          <div className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-8 mb-6 text-center text-sm text-gray-500">
            No .m3u8 streams detected on that page.
          </div>
        )}

        {/* Scan log — only shown when no results */}
        {noStreams && log.length > 0 && (
          <div>
            <p className="text-xs text-gray-600 mb-2 uppercase tracking-widest px-1">Scan log</p>
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 px-4 py-3 space-y-1 font-mono text-xs text-gray-500 max-h-56 overflow-y-auto">
              {log.map((line, i) => <div key={i}>{line}</div>)}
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
