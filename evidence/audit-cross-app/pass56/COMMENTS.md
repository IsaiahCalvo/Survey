# Pass 56 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaways **`e2e-p56-owner@example.test`** / **`e2e-p56-member@example.test`** / **`e2e-p56-solo@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped #2471 (ZIP omit is in the #2491 comment). Skipped #2204 (same walks/export coverage as #2491 / #2455). Skipped Plot #897 (P12 listed, not opened). Skipped Walkthu #824 (email still cannot be changed; nothing new beyond the copy already on that ticket). Skipped #2525 / #2538 / #2332.

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Promoting a teammate to Owner is not a transfer — creator cannot leave, and the second Owner cannot invite`

**Body:**

Pass 56, local e2e. Throwaway Pro users only (`e2e-p56-owner@example.test`, `e2e-p56-member@example.test`). Survey `ea0896ff0`. Did not use production. Did not touch Vault testers. Did not run Stripe.

**Steps**
1. Owner creates project `P56ZIG307e share`, adds member as Editor.
2. Manage team → Select → set member role to Owner.
3. Creator opens ⋮ → Leave project.
4. Sign in as the member (now Owner) and open Manage team.
5. (Related) `projects.user_id` is still the creator. `delete_account_owned_rows` / `auth.users` ON DELETE CASCADE would still drop that project.

**What went wrong**
There is no “transfer owner” action. Promote to Owner only writes `project_collaborators.role`.

- After promote: SQL `e2e-p56-member@example.test:owner`. **`projects.user_id` stayed the creator.** Status *Updated … to Owner.* Creator row has no role control (*The project creator is always an owner and cannot be changed here.*).
- Creator Leave is disabled: *You own this project, so you can’t leave it.* A second Owner does not unlock that. `leaveBlock` treats `projects.user_id` **or** collaborator Owner as blocked, so **neither** person can leave after a “transfer.”
- Signed in as the new Owner, Manage team says **Only the owner can invite**, lists **1 member** (the creator), and does not list the current user. Invite is still the creator’s privilege.

If Delete account ever finished, it would still key off `projects.user_id`. The teammate who was promoted to Owner would lose the shared job, walks, photos, and files with the creator.

Member Leave on a project they do **not** own works (Undo toast, then the collaborator row is gone). That path is fine. Transfer is the gap.

**Expected**
Either a real transfer (`projects.user_id` moves, creator can leave, the new owner can invite) or the UI must not call a second person Owner.

**Recommended fix**
Add transfer: pick a collaborator, set `projects.user_id`, demote the old creator, then allow Leave. Until that exists, do not offer Owner as a role, or show *Creator* vs *Can manage* without implying the job would survive the creator’s delete.

**Severity**
high for shared jobs. Teams think they handed the project off. They did not.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass56 (`MEASUREMENTS.md`)

![Manage team before: creator Owner, member Editor](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/11-team-before-transfer.png?raw=true)

![Member promoted to Owner; creator still locked](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/12-team-member-promoted-owner.png?raw=true)

![Creator Leave: You own this project, so you can’t leave it](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/13-owner-cannot-leave.png?raw=true)

![Member signed in as Owner: Only the owner can invite, 1 member](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/23-member-share-team.png?raw=true)

---

## Comment — Survey #2491

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2491

**Body:**

Pass 56, local e2e. Throwaway owner/member only (`e2e-p56-owner@example.test`). Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Did not confirm Delete on a Vault tester.

New on a throwaway (not Olive): **Download my data** goes to *Gathering your data…* and stays there. `POST /functions/v1/export-account` and `delete-account` (`{ confirmation: "DELETE" }`) both **AbortError at 8 s, 0 bytes**.

We then ran `delete_account_owned_rows` as service_role on the throwaway. It **deleted the documents** and **left** the two projects (empty file lists), the Walkthu walk, the photo row, the issue, and **two storage objects** (PDF + jpeg) whose document row was already gone. The function comment says projects wait for the edge function’s last stage; that stage never runs because the function never returns.

`DELETE FROM auth.users` then failed with `usage_metrics_user_id_fkey` while those projects still existed (#2469). After owned rows were removed first, the **same email on a new UUID** signed in to **No projects yet** / Walkthu **No documents yet** — not restored.

`export-account` `collectRows` on this SHA still has no `walkthroughs`, `project_walkthroughs`, `project_items`, or `project_photos`. Delete-account copy still does not name walks.

Member `auth.users` delete (no owned projects) **did** SET NULL on `project_items.assignee_id`.

![Gathering your data, no ZIP](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/15-download-my-data.png?raw=true)

![Delete account copy: documents, projects, survey photos and audio — no walks](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/16-delete-type-DELETE.png?raw=true)

![Walkthu still lists the walk after Survey RPC removed the PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/30-walkthu-home-empty.png?raw=true)

![Same email, new UUID: No projects yet](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/62-same-email-empty-hub.png?raw=true)

---

## Comment — Survey #2455

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2455

**Body:**

Pass 56, local e2e. Throwaway owner. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production.

New: account-delete copy is still *your documents, projects, survey photos and audio* (no walks). After `delete_account_owned_rows` removed the Survey PDF, Walkthu Home still listed **`P56ZIG307e share walk`** on the linked project. Signing the same email up again on a new UUID did **not** bring that walk back (empty Walkthu home). The walk is orphaned for the old id until `auth.users` cascade, which cannot run while `usage_metrics` / leftover projects block the delete.

![Delete dialog still omits walks](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/16-delete-type-DELETE.png?raw=true)

![Walkthu: walk still there after Survey documents were deleted](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/30-walkthu-home-empty.png?raw=true)

![Same email re-signup: Walkthu empty, walk not restored](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/34-walkthu-same-email-empty.png?raw=true)

---

## Comment — Survey #2469

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2469

**Body:**

Pass 56, local e2e. Throwaway owner `c56f0000-0000-4000-8000-000000000001`. Did not use production. Did not touch Vault testers.

New: `DELETE FROM auth.users` for that throwaway failed with `insert or update on table "usage_metrics" violates foreign key constraint "usage_metrics_user_id_fkey"` **after** `delete_account_owned_rows` had already dropped the documents but **left the projects**. Deleting `usage_metrics` first was not enough while the project cascade still wrote a metric. Member delete (no owned projects) succeeded. Wipe that deleted projects **before** `auth.users` succeeded. Account delete cannot finish on an owner who still has jobs.

---

## Comment — Walkthu #1023

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/1023

**Body:**

Pass 56, local e2e. Throwaway `e2e-p56-owner@example.test`. Walkthu `e3d5943`. Did not use production.

New: Settings → General still has **no Download my data**. Danger zone is **Delete this account** only. The **Download** control on the same page is share-link recipient permission (Off / PDF only / PDF + images), not an account export. Email is read-only: *You can’t change it here yet.* Survey’s Download my data still hangs (#2491), so there is still no working suite export.

![Walkthu Danger zone: Delete this account, no Download my data](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/35-walkthu-danger-no-export.png?raw=true)

![Email cannot be changed here yet](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass56/shots/32-walkthu-settings-account.png?raw=true)
