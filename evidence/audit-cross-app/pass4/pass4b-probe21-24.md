# Pass 4b probes 21–24

Local e2e, 2026-12-07 09:19 UTC. Olive Owner — biggest Vault tester on this stack (**3 projects**). No new accounts.

## 21 Large account

| App | Time to project list | Count | Search | Pagination |
| --- | --- | --- | --- | --- |
| Survey | **1593 ms** (includes sign-in) | 3 projects | Search projects (top right) | none |
| Plot | **2164 ms** | Local drawings 2 + 3 suite rows at 0 documents | none on the list | none |
| Walkthru | **1502 ms** | 3 names | none on the list | none |

Eddie only has the seed. Nothing here is a large account. No issue.

## 22 Onboarding / empty / words

No first-run: testers are already signed in.

| App | Empty copy | Words for the same thing |
| --- | --- | --- |
| Survey Probe5 | **No files in this project yet.** | Projects, files, New project |
| Plot E2E Sample | **No Plot documents in this project yet.** | Projects, documents, New Document, Local drawings, job |
| Walkthru P12 | Walkthroughs **None linked yet.** Plot drawings **None linked yet.** | Projects, Walkthroughs, Survey documents, New Walkthrough in Project |

Same suite project, three names (file / document / walkthrough). UX issue.

## 23 Notifications / email

Manage team on P12: Olive Owner; Eddie Editor **Pending** expires Dec 14; Vera Viewer **Pending**. Copy does not say “email sent”. Local e2e **disables Inbucket** (`scripts/e2e-local-supabase.mjs`). No mail catcher on :54324 / :8025. Not a hosted email proof. No new issue. Pending invites already on [#2111](https://github.com/IsaiahCalvo/Survey/issues/2111).

## 24 Billing / plan

Same Olive account:

- Survey Settings → Subscription: **Pro $12 Current plan**. Footer **Synced · Pro**. Limits: unlimited projects/documents, 10 GB.
- Walkthru Settings → Subscription: **Free Current $0**. Limits: **2 walks / 1 template / 2 GB**. “Developer accounts bypass billing for testing” in the copy, but the Current chip is Free.
- Plot Settings: **no plan**. “Signed in with your Survey account.” Sign out only.

Limits are per app, not shared. Issue.

Screenshots: `p21b-*`, `p22b-*`, `p23b-*`, `p24b-*`.
