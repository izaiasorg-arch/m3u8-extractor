import { Router, type IRouter } from "express";

const router: IRouter = Router();

/* ─── injected into every proxied page ─────────────────────────── */
const INJECT_SCRIPT = /* html */ `<script>
(function () {
  /* ── helpers ─────────────────────────────────────────── */
  var seenStream  = Object.create(null);
  var seenNetwork = Object.create(null);

  var STREAM_RE   = /\\.m3u8|\\.mpd|[/_-](hls|playlist|manifest|master)[/_\\-.?]|hls\\.js|dash\\.js/i;
  var QUALITY_RES = [
    [/[^0-9](2160)[^0-9p]|2160p/i, '4K'],
    [/[^0-9](1440)[^0-9p]|1440p/i, '1440p'],
    [/[^0-9](1080)[^0-9p]|1080p/i, '1080p'],
    [/[^0-9](720)[^0-9p]|720p/i,   '720p'],
    [/[^0-9](480)[^0-9p]|480p/i,   '480p'],
    [/[^0-9](360)[^0-9p]|360p/i,   '360p'],
    [/[^0-9](240)[^0-9p]|240p/i,   '240p'],
  ];

  function detectQuality(url) {
    for (var i = 0; i < QUALITY_RES.length; i++) {
      if (QUALITY_RES[i][0].test(url)) return QUALITY_RES[i][1];
    }
    // Try WxH pattern
    var wh = url.match(/(\\d{3,4})[x×](\\d{3,4})/i);
    if (wh) {
      var h = Math.min(parseInt(wh[1], 10), parseInt(wh[2], 10));
      var map = {240:'240p',360:'360p',480:'480p',720:'720p',1080:'1080p',1440:'1440p',2160:'4K'};
      if (map[h]) return map[h];
    }
    return null;
  }

  function resolve(raw) {
    try { return new URL(String(raw || ''), location.href).href; } catch (_) { return String(raw || ''); }
  }

  function emitNetwork(raw) {
    var url = resolve(raw);
    if (!url || url.length > 2048) return;
    if (seenNetwork[url]) return;
    seenNetwork[url] = true;
    window.parent.postMessage({ type: 'NETWORK_REQUEST', url: url }, '*');
    if (STREAM_RE.test(url)) emitStream(url);
  }

  function emitStream(url) {
    url = resolve(url);
    if (!url || seenStream[url]) return;
    seenStream[url] = true;
    var quality = detectQuality(url);
    window.parent.postMessage({ type: 'STREAM_FOUND', url: url, quality: quality }, '*');
  }

  /* ── 1. fetch ─────────────────────────────────────────── */
  var _fetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      emitNetwork(
        typeof input === 'string' ? input
        : input instanceof URL    ? input.href
        : (input && input.url)    ? input.url
        : String(input)
      );
    } catch (_) {}
    return _fetch.apply(this, arguments);
  };

  /* ── 2. XMLHttpRequest ────────────────────────────────── */
  var _xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try { emitNetwork(String(url)); } catch (_) {}
    return _xhrOpen.apply(this, arguments);
  };

  /* ── 3. video / source .src property assignments ─────── */
  function hookSrcProp(proto) {
    var desc = Object.getOwnPropertyDescriptor(proto, 'src');
    if (!desc || !desc.set) return;
    Object.defineProperty(proto, 'src', {
      configurable: true,
      enumerable:   desc.enumerable,
      get: function () { return desc.get.call(this); },
      set: function (val) {
        try { emitNetwork(String(val || '')); } catch (_) {}
        desc.set.call(this, val);
      },
    });
  }
  try { hookSrcProp(HTMLVideoElement.prototype);  } catch (_) {}
  try { hookSrcProp(HTMLSourceElement.prototype); } catch (_) {}
  try { hookSrcProp(HTMLAudioElement.prototype);  } catch (_) {}

  /* ── 4. Element.setAttribute ──────────────────────────── */
  var _setAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    try {
      if (name === 'src') {
        var t = this.tagName;
        if (t === 'VIDEO' || t === 'SOURCE' || t === 'AUDIO') emitNetwork(String(value || ''));
      }
    } catch (_) {}
    return _setAttr.apply(this, arguments);
  };

  /* ── 5. MutationObserver ─────────────────────────────── */
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      m.addedNodes.forEach(function (n) {
        if (n.nodeType !== 1) return;
        var t = n.tagName;
        if (t === 'VIDEO' || t === 'SOURCE' || t === 'AUDIO') {
          var s = n.getAttribute('src') || n.src;
          if (s) emitNetwork(s);
        }
        try {
          n.querySelectorAll('video,source,audio').forEach(function (el) {
            var s2 = el.getAttribute('src') || el.src;
            if (s2) emitNetwork(s2);
          });
        } catch (_) {}
      });
      if (m.type === 'attributes' && m.attributeName === 'src') {
        var t2 = m.target.tagName;
        if (t2 === 'VIDEO' || t2 === 'SOURCE' || t2 === 'AUDIO') {
          emitNetwork(m.target.getAttribute('src') || m.target.src || '');
        }
      }
    });
  }).observe(document.documentElement, {
    childList: true, subtree: true,
    attributes: true, attributeFilter: ['src'],
  });

  /* ── 6. page-load signal ─────────────────────────────── */
  window.addEventListener('load', function () {
    document.querySelectorAll('video,source,audio').forEach(function (el) {
      var s = el.getAttribute('src') || el.src;
      if (s) emitNetwork(s);
    });
    window.parent.postMessage({ type: 'M3U8_PAGE_LOADED' }, '*');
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

  const finalUrl = upstreamRes.url || parsedUrl.toString();
  let origin: string;
  try {
    const fu = new URL(finalUrl);
    origin = `${fu.protocol}//${fu.host}`;
  } catch {
    origin = `${parsedUrl.protocol}//${parsedUrl.host}`;
  }

  html = html.replace(/<base[^>]*>/gi, "");

  const injection = `<base href="${origin}/">${INJECT_SCRIPT}`;
  const headMatch = html.match(/<head(?:\s[^>]*)?>/i);
  if (headMatch) {
    html = html.replace(headMatch[0], headMatch[0] + injection);
  } else {
    html = injection + html;
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("X-Robots-Tag", "noindex");
  res.removeHeader("X-Frame-Options");
  res.removeHeader("Content-Security-Policy");
  res.send(html);
});

export default router;
