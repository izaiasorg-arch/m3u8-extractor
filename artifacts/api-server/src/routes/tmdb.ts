import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const TMDB_BASE = "https://api.themoviedb.org/3";
const API_KEY = process.env.TMDB_API_KEY ?? "";

async function tmdbFetch(path: string, params: Record<string, string> = {}): Promise<unknown> {
  const url = new URL(`${TMDB_BASE}${path}`);
  url.searchParams.set("api_key", API_KEY);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const res = await fetch(url.toString(), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`TMDB ${res.status}: ${text.slice(0, 200)}`);
  }

  return res.json();
}

function normalizeItem(item: Record<string, unknown>, fallbackType?: string): Record<string, unknown> {
  const mediaType = (item.media_type as string | undefined) ?? fallbackType ?? "movie";
  return { ...item, media_type: mediaType };
}

/* GET /api/tmdb/trending */
router.get("/tmdb/trending", async (req, res): Promise<void> => {
  const type = (req.query.type as string) || "all";
  const page = (req.query.page as string) || "1";

  const validTypes = ["all", "movie", "tv"];
  if (!validTypes.includes(type)) {
    res.status(400).json({ error: "type must be all, movie, or tv" });
    return;
  }

  try {
    const data = await tmdbFetch(`/trending/${type}/week`, { page }) as Record<string, unknown>;
    const results = ((data.results as Record<string, unknown>[]) ?? []).map((item) =>
      normalizeItem(item, type === "all" ? undefined : type)
    );
    res.json({ ...data, results });
  } catch (err) {
    logger.error({ err }, "TMDB trending error");
    res.status(502).json({ error: err instanceof Error ? err.message : "TMDB error" });
  }
});

/* GET /api/tmdb/search */
router.get("/tmdb/search", async (req, res): Promise<void> => {
  const q = req.query.q as string;
  const page = (req.query.page as string) || "1";

  if (!q) {
    res.status(400).json({ error: "Missing required query parameter: q" });
    return;
  }

  try {
    const data = await tmdbFetch("/search/multi", { query: q, page }) as Record<string, unknown>;
    const results = ((data.results as Record<string, unknown>[]) ?? [])
      .filter((item) => item.media_type === "movie" || item.media_type === "tv")
      .map((item) => normalizeItem(item));
    res.json({ ...data, results });
  } catch (err) {
    logger.error({ err }, "TMDB search error");
    res.status(502).json({ error: err instanceof Error ? err.message : "TMDB error" });
  }
});

/* GET /api/tmdb/item/:id */
router.get("/tmdb/item/:id", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(rawId, 10);
  const type = req.query.type as string;

  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  if (type !== "movie" && type !== "tv") {
    res.status(400).json({ error: "type must be movie or tv" });
    return;
  }

  try {
    const data = await tmdbFetch(`/${type}/${id}`, { append_to_response: "genres" }) as Record<string, unknown>;
    res.json(normalizeItem(data, type));
  } catch (err) {
    logger.error({ err, id, type }, "TMDB item error");
    res.status(502).json({ error: err instanceof Error ? err.message : "TMDB error" });
  }
});

export default router;
