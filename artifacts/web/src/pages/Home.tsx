import { useState, useEffect, useRef, useCallback } from "react";
import { Search, X, Film, Tv2, Layers } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useGetTrending, useSearchTmdb, getSearchTmdbQueryKey, getGetTrendingQueryKey } from "@workspace/api-client-react";
import { PosterCard } from "../components/PosterCard";
import type { TmdbItem } from "@workspace/api-client-react";

type Tab = "all" | "movie" | "tv";

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: "all", label: "All", icon: Layers },
  { id: "movie", label: "Movies", icon: Film },
  { id: "tv", label: "TV Shows", icon: Tv2 },
];

function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function Home() {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const inputRef = useRef<HTMLInputElement>(null);
  const debouncedQuery = useDebounce(query, 400);
  const isSearching = debouncedQuery.length >= 2;

  const trendingResult = useGetTrending(
    { type: tab, page: 1 },
    { query: { enabled: !isSearching, queryKey: getGetTrendingQueryKey({ type: tab, page: 1 }) } }
  );

  const searchResult = useSearchTmdb(
    { q: debouncedQuery, page: 1 },
    { query: { enabled: isSearching, queryKey: getSearchTmdbQueryKey({ q: debouncedQuery, page: 1 }) } }
  );

  const active = isSearching ? searchResult : trendingResult;
  const items: TmdbItem[] = (active.data?.results ?? []).filter((item) => {
    if (!isSearching && tab !== "all") return item.media_type === tab;
    return true;
  });

  const clearSearch = useCallback(() => { setQuery(""); inputRef.current?.focus(); }, []);

  return (
    <div className="min-h-screen">
      {/* Header */}
      <div className="sticky top-0 z-40 bg-background/90 backdrop-blur-xl border-b border-border">
        <div className="px-4 pt-4 pb-3 max-w-4xl mx-auto">
          <div className="flex items-center gap-2 mb-3 md:hidden">
            <div className="w-6 h-6 rounded-md bg-primary flex items-center justify-center">
              <Tv2 size={13} className="text-primary-foreground" />
            </div>
            <span className="font-bold text-base tracking-tight">StreamVault</span>
          </div>

          {/* Search bar */}
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <input
              ref={inputRef}
              type="search"
              data-testid="input-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search movies and shows..."
              className="w-full bg-card border border-border rounded-xl pl-9 pr-9 py-2.5 text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition"
            />
            {query && (
              <button onClick={clearSearch} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Tabs — only shown when not searching */}
          {!isSearching && (
            <div className="flex gap-1 mt-3">
              {TABS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  data-testid={`tab-${id}`}
                  onClick={() => setTab(id)}
                  className={`flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg font-medium transition-all active:scale-95 ${
                    tab === id
                      ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted"
                  }`}
                >
                  <Icon size={13} />
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="px-4 py-4 max-w-4xl mx-auto">
        {/* Section heading */}
        <div className="mb-4">
          {isSearching ? (
            <p className="text-sm text-muted-foreground">
              {active.isLoading ? "Searching..." : `${items.length} results for "${debouncedQuery}"`}
            </p>
          ) : (
            <p className="text-sm font-semibold text-foreground">
              {tab === "all" ? "Trending This Week" : tab === "movie" ? "Trending Movies" : "Trending TV Shows"}
            </p>
          )}
        </div>

        {/* Error */}
        {active.isError && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-6 text-center text-sm text-destructive">
            Failed to load. Please try again.
          </div>
        )}

        {/* Loading skeleton */}
        {active.isLoading && (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
            {Array.from({ length: 18 }).map((_, i) => (
              <div key={i} className="rounded-xl bg-card border border-border overflow-hidden">
                <div className="aspect-[2/3] bg-muted animate-pulse" />
                <div className="p-2">
                  <div className="h-2.5 bg-muted rounded animate-pulse mb-1" />
                  <div className="h-2 bg-muted rounded animate-pulse w-2/3" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Results grid */}
        {!active.isLoading && items.length > 0 && (
          <AnimatePresence mode="wait">
            <motion.div
              key={`${tab}-${debouncedQuery}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3"
            >
              {items.map((item, i) => (
                <PosterCard key={`${item.id}-${item.media_type}`} item={item} index={i} />
              ))}
            </motion.div>
          </AnimatePresence>
        )}

        {/* Empty state */}
        {!active.isLoading && !active.isError && items.length === 0 && isSearching && (
          <div className="text-center py-16 text-muted-foreground text-sm">
            No results for "{debouncedQuery}"
          </div>
        )}
      </div>
    </div>
  );
}
