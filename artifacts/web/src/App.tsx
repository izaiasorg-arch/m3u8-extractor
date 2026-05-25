import { useState, useEffect, useRef, useCallback } from "react";
import Hls from "hls.js";

type Status = "idle" | "scanning" | "done";

const DONE_DELAY_MS = 8_000;
const HARD_TIMEOUT_MS = 45_000;

function useHlsPlayer(videoRef: React.RefObject<HTMLVideoElement | null>) {
  const hlsRef = useRef<Hls | null>(null);

  const loadStream = useCallback((url: string) => {
    const video = videoRef.current;
    if (!video) return;

    // Destroy previous instance
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (Hls.isSupported()) {
      const hls = new Hls({ enableWorker: false });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Native HLS (Safari)
      video.src = url;
      video.play().catch(() => {});
    }
  }, [videoRef]);

  useEffect(() => {
    return () => {
      hlsRef.current?.destroy();
    };
  }, []);

  return { loadStream };
}

function CopyButton({ text, label = "Copy URL" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const handle = () => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      onClick={handle}
      className="text-xs px-2 py-1 rounded border border-gray-700 text-gray-400 hover:text-white hover:border-gray-500 transition whitespace-nowrap"
    >
      {copied ? "Copied!" : label}
    </button>
  );
}

