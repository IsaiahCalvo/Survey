# Pass 131 — invited-member first run

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943d0` `:3000`, Kong `:54421`, Mailpit `:18025`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P131ZIG307e` / `e2e-p131-*` wiped to leftover **0**. No Stripe. No real OAuth (Google on Create account was not clicked). No paid APIs. No real email (Mailpit only, stayed **0**). No secret hunting. No account feature-flag changes on real accounts. Vault testers untouched.

Invite tokens and addresses were never posted. Local `/invite/` was used because `send-invite-email` is **503** and Mailpit never received a message (same transport as Pass 130). Brand-new users were not created through the captcha-gated signup; they were SQL-provisioned after the signed-out landing shot.

## Survey

| Surface | Result |
| --- | --- |
| Owner UI invite to a brand-new address | Send stuck on **Sending invite…**. Mailpit **0**. No delivery warning. SQL pending rows still listed (2 members · 9 pending). |
| Brand-new viewer, signed out `/invite` | **Sign in to continue** + **Create free account**. **No Decline**. |
| Create free account from invite | One Kal Voe account copy, Terms tick, **Continue with Google** (not clicked). No Turnstile widget on the dialog. |
| Signed-in brand-new viewer `/invite` | Home had **Open account menu**. `/invite` still **Sign in to accept this invite**. Pending redirect did not auto-open the invite. Shared job never listed. |
| New editor / existing viewer / editor / owner | Same **Sign in to accept** card after a successful home sign-in. No Welcome, no upgrade banner, no owner transfer. |
| Expired / revoked / already-used / wrong-account | Never reached those cards. Still **Sign in to accept**. |
| `?app=plot` invite | Header **Plot · Invite**. Body still **Sign in to accept**. Plot-on-your-computer copy never appeared. |
| Company invite Decline | Settings → Company shows **Decline** and **Join**. After Decline: toast **Invite declined.** Row **still shows Decline and Join**. DB `declined_at` set. |

## Walkthu

| Surface | Result |
| --- | --- |
| `/invites/…` signed out | **Join a Company**. Sign in to accept + Create account. Not a project-role invite. |
| `/invites/…` signed in | **Confirm your email before accepting this invite** for a local throwaway whose `email_confirmed_at` is set. Shared `organization_invites` has **no token column**; Walk queries `.eq("token")`. |
| Walk-share viewer first run | Shared walk is a **Documents** row. **Projects 0**. New / Import still in the header. No owner tour. |
| Walk-share editor first run | Same Documents desk. **Share / Members** not on this home. |
| Survey project invitee in Walkthu | Survey `/invite` never accepted, so this path could not grant suite access. Walk-share viewer desk does not name Survey. |

## Plot

| Surface | Result |
| --- | --- |
| Local home after Survey `?app=plot` | No Sign in control. **Recent** lists `P12Pass12Job` and throwaway `P131ZIG307e`. P12 was **not** opened. Jobs are on-disk, not from the Survey invite. |

## Protected / wipe

Eddie `editor`. Sample name `E2E Sample Project`. P19 `0` rows. Plot jobs after wipe: `P12Pass12Job` only. leftover `e2e-p131-*` **0**. JWT still **3600**.
