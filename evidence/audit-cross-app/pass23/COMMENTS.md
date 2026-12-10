# Pass 23 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Local e2e only. Olive Owner plus throwaway P23 Free. Vault testers and E2E Sample Project left intact. Local plan mocks only; no real Stripe.

---

## New issue — Survey (Documents search ignores project and issue names)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Documents search matches file name and tags only — project and issue names miss`

**Body:**

Pass 23, local e2e. Olive Owner, P13. Survey `c27c2d7c6`. Did not use production.

**Steps**
1. Open Home → Documents. Four files are listed; two sit in **P13 Audit 240566**, including `Untitled walkthrough.pdf`.
2. Type `P13` in Search documents (Ctrl K). Count rest / auth / functions requests while typing.
3. Type `ISS-11` (an issue on that project).
4. Type `Untitled walkthrough`.
5. Switch to Projects and search `P13`, then `ISS-11`. Open P13 → Issues and search `ISS-11`, then `Untitled walkthrough`.

**What went wrong**
Documents search is name + tags only (`matchesHomeSearch`). `P13` and `ISS-11` both show **No documents match your search** (0 extra API). The same files appear when searching the file name `Untitled walkthrough` (1 file, 0 API). Projects search finds `P13` by project name (1 project) and misses `ISS-11`. Issues search finds `ISS-11` (`P22 OLIVE-WIN`) and misses the walk name. There is no suite-wide search.

![Documents P13 miss](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass23/shots/16-survey-search-p13.png?raw=true)

![Documents ISS-11 miss](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass23/shots/17-survey-search-iss.png?raw=true)

![Documents Untitled hit](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass23/shots/17b-survey-search-untitled.png?raw=true)

**Expected**
Typing a project name or an issue key on Documents should list the files in that project, or the empty state should say search is file name and tags only. One hub search should not need three different boxes.

