# Pass 82 GitHub

## New

- Walkthu: `[Audit-CrossApp] Walk recording stays on device; upload authorization unavailable; Transcribe has nothing to play` (this pass)
- Survey: no new issue (Audio note record / insert / 2-minute size cap / denied-mic toast; comment on #2259)
- Plot: no new issue (no mic or voice capture on the local desk)

## Comments

- Survey #2259 — Audio note record/stop/insert, 10-minute file rejected as too big, denied-mic toast. Did not retest backgrounding.
- Walkthu #395 (closed) — Pass 82 pin empty state is Add audio / “Start a walkthrough…”, not stuck **Loading audio…**. Failed upload shows **Recording has no audio file yet.**
- Walkthu #838 — Transcribe stays grey; copy is “Transcription isn’t turned on yet” even with a device-saved take.
- Walkthu #762 — This pass never reached signed playback URLs. Failure is earlier: authorize-upload, empty `storage_path`.
