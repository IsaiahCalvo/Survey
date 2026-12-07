# Probe 17 — Talk payload: what leaves on a typical turn

Spend **$0**. No model call. Sizes from `SURVEY_AGENT_SYSTEM_PROMPT`, `buildSurveyAgentTools`, and a made-up `get_survey_context` / `get_item` shaped like `surveyAgentTools.js`.

| piece | chars | on every turn? | people / emails / notes |
| --- | --- | --- | --- |
| system prompt | 6834 | yes (server) | no |
| tools JSON | 15246 | yes | no |
| get_survey_context | 859 | yes, injected up front and kept | **example tags, selected name, learned aliases** (here: `Maria's door` → D-117). Not notes, not emails. |
| get_item | 441 | only if called | **full note** — here Maria Lopez + email |
| survey_status | — | if called | up to 20 item names |
| Look photo | ≤1.5 MB | Look only | whole JPEG (#2214) |

`runSurveyAgentTurn` injects context before the first model step so the model does not spend a round trip on `get_survey_context`. That blob then rides every later step of the chat (Groq cached-prefix is why they keep it stable).

What is **not** in context: every item, every note, photo bytes, emails. What **is**: the whole template (every checklist line of every category), one real tag per category, the selected item, and up to 100 learned name/wording pairs.

compactHistory on a forced small cap: 4 messages; spoken “Maria Lopez” in old user text still present = true.

Live Talk (`liveTalk.js`) posts the same context JSON as a realtime **system** item, so OpenAI sees the template + learned aliases on the voice socket too.
