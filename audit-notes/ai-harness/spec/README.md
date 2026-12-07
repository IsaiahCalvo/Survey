# Sketch: Talk grammar + Summary + tag extractor

Audit-only. Not a product PR. Claude can lift these into Survey `src/agent/` or Walkthru `packages/shared/` later.

| File | Function | Product cousin |
| --- | --- | --- |
| `talkGrammar.mjs` | `rewriteTalkTurn(text, { dict })` | Runs **before** product `planOfflineTurn`. Filler/hedge, spoken expansions, unique digit-tail long-tag snap, line aliases, correction, nav-verb strip, implied-yes, leftover-note, split `and add a photo`. Product grammar is unchanged. |
| `extractTags.mjs` | `extractTags(hyp, dict)` | Survey `snapItemNames` is letter+digit only; this adds trade regex + unique Levenshtein snap. Measured 16/16 on medium+Survey hyps (watch 4a). |
| `fallbackSummary.mjs` | `buildFallbackMeetingIntelligence(transcript)` | Walkthru product fallback uses lookbehind split (`Rev. A` / `Door 4.2` risk). This sketch uses the even-spread splitter (no lookbehind). Action titles still require a leading trigger (`confirm`, `replace`, …) so `Need to replace…` stays a talking point. |
| `lookTags.mjs` | `lookTagsFromOcr` | Look without vision: squeeze OCR, then `extractTags`. |
| `speakDevice.mjs` | `speakPlan` | Pocket / `speechSynthesis`, never `gpt-4o-mini-tts`. |
| `evenCues.mjs` | `evenCues` | Walkthru line times without diarize. |
| `deviceTts.mjs` | `ttsWorkerPlan` | Walkthru TTS never POSTs OpenAI. |
| `replacements.md` | proposal for the 6 rule-able sites | Tests in `replacements.test.mjs`. |
| `normalizeSpokenIds.mjs` | `normalizeSpokenIds(hyp, dict)` | Walkthru STT post-pass for #889 (`CAM two dash fourteen` → `CAM-2-14`). |

Run:

```
node --test audit-notes/ai-harness/spec/*.test.mjs
node audit-notes/ai-harness/watch4-e-rescore.mjs
```

100-utterance rescore (watch 4e): product filler-strip **53/100** → sketch + product **97/100**. Leftover 3: Cat6A with no drawing item (64, 86) and CDM-2-40 refuse (83).

Do not invent owner/due. Do not snap CDM-2-40 → CAM-2-14 (distance 2 on a 6-char tag). Caribbean miss is intentional.
