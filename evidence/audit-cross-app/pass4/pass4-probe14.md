# Pass 4 probe 14 — Walkthru sign-out while Survey and Plot stay open

Local e2e 2026-12-07 08:45 UTC. Survey-first session, then Walkthru avatar **Sign out**.

Walkthru goes to `/auth` **Welcome back**. `kv_sb_auth.0/.1` are gone immediately.

Open tabs, no reload: Survey still **Olive Owner** with 14 files. Plot still `e2e-owner@example.com` **Sign out** and the project list.

Reload: Survey **Welcome back**, 0 files. Plot **Sign in**, Local drawings only. Walkthru still signed out.

Same as #2180, now with Walkthru as the app that signed out. Cookies clear; open tabs do not. No new issue.
