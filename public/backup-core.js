// Holdings and settings backup (pure functions). The app keeps everything in this browser's local storage under keys that start with "dl_".
// A backup is a single JSON file with those keys, so it can be restored on another phone or after clearing the browser.
(function (root) {
  "use strict";
  const APP = "DalalLens", VERSION = 1, PREFIX = "dl_", MAX_BYTES = 5 * 1024 * 1024;

  // storage: anything with keys() / getItem() (localStorage works). Returns the JSON text of a backup.
  function makeBackup(storage, now) {
    const keys = {};
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.indexOf(PREFIX) === 0) keys[k] = storage.getItem(k);
    }
    return JSON.stringify({ app: APP, version: VERSION, at: new Date(now || Date.now()).toISOString(), count: Object.keys(keys).length, keys }, null, 1);
  }

  // Checks a backup file before anything is written. Returns { ok, keys, at, error }.
  function parseBackup(text) {
    if (typeof text !== "string" || !text.trim()) return { ok: false, error: "The file is empty." };
    if (text.length > MAX_BYTES) return { ok: false, error: "The file is too large to be a DalalLens backup." };
    let j;
    try { j = JSON.parse(text); } catch (e) { return { ok: false, error: "This is not a valid backup file." }; }
    if (!j || j.app !== APP) return { ok: false, error: "This file is not from DalalLens." };
    if (j.version !== VERSION) return { ok: false, error: "This backup was made by a different version (" + j.version + ")." };
    if (!j.keys || typeof j.keys !== "object" || Array.isArray(j.keys)) return { ok: false, error: "The backup has no data." };
    const keys = Object.keys(j.keys);
    if (!keys.length) return { ok: false, error: "The backup has no data." };
    for (const k of keys) {
      if (k.indexOf(PREFIX) !== 0) return { ok: false, error: "The backup contains a key that is not DalalLens data: " + k.slice(0, 40) };
      if (typeof j.keys[k] !== "string") return { ok: false, error: "The value for " + k + " is not valid." };
      // Some settings are saved as plain text (a closed menu group, the sync code). Only lists and objects must be valid JSON.
      try { if (/^\s*[[{]/.test(j.keys[k])) JSON.parse(j.keys[k]); } catch (e) { return { ok: false, error: "The value for " + k + " is not valid JSON." }; }
    }
    return { ok: true, keys: keys, at: j.at || "", error: "" };
  }

  // Writes the checked keys back. Only keys in the backup are written; other data is left alone.
  function restore(storage, text) {
    const r = parseBackup(text);
    if (!r.ok) return r;
    const j = JSON.parse(text);
    for (const k of r.keys) storage.setItem(k, j.keys[k]);
    return { ok: true, keys: r.keys, at: r.at, error: "" };
  }

  const api = { APP, VERSION, PREFIX, makeBackup, parseBackup, restore };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DLBackup = api;
})(typeof window !== "undefined" ? window : globalThis);
