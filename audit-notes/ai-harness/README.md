# Construction phrase set + offline scorer (audit)

Notes only. No product code. No live OpenAI/Groq key.

## What is here

- `phrases.json` — 48 construction lines plus 6 EdAcc accent clips. Tags, Spanish, Rev. A, Door 4.2, 310H-R1409, typical STT `heard` errors, expected tools.
- `job.mjs` — the pretend open survey (doors, cameras, 310H-R1409, Door 4.2).
- `harness.mjs` — word error rate, tag accuracy, Survey parser score, Walkthru filler/split checks. Feed any STT JSONL later with `--stt`.
- `prototype.mjs` — measures the no-model path: `cleanTranscript` → `snapItemNames` → `find_items` → `planOfflineTurn`.
- `synth.py` — formant stand-in speech (this VM has no espeak). Copies real fixtures when present.
- `mix-audio.sh` — ffmpeg generator + hammer mix at 10 dB and 5 dB.
- `time-paths.mjs` — mock queue / upload / parse plus the 30 s transcribe timeout.
- `cost-model.md` — per minute / walk / month vs $150 Survey / $50 Walkthru.

## Run

```bash
python3 audit-notes/ai-harness/synth.py \
  --phrases audit-notes/ai-harness/phrases.json \
  --out audit-notes/ai-harness/results/clips \
  --fixtures tests/fixtures/voice
bash audit-notes/ai-harness/mix-audio.sh
node audit-notes/ai-harness/harness.mjs
node audit-notes/ai-harness/prototype.mjs
node audit-notes/ai-harness/time-paths.mjs
```

Clips stay local (`results/clips/`). Scores are `results/*.json`.

A later live STT pass should write JSONL `{ "id": "p01", "text": "..." }` and rerun `harness.mjs --stt that.jsonl`.
