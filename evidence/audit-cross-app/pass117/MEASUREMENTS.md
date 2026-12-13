# Pass 117 — do the apps agree about the same data?

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943d0` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Mailpit `:18025` 200. Did not use the production ref. Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin is not in this local DB (0 rows). Throwaway `P117ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting.

One throwaway hub (`P117ZIG307e job` → renamed `P117ZIG307e renamed`): owner + editor + viewer, two Survey sheets (1 and 2 pages), one Walkthru walk, two issues + one task, one project photo row, `plot.jobs` catalog (1 sheet / 0 devices) plus a local `.plt` with B1/B2 and camera `C-1-01`. Compared Survey Projects, Walkthru Projects, Plot, and SQL. Mutated in one app, then refreshed the others. Pass 112 (moving) and Pass 101 (live sync) not re-run; live names stayed stale until reload, same as #2494.

## Baseline vs SQL

| Field | SQL | Survey | Walkthru | Plot |
| --- | --- | --- | --- | --- |
| Project name | `P117ZIG307e job` | `P117ZIG307e job` | `P117ZIG307e job` | Local job `P117ZIG307e` (`.plt`, not `projects.name`) |
| Members | owner row + editor + viewer (3 people) | P117 Owner / Editor / Viewer | Share / Members: editor email, viewer email, owner as “Project member” (email empty on the owner collab row) | n/a |
| Sheets / files | 2 documents (`P117 Sheet A` p1, `P117 Sheet B` p2) | Files 2, both names | Survey documents 2, both names | Local B1, B2 (Sheet 1 of 2). Catalog `plot.jobs.sheets=1` |
| Walks | 1, `P117ZIG307e walk` draft | From your Kal Voe account: that name | Documents 1: that name | n/a |
| Issues | 2 (`ISS-3` open/editor, `ISS-4` closed) | Issues tab matches status + assignee | none (Walk has no issue list; #2239 / #2490) | n/a |
| Photos | 1 `project_photos` row | Photos 1 of 1 | Walkthru card Site photos 0 (walk media, not project photos) | n/a |
| Devices | `plot.jobs.devices=0` | Plot row is the job name only (#2585) | Plot drawings 1, name only (#1073), “Saved locally in Plot — open in Plot to sync” | 1 device `C-1-01` on B1 |
| Last updated | project `2026-12-13 21:10` UTC | Files **Today**; walk **Just now** | Walk **9:10 PM Dec 13, 2026** | **Saved** |
| Units | n/a | none | none | **Arch D** |

## Mutations

| Change | Where | SQL after | Other apps after refresh | Live without reload |
| --- | --- | --- | --- | --- |
| Project name → `P117ZIG307e renamed` | Survey Save | yes | Walk h2 matches after reload | Walk kept `P117ZIG307e job` |
| ISS-3 status Closed, assignee Unassigned | Survey Issues | `3:closed:none` | Walk/Plot have no issue list | n/a |
| Walk name → `P117ZIG307e walk renamed` | Walkthru | yes | Survey Files still old until reload; reload then matches | Survey kept `P117ZIG307e walk` |
| Add Sheet in Plot | Plot UI | `plot.jobs` still sheets=1 devices=0 | Walk Plot drawings still 1 catalog name | Local tabs stayed B1/B2 (add did not create B3) |

## Caption checks

- `survey-project.png` matches P117ZIG307e job, Files 2, team of three, walk + Plot drawing.
- `walk-project.png` matches Share / Members **open** (emails masked magenta), Documents 1 walk, Survey documents 2, Plot drawings 1.
- `plot-sheets.png` matches B1/B2, C-1-01, Arch D, Sheet 1 of 2. Not production ref. Not P12.
- `survey-end.png` still shows `P117ZIG307e walk` (no Survey reload yet).
- `survey-after-reload.png` matches `P117ZIG307e walk renamed`.
- `survey-issues-tab.png` matches ISS-3 / ISS-4 Closed Unassigned.
- Recaptioned `survey-issue` (Files tab, not Issues) and Walk Share shots so captions match the frames.

## What was fine

- Project name, file names, file count, walk count, issue status/assignee, and photo **count** agree between Survey and SQL.
- Walk Survey documents 2 matches SQL. Walk project name matches after refresh.
- JWT 3600. Protected rows untouched. Plot-jobs left as `P12Pass12Job` only.
- Plot’s local name/sheets/devices are the `.plt`, and Walk already says that drawing is saved locally.

## What went wrong (this pass)

- Survey Files / Walk project head keep the **old name** until a full reload after the other app saves. Same as #2494. Confirmed on project rename (Walk) and walk rename (Survey).
- Walk Share / Members lists collaborator **emails** (and “Project member” when email is empty) while Survey Team lists **display names**. Roles match. Not re-filed (#2197 / #2575 family).
- Walk and Plot do not show Survey issues or project photos (#2239). Walkthru **Site photos 0** is walk media, not `project_photos`.
- `plot.jobs.sheets/devices` stay at 1/0 while the local `.plt` is 2 sheets and 1 device. Walk/Survey only show the catalog job name (#1073 / #2585).
