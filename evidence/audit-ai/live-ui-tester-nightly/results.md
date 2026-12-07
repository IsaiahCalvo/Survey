# Survey Nightly live AI kit run: Dec 7, 2026 (Tester, Grok Bot)

Build: survey-nightly.kalvoe.com (Kal: 96cb21da1). Talk/Live and the Nightly flags are on. Account: the already-signed-in Plot profile (Grok Tester, Pro).
Project: made-up Chain-1207-AI with template "Chain-1207-AI Security" and 11 tags. D-121 was left off on purpose.
Browser: full Chromium in new headless mode. chrome-headless-shell crashes the tab on Talk with "bad Mojo message: No binder found for interface". That is an environment issue, not an app bug.

## P1 Talk: 20 turns from talk-20.json through the fake mic
| | Live (Nightly) | README local |
|---|---|---|
| grammar path | 0 | 12 |
| grammar ask | 0 | 2 |
| cloud model ("leftover") | 20 | 8 |
| judged correct | ~13/20 | n/a |

- Every turn went to the cloud model. The offline grammar helper did not handle any (see #2157).
- Misses:
  - Turn 2: heard "Pirate Door" and asked.
  - Turn 7: STT heard "beplacar" and asked.
  - Turn 11: asked instead of adding a note.
  - Turn 16: set the item to 100% Complete instead of asking.
  - Turn 18: only offered a note.
  - Turn 19: heard "Door 4.2" as "D-124.2".
  - Turn 20: heard "N/A" as "and slash A".
- Latency:
  - Click to transcript: median 7.3 s (5.2–10.0).
  - Transcribe call: median 1.35 s.
  - 48 turn calls: median 2.7 s (2.1–7.7).
  - Total per turn: median 15.4 s (9.4–18.0).
  - 19 speak calls.
- Cost: cost_share went from 1 to 0.99952428, about $0.07 at the $150 pocket (#2195).

## P2 Live: one session of 192 s, model gpt-realtime-2.1-mini
- live_end reported cost_micros 38444, which is **$0.038**. The README/hold estimate is $1.50 per session.
- Speech end to written card: 3.4, 5.2, 3.8, 4.2 (ask), 3.3 and 3.0 s.
- **Bug:** after "Door 117 lock installed yes", every line on D-117 was written N. The same happened on CAM-2-14 after "mounted". "VAV-12 is noisy" became the note "No unusual noise." See the issue.

## #1773 Turnstile (clean context, nothing typed)
- The sign-in dialog opens on load.
- The Turnstile iframe appeared at 1.3–2.3 s and showed "Success!" with the test-key banner. A token was present by 2.3 s.
- No "Verifying…" hang was seen.

Files: talk-log.jsonl, talk-raw.jsonl, talk-score.json, live-raw-redacted.json (ephemeral key removed), live-log-talk.json, and the screenshots.
