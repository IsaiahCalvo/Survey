# Pass 93 — Counts, badges and totals integrity

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway owner plus two throwaway members, one hub of known size: 2 live PDFs + 1 user-archived PDF, 8 live issues + 1 archived, 2 tasks, 2 comments, 2 walks (3 live nodes / 1 deleted, 2 live photos / 1 deleted), Plot job **P93ZIG307eJob** with 2 sheets / 5 cameras / 1 door. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin (empty name), or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Harness was `/tmp/p93.mjs` (not product). Throwaways wiped. Leftover users/projects/walks/items/docs **0**. P12Pass12Job still the only Plot job folder. Pass 66 distances skipped. Pass 92 scale-only notes skipped.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md`, `MEASUREMENTS.md`, and `COMMENTS.md`.

## What held

- Survey Files **2**, Documents **2 files**, Archive **1 item**. Manage team **3 members**. Issues chips **Unstarted 2 / Started 4 / Done 2**. Assigned to me **4**, Created by me **7**, Overdue **1**, Due soon **1**. Archived list **1**. Discussion **2**, Linked documents **1**. Tasks **2**. Team avatars **3**.
- Survey Files walk cards (not a Walkthru tab): needle walk **2 drawings · 3 nodes**, Site photos **2**; spare walk **0 nodes**. Live DB: 2 floors, 3 nodes, 2 photos. Deleted node/photo excluded.
- Walkthru Documents **2 documents**; search needle **1 of 2 documents**. Projects **1 project**. Project Documents **2**, Plot drawings **1**. Share/Members **3**.
- Plot **Sheet 1 of 2**, tabs B1 B2, Camera Schedule **5 rows**, Door **1 row**. Duplicate Sheet → **Sheet 3 of 3** / Camera **10 rows**; Undo → **2** sheets. Ctrl+V added a camera. JWT **3600**. Eddie still **editor**. Sample still **E2E Sample Project**. P19 name still empty.

## What broke

- **Walkthru project “Survey documents” is 3, Survey Files is 2.** The extra row is the user-archived PDF. `suite_list_project_assets` filters `documents.archived` and not `user_archived_at`.
- **Documents preview says “6 pages” for a 2-page PDF** because it prints `documents.page_count`. The viewer chrome is **Sheet 1 / 2**.
- **Survey still has no Walkthru tab** when walks are linked; the cards sit under Files. Same `get_project_walkthrough` 400 class as #2475.
- Home walk cards still skip node/photo counts (the Files walk cards do show them). No unread/notification badge.

## Filed / comments

- Walkthu [#1071](https://github.com/IsaiahCalvo/Walkthu/issues/1071) — Survey documents count includes user-archived PDFs
- Survey [#2576](https://github.com/IsaiahCalvo/Survey/issues/2576) — Documents preview page count can disagree with the viewer
- Walkthu [#1070](https://github.com/IsaiahCalvo/Walkthu/issues/1070#issuecomment-7677398723), Survey [#2475](https://github.com/IsaiahCalvo/Survey/issues/2475#issuecomment-7677398762) — comments only
