# Watch 4 — local STT under the 40-char hint cut (#2220)

2026-12-07T17:22:04.414Z. Spend **$0**. 100 names `Level 2 - North Wing - Door 101…200`. Client `transcriptionHints` then server `slice(0, 40)`. whisper.cpp medium + espeak-ng. SHA marketing-only; this is the unused STT measurement.

Longest client range: `Level 2 - North Wing - Door 101 to Level 2 - North Wing - Door 200` (66 chars) → server `Level 2 - North Wing - Door 101 to Level`.

| Prompt | Hits (door number in hyp) |
| --- | ---: |
| none | **2/3** |
| product_40 | **3/3** |
| uncut | **3/3** |

| Clip | Prompt | Hit | Hyp | ms |
| --- | --- | --- | --- | ---: |
| door-150 | none | yes | Level 2 North Wing door 150 lock installed, yes. | 10143 |
| door-150 | product_40 | yes | Level 2 - North Wing - Door 150 - Lock installed, yes. | 8515 |
| door-150 | uncut | yes | Level 2 - North Wing - Door 150 - Lock installed, yes. | 9336 |
| door-101 | none | yes | Level 2 North Wing Door 101 lock installed, yes. | 9295 |
| door-101 | product_40 | yes | Level 2 - North Wing - Door 101 - Lock installed, yes. | 7984 |
| door-101 | uncut | yes | Level 2 - North Wing - Door 101 - Lock installed, yes. | 8640 |
| d117 | none | no | The one hundred seventeen lock installed, yes. | 6562 |
| d117 | product_40 | yes | The 117 lock installed, yes. | 7169 |
| d117 | uncut | yes | The 117 lock installed, yes. | 7537 |