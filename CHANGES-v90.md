# v90: wrangler.jsonc as specified; passcode messages fixed

- wrangler.jsonc: replaced with the version you specified (AI_PROVIDER gemini, dist assets, custom domain).
- worker.js: a missing passcode returns "Passcode required"; a wrong one returns "Wrong passcode".
  Typed value and secret are trimmed before comparing.
- public/myx.js: the AI box asks again after a wrong passcode (up to 3 tries) and shows a clear message.

Setup reminders (Cloudflare dashboard, not in code):
- Secret GEMINI_API_KEY must be set, or AI research returns "not switched on yet".
- The passcode secret is AI_PASSCODE if set, otherwise OCR_PASSCODE. Use the same value you type in the app.
