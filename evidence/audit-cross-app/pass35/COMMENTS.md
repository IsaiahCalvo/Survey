# Pass 35 — comment text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes. No new issue (duplicates #2458 / #2492 / #1017 / #2201).

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P35ZIG307e** / **P35bZIG307e** none left.

Skip comments that would only say “not retested.” Same Survey/Walkthu SHAs as Pass 34.

---

## Comment — Survey #2458 (downgrade is the same “until reload”; Walkthu share is a second grant)

**Body:**

Pass 35, local e2e. Olive Owner and Eddie Editor. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P35ZIG307e** / **P35bZIG307e**, not P13.

Olive Manage team → **Change role** → Viewer. UI **2387 ms**, status **Updated e2e-editor@example.com to Viewer.** SQL `editor` → `viewer` in **248 ms**. `project_events` wrote `member_role`.

Eddie’s **open Survey tab** (6 s, no reload) still had **New / Import**, **Send to Plot**, **Send to Walkthru**, and Team **Eddie Editor · Editor**. On Issues, **New issue** was still there and the **New issue** dialog opened. SQL issue count stayed **1**. Olive’s open Activity tab still only had **Someone created the issue**. Reload: Activity **You changed a teammate from editor to viewer**. Eddie’s reload **1488 ms**: **New / Import** gone, Team **Viewer**, **New issue** gone. **Open walk** stayed.

Then **Remove from team**. SQL row gone in **74 ms**. Status **Removed e2e-editor@example.com.** **2 members**. Olive’s Team rail **on the same tab** still listed Eddie as Editor. Eddie’s open tab still showed P35 for 6 s (**3 projects**). Reload **2088 ms**: P35 gone, P13 + Sample remain, P13 Eddie still editor.

Mailpit **0**. `email_send_events` **0**.

Same kick-until-reload as this ticket, now on an **editor → viewer** first, then remove. The owner’s Team rail is stale too.

![Eddie still Editor on the open tab after SQL viewer](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/22-eddie-survey-live-after-down.png?raw=true)

![Olive: Updated … to Viewer](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/21-olive-after-downgrade.png?raw=true)

![Eddie after reload: Viewer, New / Import gone](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/30-eddie-survey-reload-after-down.png?raw=true)

![New issue dialog still opens on the stale tab](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/65-eddie-after-new-issue-click.png?raw=true)

![Removed in the modal; Team rail still has Eddie](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/41-olive-after-remove.png?raw=true)

![Eddie reload: P35 gone, P13 still editor](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/50-eddie-survey-reload-after-remove.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass35 (`MEASUREMENTS.md`)

---

## Comment — Survey #2492 (after downgrade: 200 []; New issue dialog still opens)

**Body:**

Pass 35, local e2e. Eddie on throwaway **P35bZIG307e**. Survey `ea0896ff0`. Did not use production.

While Eddie’s Issues tab still showed **New issue** after Olive set him to viewer, REST `PATCH project_items` was **200 []** (**23 ms**, title unchanged). `POST` a new issue was **403**. GET project still **200** with the row.

The **New issue** dialog opened on that stale tab. Create was not submitted. After reload, **New issue** count **0**.

A claimed Walkthu editor share (`accepted_at` set) **does** open `/walkthroughs/<id>` (**Add plan**). Survey’s role change did not turn that into View only. That is the other half of this ticket: `project_collaborators` is not the walk grant.

![Editor: New issue](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/60-eddie-issues-editor.png?raw=true)

![6 s later, still New issue](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/64-eddie-issues-live-after-down.png?raw=true)

![Reload: New issue gone](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/68-eddie-issues-reload-viewer.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass35 (`p35b-result.json`)

---

## Comment — Walkthu #1017 (Survey remove does not revoke the walk share)

**Body:**

Pass 35, local e2e. Olive and Eddie. Walkthu `e3d5943`. Did not use production.

Eddie had a claimed **editor** row on **P35ZIG307e walk** (`walkthru.walkthrough_shares`, `accepted_at` set). Olive then changed Eddie to Survey viewer and removed him from the Survey project.

The walk URL stayed **Add plan** on the open tab and after reload. Home still listed **P35ZIG307e walk** with **Open**. REST GET walk **200**. Share still `role=editor`, `revoked_at` null.

Revoking Survey membership is not the Walkthu share revoke this ticket describes. The walk grant is a second row. Survey **Open walk** after a Survey-only remove is the opposite of the old 404: the walk stays.

![Walk still Add plan after Survey remove + reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/74-eddie-walk-reload-after-remove.png?raw=true)

![Home still lists the walk](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/52-eddie-walk-home-after-remove.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass35 (`MEASUREMENTS.md` §2)

---

## Comment — Survey #2201 (Plot still does not see Survey roles)

**Body:**

Pass 35, local e2e. Eddie. Plot `2671aee1f` (`main` on this VM). Did not use production.

Plot is the local start card: **New Project**, one recent `.plt`. No Sign in. No P35 row. After Olive set Eddie to viewer and after she removed him, Plot was the same card.

The live Plot branch is on this remote now (`57fab2eec`). It has a Sign in that talks to the production ref. This pass did not open that path.

![Plot, New Project, no Survey role](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass35/shots/10-eddie-plot-home.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass35
