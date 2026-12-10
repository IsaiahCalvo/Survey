# Pass 28 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Fran Free. Vault testers and E2E Sample Project left intact. Throwaway **P28ZIG307e** / **P28 Alpha Co** / **P28 Beta Co** removed. Local Stripe mocks only; no real Stripe.

Skip comments that would only say “not retested” (Plot #897, Walkthu #1015–#1018, Survey #2454 / #2474).

---

## New issue — Walkthu (Send to Survey/Plot never checks plan; fails shared-account)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Send to Survey/Plot fails with “Kal Voe transfers need a shared account”; Free vs Pro is never checked`

**Body:**

Pass 28, local e2e. Olive Owner. Walkthu `d16d60b2`, Survey `2790cd579`. Did not use production. Local Stripe mocks only.

**Steps**
1. Sign in as Olive. Survey hub **Synced · Pro**. Walkthu hub **Synced · Free**.
2. Home → right-click **P28ZIG307e walk** → **Send to Survey**.
3. Pick **P28ZIG307e proj** → **Send and open Survey**. Time it. Check `suite_transfers`.
4. Repeat **Send to Plot**.

**What went wrong**
The dialog lists the Survey project. **Send and open Survey** took **4,073 ms** and showed **Kal Voe transfers need a shared account**. `suite_transfers` stayed **0**. No new Survey project. Walkthu is Free and Survey is Pro for this same Auth user; the send path never asked about either plan. The client only allows transfers when the Auth issuer hostname matches the shared-suite issuer. On this local stack that check fails before upload.

Send to Plot opens the same dialog. It does not create a Plot job.

![Send picker](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/12-walk-send-survey.png?raw=true)

![Shared-account error](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/13-walk-send-survey-after.png?raw=true)

**Expected**
Send either writes the walk into the chosen Survey project (or a Plot job) on this stack, or the dialog says this local stack cannot transfer. If plans are per app, say so before Send. Do not leave a working-looking picker that cannot send.

**Recommended fix**
Treat the local e2e issuer as shared. Do not require the hosted issuer hostname for localhost. If Free Walkthu must not send into Survey, say that in the dialog instead of the shared-account line.

**Severity**
high for suite hand-off. The control is in the card menu and cannot finish here.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass28 (shots `11`–`14`, `MEASUREMENTS.md`)

---

## New issue — Survey (Send to Plot leaves the Survey tab)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Send to Plot navigates the Survey tab to the Plot app origin instead of uploading a transfer`

**Body:**

Pass 28, local e2e. Olive Owner. Survey `2790cd579`. Did not use production.

**Steps**
1. Sign in. Documents → right-click **Untitled walkthrough.pdf**.
2. Click **Send to Plot**. Time it.

**What went wrong**
The menu has Send to Walkthru and Send to Plot. Clicking Send to Plot took **3,064 ms** and replaced the Survey tab with Vite’s allow-list error for the Plot app origin. No `suite_transfers` row. The Survey page is gone until Back. Plot itself has no account and no plan on this landing, so the destination cannot accept a signed-in transfer.

Do not paste the blocked hostname in comments. The tab left Survey.

**Expected**
Send to Plot uploads a transfer (or downloads a `.kvjob`) and keeps Survey open, or opens Plot in a new tab on the local Plot origin (`:5174` here).

**Recommended fix**
Point `window.location.assign` at the local Plot origin in e2e, or open a new tab after `uploadSuiteTransfer` succeeds. Do not navigate the Survey tab to a host Vite has not allowed.

**Severity**
high. The control destroys the Survey session tab without sending the file.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass28 (`notes.txt` send, shot `15-survey-docs-menu.png`)

---

## New issue — Survey (one company per user; Walkthu cannot show or switch it)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] One company per account, no switcher; Walkthu Settings has no Company tab so the selection cannot carry`

**Body:**

Pass 28, local e2e. Olive Owner and Eddie Editor. Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production.

**Steps**
1. Seed two companies: **P28 Alpha Co** (Olive owner) and **P28 Beta Co** (Eddie owner). Company-tagged projects **P28 Alpha Only** / **P28 Beta Only**, walks **P28 Alpha Walk** / **P28 Beta Walk**.
2. Try to add Olive as a member of Beta (`INSERT` into `organization_members`).
3. Open Survey Settings → Company as Olive, then as Eddie (separate browsers).
4. Open Walkthu Settings as Olive. Look for Company.
5. List projects and walks in each app. REST `GET projects?id=eq.<id>` as each user’s JWT.

**What went wrong**
The insert fails: `duplicate key value violates unique constraint "organization_members_one_company"`. Survey Company shows **P28 Alpha Co** for Olive and **P28 Beta Co** for Eddie. There is no company switcher (0 combobox / Switch control). Walkthu Settings is General / Nodes / Capture & Audio / Connected services / Subscription — no Company section, so the selected company cannot carry across apps.

Isolation of company-tagged rows held. Olive REST Alpha **200** with the row, Beta **[]** (**14 ms**). Eddie REST Beta with the row, Alpha **[]** (**4 ms**). Olive Walkthu lists **P28 Alpha Walk** and not Beta. Eddie Walkthu lists only **P28 Beta Walk**. Eddie still sees P13 as a collaborator, which is invite access, not Alpha company.

![Eddie does not see Alpha](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/53-eddie-isolated-projects.png?raw=true)

![Olive walks, no Beta](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/43-olive-walks.png?raw=true)

![Eddie walks, Beta only](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/45-eddie-walks.png?raw=true)

**Expected**
Either a person can belong to two companies and switch, and Walkthu reads the same selection, or Settings copy says one company per account and Walkthu does not need a Company tab.

**Recommended fix**
Keep the unique constraint if one company is the rule, and say so on Company. If two companies are the rule, drop `organization_members_one_company` and add a switcher that Walkthu and Survey both read.

**Severity**
medium. Field isolation is fine. A contractor in two shops cannot switch, and Walkthu never shows the company Survey just opened.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass28 (shots `40`, `43`, `45`, `50`–`53`, `result.json` `org`)

---

## Comment — Survey #2211

Pass 28 retest on Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Still open. Same Olive, local mocks only, no real Stripe.

Olive `user_subscriptions` is `pro|active`. Auth `app_metadata.account_plan` is empty. Survey Settings → Subscription **Pro $12 /month** is **Current plan** (unlimited projects/documents, 10 GB, templates). Hub **Synced · Pro** after load (**3,895 ms** to first hub; the first body line was **Synced · Free** while documents were still “Loading”). Walkthu hub **Synced · Free**. Settings → Subscription **Current plan Free $0**, limits **2 active documents / 1 template / 2 GB**. Copy still says developer accounts bypass billing; the Current chip is Free. Plot landing has no Sign in and no plan.

Fran Free: Templates **0 templates Saving needs Pro** / **Templates are part of Pro**. New project on 0 projects did not toast a cap (empty state stayed **No projects yet**). Survey Pro features and Walkthu Free caps still do not read the same store.

Local `create-checkout-session` timed out at **8,005 ms**. `create-portal-session` timed out at **8,004 ms**. Cross-app Send did not get as far as a plan check (new Walkthu send issue; Survey Send to Plot leaves the tab).

![Survey Pro Current](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/50-olive-survey-subscription.png?raw=true)

![Walkthu Free Current](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/52-olive-walk-subscription.png?raw=true)

![Fran Free templates](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/09-free-templates.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass28

---

## Comment — Survey #2180

Pass 28, local e2e on `127.0.0.1` ports (Survey `:5173`, Walkthu `:3000`, Plot `:5174`). Separate origins, so this is not the shared-cookie host from the original steps. Still open.

Survey Sign out → Welcome back. Walkthu, already open, stayed **e2e-owner / Synced · Free** with **P28ZIG307e walk** listed, **no reload**. Reload Walkthu (**1,663 ms**): still signed in as Olive. Plot never had Sign in.

Expired access token: Survey reloaded, posted `/auth/v1/token?grant_type=refresh_token`, kept Olive Owner in **1,100 ms**. GoTrue `POST /logout?scope=global` **204**, then the same refresh token returns **400 refresh_token_not_found** in **12 ms**. Corrupt access + refresh → Welcome back in **3,086 ms** (no toast).

Walkthu is its own session on this stack, not a stale cookie of Survey’s. Sign out in Survey cannot drop it, even after reload. Plot has no session to drop.

![Survey Welcome back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/23-survey-after-signout.png?raw=true)

![Walkthu still Olive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/24-walk-after-survey-signout-noreload.png?raw=true)

![Walkthu after reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/26-walk-after-survey-signout-reload.png?raw=true)

![Corrupt JWT Welcome back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass28/shots/33-survey-corrupt-jwt.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass28 (`result.json` `session` / `jwt`, `MEASUREMENTS.md`)
