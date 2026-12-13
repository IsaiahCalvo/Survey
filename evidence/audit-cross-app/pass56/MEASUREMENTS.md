# Pass 56 — account lifecycle (throwaway users only)

Local e2e only. Throwaways **`e2e-p56-owner@example.test`**, **`e2e-p56-member@example.test`**, **`e2e-p56-solo@example.test`** (ids `c56f0000-…000001/2/3`). Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p56%` auth **0**, `P56ZIG307e` projects **0**, storage leftovers **0**). Did not post tokens or invite links. Token `P56ZIG307e`. JWT 3600. Playwright Chromium `channel: chrome`, 1440×900.

## What we walked

1. Promote member Editor → Owner on a shared project (Manage team → Select → role).
2. Creator Leave project.
3. Member Leave on a second project (5 s Undo).
4. Survey Settings: change email, Download my data, Delete account (type `DELETE` + confirm).
5. Walkthu Settings: email, Download my data, Danger zone.
6. Plot landing only (no account).
7. Probe `export-account` / `delete-account` (8 s cap).
8. Run `delete_account_owned_rows` as service_role, then try `auth.users` delete.
9. Delete member `auth.users` (assignee SET NULL).
10. Recreate the owner email on a new UUID and sign in.

## Transfer / leave / email

| Step | Result |
| --- | --- |
| Team before | Creator **Owner · creator**, member **Editor**. `projects.user_id` = owner. Member is only a `project_collaborators` editor. |
| Promote member to Owner | Toast *Updated e2e-p56-member@example.test to Owner.* SQL `role=owner`. **`projects.user_id` still the creator.** Creator row has no role trigger (`hasRoleTrigger=0`). Copy: creator is always an owner. |
| Creator Leave | Menu item `aria-disabled=true`. Toast *You own this project, so you can’t leave it* (`leaveBlock` treats `projects.user_id` **or** collaborator Owner as blocked). Second Owner does not unlock Leave for the creator. |
| Member as Owner, Manage team | *Only the owner can invite*. List shows **1 member** (the creator only). Member does not see themselves. Sidebar still shows PM Owner. Invite is keyed off the creator, not collaborator Owner. |
| Member Leave on `P56ZIG307e leave` | Toast *You left P56ZIG307e leave* + Undo. After 6.5 s collaborator row **0**. Share project still listed; member still Owner there. |
| Survey email | Profile: *You can't change your email.* Input not saved on profile save. |
| Walkthu email | *The email you sign in with. You can’t change it here yet.* Field read-only. |
| Plot | No Sign in. New Project / Open… / Recent. P12 listed, not opened. |

## Export / delete (UI + functions)

| Probe | Result |
| --- | --- |
| Download my data | Button goes to *Gathering your data…* immediately. `POST /functions/v1/export-account` **AbortError** at 8 s, **0 bytes**. |
| Delete account UI | Dialog 1: *This permanently removes your account, your documents, projects, survey photos and audio. Documents other people own stay with them.* Does **not** name Walkthu walks, issues, or Plot jobs. Type `DELETE` → confirm *This cannot be undone.* Confirm click was intercepted by the overlay in this run; REST probe still hung. |
| `delete-account` REST | **AbortError** at 8 s, `{ confirmation: "DELETE" }`, **0 bytes**. |
| Walkthu | Danger zone **Delete this account**. No **Download my data**. The General “Download” control is share-link recipient permission (Off / PDF only / PDF + images), not an account export. |
| `export-account` `collectRows` (code) | projects, documents, annotations, comments, sessions, collaborators, kits. **No** `walkthroughs`, `project_walkthroughs`, `project_items`, `project_photos`. |

## What SQL actually did (throwaway owner)

`delete_account_owned_rows` (service_role) **deleted the owner’s documents** (`docs=0`) and **left**:

- both projects (empty file lists)
- the Walkthu walk (`P56ZIG307e share walk`)
- the project photo row
- the issue row
- **2 storage objects** (documents PDF + `project-photos` jpeg) — document row gone, files still in storage

Comment in the function: projects stay until the edge function’s last stage. The edge function never returns, so that stage never runs.

`DELETE FROM auth.users` for the owner **failed** while projects still existed: `usage_metrics_user_id_fkey` (insert/update during cascade). Same as #2469. Member `auth.users` delete **did** succeed after they owned no projects: issue `assignee_id` **SET NULL**.

After rows were removed first, the same owner email on a **new UUID** signed in to **No projects yet** / Walkthu **No documents yet**. Old rows were not restored.

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p56%` users **0**. `P56ZIG307e` projects **0**. Storage leftovers **0**.
