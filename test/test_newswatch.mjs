// Offline tests for the news watch core (v2). Run: node test/test_newswatch.mjs
import assert from "node:assert/strict";
import { SOURCE_NAMES, RSS_FEEDS, isFeedUrl, impact, category, parseFeed, parseAnnouncements, fingerprint, storyTokens, sameStory, buildIndex, mentions, encodeDay, decodeDay, eventReturns, summarise, median } from "../public/newswatch-core.mjs";

// impact: direction, confidence and clause handling
assert.equal(impact("TCS shares surge after record profit").conf, "High");
assert.equal(impact("TCS shares surge after record profit").dir, 1);
assert.equal(impact("Infosys profit falls, misses estimates").dir, -1);
assert.equal(impact("Infosys profit falls, misses estimates").conf, "High");
assert.equal(impact("Stock gains but profit falls").dir, 0);            // mixed clauses cancel out
assert.equal(impact("Stock gains as profit rises").conf, "High");
assert.equal(impact("Company fails to beat estimates").dir, -1);        // negated positive flips
assert.equal(impact("No profit surge at Tata Steel").dir, -1);          // "no" within two words flips
assert.equal(impact("SEBI probes Adani unit for fraud").dir, -1);
assert.equal(impact("Board meets on Tuesday").conf, "None");

// categories
assert.equal(category("SEBI probes Adani unit"), "regulatory");
assert.equal(category("Sun Pharma wins Rs 500 crore order"), "order");
assert.equal(category("Q2 net profit jumps 20%"), "results");
assert.equal(category("Block deal: promoter sells stake in XYZ"), "block_bulk");
assert.equal(category("Analyst raises target price to 2000"), "rating");
assert.equal(category("Company appoints new CFO"), "management");
assert.equal(category("Board recommends final dividend"), "corporate_action");
assert.equal(category("Market closes flat"), "other");

// parseFeed: CDATA, entities, https-only links
const xml = `<rss><channel><item><title><![CDATA[RIL &amp; Jio beat estimates]]></title><link>https://x.test/a</link><pubDate>Mon, 21 Dec 2026 04:00:00 GMT</pubDate></item><item><title>Old</title><link>http://insecure.test</link><pubDate>Mon, 21 Dec 2026 03:00:00 GMT</pubDate></item></channel></rss>`;
const feed = parseFeed(xml, 1);
assert.equal(feed.length, 2);
assert.equal(feed[0].t, "RIL & Jio beat estimates");
assert.equal(feed[1].u, "");

// parseAnnouncements: symbol becomes a mention, missing fields do not crash
const ann = parseAnnouncements([{ symbol: "TCS", desc: "Outcome of board meeting", sort_date: "21-Dec-2026 10:00:00" }, { symbol: "X" }], 3);
assert.equal(ann.length, 1);
assert.deepEqual(ann[0].syms, ["TCS"]);
assert.deepEqual(parseAnnouncements({ data: [] }, 3), []);
assert.deepEqual(parseAnnouncements("oops", 3), []);

// story matching: same event from two outlets
const a = storyTokens("TCS wins $1bn deal from European bank");
const b = storyTokens("Tata Consultancy Services wins $1bn deal from a European bank");
const c = storyTokens("Infosys board meets on Tuesday");
assert.equal(sameStory(a, b), true);
assert.equal(sameStory(a, c), false);
assert.equal(sameStory(new Set(), a), false);
assert.equal(sameStory(storyTokens("Market closes higher"), storyTokens("Market closes lower")), false); // too short to merge
assert.equal(sameStory(storyTokens("Nifty closes higher on IT gains today"), storyTokens("Nifty closes lower on IT gains today")), true);  // merges by words; caller checks direction
assert.equal(fingerprint("TCS shares surge!"), fingerprint("tcs  Shares, surge"));

// mentions
const idx = buildIndex([
  { symbol: "TCS", name: "Tata Consultancy Services Limited" },
  { symbol: "TATAMOTORS", name: "Tata Motors Limited" },
  { symbol: "RELIANCE", name: "Reliance Industries Limited" },
  { symbol: "BOB", name: "Bank of Baroda" },
]);
assert.deepEqual(mentions("TCS wins deal worth $1bn", idx), ["TCS"]);
assert.deepEqual(mentions("tcs wins deal", idx), []);
assert.deepEqual(mentions("Tata Motors rallies on sales", idx), ["TATAMOTORS"]);
assert.deepEqual(mentions("Banks rally as rates steady", idx), []);

// storage round trip keeps category and cursor, skips bad lines
const day = [{ ts: Date.UTC(2026, 11, 21, 4), src: 1, dir: 1, conf: "High", syms: ["TCS"], t: "TCS surges", cat: "results" }];
const back = decodeDay(encodeDay(7, day));
assert.equal(back.cursor, 7);
assert.equal(back.items[0].cat, "results");
assert.deepEqual(back.items[0].syms, ["TCS"]);
assert.equal(decodeDay("bad\n[broken").items.length, 0);
assert.equal(decodeDay('[1700000000,0,1,"High","",\"old row\"]').items[0].cat, "other");  // older rows without a category

