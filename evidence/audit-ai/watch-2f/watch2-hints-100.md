# Probe 20 — Talk Whisper hints on a 100-item sheet

Spend **$0**. No live STT. Client `transcriptionHints` (maxNames 12) then server `slice(0, 40).slice(0, 60)`. Sequential D-xxx ranges survive. Long names: the range is longer than 40 chars, so the server cut leaves **4/100**. Issue [#2220](https://github.com/IsaiahCalvo/Survey/issues/2220).

| sheet | items | client hints | longest range | server slices range? | names covered client | names covered after 40-char slice |
| --- | --- | --- | --- | --- | --- | --- |
| sequential_100 | 100 | 14 | 14 | false | 100/100 | 100/100 |
| mixed_100 | 100 | 17 | 58 | true | 100/100 | 84/100 |
| long_prefix_100 | 100 | 14 | 66 | true | 100/100 | 4/100 |

- **mixed_100** range `Level 2 North Wing Door 200 to Level 2 North Wing Door 219` (58 chars) becomes `Level 2 North Wing Door 200 to Level 2 N` on the server.
- **long_prefix_100** range `Level 2 - North Wing - Door 101 to Level 2 - North Wing - Door 200` (66 chars) becomes `Level 2 - North Wing - Door 101 to Level` on the server.
