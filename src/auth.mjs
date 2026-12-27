// WhatsApp OTP login. Switched on only when WA_TOKEN, WA_PHONE_ID and SESSION_SECRET are all set; otherwise the site works as before.
// Optional: WA_OTP_TEMPLATE, WA_TEMPLATE_LANG, ALLOWED_PHONES ("919812345678,91..."), OTP_DAILY_CAP, WA_API_VERSION.
// Phone numbers are not stored: each user is an HMAC of the number. The session is a signed, HttpOnly cookie.
const COOKIE = "dl_session", SESSION_DAYS = 30, OTP_SECONDS = 300, MAX_TRIES = 5;
const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const kvOf = (env) => env.ALERTS || env.DALALLENS_ALERTS || null;
export const authOn = (env) => !!(env.WA_TOKEN && env.WA_PHONE_ID && env.SESSION_SECRET && kvOf(env));

async function sign(env, text) {
  const e = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", e.encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, e.encode(text))), (b) => b.toString(16).padStart(2, "0")).join("");
}
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

// 10 digits is read as an Indian number.
export function cleanPhone(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return d.length >= 11 && d.length <= 15 ? d : "";
}
export const userId = async (env, phone) => (await sign(env, "user:" + phone)).slice(0, 32);
const allowed = (env, phone) => !env.ALLOWED_PHONES || String(env.ALLOWED_PHONES).split(",").map(cleanPhone).includes(phone);

export async function sessionUser(rq, env) {
  if (!authOn(env)) return "";
  const m = new RegExp("(?:^|;\\s*)" + COOKIE + "=([a-f0-9]{32})\\.(\\d+)\\.([a-f0-9]{64})").exec(rq.headers.get("cookie") || "");
  if (!m || +m[2] < Date.now()) return "";
  return same(m[3], await sign(env, "session:" + m[1] + "." + m[2])) ? m[1] : "";
}
const cookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;

async function sendWhatsApp(env, to, code) {
  const url = `https://graph.facebook.com/${env.WA_API_VERSION || "v25.0"}/${env.WA_PHONE_ID}/messages`;
  const text = [{ type: "text", text: code }];
  const body = { type: "body", parameters: text }, button = { type: "button", sub_type: "url", index: "0", parameters: text };
  const post = (components) => fetch(url, {
    method: "POST",
    headers: { authorization: "Bearer " + env.WA_TOKEN, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: env.WA_OTP_TEMPLATE || "jui_otp1", language: { code: env.WA_TEMPLATE_LANG || "en_US" }, components } }),
  });
  let r = await post([body, button]);   // authentication templates have a copy-code button
  if (r.ok) return true;
  let err = await r.json().catch(() => ({}));
  if ([131008, 132000, 132018].includes(err.error && err.error.code)) {   // the template has no button
    r = await post([body]);
    if (r.ok) return true;
    err = await r.json().catch(() => ({}));
  }
  console.log("whatsapp otp failed", r.status, err.error && err.error.code, err.error && err.error.message);
  return false;
}

const hits = new Map();
function tooMany(key, max) {
  const now = Date.now(), a = (hits.get(key) || []).filter((t) => now - t < 600000);
  a.push(now); hits.set(key, a);
  if (hits.size > 2000) hits.clear();
  return a.length > max;
}

export async function authApi(rq, env, ip, path) {
  if (path === "/api/auth/me") {
    const uid = await sessionUser(rq, env);
    return J({ enabled: authOn(env), uid: uid || null });
  }
  if (!authOn(env)) return J({ error: "WhatsApp login is not switched on." }, 501);
  if (rq.method !== "POST") return J({ error: "Method not allowed" }, 405);
  const origin = rq.headers.get("origin");
  if (origin && origin !== new URL(rq.url).origin) return J({ error: "Not allowed" }, 403);
  if (path === "/api/auth/logout") return J({ ok: true }, 200, { "set-cookie": cookie("", 0) });

  const b = await rq.json().catch(() => null), phone = cleanPhone(b && b.phone), kv = kvOf(env);
  if (!phone) return J({ error: "Enter your WhatsApp number with country code." }, 400);
  const uid = await userId(env, phone), key = "otp:" + uid;

  if (path === "/api/auth/send") {
    if (tooMany("send" + ip, 5)) return J({ error: "Too many requests. Try again in 10 minutes." }, 429);
    if (!allowed(env, phone)) return J({ error: "This number is not allowed to log in." }, 403);
    const old = await kv.get(key, "json");
    if (old && Date.now() - old.at < 60000) return J({ error: "Code already sent. Wait a minute before asking again." }, 429);
    const day = "otpday:" + new Date().toISOString().slice(0, 10), used = +(await kv.get(day)) || 0;
    if (used >= (+env.OTP_DAILY_CAP || 50)) return J({ error: "Daily login code limit reached. Try tomorrow." }, 429);
    const n = new Uint32Array(1); crypto.getRandomValues(n);
    const code = String(n[0] % 1000000).padStart(6, "0");
    await kv.put(day, String(used + 1), { expirationTtl: 90000 });
    await kv.put(key, JSON.stringify({ h: await sign(env, "otp:" + uid + ":" + code), at: Date.now(), tries: 0 }), { expirationTtl: OTP_SECONDS });
    if (!(await sendWhatsApp(env, phone, code))) { await kv.delete(key); return J({ error: "WhatsApp message could not be sent. Check the Worker logs." }, 502); }
    return J({ ok: true });
  }

  if (path === "/api/auth/verify") {
    if (tooMany("verify" + ip, 15)) return J({ error: "Too many attempts. Try again in 10 minutes." }, 429);
    const rec = await kv.get(key, "json");
    if (!rec || Date.now() - rec.at > OTP_SECONDS * 1000 || !allowed(env, phone)) return J({ error: "Code expired. Ask for a new one." }, 400);
    if (!same(rec.h, await sign(env, "otp:" + uid + ":" + String((b && b.code) || "").trim()))) {
      rec.tries++;
      if (rec.tries >= MAX_TRIES) await kv.delete(key);
      else await kv.put(key, JSON.stringify(rec), { expirationTtl: OTP_SECONDS });
      return J({ error: "Wrong code." }, 400);
    }
    await kv.delete(key);
    const exp = Date.now() + SESSION_DAYS * 86400000, value = `${uid}.${exp}.${await sign(env, "session:" + uid + "." + exp)}`;
    return J({ ok: true }, 200, { "set-cookie": cookie(value, SESSION_DAYS * 86400) });
  }
  return J({ error: "Not found" }, 404);
}
