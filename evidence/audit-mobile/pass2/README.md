# Audit-Mobile evidence — pass 2 (real screens)

7 Dec 2026. These are **device-emulated screenshots**, not source reconstructions.

## What ran

- Survey: local Supabase (`127.0.0.1:54421`) + Vite `--mode e2e` on `127.0.0.1:5199`. Playwright iPhone-sized viewports with `hasTouch`, CDP pinch, touch pen, rectangle handles. Non-local hosts aborted.
- Walkthru: no Android SDK. Expo web on a throwaway local branch that was **not pushed**. `react-native-web` + loopback mock API (`127.0.0.1:54521`). Same Playwright sizes.
- KAL-906 / Walkthru PR 732 still **open draft**, not merged. Layout gaps stay on that ticket.

## Files

- `survey-*` / `walkthru-*` — raw captures (390×844, 430×932, landscape 844×390)
- `compare/` — labelled side-by-side table pictures
- `comparison.md` — the table
- `timings.json` / `walkthru-timings.json`
- `video-mp4/` — pinch/pen gesture recordings

Pass 1 reconstructions (`01-signin.png` etc. at the parent folder) stay for history. Prefer pass 2.
