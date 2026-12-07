# Pass 4b probe 25 — rename a Survey file, watch Plot and Walkthru

2026-12-07 ~09:22 UTC. Olive Owner. Official local e2e. HEADs Survey `ae1e379ef` / Plot `85c5d4a` (running; origin is 1 layout commit ahead, not pulled) / Walkthu `ea1562f`.

Throwaway **P12 Survey 292665**. File `P15-once-292665.pdf` → `P25-renamed-292665.pdf`, then restored.

## Result

- Survey rename **4089 ms**. New name on the Files list at once. Restored **2054 ms**.
- Walkthru tab already on P12: still `P15-once-292665.pdf` after the rename. Reload **3330 ms** then shows `P25-renamed-292665.pdf`.
- Plot: no Plot documents. **Survey documents** list is empty for ~8–14 s, then shows the Survey PDF. Live tab during rename kept the old name. Reload at 4647 ms was still empty; wait **13940 ms** then `P15-once-292665.pdf` (restored).

## Issue

Walkthru live-tab stale filename. Plot Survey-documents delay noted on #2174.
