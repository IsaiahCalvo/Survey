# Pass 80 — Page zoom and text size

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway **P80 Alpha** on **P80ZIG307e** (local stack only). Did not use production. Did not complete any real OAuth. Did not use real Microsoft or Google accounts. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, P19 Camera pin, or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Harness was `/tmp/p80.mjs` (not product). Throwaways wiped. Leftover storage/docs/walks **0**. JWT **3600**.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

Method: 1280×800 window at **200%** (640×400 CSS, `deviceScaleFactor: 2`) and **400%** (320×200 CSS, WCAG 1.4.10). Chrome persistent profile **minimum/default font 24px**. WCAG 1.4.12 text-spacing CSS (`line-height: 1.5`, `letter-spacing: 0.12em`, `word-spacing: 0.16em`).

First harness run left Survey signed out at 200%/400% (Welcome overlay intercepted **Sign in**, then Escape). Follow-up filled the already-open Welcome dialog: sign-in works at 200%; at 400% **Sign in** sits below the fold.

See `SHOTS.md` and `COMMENTS.md`.
