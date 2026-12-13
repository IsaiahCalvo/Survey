# Pass 84 — Double-clicks, rapid repeated clicks, double submits

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`, Mailpit `:18025`). Throwaway **P84 Alpha** on **P84ZIG307e** (local stack only). Same-tick native `click()` loop (three times) on Create / Save / Duplicate / Sign in. Did not use production. Did not complete any real OAuth. Did not call any paid API (`paidHits` **0**). Did not send real email (Mailpit **0**, send-email stub **0** because Send invite never committed). Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin, or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Multi-user concurrency not retested (Passes 36 / 49). Harness was `/tmp/p84.mjs` plus `/tmp/p84b.mjs` (not product). Throwaways wiped. Leftover users/projects/walks **0**. JWT **3600**. P12Pass12Job still the only Plot job folder.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## What held

- Survey **Create project** triple-click → **1** row (`createProjectInFlightRef`, #1888 still holds).
- Survey **Enter twice** on a *second* Create project dialog → **+1** differently named project, not a clone of the first.
- Survey Documents **Duplicate** kebab → still **1** file and **1** storage object (menu offers Copy, not Duplicate).
- Plot **Create** triple-click → **1** `P84ZIG307eJob` folder. P12 listed, not opened.
- Plot **Duplicate Sheet** triple confirm → **1** extra tab (B2). Busy guard ate the rest.
- Plot rapid Undo/Redo → no crash; footer `Redo Duplicate Sheet`.
- Survey Sign in triple-click → landed signed in. Walk Sign in triple-click fired three `signInAction` POSTs then Home.
- Mailpit **0**. Production hosts aborted. No Vault / P13 / Sample / P19 writes.

## What broke

- Walkthru **New / Import → New document** triple-click → **3** `Untitled document` rows in `walkthru.walkthroughs` (same ~14 ms). UI shows three tabs. Picker `setBusy(true)` is React state, no ref, no `if (busy) return` before `newProjectWalk`.
- Survey **Create issue** triple-click → **3** `project_items` titled `P84ZIG307e ISS` (same ~10 ms). UI lists ISS-1 / ISS-2 / ISS-3. `createBusy` is React state, no ref (unlike Create project).

## Inconclusive (not filed)

- Survey **Send editor invite** — dialog opened; SQL `project_invites` stayed **0**. Button may not have committed React `emails` state. No duplicate invites, no mail.
- Survey PDF comment / Sign up — composer and Create account dialog never opened (caption mismatch; not cited).
- Survey issue **Archive** — overlay intercepted the kebab.
