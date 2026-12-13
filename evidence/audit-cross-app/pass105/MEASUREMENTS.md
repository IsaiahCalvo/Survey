# Pass 105 measurements

JWT env `GOTRUE_JWT_EXP=3600` at start and end. Password grant `expires_in=3600`.

## Silent refresh (expires_at forced past, refresh allowed)

- Remain before mutate: **3585 s**. After mutate: negative. After save: **3596 s**.
- `POST /auth/v1/token?grant_type=refresh_token` **200** once.
- SQL title **P105 SILENT**. n401 **0**. No Welcome back. No banner.

## Clock past 3600 s (Playwright `clock.install` + `fastForward(3700_000)`)

- Four refresh **200**s. ISS-2 SQL **P105 CLOCK**. n401 **0**. Still signed in.
- JWT config still **3600**.

## Issue draft + refresh 401

- Refresh **n=1**, status **401**. SQL stayed **P105 SILENT** (typed **P105 BLOCKED** not stored).
- Welcome back. **0 projects**. Toast: **Survey could not save that change. Cannot coerce the result to a single JSON object.**
- Re-sign-in lands on Files. Draft not retried. SQL still **P105 SILENT**.

## Issue draft + refresh tokens revoked in the local DB

- Refresh **400**. Same Welcome back + **0 projects**. Typed title gone. JWT still **3600**.

## Markup in progress (PDF open)

- PATCH annotation **401** `PGRST301` / no suitable key. SQL name still **P105 seed markup**. Extra annotation count **1**.
- Banner **Your sign-in expired** (edits safe on this device) **and** Welcome back over the PDF. n401 **2**.

## Background autosave (title filled, no blur)

- After ~6 s with refresh 401: Welcome back, **0 projects**, box empty. SQL still **P105 CLOCK**. Typed **P105 AUTOSAVE TYPING** lost.

## Large PDF upload

- Review dialog for `package2-rev4.pdf` (36 pages) still shows the owner chip after `expires_at` is gutted.
- Click Upload: toast **Couldn’t add the document to your account. Reload Survey and try again.** Welcome back. Documents SQL still **1|P105ZIG307e sheet** (no half-row).

## Walk stop + photo

- Open walk. Start still visible after revoke. Media count **0**. No auth 401 on the walk. Chip still **Up to date**. No sign-in prompt. Start then shows microphone-blocked (browser), not session-expired.

## Plot save

- Camera description **P105 EXPIRED SAVE**. Ctrl+S. `afterSave=true` in the `.plt`. Auth hits **0**. Chip **Saved**. Local job, no Survey JWT.

## Hygiene

- Redirect loops: none.
- Blank screen: none.
- 401 storm: one refresh 401 then dump, not a retry loop.
- Eddie editor on P13. E2E Sample Project. P19 empty name. Plot folder only **P12Pass12Job** after wipe. Leftover throwaway users/projects **0**.
