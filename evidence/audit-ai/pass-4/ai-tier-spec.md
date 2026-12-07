# When to use rules, local, or the cloud

Short spec for Survey Talk (the 48 construction commands) and the Walkthru Transcribe/Summary path. Notes only. No product change.

Gold parser is scratch grammar-v2 (`40/48` handled, `42/48` gold_ok). Local STT is whisper.cpp with the **same** cloud hint string. Cloud-hinted Whisper was **not run** (no key, no spend). Gold + grammar-v2 is that path’s ceiling.

## Fallback order (Survey Talk)

1. **Rules** on whatever text just arrived (typed, device STT, local Whisper, cloud Whisper). `$0`, ~4 ms.
2. If rules miss **and** the clip is still on disk: **local hinted Whisper** (whisper.cpp `base`, job names last, **no ranges**) then rules again. ~0.6–2 s, `$0`.
3. If still miss: **Groq turn** (`openai/gpt-oss-120b`). Free in code.
4. If Groq is down: **OpenAI turn** (`gpt-4.1-mini`). ~$0.002.
5. **Live talk is never a fallback.** Only the explicit hold. `$1.50` hold / 15 min.
6. Photo **look**: Tesseract first, Groq vision only if OCR is empty. Not in the 48.

Do not mix browser SpeechRecognition and Whisper on the same walk (#2147). Abort the fetch when the 30 s client timer fires (#2151).

## Fallback order (Walkthru)

1. **Local whisper.cpp** (already wired) + polished regex with “like” / “kind of” **kept** (#796).
2. If local text is empty: Deepgram, then AssemblyAI. Skip `gpt-transcribe` unless both fail.
3. **Rule Summary** (rooms / devices / issues / follow-ups, `Rev. A` kept as one sentence). `$0`.
4. If the rule Summary has no actions **and** the transcript is long: Gemini Flash, then OpenAI notes. Ollama only with a 60 s cap (#797).

## The 48 phrases

| Tier | Count | Meaning |
| --- | --- | --- |
| **Rules** | 40 | Grammar-v2 already handles the gold line. No LLM. |
| **Local** | 2 | Need on-device described-item search or an “that tag is not on this drawing” ask. Still no LLM. |
| **Cloud** | 6 | Walkthru-style notes. Cloud Summary / a leftover turn, not Talk grammar. |

### Rules — 40 (p01–p26, p28–p39, p47, p48)

Item + allowed answer, show, undo, entity, note, ask, implied yes, spoken tags, filler, Spanish yes/no.

| ids | examples | why rules |
| --- | --- | --- |
| p01–p04, p11, p14, p32, p35, p37, p38 | `D-117 lock installed yes`, `D-117 all yes` | item + Y/N/N/A |
| p05 | `D-117 note no power at the door` | `add_note` |
| p06, p12, p13 | `mark D-117 Commissioned` | `set_entity` |
| p07, p18, p26, p28, p36 | `D-117`, `FA-204`, `VAV-12` | `show_item` |
| p08–p10 | `undo` / `take it back` | `undo_last_turn` |
| p15–p17, p19 | `CAM-12 mounted yes`, `Camera twelve is mounted` | implied yes + snap |
| p20–p22 | `310H-R1409…`, `three ten H R fourteen oh nine`, `reader 1409` | eight-word snap + digit tail |
| p23–p24 | `Door 4.2`, `door four point two` | `point` as decimal |
| p25, p47 | `Rev. A, D-117…`, `Um, D-118…` | strip filler / Rev. A |
| p29 | `like the kind of reader, yes` | leftover filler |
| p30, p31, p48 | `lector sí`, `Cables jalados sí en D-117`, `puerta cuatro punto dos` | Spanish lexicon |
| p33, p34 | `D-117 is finished` / `complete` | ask which entity |
| p39 | `Cam five, no power` | leftover: map “no power” to the Power line, not a free note |

Product `planOfflineTurn` today is only **24/48**. The extra 16 need the v2 rules in #2157, not a model.

### Local — 2 (p27, p40)

| id | said | why not rules | what to run |
| --- | --- | --- | --- |
| p27 | `smoke detector 4 third floor tested` | described item; digits are not unique | `planDescribedTurn` / `find_items` on device. If several matches, **ask**. |
| p40 | `D one twenty nine, lock yes` | job has D-119, not D-129 | **ask** “D-129 is not on this drawing.” Do not snap to D-119. |

Local **STT** (hinted whisper.cpp) sits **under** every Talk clip, including the 40 rule lines. It is the hearing path, not a third parser. Use `base` (~0.6 s, 142 MB) for preview; `small` (~2 s, 466 MB) only if `base` text is empty. Never pass a **range** in the hint (`D-117 to D-119` leaked into local transcripts as `D-119 to D-119`). List each tag, names last, same as the cloud prompt’s own comment.

### Cloud — 6 (p41–p46)

Walk notes, not Survey checklist commands. Same lines are Walkthru Summary work.

| id | said | cloud job |
| --- | --- | --- |
| p41 | `Need to replace the lock at Door 4.2` | action item |
| p42 | `Follow up on Rev. A drawings` | follow-up; keep `Rev. A` |
| p43 | `The reader is kind of loose at 310H-R1409` | issue; do not delete “kind of” |
| p44 | `Like we said, Door 4.2 needs a closer` | issue; do not delete “Like” |
| p45 | `Confirm power at door D-117` | action |
| p46 | `We should check CAM-12 tomorrow` | action (verb not at start) |

On Survey Talk, a leftover Groq turn is enough. On Walkthru, prefer the rule Summary from pass 3; cloud notes only when that is empty.

## Expected cost per month

Pocket to beat: **~$150 Survey / ~$50 Walkthru**, 20 walks.

| Mix (20 Survey walks × 40 Talk clips, no live) | Survey / month | vs $150 |
| --- | --- | --- |
| Rules on 40/48 + Groq STT on misses + Groq leftover turns | **~$0.03** | 0.02% |
| Same, OpenAI STT + OpenAI leftover turns (~6–15 turns / walk) | **~$0.40–1.30** | &lt;1% |
| One 10-min **live** session / walk | **~$20–30** | 13–20% |
| Live on every walk, 15-min hold never settled | **$30** | 20% |

| Mix (20 Walkthru walks × 15 min) | Walkthru / month | vs $50 |
| --- | --- | --- |
| Local whisper.cpp + rule Summary | **$0** | 0% |
| `gpt-transcribe` + OpenAI notes | **~$1.36** | 2.7% |
| Same + timing pass on 5-min takes | **~$3.36** | 6.7% |
| Audio minutes until $50 | **~185 h** | 100% |

Live talk is the only Survey path that can see $150. Cloud STT minutes are the only Walkthru path that can see $50. Grammar and local Whisper are noise on those pockets.

## Hint string (local = cloud)

Same prompt the edge function already builds:

`Construction site survey. Words and item names: …` then checklist lines, then **each** item name (not `D-117 to D-119`). Whisper keeps the **end**, so likeliest names go last.

Local pass 4 (same string, whisper.cpp, 24 real EdAcc files):

| path | tags | mean ms | vs unhinted |
| --- | --- | --- | --- |
| base hinted | **13/24** | 715 | +2 tags, +87 ms |
| small hinted | 11/24 | 2068 | −1 tag (a03 became `SD-3P2`), +130 ms |
| gold / cloud-hinted ceiling | 42/44 job tags, 40/48 grammar | — | not run (no key) |

Do not pass a range. Base hinted `D-117 to D-119` leaked **22** times. Watch 1 (12 clips, each tag listed, names last): real EdAcc tags stayed **4/6**; synth leak became `D-118, D-118` and dropped two accidental job-tag hits. Listing each tag stops the range copy; it does not stop nearby-tag hallucination on formant clips. Watch 2: **names-only** (no checklist words) left EdAcc at 4/6 and cut D-118 leak 5→1. Local prompt should be item names last, not the full checklist. Numbers: `hinted-score.md`, `watch-1-norange.md`, `watch-2-names.md`.
