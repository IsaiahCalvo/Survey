# Pass 64 GitHub return (copy bodies; do not post tokens)

## New issue — Survey

**Title:** After a production ship, an open tab is never told to refresh; old hashed JS is the HTML shell (200), not a 404

**Body:**

**Severity:** high

Pass 64, local e2e. Throwaway **P64ZIG307e**. `vite build --mode e2e` + `vite preview :4173` (Kong baked). Survey `ea0896ff0`. Did not use production.

**Steps**
1. Load the production preview. Sign in. Leave the tab on Home (Documents).
2. Ship a second build with a visible change (this pass: a `P64A` → `P64B` chip in `index.html` / `main.jsx`).
3. Do not reload the first tab. `fetch('/')` from it.
4. `fetch` the old hashed file from build A, e.g. `/assets/main-BOAy0SA2.js`.
5. `import()` that URL. Open a PDF from that tab.

**What went wrong**
The open tab kept **Survey P64A**. `fetch('/')` already had **Survey P64B** and a new `release.json` `builtAt`. There was **no toast, chip, or “Reload page”**. `release.json` is read **once** at boot for crash logs (`src/main.jsx`), not polled.

The missing A file did **not** 404. Vite preview returned **200 `text/html`** (`<!doctype html>` — the new index). `import()` threw **`Failed to fetch dynamically imported module`**. `sessionStorage.__vite_preload_reloaded_at` stayed **null**, so the stale-deploy handler in `main.jsx` never ran.

Opening the PDF from the old tab still worked because **`PDFViewer-*.js` kept the same hash** (only `index-*.js` and `main-*.js` moved). A field tech who already previewed the sheet never hits a 404. One who later hits a *changed* lazy chunk gets HTML-as-JS, not a reload.

