// News watch core (v2). Pure logic shared by the Worker (alerts and the archive) and the weekly evidence script.
// No network and no storage here, so it is tested offline (test/test_newswatch.mjs).
//
// What it does, in order:
//   1. Splits a headline into clauses ("Profit rises, but outlook falls") and scores each clause on its own.
//   2. Flips a positive phrase that follows a negation ("no profit surge", "fails to beat") and the reverse.
//   3. Tags the headline with one category (results, order, rating, block deal, regulatory, management, corporate action, other).
//   4. Gives a direction (+1, -1 or 0) and a confidence (High, Medium, None) from the clause scores.
// This is a rule, not a forecast. The weekly evidence script measures each category against next-day prices, after costs.

const POS = /\b(beats? (?:estimates|expectations|street)|record (?:profit|revenue|high|orders?)|surges?|jumps?|gains?|rall(?:y|ies)|soars?|wins?|bags?|bagged|upgrades?|raises? (?:target|guidance|dividend)|buyback|bonus|approval|profit (?:rises|jumps|grows|up|doubles)|strong (?:growth|demand|results)|order wins?|outperforms?)\b/gi;
const NEG = /\b(misses? (?:estimates|expectations)|falls?|drops?|plunges?|slumps?|crash(?:es)?|downgrades?|probes?|probed|fraud|penalty|raids?|loss(?:es)?|resigns?|defaults?|bans?|sinks?|tanks?|cuts? (?:guidance|target)|profit (?:falls|drops|declines|slumps|shrinks)|weak (?:demand|growth)|underperforms?)\b/gi;
// A negator within the two words before a phrase flips it: "no profit surge", "fails to beat", "not gaining"
const NEGATOR = /\b(?:no|not|fails?|failed|without|lower|misses?|missed)\b(?:\s+\w+){0,2}\s*$/i;

const CATS = [
  ["regulatory", /\b(sebi|nclt|cci|penalty|show[- ]cause|probe|raid|fraud|ban|fine|court|arbitration)\b/i],
  ["block_bulk", /\b(block deal|bulk deal|stake (?:sale|buy|sell)|sells? stake|buys? stake|promoter (?:sells|buys|pledg))/i],
  ["results", /\b(q[1-4]|quarter|results?|net profit|profit|revenue|ebitda|margin)\b/i],
  ["order", /\b(orders?|contracts?|bags?|bagged|wins?)\b.*\b(crore|cr|bn|billion|mn|million|worth)\b|\b(order|contract) (?:win|wins)\b/i],
  ["rating", /\b(target price|target|rating|upgrades?|downgrades?|initiates coverage|buy rating|sell rating)\b/i],
  ["management", /\b(ceo|cfo|md|managing director|chairman|resigns?|appoints?|appointed|steps down)\b/i],
  ["corporate_action", /\b(dividend|bonus|split|buyback|rights issue|record date)\b/i],
];
const CAT_LABEL = { regulatory: "Regulatory", block_bulk: "Block or bulk deal", results: "Results", order: "Order win", rating: "Rating change", management: "Management change", corporate_action: "Corporate action", other: "Other" };
export const categoryLabel = (c) => CAT_LABEL[c] || CAT_LABEL.other;

export function category(title) {
  const s = String(title || "");
  for (const [id, re] of CATS) if (re.test(s)) return id;
  return "other";
}

// Score one clause. Each positive or negative phrase counts +1 or -1, flipped when a negator sits just before it.
function scoreClause(c) {
  let score = 0;
  for (const m of c.matchAll(POS)) score += NEGATOR.test(c.slice(Math.max(0, m.index - 24), m.index)) ? -1 : 1;
  for (const m of c.matchAll(NEG)) score += NEGATOR.test(c.slice(Math.max(0, m.index - 24), m.index)) ? 1 : -1;
  return score;
}

