# Watch 3 wrap — 2026-12-07T11:39Z–14:39Z

SHAs never moved: Survey `main` `ae1e379ef`, Walkthu `master` `e2712a0f`. Local stack down. **Total AI spend: $0.00.** No live keys. Recheck of the open AI list skipped (SHA-stable).

| # | Probe | Result | Issue |
| --- | --- | --- | --- |
| 1 | Deterministic replacement map | Live is the only Survey call that needs a frontier model. Typical OpenAI user/month ~$7.90 → ~$0.40 leftover notes if Live is dropped. Groq Talk/Look/STT save $0. Heavy bill is Live $150 + Walkthru STT ~$68. | comments [#2195](https://github.com/IsaiahCalvo/Survey/issues/2195) [#2157](https://github.com/IsaiahCalvo/Survey/issues/2157) [Walkthu #843](https://github.com/IsaiahCalvo/Walkthu/issues/843) |
| 2 | Local model bake-off | grammar-v2 42/48. qwen2.5:1.5b **0/37** designed Talk tools. 3B **7/37**, invented D-129. Walkthru rules 9/9 IDs; 1–3B leak Zoom schema. Do not swap Talk/Summary to 1–3B. | comments [#2157](https://github.com/IsaiahCalvo/Survey/issues/2157) [Walkthu #795](https://github.com/IsaiahCalvo/Walkthu/issues/795) |
| 3 | Caching | Talk static prefix 97% (Groq already counts it). Markup drops overlap to 44%. Survey STT/Look/Speak: identical POST, **no SHA**, `withRetries` re-bills. Walkthru STT reuses recording version. | **[#2231](https://github.com/IsaiahCalvo/Survey/issues/2231)** |
| 4 | Talk failure modes | Hang-up before tools still dropped (#1923 closed). Hang-up mid two-tool batch writes without Undo. First hands-free utterance dropped until a quiet floor. 10 min PTT can 413 (#2182). Sequential Enter is blocked. | **[#2235](https://github.com/IsaiahCalvo/Survey/issues/2235)** **[#2234](https://github.com/IsaiahCalvo/Survey/issues/2234)** |
| 5 | AI tool permissions vs #2184 | Delete marker not in Talk. Annotation delete still model-set `confirm` (#2184). Rename/move: no confirm, no Undo. No share/invite tool. Walkthru Summary has no write tools. | **[#2238](https://github.com/IsaiahCalvo/Survey/issues/2238)** comment [#2184](https://github.com/IsaiahCalvo/Survey/issues/2184) |
| 6 | Walkthru Summary vs source nodes | Fallback and rules invent **0** IDs (they miss them, #794). Cloud/Ollama notes never receive node titles. 3B leaked Technical Requirements on a one-door walk (#795). | **[Walkthu #867](https://github.com/IsaiahCalvo/Walkthu/issues/867)** |
| 7 | Prompt size budget | Talk turn 1 **5946 tokens, 93% static**. compactHistory fires at **turn 16**. 15 min Walkthru notes **3440 tokens**. 3 h over 120k (#859). Uncached OpenAI 20-door floor ~$0.055; prefix-cached ~$0.005; Groq $0. | **[#2243](https://github.com/IsaiahCalvo/Survey/issues/2243)** |
| 8 | Usage metering UI | Survey **does** stop at monthly cap. Usage tab is storage, not Talk dollars. Chat silent until 10% / 100 requests. Walkthru **does** stop on 2/8/3h; settings never show remaining hours. $150 / $50 pockets are not in-app meters. | **[#2250](https://github.com/IsaiahCalvo/Survey/issues/2250)** **[Walkthu #869](https://github.com/IsaiahCalvo/Walkthu/issues/869)** |

**Filed this watch:** Survey #2231 #2234 #2235 #2238 #2243 #2250. Walkthu #867 #869.

**Leftover (still true, SHA-stable):** Survey #2184 #2187 #2195 #2205 #2206 #2214 #2215 #2216 #2218 #2220 #2223 #2228. Walkthu #836 #837 #839 #843 #857 #858 #859.

**Total AI spend this watch: $0.00.**
