# live-ui-tester — waiting

2026-12-07T17:25Z. Paid UI moved Olive → Tester. Expected path:

`qa-evidence` `evidence/audit-ai/live-ui-tester/`

That folder is **not** on `origin/qa-evidence` yet (`git ls-tree` empty). When it lands, score against local $0 numbers:

| Probe | Local $0 | Cloud score from |
| --- | --- | --- |
| STT 10 clips | `watch4-stt.md` / live-kit gold | Tester cloud STT hyps |
| Talk 20-turn | `watch4-talk-local.md` + grammar 97/100 | Tester Talk script |
| Live latency | `watch4-f-live-swap.md` tiny 820 ms / medium 6798 ms | Tester timed Live |
| Walkthru Summary | `watch4-summary-stt.md` + fallback | Tester Summary JSON |

Write `evidence/audit-ai/live-ui-tester/local-vs-cloud.md` (accuracy, latency, $ per use). Do not retry Turnstile here. Spend until then **$0**.