**Recommended fix**
Include `project.name` (and optionally issue keys) in `matchesHomeSearch`, or keep the Documents box honest in the empty copy. Do not invent a cross-app index until Walkthru and Plot search the same names (#2244).

**Severity**
medium. A person looking for “the P13 set” or “ISS-11” on Home gets an empty list even though the files are there.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass23 (shots `16`, `17`, `17b`, `18c`, `18d`, `19`, `20`, `MEASUREMENTS.md`)

---

## New issue — Survey (Download my data unreachable; collector omits walks and issues)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Download my data cannot reach export-account; zip would omit walks, issues, and suite links`

**Body:**

Pass 23, local e2e. Olive Owner. Survey `c27c2d7c6`. Did not use production.

**Steps**
1. Settings → General → Download my data.
2. Probe `POST …/functions/v1/export-account` on the local stack.
3. Read `collectRows` in `supabase/functions/export-account/index.ts`.

**What went wrong**
The UI waited **18,008 ms**, then **We couldn't reach the server. Check your connection and try again.** No zip downloaded. The function probe timed out at **8,003 ms** (same class as delete-account on this stack, #2469).

Even if the function ran, `collectRows` has projects, documents, annotations, survey sessions, collaborators, and billing rows. It has **no** `walkthroughs`, **no** `project_items`, **no** `project_walkthroughs`. Copy says “documents, annotations, survey photos and audio, and account details.” Linked Walkthru walks and Survey issues would not be in the zip. Plot jobs are not in this account at all (#897).

![Export unreachable](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass23/shots/27-survey-export-result.png?raw=true)

**Expected**
Download my data returns a zip of everything the person owns in Survey, or a clear error that names the missing function. The zip should include issues and the Walkthru / Plot links that Settings already shows on the project, or the copy should say those live in the other apps.

**Recommended fix**
Serve `export-account` on the local functions stack (same as `delete-account` in #2469). Add `project_items` and `project_walkthroughs` (and walk ids) to `collectRows`, or change the Settings sentence so it does not promise a full account dump.

**Severity**
high for portability. The button is in Settings and cannot finish here; the collector would still drop issues and suite links.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass23 (shots `26`, `27`, `MEASUREMENTS.md`)

---

## New issue — Walkthu (no account export)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Settings has no Download my data; a person cannot export their walks`

**Body:**

Pass 23, local e2e. Olive Owner. Walkthu `29e3048`. Did not use production.

**Steps**
1. Sign in. Open Settings.
2. Look for Download my data, export account, or a zip of owned walks.
3. Compare to Survey Settings → Your data.

**What went wrong**
Settings is General / Nodes / Capture & Audio / Connected services / Subscription. General is profile, share defaults, and sessions. There is no account export. A person who owns walks cannot take them with them from this app. Survey’s Download my data also would not include those walks (see the Survey export issue). Plot has no account.

![Walkthru Settings, no export](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass23/shots/28-walk-settings-no-export.png?raw=true)

**Expected**
A Download my data control that returns owned walks (and the Survey / Plot links on them), or copy that Walkthru does not export an account yet.

**Recommended fix**
Add an account export, or hide the promise until one exists. Do not route through Survey’s `export-account` until that collector includes walkthrough rows.

**Severity**
medium. Portability is missing on the Walkthru side of the same account.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass23 (shot `28`, `MEASUREMENTS.md`)

---

## Comment — Survey #2211

Pass 23 retest on Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Still open. Same Olive, local mocks only, no real Stripe.

Olive: Survey `user_subscriptions` is `pro|active`, Auth `app_metadata.account_plan` is empty. Hub **Synced · Pro**. Walkthru hub **Synced · Free**, Settings Current plan **Free**, copy **2 active documents / 1 template**. Plot landing has no sign-in and no plan (`24-plot-home.png`).

Caps still fire on each app’s own store. Throwaway P23 Free: Survey second project toast **You've reached the limit of 1 project on the Free plan** (`07-free-project-cap.png`). Walkthru third upload **Free accounts are limited to 2 active documents** in **4,040 ms**; SQL stayed at 2 walks (`10-free-walk-cap.png`).

Local mock of a plan change (not Stripe): `UPDATE user_subscriptions SET tier='pro'` → Survey **Synced · Pro**, Walkthru still **Synced · Free** (`11`, `12`). Then GoTrue admin `app_metadata.account_plan=pro` → Walkthru after re-login **Synced · Pro**, Settings Current **Pro** (`13`, `14`). Survey stayed Pro from the table. The two stores do not read each other.

`create-checkout-session` on this stack timed out at **8,000 ms**. Company on Pro is still **Start a company workspace** (Enterprise copy); seats were not purchased.

This is the same split as filed. #1678 (suite vs per-app pricing) is already closed; the runtime split is this issue.

---

## Comment — Survey #2244

Pass 23 retest. Still open.

Walkthru Search documents: `P13` and `ISS-11` → **No documents match** (**0** extra API, ~832 ms / ~715 ms). `Untitled` → 1 of 1 (`21`, `22`, `23`). Plot landing has no search field; RECENT lists `P12Pass12Job · P12Pass12Plot.plt` only (`24`).

Survey Documents also misses `P13` / `ISS-11` (new sibling issue). Projects search *does* find `P13` by project name. There is still no way to find a Survey file or issue from Walkthru or Plot.

Typing on the already-loaded Walkthru hub cost **0** extra HTTP. That is `filterHomeWalkthroughs` on the in-memory list (1 document). Walkthu #840 (up to 100 list RPCs when Home has to page to search) did not fire on this 1-document hub.

---

## Comment — Survey #2469

Pass 23 did not re-click Delete account. `export-account` on the same local functions stack timed out at **8,003 ms**; Download my data showed the unreachable-server banner at **18,008 ms**. Same missing-function class as `delete-account` 504. New Survey export issue covers the zip contents.

---

## Comment — Survey #2468

Pass 23 did not retest Activity. No new evidence. Stays as filed in Pass 22.

---

## Comment — Survey #2454 / #2457

Pass 23 did not retest live or offline edits. No new evidence.

---

## Comment — Walkthu #1022

Pass 23 did not re-run delete. Settings still has no inbox. It also has no Download my data (`28-walk-settings-no-export.png`). Notifications copy was not re-opened this pass. New Walkthu export issue is the portability half of the same Settings gap.

---

## Comment — Walkthu #1012

Pass 23 did not send a transfer. Local Survey and Walkthru still keep separate sessions on localhost. Not retested.

---

## Comment — Walkthu #840

Pass 23 typed in Home search on Olive’s 1-document hub. Extra rest / auth / functions while typing: **0**. Client filter on the already-loaded list. The 100-batch scan in the list model did not run for this library size. The cap in #840 still matters once Home has to page to search; it is not the cost of keystrokes on a hub that already has its rows.

---

## Comment — Plot #897

Pass 23: Plot still has no account, no plan, no search, and no export. Landing is **New Project / Open… / RECENT** (`24`, `29`). Jobs stay the machine folder. A Survey or Walkthru plan change cannot apply here, and Download my data cannot include `.plt` files.

---

## Timings over 3 s

- olive-survey-in: 3568 ms
- free-third-walk-upload: 4040 ms
- create-checkout-session-probe: 8000 ms (TimeoutError)
- export-account-probe: 8003 ms (TimeoutError)
- survey-download-my-data: 18008 ms (banner, no zip)
