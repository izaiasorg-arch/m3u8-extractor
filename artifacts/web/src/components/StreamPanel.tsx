import { useState } from "react";
import { Copy, Play, ExternalLink, ChevronDown, AlertCircle, Loader2, Cpu } from "lucide-react";
import type { StreamResult } from "@workspace/api-client-react";

const QUALITY_STYLES: Record<string, string> = {
  "4K":    "bg-violet-500/20 text-violet-300 border-violet-500/30",
  "1440p": "bg-blue-500/20 text-blue-300 border-blue-500/30",
  "1080p": "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  "720p":  "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  "480p":  "bg-orange-500/20 text-orange-300 border-orange-500/30",
  "360p":  "bg-red-500/20 text-red-400 border-red-500/30",
  "240p":  "bg-gray-500/20 text-gray-400 border-gray-500/30",
};

const TYPE_STYLES: Record<string, string> = {
  "HLS":  "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  "DASH": "bg-blue-500/10 text-blue-400 border-blue-500/20",
};

interface StreamPanelProps {
  streams: StreamResult[];
  providerUrls: string[];
  errors: string[];
  activeUrl: string | null;
  onPlay: (url: string) => void;
  isLoading?: boolean;
  isDeepScanning?: boolean;
  onDeepScan?: () => void;
}

function CopyBtn({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      data-testid="btn-copy-stream"
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard.writeText(text).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="p-1.5 rounded-md border border-border hover:border-primary/50 hover:text-primary transition-all active:scale-95"
      title="Copy URL"
    >
      <Copy size={13} className={copied ? "text-emerald-400" : ""} />
    </button>
  );
}

