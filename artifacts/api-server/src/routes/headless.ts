import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";
import { playwrightEngine } from "../lib/playwright-engine";

const router: IRouter = Router();

/* ─── POST /api/headless/resolve ─────────────────────────────────── */
router.post("/headless/resolve", async (req, res): Promise<void> => {
  const { url, provider } = req.body as { url?: string; provider?: string };

  if (!url || typeof url !== "string") {
    res.status(400).json({ error: "url is required" });
    return;
  }

  const logs: string[] = [];
  const startTime = Date.now();
  const providerName = provider ?? new URL(url).hostname.replace(/^www\./, "");

  logs.push(`[START] Deep scan — provider: ${providerName}`);

  try {
    const streams = await playwrightEngine.extractStreams(url, providerName, logs);
    const elapsed = Date.now() - startTime;
    logs.push(`[DONE] ${streams.length} stream(s) found in ${elapsed}ms`);

    const blocked = logs.some((l) => l.includes("[BLOCK]"));
    logger.info({ url, providerName, streamsFound: streams.length, blocked, elapsed }, "Headless resolve complete");

    res.json({ url, streams, logs, elapsed_ms: elapsed, blocked });
  } catch (err) {
    const elapsed = Date.now() - startTime;
    const message = err instanceof Error ? err.message : String(err);
    logs.push(`[FAIL] ${message}`);

    logger.error({ url, err: message, elapsed }, "Headless resolve failed");

    res.status(500).json({ url, streams: [], logs, elapsed_ms: elapsed, error: message });
  }
});

export default router;
