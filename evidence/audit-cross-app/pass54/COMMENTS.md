# Pass 54 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaways **`e2e-p54-free@example.test`** / **`e2e-p54-pro@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped #2332 (Free Templates still shows **New template** plus **Templates are part of Pro** — same as filed). Skipped Stripe checkout/portal (no live Stripe this pass). Skipped Plot #897 (landing listed P12Pass12Job and was **not opened**).

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Free UI paywalls are skipped by REST: invite rows, a 200 MB document, and a 3rd walk`

**Body:**

Pass 54, local e2e. Throwaway Free and Pro users only (`e2e-p54-*@example.test`). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not use production. Did not change Vault testers or run Stripe.

**Steps**
1. Seed a Free user at the advertised caps (1 Survey project, 5 documents, 2 Walkthu walks) and a Pro user over those caps (3 projects, 8 documents).
2. As Free, try New project, Templates, Invite → Copy link, Walkthu New document. Read the upgrade copy.
3. As the same Free JWT (password grant, not service role), `POST` `projects`, `documents`, `templates`, `project_invites`, and `rpc/create_project_walkthrough`.
4. Delete one Free document so the count is 4, then `POST` a document with `file_size=209715200`.
5. Cancel the Pro `user_subscriptions` row (`status=canceled`). Reload Survey and Walkthu. Try New project and `POST` a 5th project.

**What went wrong**
The UI and the server disagree on three paid gates. Project **count** and template **feature** RLS do hold. Sharing, storage bytes, and Walkthu’s walk cap do not.

| Gate | Free UI | Free REST |
| --- | --- | --- |
| 2nd Survey project | Toast *You've reached the limit of 1 project on the Free plan. Upgrade to Pro for unlimited projects.* | `POST /projects` **403** RLS (good) |
| 6th document | (count cap) | `POST /documents` **403** when already at 5 (good) |
| Storage 100 MB | Settings card says 100 MB | With 4 docs, `POST /documents` `file_size=209715200` → **201**. Hub lists it as **209.72 MB**. Policy compares *current* usage to the cap and never adds the new `file_size`. |
| Templates | *Templates are part of Pro* / *Saving needs Pro* | `POST /templates` **403** (good) |
| Invite / share | *Free plan accounts cannot create invite links. Upgrade to Pro or higher to share.* Copy link disabled | `POST /project_invites` **201**. `has_feature_access` has no `sharing`. Invite INSERT only checks owner. |
| 3rd Walkthu walk | *Your plan allows 2 active documents.* | `create_project_walkthrough` with `p_active_walkthrough_limit=2` → **409** `Active walkthrough limit reached`. Same RPC with **`null`** → **200** and a 3rd walk. Direct `POST walkthroughs` is 403. The limit is a client argument. |

After Pro `status=canceled`, Survey chip becomes **Synced · Free**. The extra **4 projects / 10 documents** stay listed and openable. New project is blocked in the UI and REST. Walkthu JWT still has `account_plan=pro`, so Walkthu stays **Synced · Pro** with **Current plan Pro** and Manage billing.

Plot has no plan. Landing is New Project / Open… / a local `.plt`. Sign in count 0.

**Expected**
Whatever the Free card says should fail the same way on REST. Invites need a plan check, not only owner. Document INSERT should refuse when `usage + file_size` is over the cap (or when `file_size` itself is). `create_project_walkthrough` should read the plan on the server, not trust `p_active_walkthrough_limit`. Canceling Pro should either archive extra rows or say they are over the Free cap — and Walkthu should follow the same subscription row Survey uses.

**Recommended fix**
- Add `get_user_tier() <> 'free'` (or `has_feature_access(..., 'sharing')`) to `project_invites` INSERT and the invite RPC.
- Change documents WITH CHECK to `get_actual_storage_usage() + NEW.file_size <= get_storage_limit()`.
- Drop the client-supplied walk limit; look up `account_plan` (or the Survey subscription) inside the function.
- On downgrade, set `archived_by_downgrade` on extra projects/docs or show a blocking “over Free limit” banner. Write Walkthu `account_plan` from the same `user_subscriptions` status Survey uses.

**Severity**
high. A Free owner can mint an invite and a 200 MB document row with curl. A Free Walkthu client can omit the limit and create a 3rd walk.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass54 (`MEASUREMENTS.md`)

![Free hub lists the 200 MB REST row as 209.72 MB](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/10-free-survey-hub.png?raw=true)

![Free New project toast, 1-project cap](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/12-free-new-project.png?raw=true)

![Invite User: Copy link disabled, Free-plan copy](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/17-free-invite.png?raw=true)

![Walkthu: Your plan allows 2 active documents](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/21-free-walk-new-doc.png?raw=true)

![Canceled Pro still has 4 projects, chip Free](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/40-downgrade-hub.png?raw=true)

![Same account still Current plan Pro in Walkthu](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/45-downgrade-walk-subscription.png?raw=true)

---

## Comment — Survey #2211

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2211

**Body:**

Pass 54, local e2e. Throwaway Free/Pro only (Vault Olive was not changed). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not use production.

New: the split is not only Olive. Survey reads `user_subscriptions`. Walkthu reads JWT `account_plan`. A throwaway with **both** set still splits when Survey is canceled: Survey `get_user_tier` → free (`tier=pro`, `status=canceled`), chip **Synced · Free**; password-grant JWT still `account_plan=pro`, Walkthu **Synced · Pro** / **Current plan Pro**.

The numbers on the cards still do not match, including on a fresh Free user:

| | Survey Free card | Walkthu Free card | Plot |
| --- | --- | --- | --- |
| Cap | 1 project / 5 documents / 100 MB | 2 active **documents** (walks) / 1 template / 2 GB | no plan |
| Pro storage | 10 GB | 100 GB | — |
| Pro price | $12 /month | $12–$24.99 /month | — |

Walkthu’s upgrade line for the 3rd walk is *Your plan allows 2 active documents.* Survey’s is *You've reached the limit of 1 project on the Free plan. Upgrade to Pro for unlimited projects.* Plot landing has no Sign in and no plan (P12 listed, not opened).

The REST holes (Free invite **201**, 200 MB document **201**, walk RPC with a null limit **200**) are a separate issue from this ticket.

![Survey Free: 1 project / 5 documents / 100 MB](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/13-free-settings.png?raw=true)

![Walkthu Free: 2 active documents / 1 template / 2 GB](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/24-free-walk-subscription.png?raw=true)

![Plot landing, no plan, P12 listed not opened](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/50-plot-landing.png?raw=true)

---

## Comment — Survey #2530

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2530

**Body:**

Pass 54, local e2e. Throwaway Free **owner** (not Vera). Survey `ea0896ff0`. Did not use production. No invite URL was posted.

New: the Free-plan copy on Invite User is still only a UI gate. Copy link is disabled and the red line is *Free plan accounts cannot create invite links. Upgrade to Pro or higher to share.* The same Free owner JWT `POST /rest/v1/project_invites` returned **201**. After Pro was canceled, that insert still returned **201**. `project_invites_owner_insert` checks owner, not plan. This is the plan leak next to the role leak already on this ticket (Get link for a viewer).

![Free owner Invite User, Copy link disabled](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass54/shots/17-free-invite.png?raw=true)
