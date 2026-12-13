# Pass 94 — email content and links (local Mailpit)

Local e2e only. Throwaway users wiped. Vault testers not deleted. P13 Eddie stays editor. P12Pass12Job not opened. No Stripe. No production writes. JWT `GOTRUE_JWT_EXP=3600` at start and after unwire.

## Stack

- Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`
- Kong `:54421`. Survey `:5173`, Walkthu `:3000`, Plot `:5174`
- Mailpit `p26-mailpit` UI `:18025` SMTP `:11025`
- GoTrue SMTP user/pass required for Auth mail. `GOTRUE_MAILER_OTP_EXP=3600`. Harness reverted. Autoconfirm restored `true`. SMTP host empty after unwire.

## Triggered (Mailpit total 18)

Auth (live GoTrue): confirm signup, reset password, magic sign-in link, invite, confirm new email (two copies). Email-change API also returned 500 after the two mails landed.

App (same HTML the functions build, posted through a local fake-Brevo into Mailpit because the edge worker was `BOOT_ERROR` after a restart): document invite/share/permission/access-removed/company, Walkthru walk + company, Plot invite, mention, assign, security alert, Walkthu company fallback (`Walkthrough` + `/settings`).

No digest sender exists in the three repos.

## Checks

| Check | Auth (live) | Suite templates | Mention/assign | Walkthu fallback |
|---|---|---|---|---|
| Subject / From | Kal Voe / Confirm, Reset, Your sign-in link, You've been invited | Kal Voe — Survey / Walkthru / Plot | From **Survey** | From Walkthru, subject **Walkthrough** |
| Branding | Unbranded GoTrue HTML. Staged Kal Voe templates exist on disk and name Survey, Walkthru and Plot | Wordmarks match the app | Survey gold `#8b6500` | Unstyled |
| Names | No `{{placeholders}}` in live Auth | Names filled | Names filled | Company name filled |
| Links | Local verify on Kong, redirect Survey | `127.0.0.1` kept for service-style send. `pinLinkToApp` rewrites `127.0.0.1` to production ref; `localhost` is allowed | Mention/assign always production ref | `/settings` (404) |
| Expiry | OTP 3600s; default HTML does not say so. Staged recovery/magic say one hour | Document invite “7 days” | none | none |
| Plaintext | Yes (GoTrue) | Mailpit derived from HTML; send-email sends html only | same | explicit textContent |
| Dark / mobile | Default HTML is tiny | Dark CSS present; gold vs coral | gold | none |
| Unsubscribe | none | none | none | none |

Signup confirm hash landed on Survey with `expires_in=3600`. Magic after login: `otp_expired`. A later reset click after Survey + Walkthu both sent landed Walkthu “link did not work”.

Plot local desk has no Sign in. Plot invite still says sign in to Plot. P12Pass12Job listed, not opened.

## Attest

leftover users 0, leftover projects 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600, harness reverted.
