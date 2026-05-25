import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/* ─── stream providers ────────────────────────────────────────────── */
interface Provider {
  id: string;
  name: string;
  buildUrl: (tmdbId: number, type: "movie" | "tv", season?: number, episode?: number) => string;
}

const PROVIDERS: Provider[] = [
  {
    id: "vidsrc",
    name: "VidSrc",
    buildUrl: (id, type, season, episode) => {
      if (type === "tv" && season != null && episode != null) {
        return `https://vidsrc.to/embed/tv/${id}/${season}/${episode}`;
      }
      return `https://vidsrc.to/embed/movie/${id}`;
    },
  },
  {
    id: "vidsrc2",
    name: "VidSrc2",
    buildUrl: (id, type, season, episode) => {
      if (type === "tv" && season != null && episode != null) {
        return `https://vidsrc2.to/embed/tv?tmdb=${id}&season=${season}&episode=${episode}`;
      }
      return `https://vidsrc2.to/embed/movie?tmdb=${id}`;
    },
  },
  {
    id: "2embed",
    name: "2Embed",
    buildUrl: (id, type, season, episode) => {
      if (type === "tv" && season != null && episode != null) {
        return `https://www.2embed.cc/embedtv/${id}&s=${season}&e=${episode}`;
      }
      return `https://www.2embed.cc/embed/${id}`;
    },
  },
  {
    id: "superembed",
    name: "SuperEmbed",
    buildUrl: (id, type, season, episode) => {
      if (type === "tv" && season != null && episode != null) {
        return `https://multiembed.mov/?video_id=${id}&tmdb=1&s=${season}&e=${episode}`;
      }
      return `https://multiembed.mov/?video_id=${id}&tmdb=1`;
    },
  },
];

/* ─── quality ranking ─────────────────────────────────────────────── */
const QUALITY_RANK: Record<string, number> = {
  "4K": 0, "1440p": 1, "1080p": 2, "720p": 3, "480p": 4, "360p": 5, "240p": 6,
};

const STREAM_RE = /\.m3u8|\.mpd|[/_-](hls|playlist|manifest|master)[/_\-.?]/i;
const QUALITY_RES: [RegExp, string][] = [
  [/[^0-9](2160)[^0-9p]|2160p/i, "4K"],
  [/[^0-9](1440)[^0-9p]|1440p/i, "1440p"],
  [/[^0-9](1080)[^0-9p]|1080p/i, "1080p"],
  [/[^0-9](720)[^0-9p]|720p/i,   "720p"],
  [/[^0-9](480)[^0-9p]|480p/i,   "480p"],
  [/[^0-9](360)[^0-9p]|360p/i,   "360p"],
  [/[^0-9](240)[^0-9p]|240p/i,   "240p"],
];

function detectQuality(url: string): string | null {
  for (const [re, label] of QUALITY_RES) if (re.test(url)) return label;
  const wh = url.match(/(\d{3,4})[x×](\d{3,4})/i);
  if (wh) {
    const h = Math.min(parseInt(wh[1], 10), parseInt(wh[2], 10));
    const map: Record<number, string> = { 240: "240p", 360: "360p", 480: "480p", 720: "720p", 1080: "1080p", 1440: "1440p", 2160: "4K" };
    if (map[h]) return map[h];
  }
  return null;
}

/* ─── static HTML scan ───────────────────────────────────────────── */
const STATIC_REGEX = /https?:\/\/[^\s"'<>]+(?:\.m3u8|\.mpd)(?:[^\s"'<>]*)|https?:\/\/[^\s"'<>]*(?:\/hls\/|\/playlist\/|\/manifest\/|\/master\/)(?:[^\s"'<>]*)/gi;

async function staticScan(url: string): Promise<string[]> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,*/*",
      },
      signal: AbortSignal.timeout(12_000),
      redirect: "follow",
    });
    if (!res.ok) return [];
    const html = await res.text();
    const matches = html.match(STATIC_REGEX) ?? [];
    return [...new Set(matches)].filter((u) => STREAM_RE.test(u));
  } catch {
    return [];
  }
}

/* ─── rank + deduplicate streams ─────────────────────────────────── */
interface RawStream { url: string; quality: string | null; provider: string; providerUrl: string }

function rankStreams(streams: RawStream[]): RawStream[] {
  const seen = new Set<string>();
  const unique = streams.filter((s) => {
    if (seen.has(s.url)) return false;
    seen.add(s.url);
    return true;
  });

  return unique.sort((a, b) => {
    const qa = a.quality ? (QUALITY_RANK[a.quality] ?? 99) : 99;
    const qb = b.quality ? (QUALITY_RANK[b.quality] ?? 99) : 99;
    if (qa !== qb) return qa - qb;
    // prefer .m3u8 over .mpd
    const am = a.url.includes(".m3u8") ? 0 : 1;
    const bm = b.url.includes(".m3u8") ? 0 : 1;
    return am - bm;
  });
}

/* ─── GET /api/resolver/providers ────────────────────────────────── */
router.get("/resolver/providers", (_req, res): void => {
  res.json({
    providers: PROVIDERS.map((p) => ({
      id: p.id,
      name: p.name,
      url: p.buildUrl(0, "movie"),
    })),
  });
});

/* ─── POST /api/resolver/resolve ─────────────────────────────────── */
router.post("/resolver/resolve", async (req, res): Promise<void> => {
  const { tmdb_id, media_type, title, season = 1, episode = 1 } = req.body as {
    tmdb_id?: number;
    media_type?: string;
    title?: string;
    season?: number;
    episode?: number;
  };

  if (!tmdb_id || !media_type || !title) {
    res.status(400).json({ error: "tmdb_id, media_type, and title are required" });
    return;
  }
  if (media_type !== "movie" && media_type !== "tv") {
    res.status(400).json({ error: "media_type must be movie or tv" });
    return;
  }

  const providerUrls = PROVIDERS.map((p) =>
    p.buildUrl(tmdb_id, media_type, media_type === "tv" ? season : undefined, media_type === "tv" ? episode : undefined)
  );

  const errors: string[] = [];
  const rawStreams: RawStream[] = [];

  // Scan all providers in parallel (with concurrency limit)
  const results = await Promise.allSettled(
    providerUrls.map(async (pUrl, i) => {
      const provider = PROVIDERS[i];
      logger.info({ provider: provider.id, pUrl }, "Scanning provider");
      const found = await staticScan(pUrl);
      return { provider, pUrl, found };
    })
  );

  for (const result of results) {
    if (result.status === "rejected") {
      errors.push(String(result.reason));
      continue;
    }
    const { provider, pUrl, found } = result.value;
    if (found.length === 0) {
      errors.push(`${provider.name}: no streams found via static scan`);
    }
    for (const url of found) {
      rawStreams.push({ url, quality: detectQuality(url), provider: provider.name, providerUrl: pUrl });
    }
  }

  const ranked = rankStreams(rawStreams);

  res.json({
    tmdb_id,
    media_type,
    title,
    streams: ranked.map((s, idx) => ({ ...s, rank: idx })),
    provider_urls: providerUrls,
    errors,
  });
});

export default router;
