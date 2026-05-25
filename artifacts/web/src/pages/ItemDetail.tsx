import { useEffect, useRef, useState } from "react";
import { useParams, useLocation } from "wouter";
import { ArrowLeft, Bookmark, BookmarkCheck, Star, Calendar, Play, AlertCircle, Loader2 } from "lucide-react";
import { motion } from "framer-motion";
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

  const itemQuery = useGetTmdbItem(
    tmdbId,
    { type: mediaType },
    { query: { enabled: !isNaN(tmdbId), queryKey: getGetTmdbItemQueryKey(tmdbId, { type: mediaType }) } }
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

  useEffect(() => {
    if (!isNaN(tmdbId) && mediaType) {
      setIsFav(isFavorite(tmdbId, mediaType));
    }
  }, [tmdbId, mediaType]);

  // Auto-resolve on load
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
          setStreams(result.streams);
          setProviderUrls(result.provider_urls ?? []);
          setResolveErrors(result.errors ?? []);
          setCachedStreams(tmdbId, result.streams);
          setResolved(true);
          setResolving(false);
          if (result.streams[0]) {
            setActiveStream(result.streams[0].url);
            loadStream(result.streams[0].url);
          }
        },
        onError: (err) => {
          setResolveErrors([err instanceof Error ? err.message : "Resolve failed"]);
          setResolved(true);
          setResolving(false);
        },
      }
    );
  }, [item, tmdbId, mediaType, title, resolved, resolving, resolveStreams, loadStream]);

  // Add to history when item loads
  useEffect(() => {
    if (!item) return;
    addToHistory({
      id: tmdbId,
      media_type: mediaType,
      title,
      poster_path: item.poster_path ?? null,
      addedAt: Date.now(),
    });
  }, [item, tmdbId, mediaType, title]);

  const handlePlay = (url: string) => {
    setActiveStream(url);
    loadStream(url);
  };

  const toggleFav = () => {
    if (!item) return;
    if (isFav) {
      removeFavorite(tmdbId, mediaType);
      setIsFav(false);
    } else {
      addFavorite({ id: tmdbId, media_type: mediaType, title, poster_path: item.poster_path ?? null, addedAt: Date.now() });
      setIsFav(true);
    }
  };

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

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="min-h-screen"
    >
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

        {/* Back button */}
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
        <div className="flex gap-3 mb-4">
          {/* Poster */}
          {poster && (
            <div className="flex-shrink-0 w-24 sm:w-32 rounded-xl overflow-hidden border border-border shadow-xl shadow-black/50">
              <img src={poster} alt={title} className="w-full h-full object-cover" />
            </div>
          )}

          {/* Meta */}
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

        {/* Overview */}
        {item.overview && (
          <p className="text-sm text-muted-foreground leading-relaxed mb-6 line-clamp-4">{item.overview}</p>
        )}

        {/* Player */}
        {activeStream && (
          <div className="mb-6">
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium mb-2">Now Playing</p>
            <div className="relative w-full rounded-xl overflow-hidden border border-border bg-black shadow-lg shadow-black/50" style={{ aspectRatio: "16/9" }}>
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

        {/* Stream panel */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium">Streams</p>
            {resolved && !resolving && (
              <button
                data-testid="btn-re-resolve"
                onClick={() => {
                  setResolved(false);
                  setStreams([]);
                  setResolveErrors([]);
                  setProviderUrls([]);
                }}
                className="text-xs text-muted-foreground hover:text-foreground transition"
              >
                Re-scan
              </button>
            )}
          </div>
          <StreamPanel
            streams={streams}
            providerUrls={providerUrls}
            errors={resolveErrors}
            activeUrl={activeStream}
            onPlay={handlePlay}
            isLoading={resolving}
          />
        </div>
      </div>
    </motion.div>
  );
}
