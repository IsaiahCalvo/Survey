# Pass 114 — long sessions with lots open

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600` (grant `expires_in` 3600 before and after). Mailpit `:18025` 200. Did not use the production ref. Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 name empty. Throwaway `P114ZIG307e` wiped (0 leftover users/projects; Plot-jobs only `P12Pass12Job`). No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting.

32 open/close cycles each, then a **20 min** soak with one item left open. Chrome CDP: `Performance.getMetrics`, `Runtime.getHeapUsage`, `HeapProfiler.collectGarbage`. Page: `performance.memory`, hooked `createObjectURL` / `WebSocket` / `setInterval`. Wall `parallel-cycles-soak=1 308 421 ms` (~21.8 min).

## Heap after GC (same UI state)

| App | State | used MB | CDP used MB | nodes | listeners | Documents | Frames | canvases | wsLive | objLive |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Survey | home start | 114.14 | 57.35 | 685 | 812 | 1 | 1 | 0 | 1 | 1 |
| Survey | home after 32 close | **154.46** | 85.35 | 865 | 2227 | **5** | **5** | 0 | 1 | 1 |
| Survey | file open, soak start | 157.32 | 88.15 | 1222 | 1833 | 5 | 5 | 5 | 1 | 1 |
| Survey | file open, 20 min | 156.67 | 87.52 | 1221 | 1621 | 5 | 5 | 4 | 1 | 1 |
| Walk | home start | 30.33 | 16.84 | 232 | 299 | 1 | 1 | 0 | 1 | 0 |
| Walk | home after 32 close | **57.94** | 33.93 | 244 | 306 | 1 | 1 | 0 | 1 | 0 |
| Walk | walk open, soak start | 60.12 | 36.11 | 483 | 800 | 12 | 12 | 0 | 1 | 0 |
| Walk | walk open, 20 min | 59.03 | 35.02 | 483 | 749 | 12 | 12 | 0 | 1 | 0 |
| Plot | empty desk start | 12.70 | 7.16 | 26 | 52 | 1 | 1 | 0 | 1 | 0 |
| Plot | empty desk after 32 close | 12.13 | 6.59 | 1104 | 183 | 2 | 2 | 0 | 1 | 0 |
| Plot | job open, soak start | 12.79 | 7.25 | 1104 | 196 | 2 | 2 | 0 | 1 | 0 |
| Plot | job open, 20 min | 13.27 | 7.74 | 1104 | 209 | 2 | 2 | 0 | 1 | 0 |

## Open speed (first 5 vs last 5 successful opens)

| App | n | first avg ms | last avg ms |
| --- | ---: | ---: | ---: |
| Survey | 48 | 1 529 | **943** (faster) |
| Walk | 48 | 825 | 767 |
| Plot | 32 | 871 | 847 |

## What was fine

- 32/32 Survey document cycles, 32/32 Walk walk cycles, 32/32 Plot job cycles. No failed actions.
- 20 min soak with a file / walk / Plot sheet open: heap did **not** climb after GC (Survey −0.65 MB, Walk −1.09 MB, Plot +0.48 MB).
- Live websocket count stayed **1**. Object-URL live count did not grow. Interval live count stable.
- Open got faster or stayed the same, not slower.
- Plot JS heap returned to ~12 MB after each close (cycle 31 live 27 MB, post-GC 12 MB).
- P12Pass12Job listed on Plot home and never opened.

## What went wrong (this pass)

- **Survey:** after 32 open/close, Home still holds **+40 MB** JS heap after GC, **Documents 1→5**, **Frames 1→5**, listeners 812→2227. Tabs are closed. This is leftover browsing contexts, not idle soak.
- **Walkthru:** after 32 open/close, Home holds **+28 MB** JS heap after GC. Frames/Documents return to 1. DOM nodes barely move (+12). Retained JS, not leftover tabs.

## New vs already filed

Phone drawing heap (#2453) and Plot phone idle (#899) are different: this pass’s 20 min **open soak did not grow**. The new retain is **after closing** many documents/walks. See GitHub.