// Direction and confidence. Clauses can disagree; the net score decides. Two or more net is High, one is Medium.
export function impact(title) {
  const clauses = String(title || "").split(/[,;:]|\s+but\s+|\s+while\s+|\s+as\s+|\s+amid\s+/i).map((x) => x.trim()).filter(Boolean);
  const score = clauses.reduce((a, c) => a + scoreClause(c), 0);
  const dir = score > 0 ? 1 : score < 0 ? -1 : 0;
  const conf = Math.abs(score) >= 2 ? "High" : Math.abs(score) === 1 ? "Medium" : "None";
  return { dir, score, conf, cat: category(title) };
}

const tag = (x, t) => ((new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(x) || [])[1] || "")
  .replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();

// RSS: { t, u, ts, src }
export function parseFeed(xml, src) {
  const out = [];
  for (const chunk of String(xml || "").split("<item>").slice(1)) {
    const t = tag(chunk, "title");
    if (!t) continue;
    const link = tag(chunk, "link");
    out.push({ t, u: link.startsWith("https://") ? link : "", ts: Date.parse(tag(chunk, "pubDate")) || Date.now(), src });
  }
  return out;
}

// Exchange announcements (JSON). Field names are read defensively, because they are not verified from here.
// The status route shows the keys it finds, so a mismatch is visible after deploy.
export function parseAnnouncements(json, src) {
  const rows = Array.isArray(json) ? json : (json && (json.data || json.announcements)) || [];
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const sym = String(r.symbol || r.sym || "").trim();
    const t = String(r.desc || r.subject || r.bodyText || r.attchmntText || "").trim();
    if (!t) continue;
    const when = Date.parse(r.sort_date || r.an_dt || r.date || "") || Date.now();
    out.push({ t: sym ? `${sym}: ${t}` : t, u: "", ts: when, src, syms: sym ? [sym] : null });
  }
  return out;
}

export const fingerprint = (t) => String(t || "").toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);

// Source names. A headline stores the index of its source, so new names go at the end of this list.
export const SOURCE_NAMES = ["Economic Times", "Livemint", "Google News", "NSE announcements", "Moneycontrol", "Business Standard", "NDTV Profit"];

// RSS feeds. Each address must be a real feed (see isFeedUrl). Homepages are rejected by the check, not silently used.
export const RSS_FEEDS = [
  { id: "et-markets", u: "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", src: 0 },
  { id: "et-economy", u: "https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms", src: 0 },
  { id: "mint-markets", u: "https://www.livemint.com/rss/markets", src: 1 },
  { id: "moneycontrol-latest", u: "https://www.moneycontrol.com/rss/latestnews.xml", src: 4 },
  { id: "bs-markets", u: "https://www.business-standard.com/rss/markets-106.rss", src: 5 },
  { id: "ndtvprofit-latest", u: "https://feeds.feedburner.com/ndtvprofit-latest", src: 6 },
];

// A feed address is https and either ends in .xml or .rss, has "rss" or "feed" in its path, or is on a feeds. host (FeedBurner). Homepages fail this.
export function isFeedUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:") return false;
    return /\.(xml|rss)$/i.test(x.pathname) || /rss|feed/i.test(x.pathname) || /^feeds?\./i.test(x.hostname);
  } catch (e) { return false; }
}

const STOPW = new Set(["the", "and", "for", "with", "from", "that", "this", "after", "amid", "says", "over", "into", "its", "their", "are", "has", "have", "will", "rs", "crore", "cr"]);
export function storyTokens(t) {
  return new Set(String(t || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOPW.has(w)));
}
// Two outlets writing about the same event: at least four shared words and 70% of the shorter headline's words.
// The caller also requires the same direction, so "closes higher" and "closes lower" are never merged.
export function sameStory(a, b) {
  const m = Math.min(a.size, b.size);
  if (m < 4) return false;
  let common = 0;
  for (const w of a) if (b.has(w)) common++;
  return common / m >= 0.7;
}

