# Pass 4 probe 7 — one sign-in across the three apps

Local e2e, 2026-12-07 08:18 UTC. Olive Owner only. Fresh Playwright context per direction. No production. No new accounts.

Hosts: `survey.kalvoe.com` / `plot.kalvoe.com` / `walkthru.kalvoe.com`. Walkthru Vite still has `NODE_EXTRA_CA_CERTS` (closed #830 local TLS). Issuer first label `cvamwtpsuvxvjdnotbeg`.

## Matrix

| Signed in first | Time | Cookies after | Then Plot | Then Walkthru | Then Survey |
| --- | --- | --- | --- | --- | --- |
| Survey | 1863 ms | `kv_sb_auth.0/.1` Domain `.kalvoe.com` 3000+38 SameSite=Lax Secure !HttpOnly | in, 5319 ms | in, 2320 ms | — |
| Plot | 5403 ms | same names/domain/sizes | — | **Sign in** (marketing), 2347 ms | **Welcome back**, 2102 ms |
| Walkthru | 5151 ms (`/auth` → `/`) | same names/domain/sizes | **Sign in**, 3512 ms | — | **Welcome back**, 2098 ms |

Redirects: Walkthru-first is the only hop (`/auth` → `/`). Survey and Plot stay on `/`.

## Cookie shape (no secrets)

All three writers: prefix `%7B`, `jsonOk` after one `decodeURIComponent`, keys `access_token token_type expires_in expires_at refresh_token user weak_password`. Not an encoding-mismatch (`{` vs `%7B`) between Plot and Survey. Walkthru `sharedAuthWrites` stores raw characters then `writeBrowserCookie` encodes; the on-wire prefix still matches.

Follow-up after Plot was fully on Sign out: Playwright jar still has `kv_sb_auth.0/.1` on `.kalvoe.com`, `partitionKey` null. Survey `document.cookie` was empty in one run (`pass4-probe7-survey-sees.json`) and present in another (`pass4-probe7-cookie-jar.json`). UI stayed Welcome back / Sign in even when the names were visible and after an extra 8 s wait.

## Not these tickets

- Not Walkthu #830 (Survey-first Walkthru is signed in on this stack).
- Not #2171's `*.local` / issuer-host half (this is `*.kalvoe.com` + production-ref issuer).
- Not #2180 (cookies are present; this is consume, not clear).

## Expected

One sign-in on any of the three apps is enough. Plot-first and Walkthru-first write the same cookie the Survey-first path uses, and the other two apps should hydrate.

Evidence JSON: `pass4-probe7-signin.json`, `pass4-probe7-cookie-shape.json`, `pass4-probe7-survey-sees.json`, `pass4-probe7-cookie-jar.json`.
