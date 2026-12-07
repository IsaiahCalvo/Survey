# Probe 19 — Spanish site speech vs English-only Talk

Spend **$0**. Product `planOfflineTurn` vs scratch `grammar-v2`. `AGENT_LANG` is hardcoded `en` (owner 2026-10-26). Issue [#2218](https://github.com/IsaiahCalvo/Survey/issues/2218).

Device locale es-MX → **en-US**. Server still has `SURVEY_AGENT_LANGUAGES = en, es` and a Spanish system note, but the app never sends `lang: es`.

| id | said | product | v2 | dangerous N? |
| --- | --- | --- | --- | --- |
| es-installed | D-117 está instalada | leave | leftover add_note D-117 all=null | product=false v2=false |
| es-no-power | D-117 está instalada pero no tiene corriente | leave | leave | product=false v2=false |
| es-works | D-117 funciona | leave | leftover add_note D-117 all=null | product=false v2=false |
| es-cables | Cables jalados sí en D-117 | leave | planOfflineTurn set_answers D-117 all=null | product=false v2=false |
| es-lector | Puerta D-117 lector sí | leave | leftover set_answers D-117 all=null | product=false v2=false |
| es-no | D-117 no | leave | leftover set_answers D-117 all=N | product=false v2=true |
| en-installed | D-117 lock installed yes | set_answers D-117 all=null  | planOfflineTurn set_answers D-117 all=null | product=false v2=false |

Product wrote N on: none. grammar-v2 wrote N on: es-no.
