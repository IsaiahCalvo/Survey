# Live AI probes, tester, Dec 7 2026 (America/New_York)

Kit: `evidence/audit-ai/live-kit/` (README read first). Signed-in profiles only. Made-up projects only: Survey `Chain-1207 Handoff` (one test Audio note added, then deleted), Walkthru Nightly walk `Chain-1207-AI` (made-up plan, no Nodes). Audio was fed with the fake-mic method (Chrome `--use-file-for-fake-audio-capture`, WAV of the kit clips with 1.5 s gaps).

## Summary table

| Probe | Where | AI calls | Time | Live score | Local baseline (README) |
|---|---|---|---|---|---|
| P1 Survey Talk, 20 turns | survey.kalvoe.com (Stable) | 0 | n/a | **Not run: Talk is not in Survey Stable** | 12 grammar / 2 ask / 8 leftover |
| P2 Survey Live, ~3 min | survey.kalvoe.com (Stable) | 0 | n/a | **Not run: Live is not in Survey Stable** | 820 ms tiny / 6798 ms medium |
| P3 Cloud STT, 10 clips | Survey Stable Audio note: no STT. Run on Walkthru Nightly Transcribe (README path) | 1 transcription (+1 Summary that runs after it) | 55 s of audio, recording 60 s; Transcribe click to text + Summary 47 s (transcript job 32.2 s, Summary job 7.9 s) | Original **WER 0.754, tags 7/16**; Polished WER 0.787, 7/16; no CDM-2-40 snap | WER 0.135, raw tags 12/16 |
| P4 Walkthru Summary | Walkthru Nightly | 2 Summaries (run 1 = the P3 recording; run 2 = new 18 s recording of c02, c07, c08 = 1 more transcription + 1 Summary) | Run 1 Summary job 7.9 s; run 2 transcript 12.9 s + Summary 3.1 s, click to all 24 s | Run 1 **7/10** (vs Polished transcript; 6/10 vs Original); run 2 **9/10** (tag recall capped at 1 point: only 4 tags spoken) | fallback 10/10 gold, 9/10 small+Survey hyps |

Total AI jobs this pass: 4 (2 transcription, 2 Summary). No quota or rate errors. No console errors during the AI runs.

## Estimated spend (OpenAI list prices; billing not visible)
- Transcription (`openai` / `gpt-transcribe`, per the transcript record): 60 s + 23 s recordings = 1.4 min x $0.006/min = **about $0.01**.
- Summary (CLOUD / GPT-6-LUNA): 2 calls, short prompt (~1-2k tokens in, ~1k out). Upper bound **$0.02 each = $0.04**.
- **Total: about $0.05, upper bound $0.10.** Well under the $5 stop and the $15 cap.

## Why P1 and P2 were not run
Survey Stable's code (`featureFlags` bundle on survey.kalvoe.com) turns every `beta` flag off unless the build channel is `nightly`: `if (stage==='beta' && channel!=='nightly') return false`, checked before any server or local setting. `survey-agent` (Talk) and `survey-agent-live` (Live) are both `beta`. The server flags for this account say `survey-agent: true`, `survey-agent-live: false`, but Stable ignores them. So Talk and Live do not exist on Stable; they need Survey Nightly, which is still behind the Vercel login (no bypass used). This is by design, so no bug was filed.

## P3 detail: Survey Stable Audio note has no STT
Survey Stable's Audio note (Insert > Audio note) records or picks a file (up to 2 min) and pins it. Its mark bar has Play, but there is no Transcribe; no transcribe code is loaded on Stable except the beta Talk client. So the 10 clips were transcribed through Walkthru Nightly's Transcribe, the cloud STT path in the README.

