# Watch 2 — Survey STT robustness

Spend **$0**. No Groq/OpenAI key. Local supabase not running. Engine: **whisper.cpp small** (same Whisper family as Groq `whisper-large-v3-turbo`). OpenAI `gpt-4o-mini-transcribe` was not called.

## Groq vs OpenAI (product contract, not live A/B)

| | Groq | OpenAI |
| --- | --- | --- |
| Model | `whisper-large-v3-turbo` | `gpt-4o-mini-transcribe` |
| Price | 12 µs/s (~$0.00072/min) | 50 µs/s (~$0.003/min) |
| Form | file + json + T=0 + same prompt | same |
| Routing | default when Groq key exists | `SURVEY_AGENT_STT=openai` or Groq missing |

OpenAI is **4.17×** Groq per second. Quality delta on these clips: **not measured** (blocked).

## Brand-name word error (espeak-ng stand-in speech)

| Hint | Set | n | WER | brand acc | tag acc |
| --- | --- | --- | --- | --- | --- |
| none | clean brands | 8 | 0.79 | **2/8** | 5/5 |
| product (item names, no manufacturers) | clean brands | 8 | 0.776 | **3/8** | 5/5 |
| product + manufacturers | clean brands | 8 | 0.697 | **7/8** | 5/5 |
| product | noisy brands | 16 | 0.842 | **4/16** | 10/10 |
| product + manufacturers | noisy brands | 16 | 0.714 | **15/16** | 10/10 |

Per brand (all conds × hints):

| Brand | hits | none | product hint | brand hint |
| --- | --- | --- | --- | --- |
| Von Duprin | 3/9 | 0/3 | 0/3 | 3/3 |
| Schlage | 3/9 | 0/3 | 0/3 | 3/3 |
| HID | 9/9 | 3/3 | 3/3 | 3/3 |
| Axis | 5/9 | 2/3 | 0/3 | 3/3 |
| Notifier | 2/9 | 0/3 | 0/3 | 2/3 |
| LCN | 3/9 | 0/3 | 0/3 | 3/3 |
| Bosch | 9/9 | 3/3 | 3/3 | 3/3 |
| Assa Abloy | 3/9 | 0/3 | 1/3 | 2/3 |
| Sargent | 3/9 | 0/3 | 1/3 | 2/3 |

## Numbers and units

Fairer matcher (24V / 120V / “2 inch by 4” count):

- Clean, no hint: **4/5**. Miss: “three quarter inch EMT forty feet” → `3/4 in GMT for Defeat`.
- Clean, product hint: **4/5**. Same EMT miss.
- Noisy, no hint: **9/10**.
- Noisy, product hint: **4/10** — the item-name prompt *hurts* units (24 → “Rolled”, 2×4 → “I-4”, 12.5 → dropped).

## Accents (real EdAcc, 6 speakers × 4 mixes, prior whisper.cpp small JSONL)

- No hint: WER 0.674, tag acc **12/24** (n=24)
- Product hint: WER 0.675, tag acc **11/24** (n=24)

## Long pauses (Survey speech gate `endSilenceMs=1100` + turn joiner `graceMs=1400`)

| Clip | gate events | clips cut | hyp |
| --- | --- | --- | --- |
| d117+2s-mid-silence | start,end,start | 1 | D-117. Cables are pulled, but the card reader is missing. No power. |
| d117+3s-mid-silence | start,end,start | 1 | D-117. Cables are pulled, but the card reader is missing. No power. |
| two_turns 2s between utterances | start,end,start,end | 2 | D-117, Card reader installed. No, D-118. |
| two_turns_wait | start,end,start,end | 2 | D-117, Card reader installed. No, D-118. |

A 2 s mid-utterance pause already cuts a clip (gate 1.1 s). Joiner still has 1.4 s to glue the next clip onto the same turn. A 3 s pause (~2.5 s quiet after the cut) starts a **new** turn, so “D-117 … lock installed yes” can become two Talk turns.

## Clean samples (brands + units)

| id | hint | brand? | unit? | hyp |
| --- | --- | --- | --- | --- |
| b01 | none | False | None | Von Dupre 99 at D1-17 |
| b02 | none | False | None | Shade a D400 lock installed, yes. |
| b03 | none | True | None | HIDI class reader at 310HR1409 |
| b04 | none | False | None | Access P3245 at CAM12. |
| b05 | none | False | None | notify rnfs to 3030 panel |
| b06 | none | False | None | LCM 40 for the XP closer on door 4.2 |
| b07 | none | True | None | Bosh DSI-N36 detector. |
| b08 | none | False | None | Assobloy Sergeant Lock at D-118. |
| u01 | none | None | True | 24 volt DC at D117. |
| u02 | none | None | False | 3/4 in GMT for Defeat |
| u03 | none | None | True | 120 volt lock at door 4.2 |
| u04 | none | None | True | 12.5 meters of conduit. |
| u05 | none | None | False | 2 inch by 4 at cam 12. |
| b01 | product | False | None | VON DOOP RIN-99 at D-117. |
| b02 | product | False | None | Shader D-400 lock installed, yes. |
| b03 | product | True | None | HIDI Class reader at 310H-R1409. |
| b04 | product | False | None | Access D-3245 at CAM-12. |
| b05 | product | False | None | Note the Fire NFS-23030 panel. |
| b06 | product | False | None | LCM-44DX, be closer on Door 4.2. |
| b07 | product | True | None | Bosh DSi-N36 detector. |
| b08 | product | True | None | AssaBloy Sergeant Lock at D-118. |
| u01 | product | None | False | 24V DC at D-117. |
| u02 | product | None | False | 3/4 in GMT for Defeat. |
| u03 | product | None | False | 120V lock at door 4.2. |
| u04 | product | None | True | 12.5 meters of conduit. |
| u05 | product | None | False | 2 inch by 4 at CAM-12. |
| b01 | brands | True | None | Von DuPriN 99 at D-117. |
| b02 | brands | True | None | Schlage, D-400, Lock installed, yes. |
| b03 | brands | True | None | HIDI class reader at 310H-R1409. |
| b04 | brands | True | None | Axis P32-45 at CAM-12. |
| b05 | brands | True | None | Notifier NFS 23030 panel. |
| b06 | brands | True | None | LCN 4040X, be closer on Door 4.2. |
| b07 | brands | True | None | Bosch DSI-N36 detector. |
| b08 | brands | False | None | Lock at D-118. |
| u01 | brands | None | False | 24V DC at D-117. |
| u02 | brands | None | False | 3/4-NGMT for Defeat. |
| u03 | brands | None | False | 120V lock at door 4.2. |
| u04 | brands | None | True | 12.5 meters of conduit. |
| u05 | brands | None | False | 2 inch by 4 at CAM-12. |

## Local-stack check

- `127.0.0.1:54321` not up
- `.env` has no Groq/OpenAI key names
- Vault testers not used
- Live spend this probe: **$0**
