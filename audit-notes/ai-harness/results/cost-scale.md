# Cost per Talk session and per walk summary (10 / 100 / 1,000 walks)

No live key. Prices and prompt text from the product files on 2026-12-07. Token estimate is `ceil(chars/4)`, the same rule as Survey `chatHoldMicros`. Pockets are the audit targets **$150 Survey / $50 Walkthru**, not Stripe plans.

## Token counts from the files

| Piece | Chars | Tokens |
| --- | --- | --- |
| Survey Talk system prompt | 6834 | 1709 |
| One Talk turn in (system + tools + short clip) | — | 3789 |
| One Talk turn out (tool call + short confirm) | — | 120 |
| Walkthru notes prompt head (no transcript) | 1494 | 374 |
| Notes in, 15 min transcript (~11.7k chars) | 13274 | 3319 |
| Notes out (JSON summary) | — | 800 |

One OpenAI Talk turn at gpt-4.1-mini: **$0.0017**. One gpt-6-luna summary: **$0.0007**.

## Cost of one session / one walk

| Session | USD |
| --- | --- |
| survey_clip_session_groq: 40 × 3 s clips, Groq STT + Groq turns (free) | $0.0014 |
| survey_clip_session_openai: 40 × 3 s clips, OpenAI STT + 20 model turns (grammar takes half) | $0.04 |
| survey_clip_session_openai_spoken: Same + OpenAI TTS on 20 replies (~80 chars) | $0.07 |
| survey_live_10min: One live Talk session, 10 min, settle at $0.10/min ceiling | $1.00 |
| survey_live_15min_hold: One live Talk session, hold never settled down (15 min cap) | $1.50 |
| walkthru_stt_15min: 15 min gpt-transcribe (default cloud) | $0.07 |
| walkthru_summary_only: gpt-6-luna notes on a 15 min transcript (prompt + JSON) | $0.0007 |
| walkthru_walk: 15 min STT + gpt-6-luna summary (default walk) | $0.07 |

## Monthly at 10 / 100 / 1,000 walks

| Walks | Survey Groq clips | Survey OpenAI clips | Survey live 10 min | Survey live hold | Walkthru summary only | Walkthru STT+summary |
| --- | --- | --- | --- | --- | --- | --- |
| 10 | $0.01 | $0.40 | $10.00 | $15.00 | $0.0073 | $0.68 |
| 100 | $0.14 | $4.02 | $100.00 | $150.00 | $0.07 | $6.82 |
| 1000 | $1.44 | $40.15 | $1000.00 **over $150.00** | $1500.00 **over $150.00** | $0.73 | $68.23 **over $50.00** |

## What actually spends the pockets

- **Survey live Talk** hits $150 at **150 sessions** of 10 min (or **100** if holds never settle). Clip Talk on Groq is still cents at 1,000 walks. OpenAI clip Talk at 1,000 walks is still under $150.
- **Walkthru Summary** (gpt-6-luna) is **$0.0007** per walk — **$0.73** at 1,000 walks. Noise on a $50 pocket.
- **Walkthru cloud STT** is the spender: **$0.07** per 15 min walk. **$6.82** at 100 walks (ok). **$68.23** at 1,000 walks — **over $50**.
- The 3-hour/day paid-ai-guard is **per user**. One user at that cap all month is **$24.30** of gpt-transcribe. **3 users** at the daily cap blow the $50 pocket. There is no product-wide monthly seconds cap.
- Survey Talk's own OpenAI cap defaults to **$200 per user** (SURVEY_AGENT_MONTHLY_CAP_USD), which is **above** the $150 product pocket. One live-Talk user can spend the suite.

## Cut order if the pocket is the constraint

1. Survey live (`gpt-realtime-2.1-mini`) — 100 sessions ≈ $150.
2. Walkthru `gpt-transcribe` — local Whisper is $0; 1,000 walks of cloud STT ≈ $67.
3. Survey OpenAI turns — grammar already in `offlineHelper.js` is $0.
4. Walkthru notes model — keep or replace with the rule summary; it is cents.
