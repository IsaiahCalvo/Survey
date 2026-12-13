# Pass 105 — session running out mid-work

Local e2e only. Throwaway user wiped. Vault testers untouched. JWT **3600** the whole time (never changed `GOTRUE_JWT_EXP`). Did not open the production ref or P12Pass12Job.

Survey `ea0896ff0` / Plot `2671aee1f` / Walkthu `e3d5943d0`.

Expiry methods (none of them change JWT config):

- Force `expires_at` in `sb-127-auth-token` and let supabase-js refresh.
- Playwright `page.clock.fastForward(3700s)`.
- Answer `POST /auth/v1/token?grant_type=refresh_token` with **401**.
- Revoke local `auth.refresh_tokens` / delete `auth.sessions` and gut the access token.

## What held

Silent refresh works when the refresh grant is still valid. Issue titles `P105 SILENT` and `P105 CLOCK` saved. No Welcome back. No 401 storm. Plot local Ctrl+S does not use Survey JWT and still writes the Camera description.

## What broke

When refresh cannot run, Survey hub dumps to Welcome back + **0 projects** and drops the typed issue title. The PDF page *does* show **Your sign-in expired** (keep-place banner) *and* Welcome back on top. A 6 MB Files upload toasts **Couldn’t add the document** and still blanks the list. Walkthu stays on the walk, still says **Up to date**, and never asks to sign in.

See `MEASUREMENTS.md` and `SHOTS.md`.
