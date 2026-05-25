import { Router, type IRouter } from "express";

const router: IRouter = Router();

const STREAM_REGEX =
  /https?:\/\/[^\s"'<>]+(?:\.m3u8|\.mpd)(?:[^\s"'<>]*)|https?:\/\/[^\s"'<>]*(?:\/hls\/|\/playlist\/|\/manifest\/|\/master\/)(?:[^\s"'<>]*)/gi;

router.get("/extract", async (req, res) => {
  const url = req.query.url;

  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "Missing required query parameter: url" });
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    res.status(400).json({ error: "Invalid URL" });
    return;
  }

  // If the URL itself is an m3u8, return it directly
  const pathname = parsedUrl.pathname.split("?")[0].toLowerCase();
  if (pathname.endsWith(".m3u8")) {
    res.json({ url, count: 1, m3u8_urls: [url] });
    return;
  }

  let html: string;
  try {
    const response = await fetch(parsedUrl.toString(), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,*/*",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      res.status(502).json({
        error: `Upstream returned HTTP ${response.status}`,
      });
      return;
    }

    html = await response.text();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    req.log.error({ err, url }, "Failed to fetch URL");
    res.status(502).json({ error: `Failed to fetch URL: ${message}` });
    return;
  }

  const matches = html.match(STREAM_REGEX) ?? [];
  const unique = [...new Set(matches)];

  res.json({ url, count: unique.length, m3u8_urls: unique });
});

export default router;
