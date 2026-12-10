// DalalLens Worker: serves the static site (via the ASSETS binding) and a small live-data API.
//   GET /api/health
//   GET /api/quotes?symbols=TCS,INFY   live (about 15 min delayed) prices + index bar
//   GET /api/stock/PIDILITIND          on-demand technical analysis of any NSE stock
// Daily fundamentals come from public/data.json, built by the GitHub Action.

const J = { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff" };
const R = (o, s = 200, cc = "no-store") => new Response(JSON.stringify(o), { status: s, headers: { ...J, "cache-control": cc } });
const SYM = /^[A-Z0-9&-]{1,20}$/;
const YH = { headers: { "user-agent": "Mozilla/5.0 (compatible; DalalLens/1.0)", accept: "application/json" } };
const IDX = { "^NSEI": "Nifty 50", "^NSEBANK": "Bank Nifty", "^BSESN": "Sensex", "^INDIAVIX": "India VIX" };
const num = (x, d = 2) => (typeof x === "number" && isFinite(x) ? +x.toFixed(d) : null);

// Market hours in IST (UTC+5:30), Mon-Fri 09:15-15:30
function isOpen() {
  const n = new Date(Date.now() + 19800000), d = n.getUTCDay(), m = n.getUTCHours() * 60 + n.getUTCMinutes();
  return d > 0 && d < 6 && m >= 555 && m <= 930;
}

// Edge cache (works on custom domains; silently skipped on workers.dev)
async function cached(key, ttl, fn) {
  const c = caches.default, k = new Request("https://dalallens.cache/" + encodeURIComponent(key));
  const hit = await c.match(k);
  if (hit) return hit.json();
  const v = await fn();
  await c.put(k, new Response(JSON.stringify(v), { headers: { "content-type": "application/json", "cache-control": "public, max-age=" + ttl } }));
  return v;
}

// Best-effort per-IP limit for the heavier endpoint
const hits = new Map();
function limited(ip, max) {
  const now = Date.now(), a = (hits.get(ip) || []).filter((t) => now - t < 60000);
  a.push(now); hits.set(ip, a);
  if (hits.size > 2000) hits.clear();
  return a.length > max;
}

// ---------- Yahoo Finance ----------
async function spark(tickers) {
  const u = "https://query1.finance.yahoo.com/v8/finance/spark?range=5d&interval=1d&symbols=" + tickers.map(encodeURIComponent).join(",");
  const r = await fetch(u, YH);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const j = await r.json(), out = {};
  // Yahoo has used two response shapes for this endpoint; accept both.
  const items = j?.spark?.result ? j.spark.result.map((x) => ({ s: x.symbol, r: x.response?.[0] })) : Object.entries(j).map(([s, v]) => ({ s, r: v }));
  for (const { s, r: x } of items) {
    const cl = (x?.indicators?.quote?.[0]?.close || x?.close || []).filter((v) => typeof v === "number");
    if (cl.length < 2) continue;
    const price = x?.meta?.regularMarketPrice ?? cl[cl.length - 1], prev = cl[cl.length - 2];
    out[s] = [price, (price / prev - 1) * 100];
  }
  return out;
}

async function chart(t, range) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?range=${range}&interval=1d`, YH);
  if (!r.ok) throw new Error("yahoo " + r.status);
  const x = (await r.json())?.chart?.result?.[0];
  if (!x || !x.timestamp) throw new Error("no data");
  const q = x.indicators.quote[0], rows = x.timestamp.map((_, i) => ({ c: q.close[i], v: q.volume[i] || 0 })).filter((r) => typeof r.c === "number");
  return { meta: x.meta || {}, c: rows.map((r) => r.c), v: rows.map((r) => r.v) };
}

// ---------- Indicators ----------
function smaS(c, n) {
  const o = new Array(c.length).fill(null); let s = 0;
  for (let i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; if (i >= n - 1) o[i] = s / n; }
  return o;
}
function rsi(c, n = 14) {
  let g = 0, l = 0;
  for (let i = 1; i <= n; i++) { const d = c[i] - c[i - 1]; d > 0 ? (g += d) : (l -= d); }
  g /= n; l /= n;
  let r = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    g = (g * (n - 1) + (d > 0 ? d : 0)) / n; l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
    r = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return r;
}
const sc = (x, lo, hi) => (x == null ? 40 : Math.round(Math.max(0, Math.min(1, (x - lo) / (hi - lo))) * 100));
const avg = (a) => a.reduce((p, c) => p + c, 0) / (a.length || 1);

async function analyse(sym) {
  const [h, n6] = await Promise.all([
    chart(sym + ".NS", "2y"),
    cached("nifty6", 3600, async () => { const x = await chart("^NSEI", "1y"); return x.c.length > 126 ? (x.c.at(-1) / x.c.at(-126) - 1) * 100 : null; }),
  ]);
  const c = h.c;
  if (c.length < 120) throw new Error("not enough history");
  const price = c.at(-1), last = c.slice(-250), hi = Math.max(...last), lo = Math.min(...last);
  const d50 = smaS(c, 50), d200 = smaS(c, 200), rs = rsi(c);
  const ret6m = (price / c.at(-126) - 1) * 100, rel = n6 == null ? null : ret6m - n6;
  const volSurge = avg(h.v.slice(-50)) ? avg(h.v.slice(-5)) / avg(h.v.slice(-50)) : null;
  const fromHigh = (price / hi - 1) * 100, fromLow = (price / lo - 1) * 100, above200 = d200.at(-1) != null && price > d200.at(-1);
  const momentum = Math.round(0.3 * (above200 ? 100 : 0) + 0.25 * sc(rs, 40, 65) + 0.2 * sc(rel, -10, 25) + 0.25 * sc(fromHigh, -40, 0));

  const signals = [];
  if (fromLow <= 15 && rs >= 30 && rs <= 55 && Math.min(...c.slice(-20)) > Math.min(...c.slice(-60, -20))) signals.push("bottoming");
  if (price >= 0.97 * hi && (volSurge || 0) >= 1.3) signals.push("breakout");
  let cross = false;
  for (let i = c.length - 15; i < c.length; i++) if (d50[i] != null && d200[i] != null && d50[i - 1] != null && d200[i - 1] != null && d50[i] > d200[i] && d50[i - 1] <= d200[i - 1]) cross = true;
  if (cross && d50.at(-1) > d200.at(-1)) signals.push("golden_cross");

  const tail = (a) => a.slice(-250).map((x) => num(x));
  return {
    symbol: sym, name: h.meta.longName || h.meta.shortName || sym, sector: "Other", partial: true,
    price: num(price), chg1d: num((price / c.at(-2) - 1) * 100), high52: num(hi), low52: num(lo),
    fromHigh: num(fromHigh, 1), fromLow: num(fromLow, 1),
    pe: null, roe: null, de: null, promoter: null, salesGrowth: null, profitGrowth: null, profitQoQ: null,
    rsi: num(rs, 0), above200, volSurge: num(volSurge), ret6m: num(ret6m, 1), relStrength: num(rel, 1), mcap: null,
    scores: { quality: null, growth: null, value: null, momentum, total: momentum },
    signals, hist: { c: tail(c), d50: tail(d50), d200: tail(d200) },
  };
}

// ---------- Screenshot import (needs the ANTHROPIC_API_KEY secret) ----------
const OCR_PROMPT = 'This is a screenshot of a stock portfolio or holdings page from an Indian broker app. Extract every holding. Reply with a JSON array only, no other text: [{"symbol":"NSE ticker in capitals without .NS (convert company names to NSE tickers)","qty":number,"avg":number or null}]. "avg" is the average buy price per share, null if not visible. Skip totals, indices and mutual funds. If nothing is readable reply [].';
async function ocr(rq, env, ip) {
  if (rq.method !== "POST") return R({ error: "Method not allowed" }, 405);
  if (!env.ANTHROPIC_API_KEY) return R({ error: "Screenshot reading is not switched on yet. Upload a CSV instead, or add the ANTHROPIC_API_KEY secret (see README)." }, 501);
  if (env.OCR_PASSCODE && rq.headers.get("x-passcode") !== env.OCR_PASSCODE) return R({ error: "Passcode required", need: "passcode" }, 401);
  if (limited("ocr" + ip, 6)) return R({ error: "Too many uploads. Try again in a minute." }, 429);
  const b = await rq.json().catch(() => null), m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec((b && b.image) || "");
  if (!m || m[2].length > 6e6) return R({ error: "Please upload a JPG, PNG or WebP image under 4 MB." }, 400);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 2000, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } }, { type: "text", text: OCR_PROMPT }] }] }),
  });
  if (!r.ok) return R({ error: "Could not read the screenshot right now. Please try a CSV." }, 502);
  const j = await r.json().catch(() => ({})), txt = (j.content || []).map((x) => x.text || "").join(""), arr = /\[[\s\S]*\]/.exec(txt);
  let list = []; try { list = JSON.parse(arr ? arr[0] : "[]"); } catch (e) {}
  const holdings = (Array.isArray(list) ? list : []).slice(0, 100).map((x) => ({ symbol: String((x && x.symbol) || "").toUpperCase().replace(/\.(NS|BO)$/, "").trim(), qty: +x.qty || 0, avg: +x.avg || 0 })).filter((x) => SYM.test(x.symbol) && x.qty > 0);
  return R({ holdings });
}

// ---------- Router ----------
export default {
  async fetch(rq, env) {
    const url = new URL(rq.url), p = url.pathname;
    if (!p.startsWith("/api/")) return env.ASSETS.fetch(rq);
    const ip = rq.headers.get("cf-connecting-ip") || "x";
    if (p === "/api/portfolio-image") return ocr(rq, env, ip);
    if (rq.method !== "GET") return R({ error: "Method not allowed" }, 405);

    if (p === "/api/health") return R({ ok: true, marketOpen: isOpen() });

    if (p === "/api/quotes") {
      const syms = (url.searchParams.get("symbols") || "").split(",").map((s) => s.trim().toUpperCase()).filter((s) => SYM.test(s)).slice(0, 80);
      const tk = [...syms.map((s) => s + ".NS"), ...Object.keys(IDX)];
      try {
        const q = await cached("q:" + [...tk].sort().join(","), 45, async () => {
          const chunks = [];
          for (let i = 0; i < tk.length; i += 20) chunks.push(tk.slice(i, i + 20));
          return Object.assign({}, ...(await Promise.all(chunks.map((c) => spark(c).catch(() => ({}))))));
        });
        return R({
          asOf: new Date().toISOString(), marketOpen: isOpen(),
          quotes: Object.fromEntries(syms.filter((s) => q[s + ".NS"]).map((s) => [s, { price: num(q[s + ".NS"][0]), chg: num(q[s + ".NS"][1]) }])),
          indices: Object.entries(IDX).filter(([t]) => q[t]).map(([t, n]) => ({ name: n, price: num(q[t][0]), chg: num(q[t][1]) })),
        });
      } catch (e) { return R({ error: "Quotes unavailable" }, 502); }
    }

    if (p.startsWith("/api/stock/")) {
      let sym = ""; try { sym = decodeURIComponent(p.slice(11)).toUpperCase().trim(); } catch (e) {}
      if (!SYM.test(sym)) return R({ error: "Bad symbol" }, 400);
      if (limited(ip, 80)) return R({ error: "Too many requests. Try again in a minute." }, 429);
      try { return R(await cached("s:" + sym, 1800, () => analyse(sym))); }
      catch (e) { return R({ error: "No data for " + sym }, 404); }
    }

    // Company name -> NSE symbol (used when a broker CSV has names instead of tickers)
    if (p === "/api/resolve") {
      const q = (url.searchParams.get("q") || "").replace(/[<>]/g, "").trim().slice(0, 60);
      if (q.length < 2) return R({ error: "Bad query" }, 400);
      if (limited(ip, 80)) return R({ error: "Too many requests" }, 429);
      try {
        const sym = await cached("r:" + q.toLowerCase(), 86400, async () => {
          const r = await fetch("https://query1.finance.yahoo.com/v1/finance/search?quotesCount=8&newsCount=0&q=" + encodeURIComponent(q), YH);
          const x = ((await r.json()).quotes || []).find((y) => y.symbol && y.symbol.endsWith(".NS") && (!y.quoteType || y.quoteType === "EQUITY"));
          return x ? x.symbol.slice(0, -3) : "";
        });
        return sym ? R({ symbol: sym }) : R({ error: "No match" }, 404);
      } catch (e) { return R({ error: "Lookup failed" }, 502); }
    }

    return R({ error: "Not found" }, 404);
  },
};
