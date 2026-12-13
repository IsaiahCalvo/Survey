# Pass 85 — Long idle, background tabs, sleep/wake

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway **P85 Alpha** on **P85ZIG307e**. Playwright clock (`toFake: Date`), `visibilitychange` hidden, CDP `Page.setWebLifecycleState` frozen/active. Local GoTrue `GOTRUE_JWT_EXP=30` for the run, restored to **3600**. Did not use production. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Sign-out / session switching not retested (Pass 77). Offline not retested. Harness was `/tmp/p85.mjs` plus `/tmp/p85b.mjs` (not product). Throwaways wiped. Leftover users/projects/walks **0**. JWT **3600**. P12Pass12Job still the only Plot job folder.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## What held

- Survey unsaved issue title through **80 s** CDP freeze (JWT **30 s**, remain **13 s** after thaw). Tab save wrote `P85ZIG307e frozen-save`. No Welcome back. Not 0 projects. Still signed in.
- Hidden 18 s (realtime grace) then shown: no extra WebSocket on resume (8 during hide, 8 after show). Hidden-idle title saved.
- Activity after an 8-hour Date-only clock jump still **2 mins ago** / **Today, 3:45 PM** — no “expired” chrome. The 60 s `timeAgo` tick did not fire in the wait.
- Walk recording through 20 s freeze: still Pause / Stop, timer 0:01 → 0:22. Stop kept the on-device recording (same as #1066).
- Plot freeze 15 s and 8-hour clock: green **Saved**. P12 listed, not opened. No Sign in.

## Not filed

- Freeze-then-save with a valid refresh token is still #2227’s *other* path (corrupt access token, no refresh). Comment only.
- Walk on-device recording after Stop is #1066; freeze did not add a new failure.
- Documents Last edited frames were blank; not cited.
- Hide/show listener counts were taken on a skeleton reload; inconclusive.