const STOP = new Set(["limited", "ltd", "the", "and", "of", "india", "industries", "industry", "company", "co"]);
export function buildIndex(stocks) {
  const names = new Map(), tickers = new Set();
  const add = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
  for (const s of stocks || []) {
    if (!s || !s.symbol) continue;
    tickers.add(s.symbol);
    const w = String(s.name || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((x) => x && !STOP.has(x));
    if (w.length >= 2) add(names, w.slice(0, 2).join(" "), s.symbol);
    if (w.length >= 1 && w[0].length >= 5) add(names, w[0], s.symbol);
  }
  return { names, tickers };
}
export function mentions(title, index) {
  const found = new Set();
  const raw = String(title || "").replace(/[^A-Za-z0-9& ]+/g, " ");
  for (const tok of raw.split(/\s+/)) if (tok.length >= 3 && index.tickers.has(tok)) found.add(tok);
  const words = raw.toLowerCase().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    for (const k of [words[i], i + 1 < words.length ? words[i] + " " + words[i + 1] : null]) {
      const hit = k && index.names.get(k);
      if (hit) for (const s of hit) found.add(s);
    }
  }
  return [...found].sort();
}

// Storage format. Line 1 is the poll cursor. Then one array per headline:
// [epochSeconds, source, dir, conf, symbolsCsv, title, category]. Links are not stored.
export function encodeDay(cursor, items) {
  const lines = [JSON.stringify({ c: cursor | 0 })];
  for (const it of items) lines.push(JSON.stringify([Math.round(it.ts / 1000), it.src | 0, it.dir | 0, it.conf || "None", (it.syms || []).join(","), it.t, it.cat || "other"]));
  return lines.join("\n");
}
export function decodeDay(text) {
  let cursor = 0; const items = [];
  for (const line of String(text || "").split("\n")) {
    if (!line) continue;
    let v; try { v = JSON.parse(line); } catch (e) { continue; }
    if (v && !Array.isArray(v)) { cursor = v.c | 0; continue; }
    if (Array.isArray(v)) items.push({ ts: v[0] * 1000, src: v[1], dir: v[2], conf: v[3], syms: v[4] ? v[4].split(",") : [], t: v[5], cat: v[6] || "other" });
  }
  return { cursor, items };
}

// ---- Evidence ----
const istDay = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10);
export const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// closes: Map symbol -> [{ d, c }] sorted by date; nifty: same shape. Signed abnormal move (versus the Nifty) on the next
// trading day after the headline's day, minus a round-trip cost in percent. Headlines with no next close are skipped.
export function eventReturns(items, closes, nifty, costPct = 0.25) {
  const pick = (arr, day) => {
    let before = null, after = null;
    for (const x of arr) { if (x.d <= day) before = x; else { after = x; break; } }
    return before && after ? { c0: before.c, c1: after.c } : null;
  };
  const out = [];
  for (const it of items) {
    if (!it.dir || !it.syms || !it.syms.length || it.conf === "None") continue;
    const day = istDay(it.ts), mk = pick(nifty || [], day);
    if (!mk) continue;
    for (const s of it.syms) {
      const px = pick(closes.get(s) || [], day);
      if (!px) continue;
      const r = (px.c1 / px.c0 - 1) * 100, rm = (mk.c1 / mk.c0 - 1) * 100;
      out.push({ cat: it.cat || "other", conf: it.conf, signed: it.dir * (r - rm) - costPct });
    }
  }
  return out;
}

// One row per category and confidence. Fewer than 30 events is "Too few to judge".
export function summarise(rows) {
  const keys = new Map();
  for (const r of rows) { const k = r.cat + "|" + r.conf; if (!keys.has(k)) keys.set(k, { cat: r.cat, conf: r.conf, v: [] }); keys.get(k).v.push(r.signed); }
  return [...keys.values()].map((g) => {
    const n = g.v.length, med = median(g.v), hit = n ? g.v.filter((x) => x > 0).length / n : null;
    let grade = "Too few to judge";
    if (n >= 30) grade = med > 0 && hit >= 0.55 ? "Held up after costs" : "Weak or negative after costs";
    return { cat: g.cat, label: categoryLabel(g.cat), conf: g.conf, n, medianPct: med == null ? null : +med.toFixed(2), hitRate: hit == null ? null : +hit.toFixed(2), grade };
  }).sort((a, b) => b.n - a.n);
}