// evidence: +2% vs Nifty +0.5% on a positive headline gives 1.5 - 0.25 = 1.25
const closes = new Map([["TCS", [{ d: "2026-12-21", c: 100 }, { d: "2026-12-22", c: 102 }]]]);
const nifty = [{ d: "2026-12-21", c: 1000 }, { d: "2026-12-22", c: 1005 }];
const ev = eventReturns([{ ts: Date.UTC(2026, 11, 21, 6), dir: 1, conf: "High", syms: ["TCS"], cat: "results" }], closes, nifty);
assert.ok(Math.abs(ev[0].signed - 1.25) < 1e-9, "signed was " + ev[0].signed);
assert.ok(eventReturns([{ ts: Date.UTC(2026, 11, 21, 6), dir: -1, conf: "High", syms: ["TCS"] }], closes, nifty)[0].signed < 0);
assert.equal(eventReturns([{ ts: Date.UTC(2026, 11, 22, 6), dir: 1, conf: "High", syms: ["TCS"] }], closes, nifty).length, 0); // no look-ahead

// summarise: grouped by category and confidence; small samples are not judged
const rows = Array.from({ length: 40 }, () => ({ cat: "results", conf: "High", signed: 0.5 }));
const s = summarise(rows.concat([{ cat: "order", conf: "Medium", signed: 1 }]));
assert.equal(s.find((x) => x.cat === "results").grade, "Held up after costs");
assert.equal(s.find((x) => x.cat === "order").grade, "Too few to judge");
assert.equal(median([1, 3, 2]), 2);
assert.equal(median([]), null);

// ---- sources: the feed list, the address check, and parsing in the formats these outlets use ----
assert.equal(RSS_FEEDS.length, 6);
assert.equal(new Set(RSS_FEEDS.map((f) => f.id)).size, RSS_FEEDS.length, "feed ids must be unique");
for (const f of RSS_FEEDS) {
  assert.ok(isFeedUrl(f.u), "not a feed address: " + f.u);
  assert.ok(f.src >= 0 && f.src < SOURCE_NAMES.length, "source index out of range for " + f.id);
}
// the two homepage entries from the outlet list are not feeds and must be rejected
assert.equal(isFeedUrl("https://moneycontrol.com"), false);
assert.equal(isFeedUrl("https://business-standard.com"), false);
assert.equal(isFeedUrl("http://insecure.example/rss.xml"), false);   // not https
assert.equal(isFeedUrl("not a url"), false);
assert.equal(isFeedUrl("https://feeds.feedburner.com/ndtvprofit-latest"), true);
assert.equal(isFeedUrl("https://www.business-standard.com/rss/markets-106.rss"), true);
assert.equal(isFeedUrl("https://www.moneycontrol.com/rss/latestnews.xml"), true);

// Moneycontrol-style RSS 2.0 with CDATA and an HTML entity
const mc = `<?xml version="1.0"?><rss version="2.0"><channel><title>Moneycontrol</title><item><title><![CDATA[Sun Pharma gains after US approval &amp; order]]></title><link>https://www.moneycontrol.com/news/a1.html</link><pubDate>Tue, 22 Dec 2026 05:10:00 +0530</pubDate><guid>1</guid></item></channel></rss>`;
const mcItems = parseFeed(mc, 4);
assert.equal(mcItems.length, 1);
assert.equal(mcItems[0].t, "Sun Pharma gains after US approval & order");
assert.equal(mcItems[0].u, "https://www.moneycontrol.com/news/a1.html");
assert.equal(mcItems[0].src, 4);
assert.ok(mcItems[0].ts > 0);

// Business Standard-style: .rss feed with a dc:creator element and no CDATA
const bs = `<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><item><title>RBI holds repo rate steady</title><link>https://www.business-standard.com/article/x</link><pubDate>Tue, 22 Dec 2026 04:00:00 GMT</pubDate><dc:creator>BS Desk</dc:creator></item></channel></rss>`;
assert.equal(parseFeed(bs, 5)[0].t, "RBI holds repo rate steady");

// NDTV Profit via FeedBurner: the item link is a feedburner proxy, still https
const fb = `<rss><channel><item><title>Infosys misses estimates; shares fall</title><link>https://feeds.feedburner.com/~r/ndtvprofit-latest/~3/abc/infosys</link><pubDate>Tue, 22 Dec 2026 06:00:00 GMT</pubDate></item></channel></rss>`;
const fbItems = parseFeed(fb, 6);
assert.equal(fbItems[0].src, 6);
assert.equal(impact(fbItems[0].t).dir, -1);

// the same story from two outlets with the same direction is one story
assert.equal(sameStory(storyTokens(mcItems[0].t), storyTokens("Sun Pharma gets US approval and order win")), true);
assert.equal(sameStory(storyTokens(fbItems[0].t), storyTokens("Infosys beats estimates and shares rise")), false);

console.log("ALL PASS");