## P3 per clip (Original transcript, one 55 s recording c01 to c10)
| id | gold | live | WER | tags |
|---|---|---|---|---|
| c01 | Pull Cat6A to the IDF on level 2. | Bulkhead six eight of the IDF on level two. | 0.625 | 1/2 |
| c02 | Camera CAM-2-14 is mounted on the mullion. | Camera CAM two dash fourteen is mounted on the mullion. | 0.571 | 1/2 |
| c03 | D-117 lock installed yes. | The one hundred seventeen lock installed yes. | 1.0 | 0/1 |
| c04 | Confirm power at door D-117. | Confirm fire door D one hundred and seventeen. | 1.4 | 0/1 |
| c05 | CAM-2-14 on the west mullion is aimed. | CM two dash fourteen under waste mullion is named. | 1.0 | 1/2 |
| c06 | The Cat6A run in the IDF is labeled CAM-2-14. | The cat six A run in the IDF is labeled CM two dash fourteen. | 0.778 | 1/3 |
| c07 | The mullion at Door 4.2 is cracked. | The mullion at door 4.2 is cracked. | 0 | 2/2 |
| c08 | 310H-R1409 reader is kind of loose. | Three hundred ten HR one thousand four hundred nine reader is kind of loose. | 1.5 | 0/1 |
| c09 | Need to replace the lock at Door 4.2. | Need to replace the lock at door 4.2. | 0 | 1/1 |
| c10 | VAV-12 on floor 2 is noisy. | The AV twelve on floor two is noisy. | 0.667 | 0/1 |

Most of the gap from local is the way IDs are written. In the 55 s recording, Walkthru spelled IDs as words ("CAM two dash fourteen", "D one hundred and seventeen", "Three hundred ten HR one thousand four hundred nine"). In the 18 s recording, the same c02, c07, and c08 audio came back as "Camera CAM-2-14 is mounted on the mullion.", "The mullion at door 4.2 is cracked.", and "310 HR1409 reader is kind of loose." That is WER 0.111 with all 5 tags, against 0.69 and 3/5 for the same three clips in the long recording. Real mishearings too: c01 "Pull Cat6A" became "Bulkhead six eight", c04 "power at door" became "fire door", c05 "west ... aimed" became "waste ... named", c10 "VAV-12" became "The AV twelve". No Nodes were on the walk, so there was no word hint (the IDs were only printed on the PDF). Polished also dropped "kind of" (c08, both runs; known, #796).

## P4 detail
- Run 1 (10 clips): lost 2 points for the Zoom-style heading **"TECHNICAL REQUIREMENTS & CONSTRAINTS"** (rubric `no_zoom_leak`; prompt issue #795) and 1 point because the summary line names no tag. No invented IDs, owner, or due date. It repeated STT errors as facts ("noisy AV equipment", "fire door D117", "Lock at 117").
- Run 2 (3 clips): no leaks, grounded, no invented owner or due date, summary names tags. "ACTION ITEMS: No action items identified." is printed twice.
- The app shows the recap, not the raw insight JSON, so `p4-*-insight.json` was rebuilt from the Summary panel text (sections, bullets, quoted evidence) and scored with `score-summary.mjs`.

## Files
- `p3-hyps-original.json`, `p3-hyps-polished.json`, `p3-score-*.json`, `p3-live-transcript-*.txt`
- `p4-all10-insight.json`, `p4-all10-score-live.json`, `p4-all10-summary-pane.txt`; `p4-all3-*`
- `timings.txt`; screenshots `p3-all10.png`, `p3-original.png`, `p4-all10-summary.png`, `p4-all3*.png`, `survey-stable-audio-note.png`, `survey-stable-mode.png`

## Issues
- New: Walkthu #889, IDs written as words in a longer recording: https://github.com/IsaiahCalvo/Walkthu/issues/889
- Comment: Walkthu #795, Zoom heading leak seen live: https://github.com/IsaiahCalvo/Walkthu/issues/795#issuecomment-7490450097
- Also from this pass (cleanup): Plot #818: https://github.com/IsaiahCalvo/Plot/issues/818
