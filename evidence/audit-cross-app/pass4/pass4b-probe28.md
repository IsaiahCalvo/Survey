# Pass 4b probe 28 — Plot Sign out while Survey and Walkthru stay open

2026-12-07 ~10:20 UTC. Olive Owner. Official local e2e. HEADs Survey `ae1e379ef` / Plot `85c5d4a` / Walkthu `ea1562f`.

Plot Sign out **1545 ms**. Toast: “Signed out. Your job files stay on this computer.” Header becomes Sign in. Shared cookies `kv_sb_auth.0/.1` on `.kalvoe.com` are gone at once.

Survey and Walkthru **open tabs still look signed in**. Reload: Survey Welcome back (**3150 ms**), Walkthru Sign in page (**2594 ms**), Plot stays signed out (**4505 ms**).

Same “until reload” gap as #2180. No new issue. Survey-first session restored (cookies back, Olive on Survey, Plot shows e2e-owner, Walkthru home).
