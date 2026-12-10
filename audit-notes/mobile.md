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

## Pass 3 (7 Dec 2026)

One-app spec: [`one-mobile-app.md`](one-mobile-app.md) (canonical on Walkthru `audit/mobile`).

### Pinch profile

Not already filed (closest `#2121`, no live FPS). Local Chromium:

- Pass 2 video: 22.4 / 32.9 / 28.8 FPS vs Walkthru ~40.
- Pass 3: 390 = 39.2 FPS with a 650 ms hitch; 430 = 33.2 FPS with an 884 ms hitch at pinch-start.
- Trace (430): JS `FunctionCall` 1299 ms + `FireAnimationFrame` 912 ms. Paint 4.7 ms, Layout 1 ms. `setLiveZoom` + `setLiveGestureFrame` every rAF in `PdfjsViewerContainer.jsx`.

Evidence on Walkthru `qa-evidence` `evidence/audit-mobile/pass3/` and pass-2 `video-mp4/survey-390x844-gestures.mp4`.

### Field

- Gloves: 21/31 viewer controls under 44 px; Draw/Pan/Shapes **28×28**.
- Reach: left rail is hard-reach for a right thumb. Pages is in the thumb zone.
- Sun: cream home/sign-in wash to grey.
- Offline: keep-working banner, then “Your changes are syncing.” Marks kept.
- Background freeze→active: 4 canvases still there.

`#2145` stays closed. `#2146` polygon touch-finish unchanged.

## Pass 4 (7 Dec 2026)

Phone 390×844 + tablet 820×1180. Evidence on Walkthru `qa-evidence` `1e6bfde3` `evidence/audit-mobile/pass4/`.

