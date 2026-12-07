# Watch 4 — live product UI probes blocked

2026-12-07T16:22Z. Spend **$0**. Isaiah confirmed OpenAI is wired server-side; this VM still has no signed-in session.

Tried: Survey Stable `https://survey.kalvoe.com/` and Walkthru Nightly `https://walkthu-nightly.vercel.app/`. Headless Chrome, no stored cookies, no password typed, no Google/Microsoft/SSO click, no Vercel bypass, 1Password Composio **not connected** (no connect link posted).

## What the pages showed

| App | URL | Signed in | What we saw |
| --- | --- | --- | --- |
| Survey Stable | survey.kalvoe.com | **no** | Documents 0 files. Modal: Welcome back / Sign in to your Kal Voe account. Email + password. Cloudflare Turnstile **Verifying…**. Continue with Google, Continue with Microsoft, Sign in with company SSO. Continue without an account. |
| Walkthru Nightly | walkthu-nightly.vercel.app | **no** | Violet **NIGHTLY** bar. Sign in / Create account / Try it with no account. Not the testers-only gate (that is after a listed login). |

## Exact blockers (rules)

1. **No existing session** in this VM (Chrome profile cookies empty for kalvoe/supabase).
2. **No passwords typed by you** — email/password Sign in is the remaining non-OAuth path and requires a password.
3. **Turnstile** on Survey Sign in (`Verifying…`). This VM cannot mint a valid captcha token (same as AGENTS.md). Submitting Sign in would fail `captcha_failed` even if a password were typed.
4. **Google / Microsoft / company SSO** are consent / Entra prompts — stop.
5. **1Password** toolkit has no active Composio connection. Vault testers live there. Connect links are forbidden, so the vault was not opened.
6. **Guest / Continue without an account** loads a shell and blocks PDF upload; Talk, Live, Audio-note transcribe, and Summary need a signed-in drawing/walk on Chain-*/E2E.
7. **computerUseV2** could not start (`claude-sonnet-5-5-high` usage cap). Screenshots are Chrome headless instead.
8. Did not sign in on Walkthru Stable. Did not hard-reload Nightly. Did not open protected projects (none were listed; we never got a library).

## Probes not run (would have billed the apps' key)

| Probe | Est. if it had run | vs $0 local |
| --- | ---: | --- |
| Talk 20-turn live | leftover ~$0.02–$0.06 (8/20 leftover at gpt-4.1-mini) | grammar 12/20 local |
| Live realtime timed | **$1.50** hold (15 min) even for a short timed turn | local tiny E2E 820 ms leftover; medium 6798 ms |
| Cloud STT 10 clips (~39 s) | gpt-transcribe ~$0.003 / mini-transcribe ~$0.002 | medium+Survey WER 0.135, tags 12/16 |
| Walkthru Summary on real STT | one notes call ~$0.001 + STT above | fallback 9–10/10; 3B obeyed 1/5 injection |

Cap $15. Nothing billed. No new issue — this is the VM auth wall, not a product gap.

Screenshots: `watch4-live-ui-blocked` on qa-evidence.
