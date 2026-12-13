# Pass 45 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P45ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 44.

---

## New issue — Survey

**Title:** [Audit-CrossApp] Get link to project opens Share for a viewer; the Share row itself is disabled

**Labels:** audit

**Body:**

**Severity:** medium

Pass 45, local e2e. Olive Owner / Eddie Editor / Vera Viewer on throwaway **P45ZIG307e proj**. Survey `ea0896ff0`. Did not use production. Vault testers only. No invite URL was created.

**Steps**
1. Share a project: Olive owner, Eddie editor, Vera viewer.
2. As Eddie, open the project ⋯ menu. Note **Share** vs **Get link to project**.
3. Click **Get link to project**. Repeat as Vera.

**What went wrong**
**Share** and **Add member** are `aria-disabled` for editor and viewer (`Only the project owner can do this`). **Get link to project** is not disabled. It calls the same `onShare` handler. Both Eddie and Vera get the **Share project** dialog: Permission Viewer, Copy link, Invite by email, Send viewer invite. Vera also still has Manage team, with **Only the owner can invite** on that modal — so the two surfaces disagree.

REST still refuses the write (Eddie/Vera `PATCH project_collaborators` → **200 []**). The leak is the UI: it hides Share and then offers the same dialog one row down. `ProjectsFolderTree.jsx` sets `reason: ownerOnly` on Share / Add member / Delete and not on Get link to project.

Free-plan accounts show *Free plan accounts cannot create invite links.* That is a plan gate, not a role gate. A Pro viewer would still see Copy link.

**Expected**
Get link to project is owner-only, the same as Share. A viewer never sees the Share project form.

**Recommended fix**
Put the same `ownerOnly` reason on **Get link to project**, or drop the row for non-owners.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass45 (`MEASUREMENTS.md`)

![Vera: Share dimmed, Get link live](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/vera-proj-menu.png?raw=true)

![Vera opened Share project from Get link](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/vera-get-link.png?raw=true)

![Eddie, same dialog](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/eddie-get-link.png?raw=true)

---

## Comment — Survey #2492 (permissions grid: photo insert now works for editors; Walk REST still 200 []; viewer fields still look live)

**Body:**

Pass 45, local e2e. Olive Owner / Eddie Editor / Vera Viewer on **P45ZIG307e proj** plus a claimed Walkthu share. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Full UI + Kong REST grid in `MEASUREMENTS.md`. Throwaway gone.

**Still true**
- Vera `PATCH project_items` → **200 []**. `POST` comment / photo → **403**. Title disabled, no New issue / New / Import / Export CSV / comment box. Status / Assignee / Due still look like live dropdowns.
- Eddie archive → **403** (UI kebab is Duplicate only; Olive has Archive). Delete of an *open* issue is **200 []** for everyone, including Olive. Olive can DELETE after `archived_at` (200, row gone). That matches the policy (owner + archived only).
- Eddie `PATCH` project name → **200-row**. Vera → **200 []**. Eddie cannot `PATCH` Olive’s document name (**200 []**).
- Eddie/Vera `PATCH project_collaborators` (change role / self-promote) → **200 []**. Manage team: Olive **+ Invite**; Eddie and Vera **Only the owner can invite**, menus are View activity / Copy email.
- Eddie Walkthu REST: `PATCH walkthroughs` and `PATCH nodes` → **200 []** even with a claimed editor share. Olive’s same PATCH → 200-row.

**Changed since Pass 30**
- Eddie `POST project_photos` is **201** (SQL row). UI **+ Add photo**. Pass 30 had storage/REST **403** for Eddie. Vera still **403** / no Add photo; she can **GET** the tile.
- With `walkthrough_shares.invitee_user_id` and `accepted_at` already set, Eddie’s Walk UI is **Start**, not View only and not “Walkthrough not found.” REST writes still silent-fail. The Survey Files “Open walk” vs Walkthu grant split is now UI-editor / REST-deny, not a 404.

New UI bypass (Get link to project opens Share for a viewer) is a separate issue from this ticket.

![Olive issue kebab: Duplicate + Archive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/olive-issue-kebab.png?raw=true)

![Eddie issue kebab: Duplicate only](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/eddie-issue-kebab.png?raw=true)

![Vera issue detail: title dead, status looks live](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/vera-issue-detail.png?raw=true)

![Eddie Manage team: Only the owner can invite](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/eddie-manage-team.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass45 (`MEASUREMENTS.md`, `grid.json`)

---

## Comment — Walkthu #1015 (claimed editor is Start in the UI; REST still 200 [])

**Body:**

Pass 45, local e2e. Olive Owner / Eddie Editor / Vera Viewer. Walkthu `e3d5943`. Did not use production. Throwaway **P45ZIG307e walk**. Rows were inserted into `walkthru.walkthrough_shares` with `invitee_user_id` and `accepted_at` already set (the claim RPC was not used).

Eddie opens `/walkthroughs/<id>` with **Start**. No View only banner. Share menu is exports only (no **Share walkthrough**). Vera is **View only. Ask the owner if you need to edit.** and has no share button.

Direct REST as Eddie: `PATCH walkthroughs` name and `PATCH nodes` title → **200 []**, SQL unchanged. Olive’s same PATCH → 200-row. So a claimed editor *looks* writable in the UI and still cannot write through PostgREST. The broken `public.walkthrough_shares` claim in this ticket is still the invite path; this pass shows the after-claim REST path is the #2492 silent filter.

![Eddie: Start, no Share walkthrough](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/eddie-walk.png?raw=true)

![Vera: View only](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/vera-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass45 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #844 (Download PDF is not on the share menu this pass)

**Body:**

Pass 45, local e2e. Olive Owner. Walkthu `e3d5943`. Did not use production. Throwaway **P45ZIG307e walk** (SQL floor + one pin, no uploaded plan bytes).

Olive share menu: Share walkthrough, PowerPoint, Excel, node list, live Excel, Send to Plot / Survey, job file. **No Download PDF row.** Pass 44 had the row and a 120 s empty wait. This seed has no floor asset in storage, so the PDF export row is gone instead of hanging. Did not re-time a PDF download.

![Olive share menu, no PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/olive-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass45 (`MEASUREMENTS.md`)

---

## Comment — Survey #2201 (Plot still has New Project and no Survey role)

**Body:**

Pass 45, local e2e. Plot `2671aee1f` on :5174. Did not click Sign in. Did not open the production ref.

Landing: **New Project**, Open…, RECENT **P12Pass12Job · P12Pass12Plot.plt**. Sign in button count **0**. Survey Olive/Eddie/Vera roles do not apply. Same as this ticket and Plot #897.

![Plot home, no Sign in](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass45/shots/plot-home.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass45 (`MEASUREMENTS.md`)

---

## Comment — Plot #897 (local jobs still listed; no Sign in)

**Body:**

Pass 45, local e2e. Plot `2671aee1f` on :5174. Did not click Sign in. Did not open the production ref. `GET`-equivalent UI: New Project + **P12Pass12Job**. No collaborators. Same machine-folder list as this ticket.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass45 (`MEASUREMENTS.md`)
