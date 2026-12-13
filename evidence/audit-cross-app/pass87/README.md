# Pass 87 — Touch gestures and stylus

Local e2e only (`127.0.0.1:5173` / `:3000` / `:5174`, Kong `:54421`). Throwaway **P87 Alpha** on **P87ZIG307e**. JWT stayed **3600**. Did not use the production ref. Did not complete any real OAuth. Did not call any paid API. Did not send real email. Did not touch Vault testers, P13 membership (Eddie stays editor), E2E Sample Project, or open P12Pass12Job. Did not click live Plot Sign in. Wrote “production ref”. No Stripe. No account flag changes on real accounts. Harness was `/tmp/p87.mjs` plus `/tmp/p87b.mjs` (not product). CDP `Input.dispatchTouchEvent` (pinch / two-finger pan / long-press) and `Input.dispatchMouseEvent` `pointerType: pen`. Viewports iPad 1024×1366, iPad 820×1180, iPhone 390×844. Throwaways wiped. Leftover users/projects/walks **0**. P12Pass12Job still the only Plot job folder.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

See `SHOTS.md` and `COMMENTS.md`.

## What held

- Survey iPad: **Open file** loads the letter PDF at **145%**. Two-finger pinch-out zooms the canvas to **387%** (page box 888×1149 → 2368×3064). `visualViewport.scale` stayed **1**. Chrome (Home, tab, rails) did not grow. No browser text selection. Edge swipe did not change the URL.
- Survey iPad long-press on the sheet opens the **Page 1** menu (Paste in place / Select all on page / Set page scale / Insert page / Copy or move page / Rotate or mirror page / Delete page). Same as #2460. `getSelection()` empty.
- Survey one-finger drag after pinch left no extra ink (page still 387%). Pen `pointerType` stroke also left no visible mark.
- Walkthru pinch zooms the plan, not the browser page: iPad rail **256%**, iPad mini **198%**, `visualViewport.scale` **1**. Phone pinch also enlarges the letter PDF (no percent chip).
- Walkthru iPad two-finger pan moves the sheet (page top 119 → −25; PAGE2 peeks). One-finger drag with Draw armed toasts **Couldn’t save that stroke. Try again.** on iPad, iPad mini, and phone (same save path as #1058).
- Walkthru iPad long-press opens **Paste here / Insert page / Duplicate page / Rotate page / Delete page**. No browser text selection.
- Plot: **Add Sheet** then PDF drop places the underlay on **B1**. Viewport HUD **Viewport · Esc leaves**. **Saved**. No Sign in. P12 listed, not opened.
- Plot phone pinch zooms the sheet (rail **28%**, page box 491×635). `visualViewport.scale` **1**. iPad pinch while Viewport is armed left sheet zoom at **100%** (paper 344×445; left 415 → 275).
- Plot sheet long-press opened no menu. Edge swipe did not change the URL.

## Filed

None. Comments only.

## Not filed / comments

- Walkthu [#1058](https://github.com/IsaiahCalvo/Walkthu/issues/1058#issuecomment-7675994301) — finger Pen drag on the letter PDF still **Couldn’t save that stroke** (iPad, iPad mini, phone).
- Survey [#2460](https://github.com/IsaiahCalvo/Survey/issues/2460#issuecomment-7675994300) — throwaway iPad long-press still **Page 1**; Walkthru iPad long-press now the same Insert/Delete page menu.
- Survey [#2548](https://github.com/IsaiahCalvo/Survey/issues/2548#issuecomment-7675994296) — phone tap and `?document=` stay on Documents; there is no **Open file** at 390.
