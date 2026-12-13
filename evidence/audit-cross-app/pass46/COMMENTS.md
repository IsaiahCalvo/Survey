# Pass 46 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner (Vault tester). Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P46ZIG307e** none left. Local GoTrue JWT was 45s for the run and is restored to 3600. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 45. Skipped Survey #2526 (keyboard Sign out) and Plot #897 / Survey #2201 (same landing as Pass 45, nothing new).

---

## New issue — Survey

**Title:** [Audit-CrossApp] logout?scope=global and a password change leave the other browser signed in; it still saves

**Labels:** audit

**Body:**

**Severity:** high

Pass 46, local e2e. Olive Owner on throwaway **P46ZIG307e proj**. Survey `ea0896ff0`. Local GoTrue `GOTRUE_JWT_EXP=45` for the run (restored to 3600). Did not use production. Vault testers only.

**Steps**
1. Sign in as Olive in two Chromium contexts (two browsers).
2. In B, open an issue and type a new title. Do not leave the field.
3. From A, `POST /auth/v1/logout?scope=global` with A’s access token (or Sign out in A).
4. Wait 8 s (JWT is 45 s, so auto-refresh is already running). Tab the title in B.
5. From A, `begin_auth_change('password')` then `PUT /auth/v1/user` with a new password. Wait 8 s on B.

**What went wrong**
Logout returned **204** in 96 ms. B stayed **Olive Owner**, remain 36 s, and SQL saved **P46ZIG307e after-logout**. Refresh log: several **200** then one **400**; the UI never showed Welcome back. The same B session stayed Olive after the password change (remain 24 s). A SQL wipe of `auth.refresh_tokens` (45 → 0) in the first harness also left B signed in.

Same-browser Survey tabs *do* drop together (see #2180 comment). This is the other browser, after the auth server said global logout.

Admin `PUT` password without `begin_auth_change` is **500** `account_change_needs_the_person`. Admin `/admin/users/:id/logout` is **404** on this GoTrue.

**Expected**
The other browser refreshes, gets a clear re-sign-in, and does not write the in-progress edit. A password change revokes other sessions.

**Recommended fix**
Make `signOut({ scope: 'global' })` revoke every refresh token / session for that user, and subscribe the other tab to a failed refresh with Welcome back instead of a quiet 400. On password change, revoke other sessions (or document that local GoTrue will not).

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass46 (`MEASUREMENTS.md`)

![Other browser still Olive after logout, title saved](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/survey-ctxB-after-logout.png?raw=true)

![Still Olive after password change](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/survey-ctxB-after-password.png?raw=true)

---

## Comment — Survey #2227 (short JWT idle / freeze now silent-refreshes; list does not blank)

**Body:**

Pass 46, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Local GoTrue JWT **45 s** (restored to 3600). Throwaway **P46ZIG307e**.

This ticket’s blank list was a corrupt/expired cookie with no refresh. On a *valid* session with auto-refresh:

- Visible idle **56.5 s**, 61 refresh hits, last **200**. Title **P46ZIG307e visible-idle** saved. Still Olive. Not 0 projects.
- CDP freeze **55.0 s** then thaw: remain **43 s**. Title **P46ZIG307e frozen** saved. Still Olive.
- Playwright `document.hidden` did **not** stop timers (still 200s while “hidden”).

Coming back mid-edit did not lose the issue title and did not show Welcome back. So #2227 is still the broken-cookie path, not “JWT ran out and supabase-js failed to refresh.”

![After 56.5 s idle: title saved, still Olive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/survey-visible-idle.png?raw=true)

![After 55 s CDP freeze: title saved](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/survey-cdp-freeze.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass46 (`MEASUREMENTS.md`)

---

## Comment — Survey #2180 (Survey same-browser tabs now drop; Walk other tab and a second browser do not)

**Body:**

Pass 46, local e2e. Olive Owner. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Did not open live Plot Sign in or the production ref. JWT 45 s for the run.

**Survey, 3 tabs, one browser.** Tab 1 had **Cancel / Save** on **P46ZIG307e unsaved-tab**. Sign out (Open account menu → confirm) **7034 ms**. All three tabs went to **Welcome back** over **0 projects**. Session `remain` null. SQL name still **P46ZIG307e proj** (unsaved header discarded, no leave-confirm). Same-app Survey tabs *do* drop together. This ticket’s “other app until reload” still stands; we did not open Plot.

**Walkthu, 2 tabs, one browser.** Home Sign out **3792 ms** → Welcome back on that tab. The open walk tab stayed on **Start** with **Some walkthrough content didn't load**. No re-sign-in. `signOutAction` redirects only the submitting tab.

**Second Survey browser** after `logout?scope=global` is a separate issue (auth server 204, other browser still saves).

![Tab 1 Welcome back after Sign out](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/survey-tab1-signed-out.png?raw=true)

![Tab 2 also Welcome back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/survey-tab2-after-signout.png?raw=true)

![Walk tab 1 Welcome back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/walk-tab1-signout.png?raw=true)

![Walk tab 2 still Start, load-fail toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass46/shots/walk-tab2-after-signout.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass46 (`MEASUREMENTS.md`)
