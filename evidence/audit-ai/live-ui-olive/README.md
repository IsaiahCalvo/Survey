# Live-UI Olive — paid AI probes (blocked)

**When:** 2026-12-07T16:38–16:40Z (this VM, Pass 6 pause before probe 19)  
**Spend:** **$0** (hard cap $15; expected ~$1.50 if Talk leftover + short Live + 10-clip STT had run)  
**Host:** local Nightly `https://survey.kalvoe.com/` and `https://walkthru.kalvoe.com/` (Caddy + mkcert). No hosted Stable. No Vercel login.  
**Session:** **signed out.** Stopped. Did not type a password, create an account, click Google/Microsoft/SSO, hard-reload Walkthru Nightly, or sign in on Walkthru Stable.

Pass 5–6 Playwright contexts that held Olive cookies were closed after each probe. This VM’s Chrome profile has no Default cookie jar (`~/.config/google-chrome` is Crash Reports only). A fresh Playwright Chrome context has **zero** `kv_sb_auth.*` cookies.

Kit: `evidence/audit-ai/live-kit/` (README, clips c01–c10, gold.json, talk-20.json, summary-rubric.md, score/).

## Session check (16:38:50Z, 5654 ms)

| App | URL | Signed in | What we saw |
| --- | --- | --- | --- |
| Survey Nightly | survey.kalvoe.com | **no** | Documents 0 files. Modal **Welcome back**. Email + Password. Continue with Google. Sign in with company SSO. Continue without an account. Olive Owner not in the chrome. |
| Walkthru Nightly | walkthru.kalvoe.com | **no** | Marketing home. Sign in / Create account / Try it with no account. 3185 ms. Did not click Sign in. |

Screenshots: `session-check-welcome-back.png`, `walkthru-nightly-signed-out.png`.

## Probes not run

| Probe | Result | Time | vs $0 local (kit README) | Est. if it had run |
| --- | --- | --- | --- | ---: |
| 1 Survey Talk 20-turn | **not run** — no Olive session | session check 5654 ms | 12 grammar / 2 ask / 8 leftover, leftover billed $0.022 | leftover ~$0.02–$0.06 |
| 2 Survey Live realtime ~3 min | **not run** | — | tiny 820 ms leftover; medium 6798 ms | **~$1.50** hold |
| 3 Survey cloud STT 10 clips | **not run** | — | WER 0.135 / tags 12/16 | ~$0.003 gpt-transcribe |
| 4 Walkthru Nightly Summary 2–3 clips | **not run** (no hard-reload, no sign-in) | Walkthru check 3185 ms | fallback 10/10 gold, 9/10 small+Survey | ~$0.001 + STT |

No console/network errors from the product AI path — the agent panel, Live, Audio note, and Summary were never opened. Guest / Continue without an account was not used (Talk/Live/STT/Summary need a signed-in Chain-*/E2E drawing or walk).

Protected projects were not opened. No env vars or keys read. No GitHub issue — this is the auditor session wall, not a product bug. Same class as `evidence/audit-ai/watch-4-live-ui/`.

## To finish these probes

Keep a headed Olive tab open (do not close the Playwright context / do not Sign out) and re-run, or restore `kv_sb_auth` cookies into the browser **without** typing a password in this chat. If the session is Welcome back again, stop.
