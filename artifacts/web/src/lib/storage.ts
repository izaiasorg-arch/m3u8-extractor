import { StreamResult } from "@workspace/api-client-react";

export interface StoredItem {
  id: number;
  media_type: "movie" | "tv";
  title: string;
  poster_path: string | null;
  addedAt: number;
}

export interface CachedStreams {
  tmdb_id: number;
  streams: StreamResult[];
  cachedAt: number;
}

const FAVORITES_KEY = "streamvault_favorites";
const HISTORY_KEY = "streamvault_history";
const STREAM_CACHE_KEY = (id: number) => `streamvault_streams_${id}`;
export const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min

export function getFavorites(): StoredItem[] {
  try {
    const data = localStorage.getItem(FAVORITES_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

export function addFavorite(item: StoredItem) {
  const faves = getFavorites();
  if (!faves.find((f) => f.id === item.id && f.media_type === item.media_type)) {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify([item, ...faves]));
  }
}

export function removeFavorite(id: number, media_type: "movie" | "tv") {
  const faves = getFavorites();
  localStorage.setItem(FAVORITES_KEY, JSON.stringify(faves.filter((f) => !(f.id === id && f.media_type === media_type))));
}

export function isFavorite(id: number, media_type: "movie" | "tv"): boolean {
  return getFavorites().some((f) => f.id === id && f.media_type === media_type);
}

export function getHistory(): StoredItem[] {
  try {
    const data = localStorage.getItem(HISTORY_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
}

export function addToHistory(item: StoredItem) {
  const hist = getHistory().filter((f) => !(f.id === item.id && f.media_type === item.media_type));
  localStorage.setItem(HISTORY_KEY, JSON.stringify([item, ...hist].slice(0, 100))); // Keep last 100
}

export function getCachedStreams(id: number): CachedStreams | null {
  try {
    const data = localStorage.getItem(STREAM_CACHE_KEY(id));
    if (!data) return null;
    const cached = JSON.parse(data) as CachedStreams;
    if (Date.now() - cached.cachedAt > CACHE_TTL_MS) {
      localStorage.removeItem(STREAM_CACHE_KEY(id));
      return null;
    }
    return cached;
  } catch {
    return null;
  }
}

export function setCachedStreams(id: number, streams: StreamResult[]) {
  localStorage.setItem(STREAM_CACHE_KEY(id), JSON.stringify({
    tmdb_id: id,
    streams,
    cachedAt: Date.now()
  }));
}
