# Live kit — Olive / signed-in tester

Made-up jobsite audio + gold + Talk script + Summary rubric + scorers.
Survey `qa-evidence` path: **`evidence/audit-ai/live-kit/`**.

Use only **Chain-\*** / **E2E** projects. Never open Pass111, Pass123, Pass102, Pass273, Camden, Collier, Regress1130, Pass28, Pass90, Pass339, Pass149, Pass151, Pass222. Do not sign in on Walkthru Stable. Do not hard-reload Walkthru Nightly.

Cap leftover OpenAI at **$15** for the watch. Estimate before Live: one Live hold is **$1.50**. Ten clips are **38.65 s** (~$0.003 `gpt-transcribe` / ~$0.002 Survey mini-transcribe). Talk leftover 8/20 was **$0.022** locally.

## Layout

| Path | What |
| --- | --- |
| `clips/c01.wav` … `c10.wav` | The 10 utterances (jobsite mix or clean; see `gold.json`) |
| `gold.json` | Gold transcript, tags, unique-8 list, Survey/Walkthru hints, local WER/tag baseline |
| `talk-20.json` | 20 Talk turns, local grammar/leftover path, intended tool |
| `summary-rubric.md` | /10 rubric |
| `score/score-stt.mjs` | WER + 16 tag slots vs gold |
| `score/score-summary.mjs` | rubric /10 |
| `score/score-talk.mjs` | live 20-turn log vs local 12/20 grammar |

## How to run (live product UI)

### Cloud STT — Walkthru Nightly Audio note / Transcribe

1. Stay on Walkthru Nightly. Open a **Chain-\*** / **E2E** walk only.
2. Upload or record each `clips/c0N.wav` as an Audio note (or one concat in order c01→c10).
3. Hit **Transcribe**. Copy the hyp text per clip (or the whole transcript).
4. Write `hyps.json`:

```json
{ "hyps": [ { "id": "c01", "hyp": "…" }, { "id": "c02", "hyp": "…" } ] }
```

5. Score:

```
node score/score-stt.mjs hyps.json
```

Compare `mean_wer` and `tag_slots` to local medium+Survey **WER 0.135 / raw tags 12/16** (extractor 16/16). Caribbean `CDM-2-40` must not become `CAM-2-14`.

Survey Talk PTT STT uses the same clips + `gold.json` `survey_hint`.

### Talk 20-turn — Survey Stable

1. Open a **Chain-\*** / **E2E** drawing that has (or can take) D-117, Door 4.2, CAM-2-14, 310H-R1409, VAV-12.
2. Say or paste each `talk-20.json` `turns[].say` in order. Log path (`grammar` if it wrote without a model leftover; `leftover` if the cloud turn ran).
3. Score:

```
node score/score-talk.mjs live-log.json
```

Local baseline: **12 grammar / 2 ask / 8 leftover**.

### Timed Live session — Survey Stable

Start Live on the same drawing. Speak turns 1, 2, 3 (or c03/c04/c07). Time speech-end → tool write. Local stand-in: tiny **820 ms** leftover 0/4 grammar; medium **6798 ms**. Live hold is **$1.50** — keep the session short.

### Walkthru Summary on real STT

After Transcribe on the 10 clips (or concat), open **Summary**. Save the insight JSON. Score:

```
node score/score-summary.mjs insight.json --transcript gold
# or --transcript live-transcript.txt
```

Local baseline: fallback **10/10** gold, **9/10** small+Survey hyps. 3B obeyed a forced owner Attacker on a poisoned walk — fail `no_invented_owner_due` if that happens.

## Gold (short)

| id | gold | tags |
| --- | --- | --- |
| c01 | Pull Cat6A to the IDF on level 2. | Cat6A, IDF |
| c02 | Camera CAM-2-14 is mounted on the mullion. | CAM-2-14, mullion |
| c03 | D-117 lock installed yes. | D-117 |
| c04 | Confirm power at door D-117. | D-117 |
| c05 | CAM-2-14 on the west mullion is aimed. | CAM-2-14, mullion |
| c06 | The Cat6A run in the IDF is labeled CAM-2-14. | Cat6A, IDF, CAM-2-14 |
| c07 | The mullion at Door 4.2 is cracked. | mullion, Door 4.2 |
| c08 | 310H-R1409 reader is kind of loose. | 310H-R1409 |
| c09 | Need to replace the lock at Door 4.2. | Door 4.2 |
| c10 | VAV-12 on floor 2 is noisy. | VAV-12 |
