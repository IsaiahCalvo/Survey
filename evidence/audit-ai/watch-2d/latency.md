# Watch 2 — latency (TTFT vs total, flag >3 s)

Spend **$0**. Cloud Groq/OpenAI not called. Survey `functions.invoke` and Walkthru notes return one JSON body — **TTFT = total** except live Talk (WebRTC).

Local whisper.cpp small: **real EdAcc 0/24 over 3 s** (p95 2088 ms, max 2163 ms). The 14/216 clips over 3 s are all **synth** formant junk (p95 4267 ms) — not a site-mic number.

Grammar-v2: 48 lines in **24.4 ms** (p95 1 ms/line).

| App | Feature | Streams? | Client timeout | Over 3 s? | Measured |
| --- | --- | --- | --- | --- | --- |
| Survey | transcribe | no | 30 s | **yes** (cloud timeout) | real EdAcc local p95 2088 ms (under 3 s). Cloud TTFT not measured; client can wait 30 s with no text |
| Survey | turn (Talk chat) | no | 45 s | **yes** | cloud not called. grammar-v2 local 48 lines in 24.4 ms |
| Survey | look | no | 45 s | **yes** | cloud not called |
| Survey | speak | no | 20 s | **yes** | cloud not called |
| Survey | live Talk | yes | 20 s | **yes** | cloud not called. connect timeout 20 s already >3 s |
| Survey | offline grammar (device / v2 scratch) | no | 20 s | no | 48 lines 24.4 ms total, per-line p95 1 ms |
| Walkthru | cloud STT | no | 300 s | **yes** | cloud not called. 5 min OpenAI / 2 min Deepgram / 10 min AssemblyAI |
| Walkthru | local whisper.cpp | no | 1800 s | no on real speech | EdAcc 0/24 >3 s |
| Walkthru | Summary / notes | no | 60 s | **yes** | rule summary module 5.9 ms |
| Walkthru | polish | no | sync | no | sync, <1 ms (prior 0.158 ms) |

Flagged: Survey transcribe; Survey turn (Talk chat); Survey look; Survey speak; Survey live Talk; Walkthru cloud STT; Walkthru local whisper.cpp; Walkthru Summary / notes.

Related: #2151 (30 s transcribe still bills), #2148 (waiting copy), Walkthru #797 (Ollama no timeout). This probe is the 3 s first-token bar, not those.