export function StreamPanel({
  streams,
  providerUrls,
  errors,
  activeUrl,
  onPlay,
  isLoading,
  isDeepScanning,
  onDeepScan,
}: StreamPanelProps) {
  const [showErrors, setShowErrors] = useState(false);
  const [showProviders, setShowProviders] = useState(false);

  if (isLoading) {
    return (
      <div className="flex items-center gap-3 py-8 justify-center text-muted-foreground">
        <Loader2 size={18} className="animate-spin" />
        <span className="text-sm">Resolving streams across providers…</span>
      </div>
    );
  }

  if (isDeepScanning && streams.length === 0) {
    return (
      <div className="flex items-center gap-3 py-8 justify-center text-violet-400/70">
        <Cpu size={18} className="animate-pulse" />
        <span className="text-sm">Deep Scan Running…</span>
      </div>
    );
  }

  if (streams.length === 0) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-dashed border-border py-8 text-center">
          <AlertCircle size={24} className="text-muted-foreground mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">No direct streams found.</p>
          {onDeepScan ? (
            <button
              onClick={onDeepScan}
              className="mt-3 inline-flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border border-violet-500/40 text-violet-400 hover:bg-violet-500/10 transition active:scale-95"
            >
              <Cpu size={12} /> Run Deep Scan
            </button>
          ) : (
            <p className="text-xs text-muted-foreground/70 mt-1">Try a provider link below or use the Extractor tool.</p>
          )}
        </div>
        {providerUrls.length > 0 && (
          <ProviderLinks
            providerUrls={providerUrls}
            showProviders={showProviders}
            setShowProviders={setShowProviders}
          />
        )}
        {errors.length > 0 && (
          <ErrorLog errors={errors} showErrors={showErrors} setShowErrors={setShowErrors} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium">
          {streams.length} stream{streams.length !== 1 ? "s" : ""} found
          {isDeepScanning && (
            <span className="ml-2 text-violet-400 animate-pulse">+ scanning…</span>
          )}
        </p>
        {streams.length > 0 && (
          <button
            onClick={() => navigator.clipboard.writeText(streams.map((s) => s.url).join("\n")).catch(() => {})}
            className="text-xs text-muted-foreground hover:text-foreground transition"
          >
            Copy all
          </button>
        )}
      </div>

      {streams.map((stream, i) => {
        const isActive = stream.url === activeUrl;
        const qualityStyle = stream.quality ? (QUALITY_STYLES[stream.quality] ?? QUALITY_STYLES["240p"]) : null;
        const isDeep = stream.provider?.includes("[deep]");
        const streamType = stream.url.includes(".m3u8") ? "HLS" : stream.url.includes(".mpd") ? "DASH" : null;

        return (
          <div
            key={stream.url}
            data-testid={`stream-item-${i}`}
            className={`rounded-xl border p-3 transition-all ${
              isActive
                ? "border-primary/60 bg-primary/8"
                : "border-border bg-card hover:border-primary/30"
            }`}
          >
            <div className="flex items-start gap-2 mb-2">
              <span className="flex-shrink-0 w-5 h-5 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center mt-0.5">
                {i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                  {qualityStyle && (
                    <span className={`text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border ${qualityStyle}`}>
                      {stream.quality}
                    </span>
                  )}
                  {streamType && (
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${TYPE_STYLES[streamType] ?? ""}`}>
                      {streamType}
                    </span>
                  )}
                  {isDeep && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded border bg-violet-500/10 text-violet-400 border-violet-500/20 flex items-center gap-0.5">
                      <Cpu size={9} /> deep
                    </span>
                  )}
                  <span className="text-[10px] text-muted-foreground">
                    {isDeep ? stream.provider.replace(" [deep]", "") : stream.provider}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-muted-foreground break-all leading-relaxed line-clamp-2">
                  {stream.url}
                </p>
              </div>
            </div>
            <div className="flex gap-2 pl-7">
              <button
                data-testid={`btn-play-stream-${i}`}
                onClick={() => onPlay(stream.url)}
                className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border font-medium transition-all active:scale-95 ${
                  isActive
                    ? "bg-primary border-primary text-primary-foreground"
                    : "border-primary/50 text-primary hover:bg-primary/10"
                }`}
              >
                <Play size={11} fill={isActive ? "currentColor" : "none"} />
                {isActive ? "Playing" : "Play"}
              </button>
              <CopyBtn text={stream.url} />
            </div>
          </div>
        );
      })}

      {providerUrls.length > 0 && (
        <ProviderLinks
          providerUrls={providerUrls}
          showProviders={showProviders}
          setShowProviders={setShowProviders}
        />
      )}
      {errors.length > 0 && (
        <ErrorLog errors={errors} showErrors={showErrors} setShowErrors={setShowErrors} />
      )}
    </div>
  );
}

function ProviderLinks({
  providerUrls,
  showProviders,
  setShowProviders,
}: {
  providerUrls: string[];
  showProviders: boolean;
  setShowProviders: (v: boolean) => void;
}) {
  return (
    <div className="mt-2">
      <button
        onClick={() => setShowProviders(!showProviders)}
        className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground w-full text-left transition py-1"
      >
        <ChevronDown size={12} className={`transition-transform ${showProviders ? "rotate-180" : ""}`} />
        <span>Provider links ({providerUrls.length})</span>
      </button>
      {showProviders && (
        <div className="mt-1 space-y-1">
          {providerUrls.map((url, i) => (
            <div key={i} className="flex items-center gap-2 bg-muted rounded-lg px-3 py-2">
              <span className="flex-1 text-[11px] font-mono text-muted-foreground truncate">{url}</span>
              <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80 transition">
                <ExternalLink size={12} />
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ErrorLog({
  errors,
  showErrors,
  setShowErrors,
}: {
  errors: string[];
  showErrors: boolean;
  setShowErrors: (v: boolean) => void;
}) {
  return (
    <div className="mt-1">
      <button
        onClick={() => setShowErrors(!showErrors)}
        className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground w-full text-left transition py-1"
      >
        <ChevronDown size={12} className={`transition-transform ${showErrors ? "rotate-180" : ""}`} />
        <span className="text-muted-foreground/60">Resolver log ({errors.length})</span>
      </button>
      {showErrors && (
        <div className="mt-1 rounded-lg bg-muted/50 border border-border p-3 space-y-1 font-mono text-[10px] text-muted-foreground max-h-40 overflow-y-auto">
          {errors.map((e, i) => <div key={i}>{e}</div>)}
        </div>
      )}
    </div>
  );
}
