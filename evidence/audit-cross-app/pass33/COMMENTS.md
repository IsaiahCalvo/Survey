# Pass 33 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `2790cd579`, Walkthu `d16d60b`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. Did not confirm Delete. Throwaway **P33ZIG307e** none left.

Skip comments that would only say “not retested.” Skipped Survey #2471, #2469, #2204 and Walkthu #1023 for that reason. `/settings` 404 is still Walkthu #1028 (short note below because the in-app path works).

---

## Comment — Survey #2497 (same account: Survey Pro, Walkthu Free)

Pass 33, local e2e. Olive Owner and Eddie Editor. Survey `2790cd579`, Walkthu `d16d60b`. Did not use production.

The chip split is not a label bug. The two apps read different sources.

Survey `AuthContext.resolveSubscriptionTier` calls RPC `my_effective_tier()`, then `user_subscriptions.tier` if status is `active` or `trialing`. Olive’s row is **pro / active**. RPC **200 `"pro"`** in **25 ms**. Hub chip **Synced · Pro**. Settings → Subscription marks **Pro $12** as **Current plan**.

Walkthu `accountPlanFromMetadata` reads JWT `app_metadata.account_plan`. Olive’s JWT has only `provider` / `providers`. Missing → **free**. Chip **Synced · Free**. Settings → Subscription marks **Free $0** as **Current** (2 active documents / 1 template). `POST /api/billing/suite-sync` on this stack: **200** `configured: false` in **95 ms**, so it never writes `account_plan`.

What that unlocks:

- Survey Pro: templates, excel export, OneDrive, sharing / live editing, unlimited projects and documents. Free: 1 project, 5 documents, 100 MB, templates locked.
- Walkthu Free: 2 active walks, 1 template. Pro: unlimited.

Olive can use **E2E Doors** in Survey. Eddie Survey Templates: **Templates are part of Pro** / **Saving needs Pro**. Olive Walkthu has **1** active walk, so the Free 2-walk cap does not fire yet; **New / Import** still opens. Walkthu Templates **0**; **New template** is offered (Free allows 1). Plot has no Kal Voe plan.

A Survey Pro seat does not turn on Walkthu Pro. A Walkthu Free seat cannot use Survey templates. Eddie Free can still be **editor** on Olive’s P13 (collab, not his plan).

![Survey Subscription, Current Pro](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/14-olive-survey-subscription.png?raw=true)

![Walkthu Subscription, Current Free](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/51-walk-subscription.png?raw=true)

