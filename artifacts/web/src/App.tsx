import { useState, useEffect, useRef, useCallback } from "react";

type Status = "idle" | "scanning" | "done";

const DONE_DELAY_MS = 8_000; // wait 8s after page load for late dynamic requests
const HARD_TIMEOUT_MS = 45_000; // give up after 45s regardless

function Extractor() {
  const [inputUrl, setInputUrl] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [foundUrls, setFoundUrls] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [iframeSrc, setIframeSrc] = useState<string | null>(null);

  const hardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = () => {
    if (hardTimerRef.current) clearTimeout(hardTimerRef.current);
    if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
  };

  const markDone = useCallback(() => {
    clearTimers();
    setStatus("done");
  }, []);

  // Listen for postMessage from the proxy iframe
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      if (!ev.data || typeof ev.data !== "object") return;

      if (ev.data.type === "M3U8_FOUND" && typeof ev.data.url === "string") {
        const url: string = ev.data.url;
        setFoundUrls((prev) =>
          prev.includes(url) ? prev : [...prev, url]
        );
      }

      if (ev.data.type === "M3U8_PAGE_LOADED") {
        // Page finished loading — schedule "done" after a grace period
        if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
        doneTimerRef.current = setTimeout(markDone, DONE_DELAY_MS);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [markDone]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = inputUrl.trim();
    if (!url) return;

    clearTimers();
    setFoundUrls([]);
    setErrorMsg(null);
    setStatus("scanning");
    setIframeSrc(null); // reset so iframe remounts

    // Kick off regex scan in parallel (immediate results)
    fetch(`/api/extract?url=${encodeURIComponent(url)}`)
      .then((r) => r.json())
      .then((data: { m3u8_urls: string[] }) => {
        if (Array.isArray(data.m3u8_urls)) {
          data.m3u8_urls.forEach((u) =>
            setFoundUrls((prev) => (prev.includes(u) ? prev : [...prev, u]))
          );
        }
      })
      .catch(() => {});

    // Load the proxy iframe (dynamic interception)
    // Use setTimeout(0) so the null reset above flushes first
    setTimeout(() => {
      setIframeSrc(`/api/proxy?url=${encodeURIComponent(url)}`);
    }, 0);

    // Hard timeout
    hardTimerRef.current = setTimeout(markDone, HARD_TIMEOUT_MS);
  };

  const copyAll = () =>
    navigator.clipboard.writeText(foundUrls.join("\n")).catch(() => {});

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex flex-col items-center px-4 py-16">
      <div className="w-full max-w-2xl">

        {/* Header */}
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">
            M3U8 Extractor
          </h1>
          <p className="text-gray-400 text-sm">
            Detects HLS streams from both static HTML and dynamic JavaScript players.
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex gap-2 mb-8">
          <input
            type="url"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="https://example.com/watch"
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
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-violet-500" />
            </span>
            <span>
              Loading page in background and intercepting network calls
              {foundUrls.length > 0 && (
                <> — <span className="text-violet-400 font-medium">{foundUrls.length} found so far</span></>
              )}
            </span>
            <button
              type="button"
              onClick={markDone}
              className="ml-auto text-xs text-gray-600 hover:text-gray-300 transition"
            >
              Stop
            </button>
          </div>
        )}

        {status === "done" && foundUrls.length === 0 && (
          <div className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-8 text-center text-sm text-gray-500">
            No .m3u8 URLs detected.
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-red-800 bg-red-950/40 px-4 py-3 text-sm text-red-400 mb-4">
            {errorMsg}
          </div>
        )}

        {/* Results */}
        {foundUrls.length > 0 && (
          <div>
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
                  className="flex items-start gap-3 rounded-lg border border-gray-800 bg-gray-900 px-4 py-3 group animate-in fade-in slide-in-from-bottom-1 duration-300"
                >
                  <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full bg-violet-900/60 text-violet-400 text-xs flex items-center justify-center font-mono">
                    {i + 1}
                  </span>
                  <span className="flex-1 font-mono text-xs text-gray-300 break-all leading-relaxed">
                    {url}
                  </span>
                  <button
                    onClick={() => navigator.clipboard.writeText(url).catch(() => {})}
                    title="Copy"
                    className="flex-shrink-0 text-gray-600 hover:text-violet-400 transition text-xs opacity-0 group-hover:opacity-100"
                  >
                    Copy
                  </button>
                </li>
              ))}
            </ul>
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
