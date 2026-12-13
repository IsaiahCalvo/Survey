# Pass 45 — full permissions grid (UI + local REST)

Local e2e only. Olive Owner / Eddie Editor / Vera Viewer (Vault testers). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on :5174. Did not open live Plot Sign in or the production ref. Throwaway **P45ZIG307e**. Harness patches were not applied to product trees. Kong `:54421`. Each write was tried in the UI and with that person’s JWT (`Prefer: return=representation`). **200 []** means RLS matched zero rows (Survey #2492). **403** is an explicit refuse.

## Seed

Throwaway Survey project **P45ZIG307e proj** (Olive owner, Eddie editor, Vera viewer). PDF **P45ZIG307e sheet.pdf**. Issue **P45ZIG307e issue**. Photo caption **P45ZIG307e photo**. Walk **P45ZIG307e walk** with a claimed `walkthrough_shares` row for Eddie (editor, `accepted_at` set) and Vera (viewer). Protected projects were not touched.

## Legend

| Cell | Meaning |
| --- | --- |
| allow | UI control works, or REST 200/201 and SQL changed |
| hidden | UI control absent or `aria-disabled` |
| 403 | REST explicit refuse; SQL unchanged |
| 200[] | REST 200 with `[]`; SQL unchanged |
| n/a | Plot has no Survey roles on this SHA |

## Survey — UI vs REST

| Action | Olive UI | Olive REST | Eddie UI | Eddie REST | Vera UI | Vera REST |
| --- | --- | --- | --- | --- | --- | --- |
| GET project / photos | — | 200-row | — | 200-row | photo visible, no Add | 200-row |
| Edit issue title | allow (SQL) | 200-row | allow (SQL) | 200-row | title disabled | 200[] |
| Comment | allow (SQL) | 201 | allow (SQL) | 201 | no comment box | **403** |
| Export CSV | in Issues ⋯ | — | in Issues ⋯ | — | hidden | — |
| Archive issue | kebab **Archive** | 200-row | kebab Duplicate only | **403** | no kebab | 200[] |
| Delete *open* issue | hidden (Archive only) | 200[] | hidden | 200[] | hidden | 200[] |
| Delete *archived* issue | — | 200-row (gone) | — | — | — | — |
| Add photo | **+ Add photo** | 201 | **+ Add photo** | **201** (was 403 in Pass 30) | hidden; tile still shows | **403** |
| Rename project | Rename live | 200-row | Rename live | 200-row | Rename dimmed (`viewerBlocked`) | 200[] |
| Rename *document* (Olive-owned PDF) | — | 200-row | — | 200[] | — | 200[] |
| Share (⋯ **Share**) | live | change-role 200-row | **aria-disabled** | change-role 200[] | **aria-disabled** | 200[] |
| **Get link to project** | — | — | **not disabled** → Share dialog | — | **not disabled** → Share dialog | — |
| Manage team | **+ Invite** | — | **Only the owner can invite** | — | **Only the owner can invite** | — |
| Change role | Invite on owner row | PATCH Vera→editor 200-row | View activity / Copy email only | 200[] | same | 200[] |
| Self-promote to owner | n/a (already owner row) | n/a | — | 200[] (stays editor) | — | 200[] (stays viewer) |
| New / Import, New issue, Send to Plot | yes | — | yes | — | no | — |

Vera’s issue detail still looks live (Status / Assignee / Due dropdowns) with the title disabled and no comment box. Same as #2492.

**Get link to project** has no `ownerOnly` reason in `ProjectsFolderTree.jsx` (Share and Add member do). Clicking it as Eddie or Vera opens **Share project** with Copy link, Invite by email, and Send viewer invite. Share itself stays `aria-disabled`. Free-plan banner: *Free plan accounts cannot create invite links.* No invite URL was created. Throwaway removed.

## Walkthu — UI vs REST (`walkthru` profile)

| Action | Olive UI | Olive REST | Eddie UI | Eddie REST | Vera UI | Vera REST |
| --- | --- | --- | --- | --- | --- | --- |
| Open walk | Start | 200-row | **Start** (not View only) | GET ok | **View only. Ask the owner…** | GET ok |
| Edit / Start | Start | rename walk 200-row; node 200-row | Start | rename walk **200[]**; node **200[]** | hidden | 200[] |
| Share walkthrough | in share menu | change Eddie role 200-row | **hidden** (exports only) | change role 200[] | no share button | 200[] |
| Export PPTX / XLSX | in share menu | — | in share menu | — | no share button | — |
| Download PDF row | **absent** this pass | — | absent | — | absent | — |

Eddie was SQL-claimed (`invitee_user_id` + `accepted_at`). UI treats him as an editor (**Start**). Direct REST PATCH of `walkthroughs` / `nodes` still returns **200 []**. That is #2492 (silent filter) plus #1015 (the *invite* path still has to claim; this pass skipped the broken claim and still cannot write via REST).

## Plot (local :5174, no Sign in)

| Action | Result |
| --- | --- |
| Sign in button | **false** (did not open it; did not open the production ref) |
| New Project | **2** (landing + empty create). Same chrome as #2201 / #897. No Survey role. Jobs: **P12Pass12Job** only. |

## Protected / cleanup

Throwaway projects **0**, throwaway walks **0**. P13 Eddie still **editor**. E2E Sample Project intact. P19 pin **P19 Camera pin**. Plot jobs **P12Pass12Job**. Did not Sign in on live Plot.
