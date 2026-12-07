# Watch 4 (f) — Live → local VAD + whisper + grammar + TTS

2026-12-07T16:15:47.264Z. Spend **$0**. No OpenAI, so Live turn time is the documented client timeouts, not a measured socket.

| Stage | tiny (this VM) | medium (this VM) | Live (documented, not measured) |
| --- | ---: | ---: | --- |
| Energy VAD compute | 1 ms | 1 ms | semantic_vad on socket |
| 400 ms hangover | 400 | 400 | included in semantic_vad |
| whisper.cpp + Survey hint | **403 ms** | **6388 ms** | gpt-4o-mini-transcribe nested |
| Grammar | 3 ms | ~same | gpt-realtime-2.1-mini tools |
| espeak-ng TTS | **14 ms** | ~same | realtime audio out |
| **E2E after speech-end** | **820 ms** | **6798 ms** | connect timeout 20 s; first token unmeasured |

c03 STT only: tiny 371 ms, small 2049 ms, medium 6083 ms.

| Clip | Audio | tiny STT | tiny path | tiny E2E | medium STT | medium path | medium E2E | gold path |
| --- | ---: | ---: | --- | ---: | ---: | --- | ---: | --- |
| c03 | 3440 | 478 | leftover | **912** | 7520 | grammar | **7932** | grammar |
| c04 | 3510 | 434 | leftover | **845** | 5891 | leftover | **6301** | leftover |
| c07 | 2980 | 333 | leftover | **744** | 5981 | leftover | **6388** | leftover |
| c10 | 3040 | 365 | leftover | **778** | 6158 | ask | **6571** | ask |

### What the user loses vs Live
- True duplex: hear the agent while still talking
- Barge-in that cancels a spoken reply mid-sentence (Live interrupt_response)
- Semantic VAD (OpenAI turn_detection) — local is energy + 400 ms hangover
- Live chat transcript from gpt-4o-mini-transcribe on the socket
- Model leftovers: notes, "confirm…", implied yes, still wait for a leftover turn (or stay leftover)
- WebRTC round-trip polish / server-side voice

### What already exists
- Hold-to-talk already in product (clip Talk)
- On-device speech gate already in handsFreeMic.js (MAIN_GATE + bargeGate)
- Pocket / speechSynthesis already the Speak fallback
- $1.50 Live hold gone; typical mix drops $6.00 / user

Design: reuse `handsFreeMic.js` gate as VAD → whisper.cpp (tiny for talk, medium offline) → `runOfflineTurn` → Pocket/`speechSynthesis`. Leftover sentences stay leftover or wait for a tiny leftover model. Live is never a fallback (#2157). Comment on #2195.