![Eddie Templates are part of Pro](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/20-eddie-survey-templates.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass33 (`MEASUREMENTS.md` §1)

---

## Comment — Survey #2491 (export/delete still time out; Auth cascade would drop Eddie from P13)

Pass 33, local e2e. Olive Owner. Did **not** confirm Delete on a vault tester. Survey `2790cd579`, Walkthu `d16d60b`. Did not use production.

Download my data **4082 ms** → **We couldn't reach the server. Check your connection and try again.** `export-account` **8001 ms** timeout. `delete-account` **8002 ms** timeout. Same as this ticket.

New for Eddie: if Auth delete ever returned 200, Olive’s projects CASCADE (`projects.user_id`) and `project_collaborators.project_id` CASCADE, so **Eddie Editor** would lose P13 in the same delete. His own login would stay. Plot `.plt` files stay on disk. `delete_account_owned_rows` still does not touch walks; `walkthru.walkthroughs.owner_id` CASCADE would only run if the Auth user actually went. Survey delete copy still names documents, projects, photos and audio — not walks, Plot jobs, or people she shared with. Walkthu delete copy names personal content and Company. `prepare_account_deletion` is still missing.

Olive still owns 3 projects, 4 documents, 7 `project_items`, 1 active walk. P13 Eddie left as editor.

![Survey export fail](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/31-survey-download-result.png?raw=true)

![Survey delete copy](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/32-survey-delete-dialog.png?raw=true)

![Walkthu delete, no ZIP](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/52-walk-delete.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass33 (`MEASUREMENTS.md` §2)

---

## Comment — Walkthu #1022 (Survey sign-out kills GoTrue at once; Walkthu Home stays painted)

Pass 33, local e2e. Olive. Walkthu `d16d60b`. Did not use production. Did not re-run delete.

Survey Sign out is global. After Survey + Walkthu sign-in there were **2** `auth.sessions`. After Survey Sign out (**512 ms**) there were **0**. Walkthu’s cookie `GET /auth/v1/user` failed in **52 ms** (`session_not_found`). Refresh **38 ms** (`refresh_token_not_found`). Access JWT would have lasted ~**3600 s** if the session row had stayed.

Walkthu Home still showed **e2e-owner Synced · Free** after reload (**1981 ms**), with the document list, while sessions stayed **0**. **Open** on Untitled walkthrough then failed in **1631 ms**: **Couldn't load walkthrough** / **The request failed. Try it again.**

GoTrue is dead on the next API call. The signed-in chrome is a stale cookie until a walk load hits the server.

![Walkthu Home still signed in](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/70-walk-stale-after-global-out.png?raw=true)

![Open walk after revoke](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/71-walk-open-after-stale.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass33 (`MEASUREMENTS.md` §3)

---

## New issue — Walkthu (Home stays signed in after every GoTrue session is gone)

**Repo:** IsaiahCalvo/Walkthu
**Title:** `[Audit-CrossApp] Sign out in Survey clears every session; Walkthu Home still looks signed in until a walk load fails`

**Body:**

Pass 33, local e2e. Olive Owner. Walkthu `d16d60b`, Survey `2790cd579`. Did not use production.

**Steps**
1. Sign in to Survey and Walkthu as Olive in two browsers. Count `auth.sessions`.
2. Survey account menu → Sign out. Time it. Count sessions again.
3. Call `GET /auth/v1/user` with Walkthu’s cookie access token. Reload Walkthu Home. Open a walk.

**What went wrong**
Survey Sign out is global. Sessions went **2 → 0** in **512 ms**. Walkthu’s access token then failed in **52 ms** (`session_not_found`). Refresh **38 ms** (`refresh_token_not_found`).

Walkthu Home still painted **e2e-owner Synced · Free** and the document list after reload (**1981 ms**). Sessions were still **0**. Opening Untitled walkthrough failed in **1631 ms**: **Couldn't load walkthrough** / **The request failed. Try it again.** Plot has no suite session.

Sister of #1022 (Walkthu left signed in). This pass timed the GoTrue revoke and the first failed walk load.

![Home still signed in](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/70-walk-stale-after-global-out.png?raw=true)

![Couldn't load walkthrough](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/71-walk-open-after-stale.png?raw=true)

**Expected**
After another Kal Voe app signs the person out globally, Walkthu Home should send them to sign-in on the next load, not keep the hub up until they open a walk.

**Recommended fix**
On boot and on Home reload, `getUser()` against GoTrue (not only the cookie). If `session_not_found`, clear the cookie and redirect `/auth`.

**Severity**
medium. A shared computer looks signed in after Survey Sign out. The walk itself already fails.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass33 (`MEASUREMENTS.md` §3, shots `42`, `70`, `71`)

---

## Comment — Walkthu #1028 (`/settings` still 404; account menu Settings works)

Pass 33, local e2e. Walkthu `d16d60b`. Did not use production.

`/settings` still shows **This page isn't here.** Account menu **Settings / Account** and `/?section=settings` open the Settings overlay (General, Subscription, Delete this account). Company invite Accept still points at the 404 if that href has not changed.

![`/settings` 404](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/16-olive-walk-settings.png?raw=true)

![`/?section=settings` works](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass33/shots/50-walk-section-settings.png?raw=true)
