# Comments that could not be posted (GitHub write blocked)

Post these as-is. One issue per finding. No passwords. Evidence: `qa-evidence` `evidence/audit-cross-app/pass12/`.

## Walkthu #890

Cross-app auditor, Pass 12: **could not retest.** Local e2e stack never came up (`LegacyStartDbSetupError`), so vault testers were not signed in. Last live fail is still 2026-12-07 on `51516af`: New Walkthrough in Project **5550 ms**, “Could not save to the project. Try again.” This issue was closed Done the same day with no passing live retest. HEAD is now `29e3048`. Please reopen until a live P12 create succeeds. Round-trip note+photo was not run.

## Survey #2239

Pass 12: still blocked. No Olive session (local stack down). P12 note/photo round-trip was not written. Last live: Survey Issues still ISS-1, Photos the old red PNG; Plot/Walkthru still names only.

## Survey #2199

Pass 12: still blocked by Walkthu #890 (and no local Olive this pass). A Walkthru comment was not posted on P12.

## Plot #796

Pass 12 on Plot `2671aee1f` / Walkthu `29e3048`. Walkthru `/try` opens the 220-page fixture as **1 / 220** in **4347 ms** (113 MB). Plot Place floor plan after Add Sheet takes **15349 ms** and still shows **page 1 of 220** in the Viewport; the rail names `P12-220-pages.pdf · page 1 of 220`. Same one-page Place as the 52-page case. Evidence: `p12-walk-220-open.png` `p12-plot-220-placed.png`.

## Survey #2208

Pass 12 offline (no rename, `?testPdf=`): after load, Slow 3G Home click **2871 ms** (hub stays). Offline **32309 ms**, footer **Offline · Developer**. Recover **1671 ms**, **Synced · Developer**. Copy did not keep clipboard text. Full reload under Slow 3G (400 kbit, 2000 ms RTT) does not finish the local Vite SPA in 90 s — empty body; that is the dev graph, not Nightly. Did not retest the rename TypeError (no Olive). Evidence: `p12-offline-survey-afterload.png` if present; `pass12.json`.

## New issue to file — Walkthu (only if you want a ticket)

Title: `[Audit-CrossApp] /try Share has Download PDF and Print only — no PowerPoint or Excel`

Body: Pass 12. Walkthu `29e3048`. Guest `/try` on a 220-page PDF. Share menu: Download PDF, Print. No Download PowerPoint (.pptx) or Download Excel (.xlsx). `viewer-share-menu.tsx` hides those rows when `deviceFile` is true. Signed-in Share still lists both (Pass 12 first run on the seed walk); that PPTX build timed out at 90 s. Did not Connect Microsoft. Evidence: `p12-walk-share.png`.
