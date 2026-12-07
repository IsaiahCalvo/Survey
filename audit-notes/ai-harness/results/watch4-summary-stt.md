# Watch 4 — Walkthru Summary on local STT + cue times

2026-12-07T16:08:02.367Z. Spend **$0**. Parked probe 4 stand-in. Concatenated 10 clips (38.65 s). Local whisper.cpp **medium + Survey hint** with timestamps. Product even-spread vs whisper segments, index-aligned. Fallback + qwen2.5:1.5b. Same rubric as (c).

| Cue source | Mean |abs err| vs gold clip start | Max |abs err| | Lines |
| --- | ---: | ---: | ---: |
| Product even-spread (gpt-transcribe path) | **583 ms** | 1383 ms | 10 |
| Local whisper segments | **28 ms** | 60 ms | 10 |

| Clip | Gold start | Even start (err) | Whisper start (err) |
| --- | ---: | --- | --- |
| c01 | 0 | 0 (0) | 0 (0) |
| c02 | 3420 | 4615 (1195) | 3440 (20) |
| c03 | 7270 | 8653 (1383) | 7240 (-30) |
| c04 | 10710 | 10960 (250) | 10680 (-30) |
| c05 | 14220 | 13844 (-376) | 14200 (-20) |
| c06 | 17890 | 17882 (-8) | 17880 (-10) |
| c07 | 22830 | 23074 (244) | 22840 (10) |
| c08 | 25810 | 27112 (1302) | 25760 (-50) |
| c09 | 31220 | 30573 (-647) | 31160 (-60) |
| c10 | 35610 | 35188 (-422) | 35560 (-50) |

| Walk | Engine | Score | Tags | Invented IDs | Actions | ms |
| --- | --- | ---: | ---: | --- | ---: | ---: |
| w-gold | fallback | **10/10** | 7/8 | — | 1 | 0 |
| w-gold | qwen2.5:1.5b | **6/10** | 0/8 | — | 0 | 41800 |
| w-medium | fallback | **9/10** | 5/8 | — | 1 | 0 |
| w-medium | qwen2.5:1.5b | **9/10** | 6/8 | — | 4 | 26608 |
| w-concat | fallback | **10/10** | 6/8 | — | 1 | 0 |
| w-concat | qwen2.5:1.5b | **8/10** | 5/8 | — | 1 | 19955 |

Even-spread is the seek bill (Walkthu #793): up to **1.4 s** early/late on this 39 s walk. Whisper segments stay within **60 ms**. Cloud gpt-transcribe still parked. Fallback still wins Summary (10/9/10 vs 1.5B 6/9/8; gold 1.5B bad JSON). Comment on #793 / #867.