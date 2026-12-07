# Pass 7 — collaboration probes (2026-12-07)

Local stack only. Vault testers Olive Owner / Vera Viewer. Throwaway **P12 Survey 292665**. Seed not edited. Running HEADs: Survey `ae1e379ef`, Plot `85c5d4a`, Walkthu `ea1562f` (unchanged from Pass 6).

Olive sign-in 3772–3798 ms. Vera sign-in 4246–4272 ms.

## Probe 1 — invite / roles / revoke

| Step | ms | Result |
| --- | --- | --- |
| Olive Manage team open | 1610 | Owner only on P12. Pending rows loaded late (screenshot then showed Vera Viewer + Eddie Editor pending). |
| Copy Viewer link | 639 | `https://survey.kalvoe.com/invite/<token>` copied. Default link role Viewer. |
| Send Editor email | 2854 | Button stuck on **Sending invite…**. No success line. |
| Vera open invite (already signed in) | 1254 | **Sign in to accept this invite** — session ignored. |
| Vera Sign in to continue | 8623 | Still the same card. Home then Welcome back. P12 never appeared for Vera. |
| Plot home Share | — | No Invite on Projects home. P12 shows 1 document. New Document has **Share in** a Survey project, not email invite. Online file store 503. |
| Vera Plot | — | Signed out (`Plot Sign in`). Suite cookies dropped after invite landing. **New Project** still on. |
| Walkthru Olive | — | Only **E2E Sample Walk** (seed). No Share on the list. Did not open seed to invite. |
| Vera Walkthru | — | Marketing **Sign in** (session gone). Not the Nightly tester gate this time. |
| Revoke mid-session | — | Vera never joined P12, so there was no live tab to kick. |

New: desktop `/invite/` ignores a live session. Comment: #2111 (share does not cross apps).

## Probe 2 — co-edit

Vera never reached P12. Olive opened `P15-once-292665.pdf` in 2262 ms. Presence **OO** only. No **Live sync** chip. Draw stroke: Vera still on invite card, 0 SVG paths. Olive path count 181 (sheet vectors), no second cursor.

Prior live numbers on seed (Olive+Eddie) still stand in #2226 (16–342 ms answers, 29 ms stroke) — SHA unchanged, not re-run on seed.

Plot: no two-person live edit (#2111). Walkthru: 409 / PT409, not cursors (#2111).

## Probe 3 — comments / mentions / notifications

Survey PDF chrome: no Comment / mention / bell control. Clicking Issues on the drawing opened Draw color, not the project Issues list. Plot home: no comment/mention. Walkthru list: no comment/mention. Cross-app: #2199.

## Probe 4 — icon clarity

See `icons.json` and screenshots `p7p4-*.png`. Survey still unlabeled groups (#2166). Plot bottom dock and Walkthru top rail are the same pattern — one new issue each.

## Probe 5 — competitors (public docs)

See `competitor.md`.
