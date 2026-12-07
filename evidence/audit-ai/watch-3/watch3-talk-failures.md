# Watch 3 probe 4 — Talk failure modes

Spend **$0**. No live mic/OpenAI. Drove `createLiveTalk` and `createSpeechGate` with fakes. Local stack down.

## Mid-stream disconnect (Live)

| case | tools ran | chat reply / undo card | |
| --- | --- | --- | --- |
| Hang up while waiting for words (#1923) | none | none | **dropped, no write** |
| Hang up **during** first tool of a two-tool batch | set_answers | replies=0 | **write without undo card** |

`stop()` bumps `callNo` (so the second tool is skipped) but does **not** flush `pending.changes`. `set_answers` already called `b.setAnswers` (#2215). Drawing changed; chat has no Undo row.

## Double-tap send

Send button is `disabled` while `thinking`. Enter on the composer does **not** check `thinking`. `send()` returns null only if `turnRef.current`; that flag is set at the **start of `runJob`**, not at the start of `send()`. Two Enter keydowns that still see the same `draft` can start two turns. Same Y on `set_answers` is mostly idempotent; `add_note` would **double-write**.

PTT while a turn is running appends words to the draft instead of sending. Hands-free same. Those paths do not double.

## 10-minute monologue

Hands-free speech gate `maxMs = 30_000`: a 10 min talk is ~20 clips, each well under 4 MB.
PTT / hold-to-talk: **no client max**. Server `MAX_AUDIO_BYTES = 4 MB` and hold cap 600 s.

| bitrate | 10 min bytes | over 4 MB? |
| --- | ---: | --- |
| 12 kbps (Walkthru 12 kbps floor) | 900000 | fits |
| 32 kbps (typical Opus voice) | 2400000 | fits |
| 64 kbps (Chrome MediaRecorder default-ish) | 4800000 | yes → 413 audio_too_large |
| 128 kbps (wideband default) | 9600000 | yes → 413 audio_too_large |

`audio_too_large` still maps to “check your connection” (#2182). The clip is dropped; nothing is queued as text.

## Background noise

| noise | gate | |
| --- | --- | --- |
| Speech at t=0 (no quiet floor yet) | start=false | **first utterance dropped** (loud = value > value×2.6) |
| Hammer after quiet floor (~200 ms) | start=true discard=true | bangs |
| Generator floor then speech | start=true end=true | gate learns the floor |
| 32 s continuous speech after quiet | end=true | forced end at 30 s |

Watch 2: hammer/generator STT still hears tags; manufacturers need the hint list (#2205). Garbage STT on a 30 s noise clip can still become a Talk turn (grammar no-ops most of it; cloud model might `add_note`).

## Takeaway

- Live hang-up **before** tools: safe (#1923 closed, still true).
- Live hang-up **mid batch**: first write sticks, no Undo card. New vs #1923.
- Sequential Enter/Send: `turnRef` is set before the first await, so a second event is blocked. Same-tick dual `send()` was not observed in the browser.
- Hands-free speech at t=0 (no quiet floor yet): first utterance dropped.
- 10 min PTT: can 413; hands-free splits at 30 s.
