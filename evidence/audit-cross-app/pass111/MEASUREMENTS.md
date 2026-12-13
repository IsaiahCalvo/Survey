# Pass 111 — not-found and no-access screens

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600` (grant `expires_in` 3600 before and after). Mailpit `:18025` 200. Did not use the production ref. Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 name empty. Throwaway `P111ZIG307e` wiped (0 leftover users/projects). No Stripe. No real OAuth. No paid APIs. No real email.

Throwaway owner A, editor B, viewer C on hub `P111ZIG307e job`. Private project `P111ZIG307e private` (A only). Archived / deleted / purged Survey projects. Live / archived / deleted Walks. Live / expired / revoked Walk share tokens (secrets not in this folder). Guest links created then revoked/expired.

HTTP GET (no cookies) of `/nope`, `/project/xyz/garbage`, Walk `/shared/not-a-token`, Plot `?plot=nope.plt`: all **200** SPA shells. No native 404.

## What was fine

- Walkthru `/nope`, `/project/xyz/garbage`, expired share, revoked share, invalid share: **This page isn't here** + **Go home**. No name leak.
- Walkthru missing/malformed/SQL-looking walk id (signed-in): **Walkthrough not found** + **Go to Home**. No stack. Tables still exist after SQL-looking ids.
- Walkthru deleted walk: **Walkthrough not found**.
- Signed-out private / deleted Survey ids: Welcome back only. REST as C/anon on private project: `200 []`. No private name leak.
- Viewer C opening private project id: hub they belong to, **not** the private name.
- After C is removed, a navigation to the hub URL shows **No projects yet** (name gone). Walk of that hub walk: **Walkthrough not found** (generic).
- Plot `?plot=nope.plt` stayed on Home. Did not open a drawing.
- No retry loops. No raw stack traces. Back from Survey `/nope` returned to `/`.
- Walkthru `?project=` of a SQL-deleted Survey project: **Project not found** + **Go to Home** (see comment on Walkthu #1069).

## New vs already filed

See GitHub issues/comments from this pass. Screenshots in `shots/` match `captions.json`.
