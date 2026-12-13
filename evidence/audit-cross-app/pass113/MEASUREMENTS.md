# Pass 113 — web-safety basics (headers, framing, redirects, link safety)

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600` (grant `expires_in` 3600 for A/B/C before and after). Mailpit `:18025` 200. Did not use the production ref (aborted). Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 name empty. Throwaway `P113ZIG307e` wiped (0 leftover users/projects/objects). No Stripe. No real OAuth. No paid APIs. No real email. Did not hunt API keys, secrets, or env vars. Did not scan bundles for secrets. Checked local responses and repo configs only (`vercel.json`, `_headers`, Vite/Next, Kong CORS).

Throwaway owner A, editor B, viewer C on hub `P113ZIG307e job`. Frame probe served on `127.0.0.1:18080`.

## Config vs live local headers

| App | Config | Live local (`127.0.0.1`) |
| --- | --- | --- |
| Survey | `vercel.json`: `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, Referrer-Policy `strict-origin-when-cross-origin`, HSTS `max-age=31536000` (no includeSubDomains), Permissions-Policy camera/mic self, geo none. Vite only sets COOP `same-origin-allow-popups` and COEP `unsafe-none`. | `/` 200: COOP + COEP only. No CSP, XFO, Referrer-Policy, Permissions-Policy, HSTS, nosniff. |
| Walkthru | `apps/web/public/_headers` and `security-headers.ts` / Pages `[[path]].ts` / `scripts/build-vercel.mjs`: XFO DENY, CSP `frame-ancestors 'none'`, HSTS with `includeSubDomains`, Referrer-Policy, Permissions-Policy (camera/mic/geo/sensors self; payment/usb none). `/guest` Referrer-Policy `no-referrer`. `/teams` drops XFO. No Next `headers()`. | `/`, `/auth`, `/shared/not-a-token`, `/guest` 200: `content-type` only. |
| Plot | No `vercel.json`. `vite.config.ts` has no security headers. | `/` 200: `content-type` only. |

HSTS is declared in Survey/Walk production configs. Local HTTP responses omit it (expected on `http://127.0.0.1`).

## Framing

A page on `:18080` loaded six iframes. None of the apps returned XFO or `frame-ancestors`. Walk `/auth` showed **Welcome back** inside the frame. Walk `/shared/not-a-token` showed **This page isn't here**. Plot home showed **New Project** and listed P12Pass12Job (not opened). Survey frames showed the dark hub chrome (Welcome back not in that crop). Cross-origin `contentDocument` was not readable (different ports).

## Redirects (`next=`, `redirect=`, `returnTo=`)

No live response sent `Location` off-site. Survey query params stay on `:5173` (SPA 200). Walk `/auth?next=https://evil.example/` and `//evil.example` stay on `/auth`. Hidden `next` was empty (unsafe values collapsed by `safeNextPath` to `/`). Walk `/auth/callback?next=https://evil.example/` (no code) 307 to local `/auth?error=...`. After a Walk session, `/auth?next=https://evil.example/` still stayed local.

`normalizeTextLinkUrl` (`src/utils/pdfTextMarkup.js`): `javascript:alert(1)` and `data:text/html` → `null`; `https://example.test/p113` kept.

## User links

ISS-1 description and comment stored `javascript:alert(1)` plus an `https://example.test` URL as **text**. Zero `javascript:` hrefs in the DOM. `target=_blank` without `noopener`/`noreferrer`: none. Open Plot uses `rel=noreferrer` (already filed as production-ref Open links).

## Uploads (app origin vs storage)

Throwaway SVG/HTML uploaded to storage. Public brand SVG GET on Kong is `image/svg+xml`. Authenticated walkthrough-assets SVG GET is `image/svg+xml`. Survey `:5173/p113-probe.svg` and Walk `:3000/p113-probe.svg` are SPA HTML fallbacks, not the uploaded bytes. User-uploaded SVG/HTML is **not** served from the app origin.

## Auth token storage (fact only; no values)

- Survey `:5173`: `localStorage` key `sb-127-auth-token`. No auth cookies.
- Walkthru `:3000`: cookie `sb-127-auth-token`. No `kv_sb_auth` on `127.0.0.1`.
- Plot `:5174`: no auth keys.

## CORS (fact)

Kong REST OPTIONS and `functions/v1/survey-agent` OPTIONS with `Origin: http://evil.example` returned `Access-Control-Allow-Origin: *`. Edge-function wildcard is documented intentional.

## What was fine

- Off-site `next=` / `redirect=` / `returnTo=` did not leave local origins.
- Walk `safeNextPath` held on callback 307.
- Markup URL helper rejects `javascript:`.
- User comment/description text did not become `javascript:` hrefs.
- Uploaded SVG/HTML not inlined on Survey/Walk/Plot origins.
- Protected projects and Plot-jobs folder unchanged after wipe.

## What went wrong (this pass)

- Local Survey, Walkthru, and Plot HTML omit CSP `frame-ancestors` and `X-Frame-Options`. A page on another port can iframe Walk sign-in, Walk share/not-found, Plot home, and Survey chrome. Production configs for Survey (`vercel.json`) and Walk (`_headers` / `security-headers.ts`) already declare DENY / `frame-ancestors 'none'`; local Vite/SPA do not apply them. Plot has no header config at all.

## New vs already filed

See GitHub. Screenshots in `shots/` match `captions.json`. Survey iframe crops that are dark hub chrome (no Welcome back) are labeled that way. Issue description/comment pink bars are the `example.test` mask.
