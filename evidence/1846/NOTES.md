# Survey #1846: [Tester] Survey: /pricing.html shows the app sign-in dialog instead of pricing

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1846
State when backfilled: open

## Steps taken

1. Open https://surveytool.app/pricing signed out. The pricing page loads (Free $0, Survey Pro $12/mo or $120/yr, Suite $24/user/mo).
2. Open https://surveytool.app/pricing.html in the same browser, still signed out.

## What went wrong

https://surveytool.app/pricing.html returns 200 and shows the app with the “Welcome back · Sign in to your Kal Voe account” dialog, not the pricing page (SPA fallback). The HTML title is “Survey”, with `<div id="root">`, not the pricing document.

This is not #1835. That issue is a kalvoe.com Privacy/Terms redirect loop (`/privacy` ↔ `/privacy.html`). This is surveytool.app, a different path, and there is no redirect loop: the URL stays on /pricing.html and the SPA shell loads.

No public link to /pricing.html turned up. The sitemap, on-page nav, and footers on /welcome, /pricing, kalvoe.com, and /buy all use `/pricing`. The Survey repo has no `pricing.html` file; pricing is `public/pricing/index.html`, rewritten from `/pricing` in vercel.json. The same catch-all rewrite (`/((?!assets/|api/).*)` → `/index.html`) also serves the app shell for /features.html, /welcome.html, /faq.html, and /devices.html (all 200, title “Survey”). By contrast, /privacy.html and /terms.html work on this host because those files exist in `public/` and are linked from the sign-in dialog.

kalvoe.com/pricing.html is a different case: it returns a text/plain 404 (same class as #1836), not the app.

A typo or old `.html` URL for a public marketing page should not look like a signed-out app. A redirect from /pricing.html to /pricing would be enough.

## What it should do

The pricing page, or a redirect to /pricing.

## Files

- `survey-stable-pricing-html-fallback.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
