# Watch 4 probe 2 — STT dictionary / regex post-process

2026-12-07T14:47Z. Spend **$0**. Hyps: local whisper.cpp **small + Survey hint** on the 10 made-up clips (probe 1). Drawing names on the fake sheet: `CAM-2-14`, `D-117`, `Door 4.2`, `310H-R1409`, `VAV-12`. Trade vocab: `Cat6A`, `IDF`, `mullion`.

| Pass | Mean WER | Tags | Clips improved | Worse |
| --- | --- | --- | --- | --- |
| none (raw small+Survey) | 0.161 | 11/16 | — | — |
| product Survey `cleanTranscript` + `snapItemNames` | 0.161 | 11/16 | 0/10 | 0 |
| product Walkthru `cleanTranscriptText` + builtin Verkada rules | 0.161 | 11/16 | 0/10 | 0 |
| **audit drawing-vocab + tag regex** | **0.089** | **15/16** | **5/10** | 0 |

Product snap only rewrites letter+digit names that already match after dash/space stripping. It does not touch `mullion`, glued `Polcat6A`, or a last-digit miss on `310H-R1409`. Walkthru builtin is Verkada/Eastern Datacom only.

Audit pass (unique Levenshtein ≤1 on 5–6 char keys, ≤2 on longer; also substring `cat6a` inside a glued token):

- `mulioN` / `mulio` / `mulion` → `mullion` (c02, c05, c07)
- `310H-R1400` → `310H-R1409` (c08)
- `Polcat6A` → `Cat6A` (c01)
- still miss: Caribbean `CDM-2-40` vs `CAM-2-14` (distance 2 on a 6-char tag; pass refuses so it cannot invent a nearby camera)

No new issue. A drawing-vocab pass belongs next to the existing hint list ([#2205](https://github.com/IsaiahCalvo/Survey/issues/2205), Walkthu org/personal cleanup rules).
