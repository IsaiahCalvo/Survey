# Watch 3 probe 8 — usage metering UI

Spend **$0**. No live model. Local stack down. Drove `usageWarning` and read the settings/chat copy.

| who | what they see | $ spent? | app stop at a cap? | note |
| --- | --- | --- | --- | --- |
| Survey user — Subscription → Usage | Projects / documents / storage bars only | no | n/a (not AI) | UsageIndicator is plan limits, not Talk. |
| Survey user — Account → Privacy → Survey agent | Remaining requests + % of monthly allowance | no | yes, at 0 requests or 0% (status over_cap) | Fetched only on Privacy tab. No $ spent, no Live hold. Groq % stays 100% (#2210). |
| Survey user — Talk chat | nothing until ≤100 requests or ≤10% left | no | yes: "You reached this month's Survey agent limit." / "The Survey agent used up this month's AI allowance. It starts again next month." | Live $1.50 holds still count on OpenAI (#2195) with no $ in the chip. |
| Survey admin / org | no in-app AI spend board | no | per-user caps only | survey_agent_usage is per user_id. No company rollup in UI. |
| Walkthru user — Settings / plan picker | “usage limits depend on account configuration” | no | not shown in advance | no remaining STT hours or notes chars. |
| Walkthru user — after Transcribe fails | “Your quota has been reached.” / “This month's AI allowance is used up.” | no | yes: paid-ai-guard 2 active / 8 per hour / 3 h STT per day; notes 120k / 300k day; monthly credit hold | No $50 pocket (#843). Fail-loop can skip daily seconds (#839). |
| Walkthru admin / Enterprise | plan copy: “dynamic AI usage metered separately” | Stripe usage events, not an in-app $ meter | contract, not the $50 pocket | billing_usage_events exist; no settings row for remaining minutes. |

## Chat warning thresholds (Survey `usageWarning`)

- requests 2000, cost_share 0.9 → *(silent)*
- requests 40, cost_share 0.9 → "Almost at this month's Survey agent limit: about 40 requests left."
- requests 2000, cost_share 0.05 → "Almost at this month's Survey agent limit."
- requests 0, cost_share 0.5 → "You reached this month's Survey agent limit."
- requests 2000, cost_share 1 → *(silent)*

## Caps that actually stop a call

- Survey: `SURVEY_AGENT_MONTHLY_CAP_USD` default **$200 OpenAI / $5 Groq**, plus **3000 requests**. Shared `ai_credit` → `credit_used_up`. Live hold $1.50 each.
- Walkthru: 2 in-flight jobs, 8/hour, **3 h cloud STT / day**, notes 120k / 300k day, TTS 50k day. Monthly provider credit. **No dollar pocket** matching $50 (#843).

## Takeaway

- Survey **does** stop Talk at the monthly cap. The person never sees **dollars**. Subscription → Usage is storage, not AI. Privacy shows requests/%, and the chat is silent until 10% or 100 requests left.
- Walkthru **does** stop Transcribe on job/hour/day guards and on the monthly credit. Settings never show remaining hours. Failure copy is generic. The $50 pocket is not a product cap.
- Usage tab dollar/AI strings present: **true**.
