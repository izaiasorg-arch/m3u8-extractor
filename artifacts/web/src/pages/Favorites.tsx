import { useState, useEffect } from "react";
import { Link } from "wouter";
import { Bookmark, Trash2, Film, Tv2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { getFavorites, removeFavorite } from "../lib/storage";
import type { StoredItem } from "../lib/storage";

export default function Favorites() {
  const [items, setItems] = useState<StoredItem[]>([]);

  useEffect(() => {
    setItems(getFavorites());
  }, []);

  const handleRemove = (id: number, media_type: "movie" | "tv") => {
    removeFavorite(id, media_type);
    setItems((prev) => prev.filter((i) => !(i.id === id && i.media_type === media_type)));
  };

  return (
    <div className="min-h-screen px-4 py-6 max-w-2xl mx-auto">
      <div className="flex items-center gap-2 mb-6">
        <Bookmark size={20} className="text-primary" />
        <h1 className="text-lg font-bold text-foreground">Favorites</h1>
        {items.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground">{items.length} saved</span>
        )}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
          <Bookmark size={40} strokeWidth={1} />
          <p className="text-sm">No favorites yet.</p>
          <Link href="/">
            <span className="text-xs text-primary hover:underline cursor-pointer">Browse catalog</span>
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          <AnimatePresence>
            {items.map((item, i) => (
              <motion.div
                key={`${item.id}-${item.media_type}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.2, delay: i * 0.03 }}
              >
                <Link href={`/item/${item.media_type}/${item.id}`}>
                  <div
                    data-testid={`favorite-item-${item.id}`}
                    className="flex items-center gap-3 bg-card border border-border hover:border-primary/40 rounded-xl p-3 cursor-pointer transition-all group active:scale-[0.99]"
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
                      <p className="text-sm font-medium text-foreground leading-tight mb-0.5 truncate">{item.title}</p>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">
                        {item.media_type === "tv" ? "TV" : "Movie"}
                      </span>
                    </div>
                    <button
                      data-testid={`btn-remove-favorite-${item.id}`}
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); handleRemove(item.id, item.media_type); }}
                      className="p-2 text-muted-foreground hover:text-destructive transition opacity-0 group-hover:opacity-100 active:scale-95"
                    >
                      <Trash2 size={15} />
                    </button>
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
