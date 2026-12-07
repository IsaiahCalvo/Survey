# Probe 21 — Talk STT credit hold vs audio OpenAI bills

Spend **$0**. No live STT. Survey holds `duration_ms` (wall clock). Walkthru holds `max(stated, bytes/1500)` because OpenAI bills what it hears. Groq Talk STT hold is already **null** (#2210). Issue [#2223](https://github.com/IsaiahCalvo/Survey/issues/2223).

| case | Survey hold | Walkthru hold | 12 kbps audio in those bytes | under-hold? |
| --- | --- | --- | --- | --- |
| honest_15s_webm | 15s ($0.00075) | 21.3s | 21s | true |
| honest_10min_webm | 600s ($0.03) | 800s | 800s | true |
| omit_duration_4mb | 600s ($0.03) | 2796.2s | 2796s | true |
| said_15s_but_4mb | 15s ($0.00075) | 2796.2s | 2796s | true |
| said_1s_30s_clip | 1s ($0.00005) | 42.7s | 43s | true |

In-app MediaRecorder wall clock matches a normal webm. A 4 MB file with `duration_ms=15000` (or omitted) holds **15 s / 600 s**; 12 kbps in 4 MB is **~47 min**. OpenAI still transcribes the whole file. Groq path already spends nothing (#2210).
