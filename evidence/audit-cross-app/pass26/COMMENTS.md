# Pass 26 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Throwaway **P26 Mail 307e** and guest `p26-guest@example.test` removed.

Skip comments that would only say “not retested” (Walkthu #1015–#1018 — CI-only diffs, no sharing files changed; Plot #897; Survey #2454 / #2474).

---

## New issue — Survey (emails: sender, accent, deep link, unsubscribe; local mail dead)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Invite, mention, and assign emails disagree on sender and links; local stack never delivers`

**Body:**

Pass 26, local e2e. Olive Owner, Eddie Editor. Survey `2790cd579`, Walkthu `d16d60b2`. Did not use production. Did not call a live mail API. Mailpit was attached to the e2e Docker network.

**Steps**
1. Render the suite templates (mention, assign, Walkthru invite, Plot invite) and Walkthu's company-invite HTML.
2. From Survey, open Manage team on P20 and try to invite `p26-guest@example.test`. Assign ISS-1 **P26 assign me** to Eddie. Call `notify-comment-mentions`.
3. Count Mailpit messages and `email_send_events`.

**What went wrong**
Nothing was delivered. Mailpit **0** before and after. `email_send_events` **0**. `POST /functions/v1/notify-comment-mentions` returned **504** `The upstream server is timing out`. The e2e stack has GoTrue autoconfirm (no SMTP host) and no mail API key on the edge runtime. A throwaway Mailpit on that network stayed empty.

The templates that *would* send do not agree:

- From name: suite templates use `Kal Voe — Survey`, `Kal Voe — Walkthru`, `Kal Voe — Plot` (`senderNameFor`). `notify-comment-mentions` sends as **Survey**.
- Accent: Survey `EMAIL_CORAL` is `#8b6500` (gold) while the file still calls it coral. Walkthru suite accent is `#ba4f2c`. Plot is `#0062e6`.
- Deep links: `mentionLinkOrigin` rewrites any origin not on a two-entry hosted allow-list to the first hosted Survey origin. A mention or assign email generated from this local stack would open the hosted Survey app, not the local record. `send-invite-email` builds invite URLs from a hosted Survey origin constant.
- Unsubscribe: none of the five bodies contain an unsubscribe link. Footer is “Sent by Survey/Walkthru/Plot” plus a hosted-app link.
- Walkthu company fallback (`email-server.ts`) is unstyled HTML that says **Walkthrough** (wrong product name) and **Accept invite** → `/settings`.

Manage team Invite did not add the guest (search is “Find a teammate…”, still 1 member). Assignment in the UI did work (ISS-1 Assignee Eddie Editor). No mail.

![Mention template (local render, hosted origin rewritten)](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/e-survey-mention.png?raw=true)

![Assign template](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/e-survey-assign.png?raw=true)

![Walkthru suite invite](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/e-walkthru-invite.png?raw=true)

![Plot suite invite](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/e-plot-invite.png?raw=true)

![Walkthu company fallback](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/e-walkthru-company-plain.png?raw=true)

![ISS-1 assigned, no mail](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/08-olive-issue-assigned.png?raw=true)

**Expected**
One From name pattern, one accent per app that matches the style guide, links that open the same origin the person is on (or a documented hosted fallback), and an unsubscribe or “you can't turn these off” line. Local e2e should land mail in Mailpit/Inbucket, or the function should fail fast instead of 504.

**Recommended fix**
Point mention/assign links at the request origin when it is http(s) localhost, or at a local allow-list. Wire the e2e edge runtime to Mailpit (or skip send and write `email_send_events` with `provider=local`). Use `senderNameFor` in `notify-comment-mentions`. Set Survey's email accent to the suite coral, or rename `EMAIL_CORAL`. Add unsubscribe (or one sentence that these are transactional). Delete or restyle the Walkthu company HTML and point Accept at `/?section=settings`.

**Severity**
high for “I mentioned you / I assigned you” never arriving on the local stack, and for local deep links that would open the hosted app. Medium for sender/accent/unsubscribe drift.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass26 (`emails/`, `email-meta.json`, `notes.txt`, `MEASUREMENTS.md`, shots `e-*`, `07`, `08`)

---

## New issue — Survey (axe + keyboard on the shared sign-in and hub)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Survey hub axe 5 (no html lang, zoom locked, nested controls); keyboard sign-in works`

**Body:**

Pass 26, local e2e. Olive Owner. Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Did not use production.

**Steps**
1. Keyboard-only: Survey Welcome back (Email, Tab, password, Tab to Sign in, Enter). Then Projects, Files, Open walk.
2. Tab 14 times inside Welcome back and inside Manage team. Count focus that leaves `[role=dialog]`.
3. Inject axe-core on sign-in, hub, Files, Manage team. Same for Walkthu `/auth`, Projects, walk Share, and Plot home.

**What went wrong**
Keyboard sign-in works on a fresh dialog (**322 ms**, Olive Owner). Project pick **517 ms**. Open walk is reachable (**1849 ms**) but stays on Survey Files — Open walk still targets the hosted Walkthru origin (Pass 25 / #2458). Welcome back trap **escaped=0** over 14 Tabs (Email → password → Forgot password → Sign in → Google → Terms → Privacy → SSO → Create account, then wrap). Manage team trap **escaped=0**.

axe-core on the Survey hub / Files / Manage team: **5** violations each.

- `html-has-lang` serious — root `index.html` is `<html>` with no `lang`.
- `meta-viewport` moderate — `user-scalable=no` and `maximum-scale=1.0`.
- `nested-interactive` serious — 3–4 nodes.
- `label-content-name-mismatch` serious.
- `landmark-unique` moderate.

Walkthu `/auth` is **1** (`meta-viewport` only); keyboard sign-in **287 ms**. Plot home is **1** (`region`); **0** Sign in buttons; 12 Tabs land on **New Project**.

![Survey Welcome back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/01-survey-signin.png?raw=true)

![After keyboard sign-in](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/02-survey-after-key-signin.png?raw=true)

![Files + Open walk after keyboard](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/05-survey-open-walk-key.png?raw=true)

![Manage team trap](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/06-survey-manage-team.png?raw=true)

**Expected**
`<html lang="en">`. Viewport allows zoom. Nested buttons/links are flattened. Keyboard Open walk opens the local Walkthru record when the suite is running locally.

**Recommended fix**
Add `lang` on the app shell. Drop `user-scalable=no` / `maximum-scale=1.0` (keep `viewport-fit=cover` if needed). Fix nested interactive on the hub table/preview. Point Open walk at the local Walkthru origin in e2e, same as #2458.

**Severity**
medium. Keyboard sign-in and the focus trap already work. The five axe hits are on every Survey page.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass26 (`result.json` `axe` / `traps` / `keyboard`, `MEASUREMENTS.md`, shots `01`–`06`, `11`, `19`)

---

## New issue — Walkthu (`/settings` 404; company invite Accept uses it; Share is an export menu)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] /settings 404s; company invite Accept uses that URL; Share opens an export menu`

**Body:**

Pass 26, local e2e. Olive Owner. Walkthu `d16d60b2`. Did not use production.

**Steps**
1. Sign in with the keyboard on `/auth`. Open Projects, then a walk.
2. Click Share on the walk.
3. Open `/settings` (the href in `email-server.ts` company Accept invite). Compare with `/?section=settings`.

**What went wrong**
Keyboard sign-in works (**287 ms**). Keyboard Open walk (**1811 ms**) opened Untitled walkthrough.

Share is not an invite dialog. The Share control opens an overflow **menu**: Share walkthrough, Download PowerPoint, Save to OneDrive, Excel, Send to Plot/Survey. There is no email field. Tab hops have `inDialog: null` (no `role=dialog`). axe on that menu: **4** (`label-content-name-mismatch`, `landmark-unique`, `meta-viewport`, `region`).

`/settings` is **This page isn't here. The link may be old or mistyped.** Avatar and invite-accept code use `/?section=settings`. Company invite HTML still links `/settings` and calls the product **Walkthrough**.

![Share menu, not an invite dialog](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/16-walk-share.png?raw=true)

![`/settings` 404](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/18-walk-settings.png?raw=true)

![Company invite Accept → `/settings`](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/e-walkthru-company-plain.png?raw=true)

![Walkthu Welcome back, keyboard sign-in](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/11-walk-signin.png?raw=true)

**Expected**
Share opens a dialog with email + role, trap stays inside it, and Send lands in Mailpit on e2e. `/settings` either redirects to `/?section=settings` or the company email uses that query. The product name in mail is Walkthru.

**Recommended fix**
Alias `/settings` → `/?section=settings`. Change `email-server.ts` Accept href (or drop that path and use the suite `walkthru-company-invite` template). Make Share a `role=dialog` with a focus trap, or name the control “Export” and put invite on **Share walkthrough**.

**Severity**
high for a company Accept link that 404s. Medium for Share vs invite.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass26 (shots `11`, `14`, `16`, `17`, `18`, `e-walkthru-company-plain.png`, `notes.txt`)

---

## Comment on Survey #2468

Pass 26, local e2e. Survey `2790cd579`. Olive assigned ISS-1 **P26 assign me** to Eddie on throwaway **P26 Mail 307e**. Assignment shows in the issue pane. `notify-comment-mentions` **504**. Mailpit **0**. `email_send_events` **0**. There is still no inbox bell on the hub (Eddie page not reached: two `role=tab` named Activity — project lists vs issue details). Mention/assign HTML has no unsubscribe, From name **Survey** (not `Kal Voe — Survey`), and `mentionLinkOrigin` rewrites local origins to the hosted Survey app. Activity live-list was not re-timed this pass.

![Assigned, Discussion 0, no mail](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/08-olive-issue-assigned.png?raw=true)

![Mention template](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/e-survey-mention.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass26 (`notes.txt`, `result.json` `fn.assign`, shots `08`, `e-survey-mention`, `e-survey-assign`)

---

## Comment on Walkthu #1022

Pass 26, Walkthu `d16d60b2`. `/settings` (the company-invite Accept href) is **This page isn't here.** Settings still live at `/?section=settings`. Share on a walk is an export menu, not an inbox. No notification list on home. New issue filed for the 404 + company email. Delete-account RPC was not re-run.

![404](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass26/shots/18-walk-settings.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass26 (shots `18`, `16`, `e-walkthru-company-plain.png`)