`dist/_headers` wants `/assets/*` `immutable` for a year. Preview sent **`Cache-Control: no-cache`** even on hashed JS, so this local ship did not simulate the year-long cache. On a host that SPA-rewrites unknown paths to `index.html` (Vercel catch-all in #2118), the HTML-200 path is the live one.

**Expected**
Tell the person a new version is up and let them save first. Old hashed URLs should **404** (or `application/javascript` 404), not the HTML shell. `vite:preloadError` should then reload **once**, or a “Reload page” fallback should show (`lazyPanel.jsx` already has that copy for sidebar panels).

**Recommended fix**
Poll `release.json` (or a tiny `/version`) every minute while the tab is visible. If `commit` / `builtAt` moved, show **“Survey updated — reload”** and do not wipe unsaved fields until they confirm. On Cloudflare, keep unknown `/assets/*` off the HTML rewrite (`_routes.json` already tries). Do not serve `index.html` for `.js`.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass64

## New issue — Walkthu

**Title:** `vite preview` of the production build serves HTML for `/api/*` and `/manifest.webmanifest`, so Sign in and PWA both fail

**Body:**

**Severity:** high

Pass 64, local production build. Walkthu `e3d5943`. `apps/web` `vite build` with Kong `NEXT_PUBLIC_SUPABASE_URL` (process env had the production ref — must override). `vite preview :4300`. Did not use production.

**Steps**
1. `npx vite build` then `npx vite preview --host 127.0.0.1 --port 4300`.
2. Open `/`. Note `rel=manifest` → `/manifest.webmanifest`.
3. `curl -I /manifest.webmanifest` and `/assets/<old-hash>.js`.
4. Click **Sign in** (it is a **link**). Submit a local throwaway email/password. Kong `/auth/v1/health` is 200.

**What went wrong**
- `/manifest.webmanifest` is **200 `text/html`** (the app shell), not JSON. `beforeinstallprompt` **false**. SW regs **0**. `/sw.js` is HTML.
- Old hashed `/assets/app-iN0e7BY0.js` is also **HTML 200**. `import()` → **Failed to fetch dynamically imported module**. No update chip (there is no worker).
- Sign in: **“Could not sign in right now. The sign-in service is unavailable—please try again in a moment.”** `walkthruServerActionsPlugin` only implements **`configureServer`** (dev). There is **no `configurePreviewServer`**, so preview has no `/api` and no manifest handler. Cloudflare Pages Functions cover those in production (#759 is the Function *cost* of the manifest). Local `vite preview` is a different hole: the HTML shell is the API.

Open tab after a second ship stayed **Walkthru P64A** until a full reload showed **P64B**. Nobody is told.

**Expected**
`vite preview` should serve the same `/api/*` and `/manifest.webmanifest` as dev / Pages. Manifest must be `application/manifest+json`. Sign in against local Kong must work. Old hashes 404. A visible “Walkthru updated — reload” if a tab is still on the previous `index.html`.

**Recommended fix**
Add `configurePreviewServer` (same middleware as `configureServer`). Emit a static `dist/manifest.webmanifest` and drop it from Functions (#759). 404 unknown `/assets/*`. Optional: poll a tiny version file for an update chip.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass64 (`18-walk-fresh-b.png`, `25-walk-signin-form.png`, `26-walk-signin-unavailable.png`)

## New issue — Plot

**Title:** Production `vite preview` serves the HTML shell for `/api/jobs-root`, so Home shows a raw JSON parse error

**Body:**

**Severity:** medium

Pass 64. Plot `2671aee1f`. `npx vite build` + `vite preview :4174`. Did **not** click Sign in. Did **not** open P12Pass12Job.

**Steps**
1. Build and preview the production dist.
2. Open `/` as a guest.
3. `curl -I /api/jobs-root`.

**What went wrong**
Home: **Unexpected token '&lt;', "&lt;!doctype "… is not valid JSON**. `GET /api/jobs-root` is **200 `text/html`** (`<!doctype html>`). Vite preview has no `local-api` plugin. Two tabs of that error: after a second ship, tab 1 stayed **Plot P64A**, tab 2 reload **Plot P64B**. No PWA (`rel=manifest` null, `/sw.js` HTML) — that part is #895. This is the **API SPA fallback**, not installability.

**Expected**
Preview either runs the local jobs API (throwaway `PLOT_JOBS_ROOT`) or Home says **“Plot needs the local app server”** in product words. Never dump a JSON parse of `index.html`.

**Recommended fix**
Gate `/api/*` off the HTML fallback. If preview is static-only, hide New Project / Open until the API answers JSON, and show one sentence. Do not treat HTML 200 as jobs data.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass64 (`06-plot-a-api-html.png`, `16-plot-tab2-b.png`, `17-plot-tab1-still-a.png`)

## Comment — Survey #2118

Pass 64, **local `vite preview`**, not the production ref.

HTML `/` is `Cache-Control: no-cache` (matches the live `max-age=0` in this issue). Hashed `/assets/index-*.js` is **also `no-cache`** here because preview does **not** apply `dist/_headers` (`/assets/*` `immutable` 31536000). So a local ship is not what Cloudflare/Vercel send for hashed files.

Worse than uncached HTML: an **old** hashed URL after the second ship is **200 `text/html`** (SPA rewrite to the new `index.html`), not 404. `import()` then throws **Failed to fetch dynamically imported module**. That is the Vercel catch-all rewrite this issue already names, measured on preview.

`release.json` is 200 JSON `no-cache` and **is not polled** for an in-tab update.

New sibling: open-tab / HTML-as-JS (Pass 64 new Survey issue). Evidence `pass64/headers.json`.

## Comment — Survey #2434

Pass 64 production preview. A **raw** `import('/assets/main-BOAy0SA2.js')` after that file was replaced by HTML **did not** set `__vite_preload_reloaded_at` and **did not** reload. Vite’s `vite:preloadError` only wraps *its* lazy `import()`s. SPA-fallback HTML 200 is a `TypeError: Failed to fetch dynamically imported module`, which this handler missed.

#2434 (walk-list rejection treated as a chunk miss) is still the false-positive reload. This pass is the false-**negative**: a real stale chunk that is HTML does not reload either. Same listener, both directions.

## Comment — Walkthu #759

Pass 64 `vite preview` of `apps/web/dist` (`e3d5943`). `/manifest.webmanifest` is **not even a Function here** — it is the **HTML app shell** (`200 text/html`). The Vite plugin handles that path only in `configureServer` (dev). Preview has no handler, so the link in `index.html` points at HTML. `beforeinstallprompt` never fired.

That is the same missing static file this issue wants, plus a preview hole. Sign in on the same preview is **“sign-in service is unavailable”** because `/api/*` is also HTML. Cloudflare Function cost is still the live-site half.

Did not use production. Evidence `pass64/18-walk-fresh-b.png` `25-walk-signin-form.png` `26-walk-signin-unavailable.png`.

## Comment — Survey #2192

Skip as repeat-only for `/mobile` Vite. Production **dist + preview** still has **no** `rel=manifest`, `/sw.js` HTML, regs 0, BIP false — same gap on the desktop shell, but the new work is the open-tab / HTML-as-JS issue above.

## Comment — Plot #895

Skip as repeat-only (still no manifest / SW on this SHA). The new Plot work is the `/api/jobs-root` HTML parse error, filed separately.
