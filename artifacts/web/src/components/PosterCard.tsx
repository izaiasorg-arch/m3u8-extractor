import { useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Star, Tv2, Film } from "lucide-react";
import type { TmdbItem } from "@workspace/api-client-react";

interface PosterCardProps {
  item: TmdbItem;
  index?: number;
}

export function PosterCard({ item, index = 0 }: PosterCardProps) {
  const [imgError, setImgError] = useState(false);
  const title = item.title ?? item.name ?? "Unknown";
  const mediaType = item.media_type ?? "movie";
  const poster = item.poster_path && !imgError
    ? `https://image.tmdb.org/t/p/w342${item.poster_path}`
    : null;
  const year = (item.release_date ?? item.first_air_date ?? "").slice(0, 4);
  const rating = item.vote_average ? item.vote_average.toFixed(1) : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.04, 0.4) }}
    >
      <Link href={`/item/${mediaType}/${item.id}`}>
        <div
          data-testid={`card-poster-${item.id}`}
          className="group relative cursor-pointer rounded-xl overflow-hidden bg-card border border-border hover:border-primary/50 transition-all duration-200 hover:scale-[1.03] hover:shadow-xl hover:shadow-primary/10 active:scale-[0.98]"
        >
          <div className="aspect-[2/3] relative overflow-hidden bg-muted">
            {poster ? (
              <img
                src={poster}
                alt={title}
                onError={() => setImgError(true)}
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                loading="lazy"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-muted-foreground">
                {mediaType === "tv" ? <Tv2 size={32} strokeWidth={1} /> : <Film size={32} strokeWidth={1} />}
                <span className="text-xs text-center px-2 leading-tight">{title}</span>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
            <div className="absolute bottom-0 left-0 right-0 p-2 translate-y-full group-hover:translate-y-0 transition-transform duration-200">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-white uppercase tracking-wide bg-primary/90 px-1.5 py-0.5 rounded">
                {mediaType === "tv" ? "TV" : "Movie"}
              </span>
            </div>
            {rating && (
              <div className="absolute top-2 right-2 flex items-center gap-0.5 bg-black/70 backdrop-blur-sm rounded-md px-1.5 py-0.5">
                <Star size={10} className="text-yellow-400 fill-yellow-400" />
                <span className="text-[10px] font-bold text-white">{rating}</span>
              </div>
            )}
          </div>
          <div className="p-2">
            <p className="text-xs font-medium text-foreground leading-tight line-clamp-2">{title}</p>
            {year && <p className="text-[10px] text-muted-foreground mt-0.5">{year}</p>}
          </div>
        </div>
      </Link>
    </motion.div>
  );
}
