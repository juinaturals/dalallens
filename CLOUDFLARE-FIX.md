# Fix: phone check and app API calls blocked by Cloudflare

Symptom: the phone check shows FAIL on every /api/* call (health, prices, Nifty, history, macro, stock, news) with "Load failed" or "HTTP 0", while static files (data.json, dd.bin, fs.bin) pass. The Live check workflow shows a cf-mitigated: challenge header.

Cause: Cloudflare challenges the app's own data requests. The browser cannot send the X-Live-Check token, so the request never reaches the Worker.

Public market data does not need a challenge. The owner pages stay protected by Access.

## Step 1: skip the challenge for /api/* (Cloudflare dashboard)
1. Open your domain dalallens.juinaturals.com in the Cloudflare dashboard.
2. Go to Security > WAF > Custom rules, then Create rule.
3. Rule name: DalalLens API skip.
4. Expression (Edit expression): (http.host eq "dalallens.juinaturals.com" and starts_with(http.request.uri.path, "/api/"))
5. Action: Skip. Tick Managed Challenge and Bot Fight / Super Bot Fight Mode (the options your plan shows). Do not skip the rate limit or WAF managed rules.
6. Deploy.

## Step 2: if Cloudflare Access protects the whole hostname
1. Go to Zero Trust > Access > Applications, open the DalalLens application.
2. Add a Bypass policy for the path /api/* (Application path field: dalallens.juinaturals.com/api/*), Action: Bypass, Include: Everyone.
3. Keep the owner pages behind the normal Allow policy.
4. Save.

## Step 3: confirm
- On the phone, open https://dalallens.juinaturals.com/api/health. You should see JSON with "ok": true.
- Run the Live check workflow. The curl section should show no cf-mitigated header on /api/ calls.
- Open the phone check again. Data and Stocks rows should pass.

## Do not
- Do not put X-Live-Check or any token in the page code or the phone app.
- Do not turn off protection for the whole site.
