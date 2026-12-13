# Pass 102 — empty, one-item, just-emptied

Local e2e only. Token `P102ZIG307e`. JWT 3600. Did not use the production ref. Skipped first-time onboarding (Passes 51/67). Vault testers untouched.

## Survey

| State | What showed | 0/1 copy |
| --- | --- | --- |
| Empty Files | Grey **No files in this project yet.** No EmptyState CTA on the list. Header **New / Import**. Walk **0 drawings · 0 nodes**. **Open walk**. **Files 0**. | 0 ok |
| Empty Issues | EmptyState **No issues yet** + **New issue** | ok |
| Empty Tasks | EmptyState **No tasks yet** + **New task** | ok |
| Empty Photos | EmptyState **No photos yet** + **Add photo** | ok |
| Empty Activity | **Someone created the project** (create event, not empty) | n/a |
| One Files | **Files 1**, sheet row, **1 drawing · 1 node · 1 Default node** | singular ok |
| One Issues | ISS-1, **Unstarted 0 Started 1 Done 0**. Detail **Linked documents 0 Photos (1) Discussion 0** | 0/1 ok, no NaN |
| One Photos | **1 of 1** | ok |
| Search none | **No documents match your search** + **Clear search**. Heading **0 files** | ok |
| Filter none | **No issues match these filters** + **Clear filters** | ok |
| Last issue archived | **No open issues**. **1 archived issue.** **New issue**. **Show archived (1)**. Undo. No stale row. | singular ok |
| Last sheet REST-deleted | Files still listed the sheet until reload (not a UI delete) | skip live-sync |

No `1 items`, NaN, or Infinity on these screens. Archive hub heading **0 items** uses items for every count (Documents uses **1 file**).

## Walkthu

| State | What showed |
| --- | --- |
| Empty walk | **This walkthrough is empty** + **Add plan** (signed-in owner) |
| One stop | Floor PDF paints. Seeded stop **P102 one stop** not drawn |
| Last stop deleted | Floor stays. Empty-walk card does not return (empty = no floor) |
| Search none | **No documents match.** **Show all documents**. **0 of 2 documents** |
| Linked empty Survey | **Survey documents 0** / **None linked yet.** **Plot drawings 0** / **None linked yet.** Walk counted as **Documents 1** |

## Plot (local desk, Sign in not clicked, P12 listed not opened)

| State | What showed |
| --- | --- |
| Empty job | **This Project has no Sheets yet** + **Add Sheet**. **UNPLACED (0)** |
| Empty Issue PDF | **This Project has no Sheets to Issue.** **Issue PDF** still enabled (`confirmDisabled: false`) |
| One sheet / one camera | **C-1-01**, **Sheet 1 of 1**, Camera Schedule **1 row**, Door **0 rows**, Patching **1 row**. Center **Place floor plan** card sits on the sheet over the camera |

## Console

Survey: GoTrue lock warning; leftover Realtime websocket handshake errors; `dev-auto-login` 400 invalid_credentials (env guest, not the throwaway). Walkthu: 404s on missing assets. No pageerror. No crash on empty screens.

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project named, P19 empty, Plot jobs `P12Pass12Job` only, JWT 3600.
