# Survey #1836: [Tester] kalvoe.com: unknown paths return plain-text “Not found” instead of the branded 404

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1836
State when backfilled: open

## Steps taken

1. Open a made-up path on the live suite site, e.g. https://kalvoe.com/does-not-exist-pass251, signed out.

## What went wrong

The response is 404 `text/plain; charset=utf-8` with body `Not found` (9 bytes). Chrome shows only that sentence in monospace on a blank white page (d-404-plain-text.webp).

In `functions/_middleware.js` `serveKalVoe`, a miss is supposed to serve `${KAL_VOE_ROOT}/404.html`. If that asset fetch is not ok(), it falls back to exactly this plain-text body and Content-Type. Live curl shows why the fetch is not ok():

- GET /kal-voe/404.html → 308 Location: /kal-voe/404
- GET /kal-voe/404 → 308 Location: https://kalvoe.com/404

Cloudflare Pages pretty URLs 308 `.html` away from the file. The same middleware already documents this for the app shell: "Pages answers /index.html with a 308 redirect to `/`, which is not ok() and left app routes as 404s." The branded 404 file is present and intended; it is just never served.

Left open. Screenshot described, not uploaded. Pass 251.

## What it should do

A real, Kal Voe-branded HTML 404, as #1833 promised ("kalvoe.com serves the pages at its root, with a real 404"). The repo already has `public/kal-voe/404.html` (title "Page not found | Kal Voe", heading "Page not found", links back to home and Pricing).

## Files

- `d-404-plain-text.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
