# Pass 77 — signing out, expired sessions, switching accounts

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Two throwaways only: **P77 Alpha** / **P77 Bravo** on **P77ZIG307e**. Did not use production. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin, or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref” in blockers. No Stripe. No account flag changes on real accounts.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local GoTrue JWT was **45 s** only for the mid-edit probe and is restored to **3600**.

No new GitHub issues. Comments on Survey #2180 (Walkthu stays signed in after Survey Sign out even after reload; Survey sibling tabs drop, Walk sibling tabs do not) and Survey #2531 (other browser still A after `logout?scope=global` at default 3600 s).

B never saw or wrote A's projects, walks, or issue titles. Leftover `localStorage` keys for A's extras are not shown in B's UI. IndexedDB did not keep A's document id after B signed in.

Throwaways wiped. Attest in `attest.json`.
