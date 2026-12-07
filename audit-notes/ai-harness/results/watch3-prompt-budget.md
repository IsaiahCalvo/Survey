# Watch 3 probe 7 — prompt size budget

Spend **$0**. No model call. Tokens = `ceil(chars / 4)` except Look vision tiles (OpenAI high-detail formula). Local stack down.

Typical Survey session = 20 Talk turns on one floor (tool traces) + 2 Looks. Typical Walkthru walk = 15 min at 150 wpm, then one Summary.

| piece | chars | est. tokens | static? | when | trim / cache |
| --- | ---: | ---: | --- | --- | --- |
| Survey Talk system prompt | 6834 | 1709 | yes | every Talk POST | Keep. Short construction rules. Not the spend. |
| Survey Talk tools JSON (plain) | 15246 | 3812 | yes | every Talk POST | Largest static piece. Could drop unused tools (add_item, walk_summary) per turn. Markup extras more than double it. |
| Survey Talk tools with markup open | 26881 | 6721 | yes | every Talk POST once annotations flag is on | Bind extras only after open_markup_tools this turn (#2184). |
| Survey Talk tools with photos:true | 16156 | 4039 | yes | when photos flag on | Keep the flag stable so prefix cache hits (probe 3). |
| get_survey_context (24 doors + 8 cams + VAV, 8 checklist lines) | 1029 | 258 | yes | injected once, then kept until compact drops it | Already not every item. Checklist of every category rides along (#2216). |
| Talk turn 1 full body | 23783 | 5946 | no | first command | 93% static. Groq prefix-caches this. |
| Talk turn 10 full body | 27662 | 6916 | no | growing chat | Still under compact. New tokens are the last tool trace. |
| Talk turn 20 full body | 26665 | 6667 | no | end of 20-door floor | compactHistory fired at turn 16 (60-message cap). Chat-so-far prefix cache resets. |
| Live session instructions (system + live note) | 7286 | 1822 | yes | once per Live session | Live note is 452 chars. Rest is the same Talk system prompt. |
| Live client_secrets body (instructions + tools) | 22836 | 5709 | yes | once per Live session | Audio in/out dominate Live $; this text is the cached prefix ($0.06/M cached). |
| Look 1920×1080 photo (vision tiles, not JPEG bytes) | 400000 | 2125 | no | each Look | Whole JPEG ≤1.5 MB (#2214). OCR first would skip the vision call. |
| Walkthru STT hintPrompt (24 long door titles) | 721 | 181 | no | OpenAI STT only | Capped at 700 chars of names (wrapper makes 721 total). 36 hint strings from 33 titles + 3 categories. Deepgram ignores it (#857). |
| Walkthru notes Zoom prompt (no transcript) | 1472 | 368 | yes | each Summary | Marketing/Budget/Customer headings are waste (#795). Small vs a 15-min transcript. |
| Walkthru notes 15-min walk (150 wpm) | 13758 | 3440 | no | one Summary job | 11% static. Under 120k cap. |
| Walkthru notes 20-min walk | 17853 | 4464 | no | busy-user walk | Still under 120k. |
| Walkthru notes 3-hour walk | 148893 | 37224 | no | long walk | OVER 120k cap (148893 chars) — refused, then fallback (#859). |

## Typical Survey session (20 doors + 2 photos)

- Turn 1 body: **5946 tokens**, **93%** system+tools.
- compactHistory (`maxMessages: 60`) fires at **turn 16**. A tool-traced turn is 4 messages; plus the injected context that is **82 messages** before any cut.
- If every full body were billed (OpenAI, no prefix cache): **133755 tokens** Talk + **4250** Look ≈ **$0.0552**.
- If system+tools prefix hits (Groq today / OpenAI auto-cache): Talk ≈ **8709 tokens** ≈ **$0.0052**. Groq Talk is **$0**.
- Markup tools on: turn 1 is **8855 tokens** (tools JSON 26881 vs 15246).

## Typical Walkthru walk (15 min)

- STT is billed by **audio minutes**, not prompt tokens. Hint prompt is **721 chars / 181 tokens**, OpenAI only, 700-char cap.
- Summary prompt: **13758 chars / 3440 tokens**. Static Zoom wrapper **1472 chars (11%)**.
- 20 min busy-user walk: **17853 chars**. 3 h: **148893 chars** — over the 120k notes cap (#859).

## Takeaway

- Talk spend is the **static tools JSON**, not the spoken line. Dropping unused tools or keeping markup closed is the trim. Prefix cache already covers repeats (probe 3 / Groq).
- compactHistory is **not rare** on a real floor: it cuts at ~16 items, which resets the growing-chat prefix. System+tools still match.
- Walkthru Summary tokens are cheap; the 3-hour **character** cap is the real limiter (#859). Zoom wrapper is small and wrong (#795), not large.
- Live text prefix is one-shot per session; audio in/out is the bill (#2195).
