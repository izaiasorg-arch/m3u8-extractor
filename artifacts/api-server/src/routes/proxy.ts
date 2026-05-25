import { Router, type IRouter } from "express";

const router: IRouter = Router();

const INJECT_SCRIPT = /* html */ `<script>
(function () {
  var seen = Object.create(null);

  function emit(rawUrl) {
    try {
      var s = String(rawUrl || "");
      if (!s || s.length > 4096) return;
      if (!/\.m3u8/i.test(s)) return;
      // resolve relative URLs
      try { s = new URL(s, location.href).href; } catch (_) {}
      if (seen[s]) return;
      seen[s] = true;
      window.parent.postMessage({ type: "M3U8_FOUND", url: s }, "*");
    } catch (_) {}
  }

  /* ── fetch ─────────────────────────────────────────────────── */
  var _fetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      var u = (typeof input === "string") ? input
            : (input instanceof URL)       ? input.href
            : (input && input.url)         ? input.url
            : String(input);
      emit(u);
    } catch (_) {}
    return _fetch.apply(this, arguments);
  };

  /* ── XHR ────────────────────────────────────────────────────── */
  var _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    emit(String(url));
    return _open.apply(this, arguments);
  };

  /* ── HTMLMediaElement src ───────────────────────────────────── */
  function checkNode(n) {
    if (!n || n.nodeType !== 1) return;
    var tag = n.tagName;
    if (tag === "VIDEO" || tag === "SOURCE" || tag === "AUDIO") {
      emit(n.getAttribute("src") || n.src || "");
    }
    try {
      n.querySelectorAll("video,source,audio").forEach(function (el) {
        emit(el.getAttribute("src") || el.src || "");
      });
    } catch (_) {}
  }

  var mo = new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      m.addedNodes.forEach(checkNode);
      if (
        m.type === "attributes" &&
        m.attributeName === "src" &&
        (m.target.tagName === "VIDEO" || m.target.tagName === "SOURCE" || m.target.tagName === "AUDIO")
      ) {
        emit(m.target.getAttribute("src") || m.target.src || "");
      }
    });
  });
  mo.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src"],
  });

  /* ── page-load signal ───────────────────────────────────────── */
  window.addEventListener("load", function () {
    document.querySelectorAll("video,source,audio").forEach(function (el) {
      emit(el.getAttribute("src") || el.src || "");
    });
    window.parent.postMessage({ type: "M3U8_PAGE_LOADED" }, "*");
  });
})();
</script>`;

router.get("/proxy", async (req, res) => {
  const url = req.query.url;

  if (!url || typeof url !== "string") {
    res.status(400).send("Missing required query parameter: url");
    return;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    res.status(400).send("Invalid URL");
    return;
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(parsedUrl.toString(), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,*/*",
        "Accept-Language": "en-US,en;q=0.9",
        "Accept-Encoding": "identity",
      },
      signal: AbortSignal.timeout(15_000),
      redirect: "follow",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err, url }, "Proxy: failed to fetch URL");
    res.status(502).send(`Failed to fetch: ${msg}`);
    return;
  }

  if (!upstreamRes.ok) {
    res.status(502).send(`Upstream returned HTTP ${upstreamRes.status}`);
    return;
  }

  let html = await upstreamRes.text();

  // Use the final URL (after redirects) for the base href
  const finalUrl = upstreamRes.url || parsedUrl.toString();
  let origin: string;
  try {
    const fu = new URL(finalUrl);
    origin = `${fu.protocol}//${fu.host}`;
  } catch {
    origin = `${parsedUrl.protocol}//${parsedUrl.host}`;
  }

  // Remove any existing <base> tags so we control resolution
  html = html.replace(/<base[^>]*>/gi, "");

  const baseTag = `<base href="${origin}/">`;
  const injection = baseTag + INJECT_SCRIPT;

  // Inject right after <head> opening (or prepend)
  const headTagMatch = html.match(/<head(?:\s[^>]*)?>/i);
  if (headTagMatch) {
    html = html.replace(headTagMatch[0], headTagMatch[0] + injection);
  } else {
    html = injection + html;
  }

  // Serve without CSP or framing restrictions so our iframe works
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("X-Robots-Tag", "noindex");
  res.removeHeader("X-Frame-Options");
  res.removeHeader("Content-Security-Policy");
  res.send(html);
});

export default router;