Filed here: [#2191](https://github.com/IsaiahCalvo/Survey/issues/2191) iPad `/mobile` is desktop; [#2192](https://github.com/IsaiahCalvo/Survey/issues/2192) PWA not linked. Comments on [#2170](https://github.com/IsaiahCalvo/Survey/issues/2170) (6× pinch 9.6 FPS) and [#2168](https://github.com/IsaiahCalvo/Survey/issues/2168) (19/29 viewer hits under 44).

`/mobile` at 820×1180: `phoneMedia: false`, sidebar true, no tabs. Spec still wants the phone product on that glass.

## Watch window 1 summary (11:05–14:01 UTC)

Canonical table lives on Walkthru `audit-notes/mobile.md`. New here: [#2225](https://github.com/IsaiahCalvo/Survey/issues/2225) Upload vs New, [#2224](https://github.com/IsaiahCalvo/Survey/issues/2224) Notes sheet, [#2232](https://github.com/IsaiahCalvo/Survey/issues/2232) zoom % stuck.

## Watch window 2 — W2 probe 1 DONE (~14:05 UTC)

Tap targets + screen-reader labels at 390×844. Catalog **8145 ms**. Evidence `qa-evidence` `99f9035e` `evidence/audit-mobile/w2/a11y/`.

Survey home: 3 icon-only, 0 unlabeled chrome, Select named Select but looks like List view → [#2245](https://github.com/IsaiahCalvo/Survey/issues/2245). Plan: 22 icon-only, 13 under 44. Measure tools have SR names (`Length`, `Perimeter`, `Area`) but stay visually unlabeled 28×28 (`#2134`). Globe/Spaces `#2203`. Sizes `#2168`.

### W2 probe 2 DONE (~14:27 UTC)

200% OS text + color-scheme. **25664 ms**. Evidence `qa-evidence` `369cc5ea`. Home/plan/Welcome back pixel-identical at 100% vs 200% and dark vs light (meanΔ 0). Forced `color-scheme: dark`. Cream `#2169` commented stale on these screens.

New: [#2251](https://github.com/IsaiahCalvo/Survey/issues/2251) ignores 200% system text. Walkthru [#870](https://github.com/IsaiahCalvo/Walkthu/issues/870).

### W2 probe 3 DONE (~14:50 UTC)

Keyboard + safe areas. **103838 ms**. Evidence `qa-evidence` `384a14e5` `evidence/audit-mobile/w2/keyboard/`. Walkthru `656891f3`.

Documents Search stayed above a 336px keyboard (`covered: false`). No walk-level notes sheet to test — still [#2224](https://github.com/IsaiahCalvo/Survey/issues/2224). Plan canvas wait 90s this tick. Chromium `env()` is 0; native shell pads the top — not filed as a notch bug.

Walkthru new: [#871](https://github.com/IsaiahCalvo/Walkthu/issues/871) Notes under the keyboard.

### W2 probe 4 DONE (~15:16 UTC)

Fast 3G + 400 ms RTT + photo pending. Cold **434760 ms**. Photo **26836 ms**. Evidence `qa-evidence` `ec7707ec` `evidence/audit-mobile/w2/slow/`. Walkthru `8b980448`.

| Load | `/mobile` |
| --- | --- |
| Fast 3G | blank **90 s**, never Welcome back / Documents |
| 400 ms RTT unauth | blank 2 s, Welcome back **51026 ms** over No documents yet |
| 400 ms RTT signed-in | Documents search **50591 ms** |

Camera on coarse pointer uses the native file picker; picture lands. Delayed writes showed **Live sync is offline**, not Saving….

New: [#2253](https://github.com/IsaiahCalvo/Survey/issues/2253) blank Fast 3G. Walkthru [#873](https://github.com/IsaiahCalvo/Walkthu/issues/873). Comments `#2139`.

### W2 probe 5 DONE (~15:42 UTC)

Camera / photo flow parity. **18277 ms**. Evidence Walkthru `qa-evidence` `524cee49` `evidence/audit-mobile/w2/camera/` (Survey copy on `qa-evidence` this tick). 12 MP 4032×3024 noise JPEG.

Insert → Camera (**2 taps**). Phone `prefersNativeCamera` opens the OS picker. Picture lands as a **page-center stamp**, not on a punch item. Walkthru attaches to `selectedNodeId`.

Phone deny / cancel is **silent** (no toast). Live dialog (forced coarse=false) already has **Survey is not allowed to use the camera. Allow it in the browser, or choose a file.** plus Choose file.

12 MP in-page cap: **1200×900** q0.72 **~483 KiB** **246 ms**. Walkthru analog 0.85 no max edge **7.82 MiB** (comment `#813`). Pending copy still `#873`.

New: [#2255](https://github.com/IsaiahCalvo/Survey/issues/2255) phone Camera deny silent. Walkthru [#877](https://github.com/IsaiahCalvo/Walkthu/issues/877) stamp vs Node.


### W2 probe 6 DONE (~16:07 UTC)

Voice / dictation. **51392 ms**. Talk skipped (bills OpenAI `#2122` `#2195`). Evidence Walkthru `qa-evidence` `13993a77` `evidence/audit-mobile/w2/voice/`.

Audio note Record works (bar **Recording 0:01**). Mic deny toasts **Microphone access is off. Allow it for Survey in Settings to record audio.** CDP freeze left the bar recording. Killing the mic tracks dropped a **0:02** clip in the dialog with no interrupted copy.

New: [#2259](https://github.com/IsaiahCalvo/Survey/issues/2259) Audio note has no stop-and-keep.

### W2 probe 7 DONE (~16:32 UTC)

Android back / iOS swipe-back. **57083 ms**. Evidence `qa-evidence` `a0faa0ca` / `79a3078b` `evidence/audit-mobile/w2/back/`. Walkthru `fb8ff482`.

Nightly `back-button=1`: zoom closes **8 ms** (plan stays), History **4 ms** (plan stays), next Back → Documents **5 ms**. Shipping (flag off): zoom open → **about:blank**. Avatar account menu with the flag on still leaves Survey (`HubShell.jsx` has no `useBackLayer`). iOS swipe: Chromium drag from x=4 closed zoom as tap-outside, not a stack pop.

New: [#2261](https://github.com/IsaiahCalvo/Survey/issues/2261) flag off + account menu. Walkthru [#882](https://github.com/IsaiahCalvo/Walkthu/issues/882). Not `#2236`.

### W2 probe 8 DONE (~16:56 UTC)

Deep links. **50510 ms**. Evidence `qa-evidence` `1272eb3c` / `b60284fb` `evidence/audit-mobile/w2/deeplinks/`. Walkthru `d6d7ce6e`.

`/invite/` signed out: **Sign in to accept this invite** **1243 ms**. `/mobile?guest=` : join card **1565 ms**, Upload PDF through it (`#2163`). `/mobile?project=&doc=` signed out: Welcome back **1546 ms**. Signed in: viewer **Opening…**. Phone Share is Export PDF/XFDF/ZIP (`viewer-share` off). Native AASA/Android claim **`/invite/` only**.

New: [#2262](https://github.com/IsaiahCalvo/Survey/issues/2262) guest/project stay in the browser; Share exports. Walkthru [#883](https://github.com/IsaiahCalvo/Walkthu/issues/883). Comments `#2163` `#2202`.

W2 probes 1–8 **DONE**. **W3 started** (~16:59 UTC).

### W3 probe 1 DONE (~17:00 UTC)

Offline / flaky network. **57525 ms**. Evidence `qa-evidence` `060f845e` `evidence/audit-mobile/w3/offline/`. Walkthru `7ab46cde`. No password typed: **Continue without an account** + sample drawing.

Airplane mid-stroke: zigzags kept (online +2, mid +2, extra +2, flaky +2; reconnect **0** lost). **No** “Keep working” / “syncing” banner — only “These files are only on this device.” Walkthru plan still silent (`#863`); strokes kept. No Keep yours / Keep theirs on either phone.

New: [#2264](https://github.com/IsaiahCalvo/Survey/issues/2264) no keep-working banner without an account. Walkthru [#885](https://github.com/IsaiahCalvo/Walkthu/issues/885). `#611` not reproduced.

### W3 probe 2 DONE (~17:20 UTC)

Rotation and tablet. **21056 ms**. Evidence Walkthru `qa-evidence` `8dd3f830` `evidence/audit-mobile/w3/rotate/`. No password: Continue without an account + sample.

| Viewport | Survey | Walkthru | Time |
| --- | --- | --- | --- |
| 360×640 portrait | phone chrome, 0 clipped, Draw on, stroke +2 | phone + Worn tracker; node **oby door** under rail | S 6125 / W 3759 ms |
| mid-edit → 640×360 | ink kept 71; **6 tools below viewport** (Pen/Highlighter/Eraser) | ink kept 23; tools reflow ⋯; Worn tracker stamp | |
| back to 360 | 71 kept | 23 kept | |
| iPad 820×1180 | **desktop** sidebar, zoom 56% | **stretched phone** + Worn tracker | S 6357 / W 3764 ms |
| mid-edit → 1180×820 | still desktop, 85%, ink kept | still phone, ink +1 | |

State kept (strokes + Draw) on both. Survey landscape clip remains `#2131`. iPad `/mobile` still desktop `#2191`.

New: Walkthru [#888](https://github.com/IsaiahCalvo/Walkthu/issues/888) 360 node clip. Comments `#2131` `#2191`. Walkthru `#842` `#860`.

### W3 probe 3 DONE (~17:45 UTC)

Accessibility. **10522 ms**. Evidence Walkthru `qa-evidence` `864be495` `evidence/audit-mobile/w3/a11y/`. Guest path, no password.

| Check | Survey | Walkthru |
| --- | --- | --- |
| OS 200% | ignored, html 16px (`#2251`) | ignored (`#870`) |
| Visible toolbar SR names | **0 unnamed** | **0 unnamed** |
| Hits <44 | plan 26, rail 28×28 (`#2168`) | Account/New 28, Record 82×30 (`#823`) |
| Contrast | computed pass | painted white-on-dark |

Icons with no accessible name (visible chrome): **none**. Select still looks like List (`#2245`).

Comments `#2251` `#2168` `#2245`. No new issue.

### W3 probe 4 DONE (~18:10 UTC)

Stylus / pen parity. **268681 ms**. Evidence Walkthru `qa-evidence` `1fe4c221` `evidence/audit-mobile/w3/pen/`. Guest path, no password.

| | `/mobile` 390 | desk 1440 | Walkthru Expo 390 |
| --- | --- | --- | --- |
| Tools | Pen, Highlighter 20 pt, Eraser | same | Pen/Line/Arrow/Callout/Eraser; **no Highlighter** ([Walkthru #786](https://github.com/IsaiahCalvo/Walkthu/issues/786)) |
| Pen `pointerType:pen` | longPaths 69→70; **Touch drawing: Pencil only** | visible red 3 pt zigzag | longPaths stayed 22 |
| Highlighter | 20 pt settings | visible yellow 20 pt | missing |
| Eraser | 70→69 | 89→88 | no ink |
| Handles | no new rect (margin) | sample ~10.5–12 px (`HANDLE_RADIUS` 5.5) | none |
| Hit pad | touch 44 / pen 32 / mouse 20 | same | n/a |
| Zoom | zoomText null (menu closed) | 96% → 545% → 51% → 263% | no %; clamp 1–5 vs desk 14 vs **4000%** (`#2110`) |
| Time | 250350 ms | 12743 ms | 4910 ms |

Comments `#2110`. Walkthru `#786` `#841` `#802`. No new issue. `#2232` stays closed.

### W3 probe 4 recheck (2026-12-10)

Walkthu `master` `29e3048e` (PR #884) + Survey `main` `c27c2d7` (#2265 ancestor). **#786 still reproduces** (no highlighter/handles). **#841 palm ignore is fixed in source**; finger 10×10 still inks. Comments on those Walkthru issues.

### W3 probe 5 DONE (~02:35 UTC)

Big 50+ page / 100 MB-class PDF. **9047 ms** open + ~9 s jump. Evidence Walkthru `qa-evidence` `2ce9a0b9` `evidence/audit-mobile/w3/bigpdf/`. Guest: Continue without an account + New / Import, no password. File **109,223,025 bytes · 52 pages**.

| | `/mobile` 390 |
| --- | --- |
| First page | canvas **3188 ms**, pill **1 / 52**, **On this device · 109.22 MB** |
| Last page | jump **52 / 52** in **993 ms**; canvases 49–52 |
| Memory | JS heap 68 → 268 → **489 MB**; **no warning** |
| Crash | **none** |
| Scroll | viewer **59.5 FPS**, p95 16.8 ms, max 33.4 ms; **8** lazy canvases / 52 page boxes |

Walkthru Expo not running this VM. Phone preview still injects the whole file as JSON into a WebView (page 1 only). New Walkthru [#1006](https://github.com/IsaiahCalvo/Walkthu/issues/1006). Linear [KAL-890](https://linear.app/kal-voe/issue/KAL-890/open-every-page-of-a-pdf-uploaded-in-walkthru-mobile) commented. **No new Survey issue** — this file opens.

Next: **W3 probe 6** Walkthru vs Survey parity matrix. Do not invent more probes after 6.

### W3 probe 6 DONE (~02:39 UTC)

Parity matrix + closed recheck. **13743 ms**. Evidence Walkthru `qa-evidence` `3f05299b` `evidence/audit-mobile/w3/parity/`. Guest, no password. Walkthru Expo down; Walkthru cells from `master` `29e3048e`.

**Timings:** welcome 1389 ms; Continue without an account 20 ms; sample **949 ms**; zoom menu 351 ms; landscape sample 1896 ms; tablet home 1431 ms.

Live 390: Documents / Projects / Templates; New / Import **113×28**; Draw shows Pen / Highlighter / Eraser; zoom readout **stuck at 27%** after plus/minus (page does zoom). Tablet 820 is **desktop sidebar**. PWA: no manifest, `/sw.js` is HTML. Landscape clips draw tools (`#2131`).

Closed: **[#2232](https://github.com/IsaiahCalvo/Survey/issues/2232) still broken** ([comment](https://github.com/IsaiahCalvo/Survey/issues/2232#issuecomment-7573047022)). `#2145` stays closed. Comments `#2191` `#2192`. Walkthru `#823` paint still 28 (not reopened). No new Survey issue.

W3 probes 1–6 **DONE**. Do not invent more probes.

### W3 02:50 UTC tick — idle

Probes 1–6 already filed. **No new probe.** Survey Vite `:5199` 200. Waiting on the 3h window-end timer.
