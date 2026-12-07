# Watch 4 — #2218 local Whisper language pin

2026-12-07T18:16:01.282Z. Spend **$0**. espeak-ng `es-419` + whisper.cpp medium. Product still sends `lang: en`.

| Mode | Keywords | Heard D-117 |
| --- | --- | --- |
| product_en | 7/14 | 4/7 |
| en_nohint | 3/14 | 0/7 |
| es | 8/14 | 5/7 |
| auto | 3/14 | 0/7 |

| Clip | Mode | Hyp | Hits | Grammar |
| --- | --- | --- | --- | --- |
| es-installed | product_en | D-117 is installed. | 1/2 | set_entity |
| es-installed | en_nohint | *gibberish* | 0/2 | leave |
| es-installed | es | D-117 está instalada. | 2/2 | leave |
| es-installed | auto | Venone, se venesta in salama. | 0/2 | leave |
| es-no-power | product_en | D-117 is installed but has no current. | 1/2 | leave |
| es-no-power | en_nohint | The O.N.S.E.N.E. is installed but has no power. | 0/2 | leave |
| es-no-power | es | D-117 está instalada pero no tiene corriente. | 2/2 | leave |
| es-no-power | auto | The onion is installed but it has no color. | 0/2 | leave |
| es-works | product_en | V-O-N-S-E-M-FUNCIONA. | 1/2 | leave |
| es-works | en_nohint | V-O-N-S-A-V-E-M FUNCIONA | 1/2 | leave |
| es-works | es | V-ON7 funciona. | 1/2 | leave |
| es-works | auto | V-O-N-S-E-V-E-N funciona. | 1/2 | leave |
| es-cables | product_en | Cowles, halabos, C-M-B-O-N-E-S-E-L-N. | 0/2 | leave |
| es-cables | en_nohint | Cowles, halabos, and bionic ewen. | 0/2 | leave |
| es-cables | es | Cales, calabos y en D-117. | 1/2 | leave |
| es-cables | auto | ស្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក ឡ្ក | 0/2 | leave |
| es-lector | product_en | Word and item names are listed here. | 0/2 | leave |
| es-lector | en_nohint | *gibberish* | 0/2 | leave |
| es-lector | es | Puebla neonenseueñextorsi. | 0/2 | leave |
| es-lector | auto | Where can I own a seven-legged horsey? | 0/2 | leave |
| es-no | product_en | D-117, no. | 1/1 | leave |
| es-no | en_nohint | *gibberish* | 0/1 | leave |
| es-no | es | D-117, no. | 1/1 | leave |
| es-no | auto | *gibberish* | 0/1 | leave |
| en-installed | product_en | D-117 lock installed, yes. | 3/3 | set_answers |
| en-installed | en_nohint | The 117 lock installed, yes. | 2/3 | leave |
| en-installed | es | D-117 loco instalado, sí. | 1/3 | leave |
| en-installed | auto | The 117 lock installed, yes. | 2/3 | leave |

`AGENT_LANG` is **en**. `src/components/SurveyAgentPanel.jsx` transcribe always sends that. Server would take `es` and a Spanish hint, but the app never does.