# Pass 88 — Strict browser privacy settings

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway **P88 Alpha** on **P88ZIG307e**. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Harness was `/tmp/p88.mjs` (not product). Throwaways wiped. Leftover users/projects/walks **0**. P12Pass12Job still the only Plot job folder.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## What held

- Baseline, Incognito, service workers blocked, and a uBlock-style tracker abort list: Survey sign-in reaches **P88 Alpha Synced · Pro**. Walkthru and Plot desks load. Tracker host `surveytool.app/api/analytics/track` was aborted; the UI did not break. Paid API hits **0**.
- Third-party cookies blocked: Survey still signs in (`sb-127-auth-token` in localStorage; cookie count **0** on localhost). Same as #2171 (shared cookies are production-host only).
- Site data cleared on close: Survey comes back to **Welcome back**, not a blank loop.
- QuotaExceeded on localStorage/sessionStorage/IndexedDB: Survey and Walkthru still sign in for that tab. No StorageFailureBanner.
- Firefox strict tracking protection and Playwright WebKit: Survey signs in. Plot **Saved**. Did not click Plot Sign in.
- Walkthru with throwing storage still shows the Sign in landing, then signs in. Plot desk stays up; the status line turns red (**The operation is insecure.** / sessionStorage access denied) instead of crashing.
- Chrome block-all-cookies: Walkthru stays on Sign in (clear). Plot desk still **Saved**.

## Filed

- Survey [#2574](https://github.com/IsaiahCalvo/Survey/issues/2574) — blank page when Chrome blocks all cookies; **Oops! Something went wrong** when localStorage throws SecurityError. Walkthru and Plot do not go blank.

## Not filed / comments

- Survey [#2171](https://github.com/IsaiahCalvo/Survey/issues/2171) — localhost still uses `sb-127-auth-token` localStorage, not `kv_sb_auth` cookies. Chrome “block all cookies” also denies localStorage and blanks Survey.
- Walkthu #1058 stroke save — not this theme.
- Analytics 503 (#1628, closed) — blocking the collector does not break the hub.
