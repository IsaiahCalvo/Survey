# Survey #1854: [Tester] Survey: at 390, kalvoe.com Sign in opens the Projects page and the sign-in dialog never appears

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1854
State when backfilled: open

## Steps taken

1. Open https://kalvoe.com/ signed out. If using device mode, set the viewport to 390×844 before loading the page.
2. Press Sign in. Do not type anything.
3. Wait on the page that opens (https://surveytool.app/?signin=1).

## What went wrong

Seen once, Pass 282, `8605b4c`. Recheck pending.

The browser opened https://surveytool.app/?signin=1 on the signed-out Projects page (“Projects”, “0 projects”, “No projects yet”, “+ New project”). A Sign in button stayed in the header. The sign-in dialog did not appear in about 7 s. The tab was closed without typing.

At desktop 1280×800, the same kalvoe.com Sign in path opened the “Welcome back” dialog over Projects in about 1.5 s (a Cloudflare “Verifying…” widget was visible inside the dialog). Nothing was entered.

This is not #1846. That issue was surveytool.app `/pricing.html` showing the app sign-in dialog instead of pricing; on this SHA that path permanently redirects to `/pricing`.
This is not #1773 (a backend Auth outage).
Muse’s kalvoe.com audit item M17 was a brief blank black screen before the dialog appears. What we saw at 390 is that the dialog never opened.

## What it should do

The Survey sign-in dialog (“Welcome back · Sign in to your Kal Voe account”) to appear, as it does at desktop in about 1.5 s.

## Files

- `muse-17-signin-390-no-dialog.webp`
- `muse-17-signin-desktop.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
