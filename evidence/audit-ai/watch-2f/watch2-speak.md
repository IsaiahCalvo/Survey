# Probe 22 — Talk spokenReply vs TTS

Spend **$0**. Client `spokenReply` (2 sentences, 220 chars) then Groq TTS `speechText` 200 / OpenAI 600. Issue [#2228](https://github.com/IsaiahCalvo/Survey/issues/2228).

| id | spoken | chars | email fragment? |
| --- | --- | --- | --- |
| set-d117 | Set D 117: cable Y, reader N. Added a note. | 43 | false |
| email-paren | Confirm power with Maria Lopez (maria. lopez@example. | 53 | true |
| email-note | Set D 117 lock yes. Then add a note that Maria Lopez at maria. | 62 | false |
| url | See for more. Ok. | 17 | false |
| long-tag | 310H-R1409 is installed. Card reader yes. | 41 | false |
| rev-a | Follow up on Rev. A drawings for Door 4. | 40 | false |

`spokenReply` splits on every `.`, so `maria.lopez@example.test` becomes two “sentences”. The voice says the name and a broken address. URLs are stripped; emails are not.
