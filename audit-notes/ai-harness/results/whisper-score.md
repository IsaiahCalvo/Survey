# whisper.cpp tiny / base / small on 216 clips

| model | set | n | WER | tag acc | mean ms | p50 | p95 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| base | all | 216 | 1.137 | 23/216 | 702 | 637 | 1372 |
| base | real_edacc | 24 | 0.736 | 11/24 | 628 | 608 | 839 |
| base | synth | 192 | 1.187 | 12/192 | 712 | 641 | 1386 |
| base | clean | 54 | 1.054 | 6/54 | 636 | 592 | 854 |
| base | generator10 | 54 | 1.138 | 6/54 | 721 | 642 | 1372 |
| base | generator5 | 54 | 1.261 | 6/54 | 761 | 677 | 1478 |
| base | hammer10 | 54 | 1.093 | 5/54 | 692 | 647 | 1429 |
| small | all | 216 | 1.043 | 24/216 | 2054 | 1874 | 4261 |
| small | real_edacc | 24 | 0.68 | 12/24 | 1938 | 1961 | 2088 |
| small | synth | 192 | 1.089 | 12/192 | 2069 | 1860 | 4267 |
| small | clean | 54 | 1.063 | 6/54 | 2223 | 1954 | 4440 |
| small | generator10 | 54 | 1.042 | 6/54 | 2064 | 1854 | 4337 |
| small | generator5 | 54 | 1.049 | 6/54 | 1978 | 1866 | 2439 |
| small | hammer10 | 54 | 1.02 | 6/54 | 1952 | 1841 | 2455 |
| tiny | all | 216 | 1.386 | 20/216 | 442 | 338 | 1006 |
| tiny | real_edacc | 24 | 0.746 | 8/24 | 400 | 325 | 990 |
| tiny | synth | 192 | 1.466 | 12/192 | 447 | 339 | 1006 |
| tiny | clean | 54 | 1.051 | 5/54 | 337 | 306 | 472 |
| tiny | generator10 | 54 | 1.493 | 5/54 | 489 | 361 | 1021 |
| tiny | generator5 | 54 | 1.578 | 5/54 | 491 | 356 | 1032 |
| tiny | hammer10 | 54 | 1.423 | 5/54 | 450 | 348 | 1080 |

Synth clips are formant stand-ins (no espeak). Real speech is the 6 EdAcc accents × 4 mixes. Cheap local STT should be judged on the real set.
