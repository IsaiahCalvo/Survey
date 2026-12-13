# Pass 70 GitHub return (copy bodies; do not post tokens)

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] On a 4×/6× CPU, Survey wheel zoom is 21/8 FPS with 554–1028 ms long tasks; Walkthru stays 53 FPS`

**Body:**

**Severity:** high

Pass 70, local e2e. Olive Owner. Throwaway **P70ZIG307e**. Survey `ea0896ff0`, Walkthu `e3d5943`. Same 6-page letter/A4/tabloid PDF. Chrome CDP CPU throttle. Did not use production.

**Steps**
1. Open the 6-page sheet in Survey. Throttle CPU **4×**. Wheel zoom ~1.8 s. Record rAF gaps and long tasks ≥200 ms.
2. Same sheet, CPU **6×**. Wheel again.
3. Open the same PDF as a Walkthru floor. CPU **4×**. Wheel the same way.

**What went wrong**

| App | CPU | FPS | frames | gaps >200 ms | long tasks | long max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Survey | 4× | **21** | 37 | 2 | 11 | **554 ms** |
| Survey | 6× | **8** | 14 | 4 | 24 | **1028 ms** |
| Walkthru | 4× | **53** | 96 | **0** | 2 | 296 ms |

Survey still draws the sheet (open **5 927 ms**, rectangle markup **2 782 ms**). Zoom/pan on a slow computer hitch. Walkthru on the same VM and PDF stays near 60 FPS.

Not #2170 (`/mobile` pinch 22–33 FPS). This is desktop wheel under CPU throttle, with Walkthru as the control. Sister of #2230 (3.7 s open unthrottled; here 5.9 s at 4×).

**Expected**
Wheel zoom on a 4× CPU stays near Walkthru’s **50+ FPS**, with no 500+ ms long tasks.

**Recommended fix**
Same as #2170: live zoom as a CSS transform / ref, not a React commit every rAF. Do not `flushSync` on wheel frames.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass70

![CPU 4× sheet open](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass70/shots/21-drawing-cpu4.png?raw=true)

![CPU 4× rectangle markup](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass70/shots/23-markup-cpu4.png?raw=true)

![CPU 6× wheel, pages 4–5](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass70/shots/24-zoom-cpu6.png?raw=true)

![Walkthru CPU 4× same PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass70/shots/30-walk-open.png?raw=true)

Playwright trace: `files/survey-cpu4-zoom.zip`. Recording: `files/survey-cpu4.webm`.

## Comment — Survey #2389

Pass 70, local e2e. Survey `ea0896ff0`. Same Chrome Fast 3G / Slow 3G / 800 ms RTT. 1440×900. Did not use production. Local Vite (uncompressed JS).

| Profile | Survey usable | Walkthu usable | Plot |
| --- | --- | --- | --- |
| clear | **410 ms** Sign in | **19 ms** Welcome back | landing card (goto **19.6 s**, pdfjs-dist 2.4 MB) |
| Fast 3G | **never** in 48 s, blank dark, spinner 0 | **12 542 ms** Sign in | landing card at 80 s |
| Slow 3G | **never** in 68 s, blank dark | **never** in 109 s, blank white | **never** in 110 s, blank white |
| 800 ms RTT | **never** in 44 s, blank dark | — | — |
| CPU 4× (net clear) | **1 313 ms**, “Loading documents…” (13 spinners) | **50 ms** | landing, goto 24.9 s |

Pass 41 only measured Slow 3G Survey at 21 s blank. New here: **Fast 3G and 800 ms RTT also stay blank**, and Walkthu Fast 3G **does** show Sign in. CPU-only slow shows a loading line; 3G shows nothing because JS has not arrived.

Shots `survey-fast3g-usable.png`, `walk-fast3g-usable.png`, `survey-cpu4-usable.png`. Evidence pass70.

## Comment — Survey #2230

Pass 70. 6-page known PDF, CPU **4×**, signed-in Olive. Open from Files to first canvas **5 927 ms** (unthrottled ticket is 3.7 s). Spinner 0. Markup then 2 782 ms. Same local Vite 247 modules / **14.25 MB** transfer. Walkthu open of the same PDF at 4× is **2 444 ms**.

Shot `21-drawing-cpu4.png`. Evidence pass70.

## Comment — Walkthu #761

Pass 70. Walkthu `e3d5943`. Local Vite `/auth` signed-out cold: **249** scripts, **10.12 MB** transfer. Biggest after react-dom is `dist-DtmjAeDO.js` **2.24 MB** — the PDF engine still downloads on the sign-in screen. Fast 3G still reaches Welcome back in **12.5 s**. Slow 3G stays blank white through **109 s** (goto timeout). Survey on the same Fast 3G never paints.

Shot `walk-fast3g-usable.png`. Evidence pass70.

## Comment — Plot #797

Pass 70. Plot `2671aee1f` local Vite (not Nightly, not the production ref). Did not click Sign in. Did not open P12Pass12Job.

Landing still pulls **pdfjs-dist 2.42 MB**. Unthrottled `domcontentloaded` **19 574 ms**. CPU 4× **24 866 ms**. Fast 3G **80 s** then the New Project card. Slow 3G blank white through **110 s**. Local JS graph **5.65 MB** / 84 files — smaller than Survey’s 14.3 MB, but pdfjs on the first visit is why Plot’s TTFU is the slowest of the three when the CPU or the pipe is fine.

Shot `plot-fast3g-usable.png`, `plot-slow3g-t1s.png`. Evidence pass70.

## Skipped

- #2120 production gzip 2.8 MB viewer: local Vite 14.3 MB is the unminified graph already in #2230. No new production bytes.
- #2170 `/mobile` pinch: not re-run. Desktop wheel is the new Survey issue.
- #2253 `/mobile` Fast 3G: desktop `/` is #2389. Phone route not opened.
- #765 Issue PDF 2.6 MB: not re-measured on Nightly.
- Double-click duplicates: + New issue and Send to Walkthru under Slow 3G + 4× did **not** create a second row. Plot Add Sheet made B1 once. Nothing new to file.
- Repeat-only Slow 3G Survey blank: commented on #2389 with Fast 3G / Walkthu numbers instead of a new ticket.
