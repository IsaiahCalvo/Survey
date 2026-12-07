# Hinted local Whisper vs unhinted vs cloud-hinted ceiling

Local `--prompt` is the same string the cloud path sends (`Construction site survey. Words and item names: …`). Cloud-hinted was **not run** (no key, no spend). Gold is that path’s ceiling.

Prompt: `Construction site survey. Words and item names: Door, Cameras, Access points, Fire alarm, Smoke detector, VAV, Cables pulled, Card reader installed, Lock installed, Power at the door, No damage, Screws, Mounted, Cable pulled, Horn strobe, Tested, D-117 to D-119, Door 4.2, 310H-R1409, CAM-5, CAM-12, AP-3, FA-204, SD-3-04, VAV-12.`

| path | set | n | WER | all tags | job tags | grammar handled | grammar ok | mean ms | p50 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cloud-hinted ceiling (gold) | 48 commands | 48 | 0 | 45/48 | 42/44 | 40/48 | 42/48 | 0 | 0 |
| base unhinted | all 216 | 216 | 1.137 | 23/216 | 0/176 | 0/192 | 44/192 | 702 | 637 |
| base unhinted | real EdAcc 24 | 24 | 0.736 | 11/24 | 0/0 | 0/0 | 0/0 | 628 | 608 |
| base unhinted | 48 commands × 4 mixes | 192 | 1.187 | 12/192 | 0/176 | 0/192 | 44/192 | 712 | 641 |
| base unhinted | 48 commands clean | 48 | 1.102 | 3/48 | 0/44 | 0/48 | 11/48 | 633 | 592 |
| base hinted | all 216 | 216 | 1.114 | 29/216 | 4/176 | 34/192 | 35/192 | 1137 | 798 |
| base hinted | real EdAcc 24 | 24 | 0.753 | 13/24 | 0/0 | 0/0 | 0/0 | 715 | 707 |
| base hinted | 48 commands × 4 mixes | 192 | 1.159 | 16/192 | 4/176 | 34/192 | 35/192 | 1190 | 861 |
| base hinted | 48 commands clean | 48 | 1.076 | 6/48 | 3/44 | 17/48 | 8/48 | 1073 | 798 |
| small unhinted | all 216 | 216 | 1.043 | 24/216 | 0/176 | 0/192 | 44/192 | 2054 | 1874 |
| small unhinted | real EdAcc 24 | 24 | 0.68 | 12/24 | 0/0 | 0/0 | 0/0 | 1938 | 1961 |
| small unhinted | 48 commands × 4 mixes | 192 | 1.089 | 12/192 | 0/176 | 0/192 | 44/192 | 2069 | 1860 |
| small unhinted | 48 commands clean | 48 | 1.111 | 3/48 | 0/44 | 0/48 | 11/48 | 2255 | 1954 |
| small hinted | all 216 | 216 | 1.02 | 34/216 | 12/176 | 26/192 | 35/192 | 2514 | 2194 |
| small hinted | real EdAcc 24 | 24 | 0.689 | 11/24 | 0/0 | 0/0 | 0/0 | 2068 | 2054 |
| small hinted | 48 commands × 4 mixes | 192 | 1.061 | 23/192 | 12/176 | 26/192 | 35/192 | 2570 | 2216 |
| small hinted | 48 commands clean | 48 | 1.021 | 6/48 | 3/44 | 12/48 | 6/48 | 2960 | 2339 |

Job tags = D-117, CAM-12, 310H-R1409, Door 4.2, … (the open drawing). EdAcc IDs (C13P2) are not on the job, so a job hint can steal those.

`grammar_ok` on unhinted synth is a false friend: garbage transcripts (`[inaudible]`) do not fire the grammar, which accidentally matches the “leave for a model” expects. **Read `grammar handled` and the real EdAcc tag column.** Gold 40/48 handled is the cloud-hinted ceiling.

## Prompt contamination

The cloud string includes the range `D-117 to D-119`. whisper.cpp `--prompt` often emits that range instead of the clip. Cloud Whisper was not run; this is the local-hinted risk of the same string.

| path | n | emitted “D-11x to D-11x” | D-117 clip said D-119 | “foreign language” |
| --- | --- | --- | --- | --- |
| base unhinted | 216 | 0 | 0 | 40 |
| base hinted | 216 | 22 | 14 | 5 |
| small unhinted | 216 | 0 | 0 | 0 |
| small hinted | 216 | 16 | 9 | 0 |

## Clean EdAcc (real speech) hinted vs unhinted

| id | gold | base unhinted | base hinted | small unhinted | small hinted |
| --- | --- | --- | --- | --- | --- |
| a01 | And I am participant C thirteen P two | hit “and I expand C, 13, P2.” 613ms | hit “And I'm participating C, 13, P2.” 635ms | miss “and I am participating C-15P2” 2040ms | miss “And I am participating C-15P2.” 2260ms |
| a02 | Hi, I'm participant number F C six seven P two | hit “I am participant number FC67P2.” 538ms | hit “I am participant number FC-67P2.” 655ms | hit “I am participant number FC67P2.” 1909ms | hit “I am participant #FC67P2.” 1971ms |
| a03 | Hello, and my number is C three P two | miss “Hello and my number is 3p2.” 555ms | hit “Hello and my number is C3P2.” 848ms | hit “Hello and my number is C3P2.” 2018ms | miss “Hello, and my number is SD-3P2.” 2078ms |
| a04 | Yeah, my participant number is, um, F C nineteen P two | hit “Yeah, my passport number is FC19 P2.” 557ms | hit “Yeah, my passport number is FC-19, P2.” 722ms | hit “Yeah, my participant number is FC19P2.” 1961ms | hit “My participant number is FC-19P2.” 2343ms |
| a05 | Hey, I'm participant F C five seven P two | miss “And I'm working as part of FB57P2.” 839ms | miss “Air alarm process part SP-57P2.” 647ms | miss “I am participating in SP5702.” 1845ms | miss “Air I'm participating in SP-57P2.” 1959ms |
| a06 | Hi, my participant number is F C six seven P two | miss “Hi, my position number is FC 6722.” 854ms | miss “Hi. My position number is F-C-6-7-V-2.” 684ms | miss “Hi, my Hatishivan number is FC67B2.” 2025ms | miss “Hi, my Hatishivan number is FC-67B2.” 2077ms |