function Extractor() {
  const [inputUrl, setInputUrl] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [foundUrls, setFoundUrls] = useState<string[]>([]);
  const [activeStream, setActiveStream] = useState<string | null>(null);
  const [iframeSrc, setIframeSrc] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const hardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { loadStream } = useHlsPlayer(videoRef);

  const pushLog = useCallback((msg: string) => {
    const ts = new Date().toLocaleTimeString();
    setLog((prev) => [...prev, `[${ts}] ${msg}`]);
  }, []);

  const clearTimers = () => {
    if (hardTimerRef.current) clearTimeout(hardTimerRef.current);
    if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
  };

  const markDone = useCallback(() => {
    clearTimers();
    setStatus("done");
    pushLog("Scan complete.");
  }, [pushLog]);

  // postMessage listener from proxy iframe
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (!ev.data || typeof ev.data !== "object") return;

      if (ev.data.type === "M3U8_FOUND" && typeof ev.data.url === "string") {
        const url: string = ev.data.url;
        pushLog(`Stream detected: ${url}`);
        setFoundUrls((prev) => (prev.includes(url) ? prev : [...prev, url]));
      }

      if (ev.data.type === "M3U8_PAGE_LOADED") {
        pushLog("Page loaded — waiting for late dynamic requests…");
        if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
        doneTimerRef.current = setTimeout(markDone, DONE_DELAY_MS);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [markDone, pushLog]);

  // Load stream into player when activeStream changes
  useEffect(() => {
    if (activeStream) loadStream(activeStream);
  }, [activeStream, loadStream]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = inputUrl.trim();
    if (!url) return;

    clearTimers();
    setFoundUrls([]);
    setActiveStream(null);
    setLog([]);
    setStatus("scanning");
    setIframeSrc(null);

    pushLog(`Starting scan: ${url}`);

    // Fast path: direct .m3u8 URL
    const path = (() => { try { return new URL(url).pathname; } catch { return url; } })();
    if (path.toLowerCase().endsWith(".m3u8")) {
      pushLog("Direct .m3u8 URL — skipping HTML fetch.");
      setFoundUrls([url]);
      setStatus("done");
      pushLog("Scan complete.");
      return;
    }

    // Regex scan (immediate static results)
    pushLog("Fetching page HTML for static scan…");
    fetch(`/api/extract?url=${encodeURIComponent(url)}`)
      .then((r) => r.json())
      .then((data: { m3u8_urls?: string[]; error?: string }) => {
        if (data.error) {
          pushLog(`Static scan error: ${data.error}`);
          return;
        }
        if (data.m3u8_urls?.length) {
          pushLog(`Static scan found ${data.m3u8_urls.length} URL(s).`);
          data.m3u8_urls.forEach((u) =>
            setFoundUrls((prev) => (prev.includes(u) ? prev : [...prev, u]))
          );
        } else {
          pushLog("Static scan: no .m3u8 found in HTML source.");
        }
      })
      .catch((err) => pushLog(`Static scan failed: ${String(err)}`));

    // Proxy iframe (dynamic interception)
    pushLog("Loading page in background sandbox for dynamic interception…");
    setTimeout(() => {
      setIframeSrc(`/api/proxy?url=${encodeURIComponent(url)}`);
    }, 0);

    hardTimerRef.current = setTimeout(() => {
      pushLog("Hard timeout reached.");
      markDone();
    }, HARD_TIMEOUT_MS);
  };

  const openStream = (url: string) => {
    setActiveStream(url);
    videoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const copyAll = () =>
    navigator.clipboard.writeText(foundUrls.join("\n")).catch(() => {});

  const showLog = status === "done" && foundUrls.length === 0;

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex flex-col items-center px-4 py-16">
      <div className="w-full max-w-2xl">

        {/* Header */}
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">
            M3U8 Extractor
          </h1>
          <p className="text-gray-400 text-sm">
            Detects HLS streams from static HTML and dynamic JavaScript players.
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex gap-2 mb-8">
          <input
            type="url"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="https://example.com/watch  or  https://cdn.example.com/stream.m3u8"
            required
            disabled={status === "scanning"}
            className="flex-1 rounded-lg bg-gray-800 border border-gray-700 px-4 py-3 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={status === "scanning"}
            className="rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed px-5 py-3 text-sm font-semibold text-white transition"
          >
            {status === "scanning" ? "Scanning…" : "Extract"}
          </button>
        </form>

        {/* Status bar */}
        {status === "scanning" && (
          <div className="flex items-center gap-3 mb-6 text-sm text-gray-400">
            <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-violet-500" />
            </span>
            <span className="flex-1">
              Intercepting network calls
              {foundUrls.length > 0 && (
                <> — <span className="text-violet-400 font-medium">{foundUrls.length} found</span></>
              )}
            </span>
            <button
              type="button"
              onClick={markDone}
              className="text-xs text-gray-600 hover:text-gray-300 transition"
            >
              Stop
            </button>
          </div>
        )}

        {/* Results */}
        {foundUrls.length > 0 && (
          <div className="mb-8">
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm text-gray-400">
                <span className="font-semibold text-violet-400">{foundUrls.length}</span>{" "}
                {foundUrls.length === 1 ? "stream" : "streams"} detected
                {status === "done" && " · scan complete"}
              </p>
              <button
                onClick={copyAll}
                className="text-xs text-gray-500 hover:text-gray-300 transition"
              >
                Copy all
              </button>
            </div>

            <ul className="space-y-2">
              {foundUrls.map((url, i) => (
                <li
                  key={url}
                  className={`flex items-start gap-3 rounded-lg border px-4 py-3 transition ${
                    activeStream === url
                      ? "border-violet-600 bg-violet-950/30"
                      : "border-gray-800 bg-gray-900"
                  }`}
                >
                  <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full bg-violet-900/60 text-violet-400 text-xs flex items-center justify-center font-mono">
                    {i + 1}
                  </span>
                  <span className="flex-1 font-mono text-xs text-gray-300 break-all leading-relaxed">
                    {url}
                  </span>
                  <div className="flex flex-col gap-1 flex-shrink-0">
                    <CopyButton text={url} label="Copy URL" />
                    <button
                      onClick={() => openStream(url)}
                      className="text-xs px-2 py-1 rounded border border-violet-700 text-violet-400 hover:bg-violet-700 hover:text-white transition whitespace-nowrap"
                    >
                      Open Stream
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Video player */}
        {activeStream && (
          <div className="mb-8">
            <p className="text-xs text-gray-500 mb-2 font-mono truncate">{activeStream}</p>
            <div className="rounded-xl overflow-hidden border border-gray-800 bg-black aspect-video">
              <video
                ref={videoRef}
                controls
                autoPlay
                playsInline
                className="w-full h-full"
              />
            </div>
          </div>
        )}

        {/* No result + error log */}
        {status === "done" && foundUrls.length === 0 && (
          <div className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-6 mb-8 text-center text-sm text-gray-500">
            No .m3u8 streams detected on that page.
          </div>
        )}

        {showLog && log.length > 0 && (
          <div>
            <p className="text-xs text-gray-500 mb-2 uppercase tracking-widest">Scan log</p>
            <div className="rounded-lg border border-gray-800 bg-gray-900/60 px-4 py-3 space-y-1 font-mono text-xs text-gray-500 max-h-60 overflow-y-auto">
              {log.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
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

export default function App() {
  return <Extractor />;
}
