# Watch 2 — names-only hinted base (12 clips)

No new commits on Survey `main` (`ae1e379ef`) or Walkthru `master` (`e2712a0f`). [Audit-AI] open/closed set unchanged. Watch 1 already ran range-free; this probe drops checklist words from the hint.

Prompt: `Construction site survey. Words and item names: Door 4.2, 310H-R1409, CAM-5, CAM-12, AP-3, FA-204, SD-3-04, VAV-12, D-117, D-118, D-119.`

whisper.cpp **base**, same 12 clean clips as watch 1.

| set | unhinted | range | no-range (watch 1) | names-only |
| --- | --- | --- | --- | --- |
| 6 real EdAcc tags | 3/6 | 4/6 | 4/6 | **4/6** (a03 still `C3P2`) |
| 6 synth command tags | 0/6 | 2/6 | 0/6 | **0/6** |
| D-118 / range leak on synth | 0 | 4 range-copy | 5× `D-118` | **1×** (`p37` `D-118.`) |

Names-only does not raise real tag hits. It mostly stops nearby-door hallucination on formant clips (those go back to `[inaudible]` / foreign). p23 Door 4.2 stays a miss (range hint had been an accidental hit). Local hint should list **item names only**, not checklist lines; still not a substitute for gold STT.
