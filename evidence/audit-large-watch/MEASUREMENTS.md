# Large documents — 2026-12-07 12:35 UTC

Local Nightly Vite. Fixtures generated in `/tmp` for this run (`_audit-120.pdf` 120 pages, `_audit-50mb.pdf` 50 MB). Not committed.

## 120 pages

| Step | ms |
| --- | ---: |
| DOM | 164 |
| First canvas | 3757 |
| Draw ready | **3938** |
| Jump to ~60 (wrong control — zoom spinner; probe error) | 60021 timeout |
| End / last | 135 |

DOM had 120 page divs. Heap 150 MB → 145 MB. Open time matches the 23 KB sheet (#2230). No new ticket.

## 50 MB PDF (localhost)

| Step | ms |
| --- | ---: |
| DOM | 85 |
| First canvas | 3206 |
| Draw ready | **3260** |

Heap **295 MB**. Renders “Fifty megabyte sheet”. Local bytes, so this is not a WAN 50 MB download. No slowness ticket.

## 1,000 rectangles

1,000 rectangle gestures on `clickable-link-test.pdf`. Tab stayed open.

| After | SVG nodes | Heap used |
| ---: | ---: | ---: |
| 1 | 43 (includes fixture ink) | — |
| 100 | 340 | — |
| 500 | 1540 | — |
| 1000 | **3040** | **3889 MB** / 4192 limit |

Gestures took 358 s (CDP mouse). Same heap class as #2176 (pen crashes at ~624 / ~3.9 GB). Rectangles survived at 1,000 with the heap against the ceiling. Comment on #2176; no second ticket.
