# Pass 46 — session lifetime

Local e2e only. Olive Owner (Vault tester). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on :5174. Did not open live Plot Sign in or the production ref. Throwaway **P46ZIG307e**. Harness patches were not applied to product trees. Kong `:54421`. Local GoTrue was recreated with `GOTRUE_JWT_EXP=45` for the run, then restored to `3600`. Vault password was changed through `begin_auth_change('password')` + `PUT /auth/v1/user` and restored. Olive login after restore: **200 `expires_in=3600`**. Protected projects were not touched.

## Timings

| Step | ms |
| --- | --- |
| Survey sign-in (Olive, first) | 2420 |
| Survey sign-in B / A (first pass) | 2355 / 2315 |
| Walkthu sign-in | 1067 |
| Survey visible idle (JWT 45s) | **56539** |
| Survey hidden-idle (document.hidden polyfill) | **59308** recover 2508 |
| Survey CDP freeze idle | **55006** thaw |
| Survey UI Sign out (3 tabs, Open account menu → confirm) | **7034** |
| `POST /auth/v1/logout?scope=global` | **96**, status **204** |
| Wait on other browser after logout | 8000 |
| `begin_auth_change` + `PUT /user` password | **206** (begin 204, put 200) |
| Wait on other browser after password | 8000 |
| Walkthu Sign out (Account menu → menuitem) | **3792** |
| Plot home load | <1s (no Sign in) |

JWT remaining after Survey sign-in: **44s** (`sb-127-auth-token`). After visible idle save: remain **15s** then refresh. After CDP thaw: remain **43s**. After restore: **3600**.

## Survey — idle past a 45s JWT, mid-edit

Olive had ISS-1 open (`P46ZIG307e issue`) and the title filled.

| Case | Wait | Refresh | SQL after Tab | Welcome back | Still Olive | 0 projects |
| --- | --- | --- | --- | --- | --- | --- |
| Visible idle | 56.5s | 61 hits, last **200** | `P46ZIG307e visible-idle` saved | no | yes | no |
| `document.hidden` polyfill | 59.3s | still 200s while “hidden” | `P46ZIG307e hidden-idle` saved | no | yes | no |
| CDP `Page.setWebLifecycleState=frozen` 55s then active | 55.0s | remain 43 after thaw | `P46ZIG307e frozen` saved | no | yes | no |

Silent refresh held the session. Work was not lost. The list did not go blank. That is **not** Survey #2227 (that ticket is a corrupt/expired cookie with no refresh). Playwright `visibilitychange` did **not** stop supabase-js timers; CDP freeze did pause the tab, and thaw still refreshed.

## Survey — 3 tabs, same browser, Sign out mid-unsaved rename

Tab 1 had the project header **P46ZIG307e unsaved-tab** with **Cancel / Save** live. Tabs 2 and 3 were hub. Sign out via **Open account menu** → **Sign out** → confirm danger, **7034 ms**.

All three tabs dropped to **Welcome back** over **Projects 0 projects / No projects yet**. `localStorage` session gone (`remain` null). SQL project name still **P46ZIG307e proj** — the unsaved header was discarded, no leave-confirm. Same-origin tabs **do** sign out together (storage + reload). Distinct from Survey #2180 (other *apps* until reload).

## Survey — two browsers, `logout?scope=global`, then password

Context A and B both Olive. B had ISS-1 titled **P46ZIG307e after-logout**.

1. `POST /auth/v1/logout?scope=global` with A’s access token → **204** in 96 ms.
2. After 8 s, B still **Olive Owner**, remain **36**, `hasAccess` true. Refresh log: several **200** then one **400**. Tab on the title still **saved** SQL `P46ZIG307e after-logout`. No Welcome back.
3. Password change as A: `begin_auth_change('password')` **204**, `PUT /auth/v1/user` **200** in 206 ms. After 8 s B still Olive, remain **24**. Vault password restored (`loginTemp` 200, put-back 200).

A SQL wipe of `auth.refresh_tokens` in the first harness (45 → 0) also left B signed in (remain 45, refresh 200). Admin `PUT` password without `begin_auth_change` is **500** `account_change_needs_the_person`. Admin `/admin/users/:id/logout` is **404** on this GoTrue.

## Walkthu — idle and Sign out in another tab

Visible idle 55.3 s and hidden idle 57.9 s: refresh **200**, walk still **Start** on the empty throwaway, no Welcome back. Cookie storage (remain null in `localStorage`).

Sign out on Home (**Account menu** → Sign out, **3792 ms**): tab 1 **Welcome back**. Tab 2 (open walk) stayed on **Start** with toast **Some walkthrough content didn't load**. No re-sign-in. `signOutAction` calls `signOut()` then `redirect("/auth")` only on the submitting tab.

## Plot

`:5174` landing: **New Project**, Open…, RECENT **P12Pass12Job · P12Pass12Plot.plt**. Sign in button **false**. Did not click Sign in. Did not open the production ref. Same as Survey #2201 / Plot #897. No JWT idle to run.

## Protected / cleanup

Throwaway projects **0**, throwaway walks **0**. P13 Eddie still **editor**. E2E Sample Project intact. P19 pin **P19 Camera pin**. `GOTRUE_JWT_EXP=3600`. Olive password grant **200 expires_in=3600**.
