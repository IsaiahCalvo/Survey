# Pass 120 — private windows and blocked or cleared storage

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`. JWT `3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project unchanged. P19 Camera pin 0 rows. Throwaway `P120ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting. Storage size (Pass 108) and session expiry (Pass 105) not re-run.

Boot-time blocked storage was already [#2574](https://github.com/IsaiahCalvo/Survey/issues/2574) (Pass 88). This pass adds mid-session `Storage.clearDataForOrigin` while a Create dialog was open, one store at a time.

## Boot / private window

| Condition | Survey | Walkthru | Plot |
| --- | --- | --- | --- |
| Fresh isolated context (incognito-like), waited for boot | Welcome back | Sign in landing | Landing. P12 listed not opened |
| CDP `Emulation.setDocumentCookieDisabled` | Welcome back (session is localStorage) | Sign in landing | Landing |
| localStorage / sessionStorage / IndexedDB throw `SecurityError` | **Blank dark page.** Console: `The operation is insecure.` No Oops banner this run | Sign in landing stays | Landing stays |
| IndexedDB.open only throws | (first-pass shot too early to claim) | Sign in landing | Landing |

CDP cookie-disable is **not** Chrome “Block all cookies” (that also denies localStorage and is #2574).

## Mid-session clear (Create dialog open)

Survey session lives in `localStorage` (`sb-127-auth-token`). Walkthru session on this local stack lives in a cookie (`sb-127-auth-token`). Plot job UI is in memory; `plot.session.v1` is sessionStorage.

| Clear | Survey | Walkthru | Plot |
| --- | --- | --- | --- |
| cookies | Stays signed in. Reload still signed in | **Half-signed-in** (chip + list still show). Reload → Sign in landing | Dialog stays if you do not click away |
| localStorage | **Half-signed-in** (chip + Create project + typed name). Reload → Welcome back. Typed name gone | Stays signed in through reload | Dialog stays |
| sessionStorage | — | — | Dialog and typed names stay |
| indexeddb / cache_storage / service_workers | No session change | No session change | No session change |

No app showed a “storage was cleared” or “you were signed out” banner. Unsaved Create project/walk is dropped on the reload that actually ends the session, with no warning.

`?testPdf` editor after IndexedDB clear stayed on “Opening clickable-link-test.pdf” — not Oops.

## Caption checks (kept evidence)

Only frames that match the file are in `captions.json`. First-pass Survey “reload blank” shots were a short wait, not a crash; they were not kept. Plot “Project name is required” after the first cookies clear was a harness click on Create, not the clear; not kept.

## What was fine

- Fresh Survey/Walk/Plot boot (waited) is Sign in / Welcome back, not blank.
- Survey cookie clear does not end the session (expected: token in localStorage).
- Walkthru localStorage clear does not end the session (expected: token in cookie).
- Plot Create Project survives sessionStorage and localStorage clear.
- JWT 3600. Protected rows untouched. Throwaways wiped.

## What went wrong

- Survey still blanks when storage throws SecurityError (#2574).
- Clearing the **session** store mid-edit leaves Survey (localStorage) and Walkthru (cookies) looking signed in until the next reload, with no message. New issue.
