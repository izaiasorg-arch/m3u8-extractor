import { chromium, type Browser, type Page } from "playwright";
import { execSync } from "child_process";
import { logger } from "./logger";

/* ─── stream detection ──────────────────────────────────────────── */
const STREAM_URL_PATTERNS = [
  /\.m3u8(\?|$|#|\/)/i,
  /\.mpd(\?|$|#|\/)/i,
  /\/playlist(\/|\.)/i,
  /\/manifest(\/|\.)/i,
  /\/master(\/|\.m3u8)/i,
  /[?&](hls|m3u8)=/i,
  /\/hls\//i,
  /\/dash\//i,
  /index\.m3u8/i,
];

const STREAM_CONTENT_TYPES = [
  "application/x-mpegurl",
  "application/vnd.apple.mpegurl",
  "application/dash+xml",
  "video/mp4",
  "video/webm",
  "application/octet-stream", // some HLS servers use this
];

const QUALITY_RES: [RegExp, string][] = [
  [/2160p?/i, "4K"],
  [/1440p?/i, "1440p"],
  [/1080p?/i, "1080p"],
  [/720p?/i, "720p"],
  [/480p?/i, "480p"],
  [/360p?/i, "360p"],
  [/240p?/i, "240p"],
];

const QUALITY_RANK: Record<string, number> = {
  "4K": 0, "1440p": 1, "1080p": 2, "720p": 3, "480p": 4, "360p": 5, "240p": 6,
};

export interface HeadlessStream {
  url: string;
  type: "HLS" | "DASH" | "unknown";
  quality: string | null;
  provider: string;
  rank: number;
}

function isStreamUrl(url: string): boolean {
  return STREAM_URL_PATTERNS.some((re) => re.test(url));
}

function isStreamContentType(ct: string): boolean {
  return STREAM_CONTENT_TYPES.some((t) => ct.toLowerCase().includes(t));
}

function detectType(url: string, contentType = ""): "HLS" | "DASH" | "unknown" {
  if (url.includes(".m3u8") || contentType.includes("mpegurl")) return "HLS";
  if (url.includes(".mpd") || contentType.includes("dash")) return "DASH";
  return "unknown";
}

function detectQuality(url: string): string | null {
  for (const [re, label] of QUALITY_RES) if (re.test(url)) return label;
  return null;
}

export function rankHeadlessStreams(streams: HeadlessStream[]): HeadlessStream[] {
  const seen = new Set<string>();
  return streams
    .filter((s) => {
      if (seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    })
    .sort((a, b) => {
      const qa = a.quality ? (QUALITY_RANK[a.quality] ?? 99) : 99;
      const qb = b.quality ? (QUALITY_RANK[b.quality] ?? 99) : 99;
      if (qa !== qb) return qa - qb;
      return (a.type === "HLS" ? 0 : 1) - (b.type === "HLS" ? 0 : 1);
    })
    .map((s, i) => ({ ...s, rank: i }));
}

/* ─── chromium path detection ───────────────────────────────────── */
function findChromium(): string {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  for (const cmd of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) {
    try {
      const path = execSync(`which ${cmd}`, {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
      }).trim();
      if (path) return path;
    } catch { /* try next */ }
  }
  return "chromium";
}

const LAUNCH_ARGS = [
  "--no-sandbox",
  "--disable-setuid-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--no-first-run",
  "--no-zygote",
  "--disable-extensions",
  "--disable-hang-monitor",
  "--disable-sync",
  "--metrics-recording-only",
  "--safebrowsing-disable-auto-update",
  "--mute-audio",
  "--window-size=1280,720",
  "--autoplay-policy=no-user-gesture-required",
  // Helps with iframe cross-origin issues
  "--disable-web-security",
  "--disable-features=IsolateOrigins,site-per-process",
];

/* ─── singleton browser ─────────────────────────────────────────── */
class PlaywrightEngine {
  private browser: Browser | null = null;
  private launching = false;
  private launchQueue: Array<(b: Browser) => void> = [];

  async getBrowser(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    if (this.launching) {
      return new Promise((resolve) => this.launchQueue.push(resolve));
    }
    this.launching = true;
    const executablePath = findChromium();
    logger.info({ executablePath }, "Launching headless Chromium");

    this.browser = await chromium.launch({
      executablePath,
      headless: true,
      args: LAUNCH_ARGS,
    });

    this.browser.on("disconnected", () => {
      this.browser = null;
      this.launching = false;
      logger.info("Chromium disconnected — will relaunch on next request");
    });

    this.launching = false;
    const b = this.browser;
    this.launchQueue.forEach((fn) => fn(b));
    this.launchQueue = [];
    return b;
  }

  async extractStreams(
    url: string,
    providerName: string,
    logs: string[],
  ): Promise<HeadlessStream[]> {
    const browser = await this.getBrowser();
    const collected: HeadlessStream[] = [];
    const seen = new Set<string>();

    const record = (rawUrl: string, contentType = "") => {
      // Skip data:, blob:, and chrome-extension: URLs and tiny tracking pixels
      if (!rawUrl.startsWith("http") || rawUrl.length > 2000) return;
      if (!isStreamUrl(rawUrl) && !isStreamContentType(contentType)) return;
      // Secondary check: for content-type matches, verify URL looks like a real stream
      if (!isStreamUrl(rawUrl) && contentType.includes("video/mp4")) {
        // Only record mp4 if it's >1MB (skip thumbnails/ads) — can't know size yet, just record
        if (!rawUrl.match(/\.(mp4|webm|ogg|mov)(\?|$)/i)) return;
      }
      if (seen.has(rawUrl)) return;
      seen.add(rawUrl);
      const stream: HeadlessStream = {
        url: rawUrl,
        type: detectType(rawUrl, contentType),
        quality: detectQuality(rawUrl),
        provider: providerName,
        rank: 0,
      };
      collected.push(stream);
      logs.push(
        `[FOUND] ${stream.type}${stream.quality ? ` (${stream.quality})` : ""}: ${rawUrl.length > 90 ? rawUrl.slice(0, 90) + "…" : rawUrl}`,
      );
    };

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt === 2) {
        if (collected.length > 0) break;
        logs.push("[RETRY] No streams on first pass — reloading…");
      }

      const context = await browser.newContext({
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        viewport: { width: 1280, height: 720 },
        extraHTTPHeaders: {
          "Accept-Language": "en-US,en;q=0.9",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Sec-Fetch-Site": "none",
          "Sec-Fetch-Mode": "navigate",
          "Sec-Fetch-User": "?1",
          "Sec-Fetch-Dest": "document",
          "Upgrade-Insecure-Requests": "1",
        },
        permissions: ["camera", "microphone"],
        ignoreHTTPSErrors: true,
      });

      // ── stealth patches — passed as string so TS doesn't type-check browser globals
      await context.addInitScript(`
        try {
          Object.defineProperty(navigator, 'webdriver', { get: () => undefined, configurable: true });
          window.chrome = { runtime: {}, loadTimes: () => ({}), csi: () => ({}), app: {} };
          Object.defineProperty(navigator, 'plugins', {
            get: () => ({ length: 5, 0: { name: 'Chrome PDF Plugin' }, 1: { name: 'Chromium PDF Viewer' } }),
          });
          Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });
          Object.defineProperty(screen, 'colorDepth', { get: () => 24 });
          const origQuery = window.navigator.permissions && window.navigator.permissions.query.bind(window.navigator.permissions);
          if (origQuery) {
            window.navigator.permissions.query = (p) =>
              p.name === 'notifications'
                ? Promise.resolve({ state: 'denied' })
                : origQuery(p);
          }
        } catch(e) {}
      `);

      const page: Page = await context.newPage();

      // Block only fonts to reduce bandwidth; keep everything else so JS players work
      await page.route("**/*", async (route) => {
        const rt = route.request().resourceType();
        if (rt === "font") {
          await route.abort();
        } else {
          await route.continue();
        }
      });

      // Intercept ALL requests (captures all frames automatically)
      page.on("request", (req) => {
        record(req.url());
      });

      page.on("response", async (res) => {
        const resUrl = res.url();
        const ct = res.headers()["content-type"] ?? "";
        record(resUrl, ct);
      });

      try {
        logs.push(`[NAV] Loading ${url.length > 70 ? url.slice(0, 70) + "…" : url}`);

        await page.goto(url, {
          waitUntil: "domcontentloaded",
          timeout: 15_000,
        });

        // Check page title for bot-detection challenges
        const pageTitle = await page.title().catch(() => "");
        logs.push(`[PAGE] Title: "${pageTitle || "(empty)"}"`);

        const cfPatterns = ["just a moment", "checking your browser", "cloudflare", "ddos-guard", "please wait"];
        const isBlocked = cfPatterns.some((p) => pageTitle.toLowerCase().includes(p));
        if (isBlocked) {
          logs.push("[BLOCK] Bot-detection challenge detected — streams may not load");
        }

        logs.push("[WAIT] Waiting for network idle + JS player init…");
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});

        // Check frame count (iframes = player content)
        const frameCount = page.frames().length;
        logs.push(`[DOM] ${frameCount} frame(s) loaded`);

        // Try play buttons
        const playSelectors = [
          'button[class*="play" i]',
          '[class*="play-btn" i]',
          '[class*="playbtn" i]',
          '[id*="play" i]',
          '[aria-label*="play" i]',
          ".jw-icon-playback",
          ".plyr__control--overlaid",
          ".vjs-big-play-button",
          "[data-testid*='play' i]",
        ];

        for (const sel of playSelectors) {
          const btn = page.locator(sel).first();
          const visible = await btn.isVisible({ timeout: 400 }).catch(() => false);
          if (visible) {
            logs.push(`[CLICK] Play button found: ${sel}`);
            await btn.click({ timeout: 1500 }).catch(() => {});
            await page.waitForTimeout(2_000);
            break;
          }
        }

        // Extra wait for deferred HLS init
        await page.waitForTimeout(3_000);

        // Scrape video src from all frames
        for (const frame of page.frames()) {
          try {
            const srcs = await frame.evaluate<string[]>(`
              (function() {
                var vids = document.querySelectorAll('video, source');
                var out = [];
                for (var i = 0; i < vids.length; i++) {
                  if (vids[i].src) out.push(vids[i].src);
                  if (vids[i].currentSrc) out.push(vids[i].currentSrc);
                }
                return out.filter(function(s){ return s && s.length > 0; });
              })()
            `);
            for (const src of srcs) {
              if (src && src.startsWith("http")) record(src);
            }
          } catch { /* cross-origin frame */ }
        }

        // DOM text scan: look for stream URLs embedded in JS/script tags
        try {
          const pageHtml = await page.content();
          const htmlStreamRe = /https?:\/\/[^\s"'<>\\]{10,}(?:\.m3u8|\.mpd)[^\s"'<>\\]*/gi;
          const htmlMatches = pageHtml.match(htmlStreamRe) ?? [];
          for (const m of [...new Set(htmlMatches)]) {
            record(m);
          }
          if (htmlMatches.length > 0) {
            logs.push(`[HTML] Found ${htmlMatches.length} stream URL(s) in page source`);
          }
        } catch { /* ignore */ }

        const videoCount = await page.locator("video").count().catch(() => 0);
        if (videoCount > 0) {
          logs.push(`[DOM] ${videoCount} video element(s) on main frame`);
        }

      } catch (err) {
        logs.push(`[ERR] ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`);
      } finally {
        await page.close().catch(() => {});
        await context.close().catch(() => {});
      }
    }

    return rankHeadlessStreams(collected);
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}

export const playwrightEngine = new PlaywrightEngine();

process.on("exit", () => { playwrightEngine.close().catch(() => {}); });
process.on("SIGTERM", () => { playwrightEngine.close().catch(() => {}); });
