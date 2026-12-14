# Pass 130 — rate limits and rapid repeated actions

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943d0` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P130ZIG307e` / `e2e-p130-*` wiped to leftover **0**. No Stripe. No real OAuth. No paid APIs. No real email (Mailpit only). No secret hunting. One user going fast (not two-user concurrency, not double-click).

Local GoTrue (non-secret): `GOTRUE_RATE_LIMIT_EMAIL_SENT=360000`, `GOTRUE_SMTP_MAX_FREQUENCY=1s`, `GOTRUE_RATE_LIMIT_VERIFY=30`. No `GOTRUE_RATE_LIMIT_SIGN_INS` printed. HTTP 429 count this pass: **0**.

## Survey

| Surface | Result |
| --- | --- |
| 50 sequential REST `project_items` | **50 × 201 in 255 ms**. No 429. |
| 20 parallel REST `project_items` | **20 × 201 in 56 ms**. No 429. DB 70. |
| Issues UI vs DB after reload | Chip **Unstarted 70**; list shows ISS-70… ISS-57 on screen. |
| 50 UI New issue (dialog, extra force-clicks while Creating) | **50 dialogs / 50 DB in 28 s**. Extra submits while Creating did not duplicate. |
| Rename 30× (Enter each time) | UI and DB both **P130-ren-29**. Last write wins. |
| 40 Unstarted toggles | Loop missed the chip (`Unstarted 70` ≠ exact `Unstarted`). No freeze. |
| 40 tab switches | 2 documents in DB; **one tab** stayed open. No freeze. |
| 40 Ctrl+S | **0 toasts**. No freeze. Toast cap (max 4) not stressed. |
| Invite + 20 Resend | **1** `project_invites` row. Mailpit **0**. No rate-limit sentence. Send uses `send-invite-email` edge function, not GoTrue SMTP. |
| 20 sign-in/out cycles | All **ok**. No 429. No limit sentence. |

## Walkthu

| Surface | Result |
| --- | --- |
| 50 New document mashes | **1 extra walk** (1 → 2). First create navigates to the empty walk; later Home clicks do not land. |
| 20 parallel REST `walkthroughs` | **20 × 201 in 42 ms**. DB 22. No 429. |

## Plot

| Surface | Result |
| --- | --- |
| First Add Sheet loop | Missed `[data-add-sheet]`; still B1 / Sheet 1 of 1 / Saved. |
| 50 forced Add Sheet | **50 clicks → 48 new sheets** (B1–B49, Sheet 49 of 49). **2 clicks dropped** while `state.busy` (`addSheet` returns with no toast). UI tabs match on-disk JSON. Saved, not stuck. |
| 40 Ctrl+S | Stays **Saved**. |

## Protected / wipe

Eddie `editor`. Sample name `E2E Sample Project`. P19 `0` rows. Plot jobs after wipe: `P12Pass12Job` only. leftover `e2e-p130-*` **0**. JWT still **3600**.
