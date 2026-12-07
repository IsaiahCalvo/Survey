# Pass 4b probe 18 — Owner edits in Survey, Member has the project open

Local e2e, 2026-12-07 09:11 UTC. Olive Owner vs Eddie Editor. Seed **E2E Sample Project**. Throwaway **P18-live-1796634624232.pdf** uploaded then archived. **E2E Survey Agent Drawing.pdf** restored after a cleanup miss. Seed back to **Files 14**, no P18. Protected walk untouched.

HEADs unchanged: Survey `ae1e379ef`, Plot `85c5d4a`, Walkthu `ea1562f`.

## Setup

- Olive Survey: E2E Sample Project open.
- Eddie Survey: same project open (Editor). Does not see throwaway **P12 Survey 292665** (invite still pending).
- Eddie Plot: E2E Sample Project open — **No Plot documents in this project yet.**
- Eddie Walkthru: **Walkthru Nightly is for testers** (local `WALKTHROUGH_NIGHTLY_TESTER_EMAILS` is Olive-only). Not filed.
- Olive Walkthru: same project open (Owner), used only because Eddie cannot enter Walkthru on this stack.

## Edit

Olive Add files → wait for title-block read **901 ms** → Upload **1591 ms**. Olive list goes **Files 14 → 15** with `P18-live-1796634624232.pdf` at the top.

## What each already-open surface saw

| Surface | Live (no reload) | After reload |
| --- | --- | --- |
| Eddie Survey (Member) | **15.1 s**, still **Files 14**, no P18 | **seen** immediately, **Files 15** |
| Olive Walkthru (Owner, same project) | **6.1 s**, P18 absent from Survey documents | **seen** immediately |
| Eddie Plot (Member) | no P18; still **No Plot documents** | no P18 |

Reload is what shows the file in Survey and Walkthru. Plot never lists a Survey PDF (same as [#2174](https://github.com/IsaiahCalvo/Survey/issues/2174)).

Did not reopen [#2167](https://github.com/IsaiahCalvo/Survey/issues/2167) (closed, drawing strokes / Live sync). This is the Projects file list, snapshot until reload.

JSON: `pass4b-probe18-multi.json`. Screenshots: `p18c-*.png`, Eddie Walkthru gate `p18b-eddie-walk-before.png`.
