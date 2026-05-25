import { useState, useEffect } from "react";
import { Link } from "wouter";
import { History, Film, Tv2, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { getHistory } from "../lib/storage";
import type { StoredItem } from "../lib/storage";

export default function HistoryPage() {
  const [items, setItems] = useState<StoredItem[]>([]);

  useEffect(() => {
    setItems(getHistory());
  }, []);

  const clearHistory = () => {
    localStorage.removeItem("streamvault_history");
    setItems([]);
  };

  function timeAgo(ts: number) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  return (
    <div className="min-h-screen px-4 py-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-6">
        <History size={20} className="text-primary" />
        <h1 className="text-lg font-bold text-foreground">Watch History</h1>
        {items.length > 0 && (
          <button
            data-testid="btn-clear-history"
            onClick={clearHistory}
            className="ml-auto text-xs text-muted-foreground hover:text-destructive transition flex items-center gap-1"
          >
            <Trash2 size={12} /> Clear all
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
          <History size={40} strokeWidth={1} />
          <p className="text-sm">No watch history yet.</p>
          <Link href="/">
            <span className="text-xs text-primary hover:underline cursor-pointer">Discover something</span>
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence>
            {items.map((item, i) => (
              <motion.div
                key={`${item.id}-${item.addedAt}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: i * 0.02 }}
              >
                <Link href={`/item/${item.media_type}/${item.id}`}>
                  <div
                    data-testid={`history-item-${item.id}`}
                    className="flex items-center gap-3 bg-card border border-border hover:border-primary/40 rounded-xl p-3 cursor-pointer transition-all active:scale-[0.99]"
                  >
                    {item.poster_path ? (
                      <img
                        src={`https://image.tmdb.org/t/p/w92${item.poster_path}`}
                        alt={item.title}
                        className="w-12 h-16 object-cover rounded-lg flex-shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-16 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                        {item.media_type === "tv" ? <Tv2 size={20} className="text-muted-foreground" strokeWidth={1} /> : <Film size={20} className="text-muted-foreground" strokeWidth={1} />}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground leading-tight mb-1 truncate">{item.title}</p>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">
                          {item.media_type === "tv" ? "TV" : "Movie"}
                        </span>
                        <span className="text-[10px] text-muted-foreground">{timeAgo(item.addedAt)}</span>
                      </div>
                    </div>
                  </div>
                </Link>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
