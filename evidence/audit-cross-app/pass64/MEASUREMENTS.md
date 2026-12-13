# Pass 64 — app updates and caching (local production builds)

Local e2e only. Throwaway **`e2e-p64-owner@example.test`**. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product source stamps reverted (git clean). Protected: E2E Sample, P13 Eddie still editor, Olive/Eddie/Vera present. Throwaways wiped (`e2e-p64%` auth **0**, `P64ZIG307e` projects **0**). Did not post tokens or invite links.

**How:** `vite build` + `vite preview` (not `npm run dev`). Survey `--mode e2e` with Kong baked (`127.0.0.1:54421` in 7 JS files; no production-ref host in JS). Walkthu `NEXT_PUBLIC_SUPABASE_URL` forced to Kong (process env had the production ref). Plot static preview only. Visible stamp **P64A** then ship **P64B** while tabs stayed open. Playwright Chromium `channel: chrome`. Preview ports **4173 / 4300 / 4174**.

SHAs: Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

## PWA / service worker / install

| App | `rel=manifest` | `/manifest*` | `/sw.js` | SW regs | `beforeinstallprompt` | caches |
| --- | --- | --- | --- | ---: | --- | --- |
| Survey preview | **null** (`theme-color` `#131315`, apple-touch-icon) | `/manifest.json` **200 JSON** (599 B). `/manifest.webmanifest` **HTML** | **HTML** (9225 B) | **0** | **false** | `[]` |
| Walkthru preview | **`/manifest.webmanifest`** | **200 text/html** (SPA shell, 7435 B) — not JSON | **HTML** | **0** | **false** | `[]` |
| Plot preview | **null** (no theme-color, no apple-touch-icon) | **HTML** | **HTML** | **0** | **false** | `[]` |

None of the three can be installed as a PWA on this production preview. No worker, so no “new version available” chip and no stale-index.html from a worker (the **preview SPA fallback** does that instead).

## Cache headers (`curl -I` on vite preview)

Vite preview sent **`Cache-Control: no-cache`** for `/`, hashed `/assets/*.js`, `/release.json`, `/sw.js`. Dist files disagree with that:

- Survey `dist/_headers`: `/assets/*` `public, max-age=31536000, immutable` (same as `headersForPath`).
- Walkthu `dist/_headers`: `/assets/*` immutable 1y. Preview does **not** apply `_headers`.
- Survey `release.json` **200 JSON** (`commit` `ea0896ff0`, `builtAt` changes on the second ship). Fetched **once** at boot for crash logs — not polled for an update toast.

## Second ship (P64A → P64B) while tabs stayed open

| Check | Survey | Walkthru | Plot |
| --- | --- | --- | --- |
| Open tab DOM stamp after B | **still P64A** | **still P64A** | **still P64A** |
| `fetch('/')` from that tab | **P64B** | **P64B** | **P64B** |
| User told to refresh | **no toast / chip** (`role=status` empty) | no | no |
| Fresh tab / reload | **P64B** (session kept) | **P64B** marketing | **P64B** |
| Two tabs different versions | Tab A **P64A** + tab B **P64B** of the same PDF | (unsigned) | Tab1 **P64A**, tab2 reload **P64B**. No shared save (see API) |
| Unsaved work | Hub search was not a durable field. Issue SQL after both tabs typed: still `P64ZIG307e issue\|cache pass seed` | could not sign in | no jobs API |
| Old hashed JS | `GET /assets/main-BOAy0SA2.js` **200 `text/html`** (`<!doctype html>`), **not 404** | `GET /assets/app-iN0e7BY0.js` **200 HTML** | A `index-ga3mnnSv.js` gone; SPA HTML |
| `import()` of old hash | `TypeError: Failed to fetch dynamically imported module` | same TypeError | — |
| `vite:preloadError` silent reload | **`sessionStorage.__vite_preload_reloaded_at` stayed null** | no handler | no handler |
| PDF after B from the A tab | **Opened** (`PDFViewer-D8VC0GeI.js` hash **unchanged** A→B; only `index-*.js` + `main-*.js` retagged) | — | — |

A→B hashes that actually moved: Survey **2** JS files (`index`, `main`). Walkthu **15**. Plot **1** (`index-ga3mnnSv.js` → `index-CdB62QoY.js`).

## Walkthru production preview cannot sign in

Click **Sign in** (it is a **link**, not a button). Email/password on `/auth` returns **“Could not sign in right now. The sign-in service is unavailable—please try again in a moment.”** `walkthruServerActionsPlugin` registers `configureServer` only (dev). **`configurePreviewServer` is absent**, so `/api/*` and `/manifest.webmanifest` are the HTML app shell. Kong itself was healthy (`/auth/v1/health` 200). Survey **did** sign in because the client talks to Kong directly.

## Plot production preview has no local API

`GET /api/jobs-root` **200 `text/html` `<!doctype html>`**. Desk: **Unexpected token '<', "&lt;!doctype "… is not valid JSON**. Did not click Sign in. Two tabs of the same error, different stamps after the ship.

## Attest (after wipe)

```
e2e-editor@example.com|f2caad08-b3bf-421c-a1b6-a659d03390d1
e2e-owner@example.com|c7ef1966-0176-4c09-bb8d-6ee05cd581ed
e2e-viewer@example.com|75797577-218c-443c-84bb-757ca95a6316
e2e00000-0000-4000-8000-000000000001|E2E Sample Project
P13 Eddie role=editor
e2e-p64% users=0  P64ZIG307e projects=0
```
