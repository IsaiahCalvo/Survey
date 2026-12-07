# Audit notes — mobile

Branch: `audit/mobile`. Notes only. No product code. No PR.

Pass 1: 7 Dec 2026. Walkthru `master` `ea1562ff`. Survey `main` `ae1e379`.
Pass 2: 7 Dec 2026. Real screens of `/mobile` on **local** Supabase. KAL-906 still not merged.

## What ran (pass 2)

- Local stack: `scripts/e2e-local-supabase.mjs`, Vite `127.0.0.1:5199` `--mode e2e`. `.env.e2e` uses `VITE_SUPABASE_URL=http://127.0.0.1:54421`. Playwright aborted every non-local host. Live Survey was not opened.
- Captures at 390×844, 430×932, 844×390 with touch, pinch, pen, rectangle handles. Gesture video saved.
- Walkthru: Expo web throwaway branch (never pushed) + loopback mock. Same sizes. No Android SDK.
- Closed audit issues rechecked: #2145 stays closed (dup of #2125). No `[Audit-Mobile]` closed item to reopen.
- Polygon touch finish remains #2146. Landscape chrome remains #2131–#2134.

## Timings (this VM, Chromium)

| Size | Cold start | Plan open | Pinch FPS |
| --- | --- | --- | --- |
| 390×844 | 3631 ms | 2472 ms | 22.4 |
| 430×932 | 2648 ms | 2364 ms | 32.9 |
| 844×390 | 2104 ms | 2438 ms | 28.8 |

After pinch, zoom menu showed **159%** with plus/minus and Fit page/width/height.

## Table

Walkthru vs Survey pictures: Walkthru `qa-evidence` `evidence/audit-mobile/pass2/comparison.md` (`75961e30`). Survey copy of the table: `qa-evidence` `742544e7`.

Do not re-file KAL-906 layout. Do not grow `mobile-expo-go`.
