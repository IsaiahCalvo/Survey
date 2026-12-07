# Watch 1 — range-free hinted base (12 clips)

No new commits on Survey `main` (`ae1e379ef`) or Walkthru `master` (`e2712a0f`). Open/closed [Audit-AI] issues unchanged. One small probe.

whisper.cpp **base**, same 12 clean clips, three prompts:

1. unhinted
2. pass-4 cloud string (includes `D-117 to D-119`)
3. range-free: each tag listed, names last (`… VAV-12, D-117, D-118, D-119`)

| file | gold | unhinted | range hint | no-range | tags U/R/N |
| --- | --- | --- | --- | --- | --- |
| a01 | C thirteen P two | hit C, 13, P2 | hit | hit | hit/hit/hit |
| a02 | FC67P2 | hit | hit | hit | hit/hit/hit |
| a03 | C three P two | miss `3p2` | hit `C3P2` | hit `C3P2` | miss/hit/hit |
| a04 | FC19P2 | hit | hit | hit | hit/hit/hit |
| a05 | FC57P2 | miss | miss | miss | miss/miss/miss |
| a06 | FC67P2 | miss | miss | miss | miss/miss/miss |
| p01 | D-117 lock… | inaudible | `D-119 to D-119` | `D-118, D-118` | miss/miss/miss |
| p07 | D-117 | blank | `D-119 to D-119` | `D-118, D-118` | miss/miss/miss |
| p21 | 310H-R1409 spoken | foreign | foreign | sounds of the door | miss/miss/miss |
| p23 | Door 4.2… | foreign | `Door 4.2, 331H-R1409` | `Door 4, D-118` | miss/**hit**/miss |
| p35 | D-119 lock… | inaudible | `D-119 to D-119` | `D-118, D-118` | miss/**hit**/miss |
| p37 | D-117 lock yes | inaudible | `D-119 to D-119` | `D-118, D-118` | miss/miss/miss |

**Real EdAcc (6):** 3/6 unhinted → **4/6** range = **4/6** no-range. a03 `C3P2` does not need the range.

**Synth commands (6, not speech):** range 2/6 job tags (p23 Door 4.2; p35 accidentally copied `D-119`). No-range **0/6**. Leak changed from range-copy to repeating `D-118`.

Latency: EdAcc no-range ~627–830 ms (same as range). Synth p23 spiked to 5142 ms once.

Listing each tag stops `D-119 to D-119` copy. It does not stop nearby-tag hallucination on formant clips, and it dropped the two synth hits. Real-speech tag count did not move.
