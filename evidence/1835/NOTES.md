# Survey #1835: [Tester] kalvoe.com: Privacy and Terms pages redirect in a loop

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1835
State when backfilled: open

## Steps taken

1. Open https://kalvoe.com/ signed out.
2. In the footer, click Privacy (href /privacy.html) or Terms (href /terms.html).
3. Also try https://kalvoe.com/privacy and https://kalvoe.com/terms directly.

## What went wrong

Chrome shows ERR_TOO_MANY_REDIRECTS. The pages never load. Those links are in every page footer and in the home-page copy.

Read-only curl -sI on the live host confirms a two-hop loop (same for Terms):

- GET /privacy → 301 Location: https://kalvoe.com/privacy.html
- GET /privacy.html → 308 Location: /privacy
- and so on.

The 301 is from Survey middleware / vercel.json: `PERMANENT_REDIRECTS` maps `/privacy` → `/privacy.html` and `/terms` → `/terms.html` (`functions/_middleware.js`, same entries as `vercel.json`). On kalvoe.com those four paths are `isKalVoePassthrough`, so they skip the suite-site handler and hit that redirect. The 308 that strips `.html` is Cloudflare Pages pretty URLs (the same class of redirect the middleware already documents for `/index.html` → `/`). The two rules fight, so the legal pages are unreachable.

`public/privacy.html` and `public/terms.html` exist; the passthrough looks meant to serve them on kalvoe.com.

Left open. Screenshots described, not uploaded. Pass 251.

## What it should do

The Privacy or Terms legal page loads.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
