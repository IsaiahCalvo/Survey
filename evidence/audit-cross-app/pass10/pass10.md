# Pass 10 — share copy, Walkthru round-trip, icons, SHA

Local e2e. Olive Owner. Throwaway P12. Protected seed opened **read-only** for Walkthru chrome only. No accounts created. No second vault session. Running SHAs unchanged: Survey `ae1e379ef` Plot `85c5d4a` Walkthu `ea1562f`. Origin is ahead (M365 / audit-fix commits) but Nightly was not restarted. 17:46–17:48 UTC.

JSON: `pass10.json` `pass10-fill.json`.

## Probe 1 — multi-user / sharing UI

Fresh context is Welcome back (1350 ms). No Vera/Eddie session.

P12 Manage team (1070 ms): Olive Owner is the only member. Four **Pending** rows (Vera Editor, Vera Viewer, Eddie Editor, plus a Viewer link from Copy). Nobody accepted.

Invite copy (732 ms): default **Viewer** link, email default **Editor**. Copied `https://survey.kalvoe.com/invite/<redacted>`. Did not send mail. Did not open `/invite/`.

Plot P12: no Invite, Share, Viewer, or Editor. New Document for Olive. One job `P14LiveWrite`.

Walkthru P12: no share. Seed walk Share or export (649 ms) is Share walkthrough / node list / Send to Plot / Send to Survey / `.kvjob` — a **walk** grant, not the Survey project role.

## Probe 2 — Walkthru → Survey / Plot

New Walkthrough in Project on P12: **4027 ms**, **Could not save to the project. Try again.** No walk, so no note or photo was written. Marker `P10-rt-292665` never appears.

Survey Issues (945 ms): leftover **ISS-1** `P8 tags notes photo`. Photos (942 ms): **1 of 1** red PNG. Neither is in Plot (P14LiveWrite only, 4063 ms) or Walkthru (None linked yet).

## Probe 3 — icons

| Surface | Buttons | Unlabeled | Typical hit | Typical SVG |
| --- | --- | --- | --- | --- |
| Survey top | 19 | 14 | 28×28 | 16×16 |
| Survey left rail | 18 | 7 | 31×40 | 18×18 |
| Plot left rail | 11 | 11 | 43×34 | 18×18 |
| Plot bottom dock | 23 | 22 | 28×28 | 16×16 |
| Walkthru top | 26 | 18 | 28×28 | 16×16 |
| Walkthru left | 11 | 7 | 31×40 | **20×20** |

Same Draw/Shapes/Text/Measure/Insert family in Survey and Walkthru; Walkthru adds Node and a 20 px rail vs Survey 18. Plot dock is CAD (Wall/Trim/Place), unlabeled.

## Probe 4 — SHA

Running Nightly still `ae1e379ef` / `85c5d4a` / `ea1562f`. Origin `main` / Plot live branch / Walk `master` have later M365 and “fix Grok audit” commits. No close: the process serving the apps did not move.
