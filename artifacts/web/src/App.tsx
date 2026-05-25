import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useExtractM3u8 } from "@workspace/api-client-react";

const queryClient = new QueryClient();

function Extractor() {
  const [inputUrl, setInputUrl] = useState("");
  const [submittedUrl, setSubmittedUrl] = useState<string | undefined>(undefined);

  const { data, isFetching, error, refetch } = useExtractM3u8(
    { url: submittedUrl ?? "" },
    {
      query: {
        enabled: !!submittedUrl,
        retry: false,
      },
    }
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputUrl.trim();
    if (!trimmed) return;
    if (trimmed === submittedUrl) {
      refetch();
    } else {
      setSubmittedUrl(trimmed);
    }
  };

  const errorMessage =
    error && typeof error === "object" && "data" in error
      ? (error as { data?: { error?: string } }).data?.error ?? "Something went wrong."
      : error
      ? "Something went wrong."
      : null;

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 flex flex-col items-center px-4 py-16">
      <div className="w-full max-w-2xl">
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">
            M3U8 Extractor
          </h1>
          <p className="text-gray-400 text-sm">
            Enter a page URL to find all HLS stream URLs hidden inside.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2 mb-8">
          <input
            type="url"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="https://example.com/watch"
            required
            className="flex-1 rounded-lg bg-gray-800 border border-gray-700 px-4 py-3 text-sm text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition"
          />
          <button
            type="submit"
            disabled={isFetching}
            className="rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed px-5 py-3 text-sm font-semibold text-white transition"
          >
            {isFetching ? "Scanning…" : "Extract"}
          </button>
        </form>

        {isFetching && (
          <div className="text-center text-gray-400 text-sm animate-pulse">
            Fetching page and scanning for streams…
          </div>
        )}

        {errorMessage && !isFetching && (
          <div className="rounded-lg border border-red-800 bg-red-950/40 px-4 py-3 text-sm text-red-400">
            {errorMessage}
          </div>
        )}

        {data && !isFetching && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <p className="text-sm text-gray-400">
                Found{" "}
                <span className="font-semibold text-violet-400">
                  {data.count}
                </span>{" "}
                {data.count === 1 ? "stream" : "streams"}
              </p>
              {data.count > 0 && (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(data.m3u8_urls.join("\n"));
                  }}
                  className="text-xs text-gray-500 hover:text-gray-300 transition"
                >
                  Copy all
                </button>
              )}
            </div>

            {data.count === 0 ? (
              <div className="rounded-lg border border-gray-800 bg-gray-900 px-4 py-8 text-center text-sm text-gray-500">
                No .m3u8 URLs found on that page.
              </div>
            ) : (
              <ul className="space-y-2">
                {data.m3u8_urls.map((url, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-3 rounded-lg border border-gray-800 bg-gray-900 px-4 py-3 group"
                  >
                    <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full bg-violet-900/60 text-violet-400 text-xs flex items-center justify-center font-mono">
                      {i + 1}
                    </span>
                    <span className="flex-1 font-mono text-xs text-gray-300 break-all leading-relaxed">
                      {url}
                    </span>
                    <button
                      onClick={() => navigator.clipboard.writeText(url)}
                      title="Copy"
                      className="flex-shrink-0 text-gray-600 hover:text-violet-400 transition text-xs opacity-0 group-hover:opacity-100"
                    >
                      Copy
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Extractor />
    </QueryClientProvider>
  );
}
