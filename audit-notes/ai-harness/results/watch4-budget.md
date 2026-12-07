# Watch 4 probe 6 — budget projection

2026-12-07T14:47Z. Spend **$0**. Tokens from watch 3 probe 7 (`watch3-prompt-budget.json`). Mix: 400 Talk turns, 4 Live, 200×8 s STT, 40 Looks, 200 Speak; 12 Walkthru walks × 20 min + 12 summaries.

Measured Talk: 20-turn session **133755 tok** uncached / **8709** prefix-cached, compactHistory at turn **16** ([#2243](https://github.com/IsaiahCalvo/Survey/issues/2243)). OpenAI `gpt-4.1-mini` $0.40 / $1.60 per 1M. Live hold **$1.50**. Walkthru STT **$0.0045/min**. Notes `gpt-6-luna` $0.10 / $0.50 per 1M.

| Piece | $/typical user/mo |
| --- | ---: |
| Survey Talk (prefix cache) | 0.10 |
| Survey Talk (if every byte billed) | 0.78 |
| Survey Look | 0.32 |
| Survey STT | 0.08 |
| Survey Speak | 0.30 |
| Survey Live (4 × $1.50) | **6.00** |
| **Survey OpenAI total (cached)** | **6.80** |
| Walkthru STT 240 min | **1.08** |
| Walkthru notes | 0.009 |
| **Walkthru OpenAI total** | **1.09** |

After the replacement map (drop Live, local Whisper, grammar skip ~83% Talk, OCR then tiny vision, Pocket TTS, Walkthru local STT + rules notes):

| | $/user/mo | Users on pocket |
| --- | ---: | ---: |
| Survey OpenAI today (cached) | 6.80 | **22** on $150 |
| Survey OpenAI uncached Talk | 7.48 | 20 |
| Survey after replacement | **0.05** leftover notes | **3018** |
| Survey Groq today | 6.00 Live | 25 |
| Survey Groq after drop Live | 0 | unlimited |
| Walkthru OpenAI today | 1.09 | **45** on $50 |
| Walkthru after local STT | 0.009 | 5617 |
| Walkthru after rules notes | 0 | unlimited |
| Heavy 100 Live sessions | 150 | **1** fills Survey |

Live is the Survey pocket. Walkthru STT is the $50 pocket. Grammar on Talk is quality, not the bill.
