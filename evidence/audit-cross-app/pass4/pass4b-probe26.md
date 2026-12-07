# Pass 4b probe 26 — same `?project=&doc=` URL in each app

2026-12-07 ~09:41 UTC. Olive Owner. Official local e2e. HEADs Survey `ae1e379ef` / Plot `85c5d4a` / Walkthu `ea1562f`.

Throwaway P12 `e9a208d7-646b-4b24-b4e2-9152e096f871`, doc `19726118-dcb5-4e3e-b292-4c5596dcb156` (`P15-once-292665.pdf`). Query `?project=<id>&doc=<id>`.

## Result

- Survey: opens the PDF in **5107 ms**. Query stripped to `/` after load. File and project shown.
- Plot: keeps the query. Opens **P12** and lists the Survey PDF after **~16 s**. Does not open the drawing. `?doc=` unused.
- Walkthru: keeps the query in the address bar, stays on **Walkthroughs** (`E2E Sample Walk`). Does not open P12. **4488 ms**.
- Walkthru **Open in Survey** href is the Survey URL above. Following it opens the PDF.

## Issue

Walkthru inbound deep link ignores `?project=` / `?doc=`.
