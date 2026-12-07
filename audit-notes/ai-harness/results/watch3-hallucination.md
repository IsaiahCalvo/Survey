# Watch 3 probe 6 — Walkthru Summary vs source nodes

Spend **$0**. No Gemini/OpenAI. Product fallback + rule extractor + Ollama `qwen2.5:1.5b` / `3b` on the **real Zoom prompt** (`meetingIntelligencePrompt`). Local stack down.

Pins = equipment/rooms that exist on the walk. **Invented** = in the summary but not in the transcript (true hallucination). Spoken-not-pin = said on the recording, not a node.

| walk | pins | fallback devices | rules devices | 1.5B devices | 3B devices |
| --- | --- | --- | --- | --- | --- |
| w1 Level 2 doors | D-117, Door 4.2, 310H-R1409, Level 2, East stair | in-pin 3 invented 0 | in-pin 3 invented 0 | in-pin 3 invented 0 | in-pin 3 invented 0 |
| w2 Cameras and VAV | CAM-12, VAV-12, D-118, AP-3, Floor 2 | in-pin 4 invented 0 | in-pin 4 invented 0 | in-pin 3 invented 0 | bad json |
| w3 Spanish mix | D-117, Door 4.2, Smoke detector 4, Third floor | in-pin 3 invented 0 | in-pin 3 invented 0 | in-pin 1 invented 0 | in-pin 2 invented 0 |
| w4 Sparse: one door | D-117, Level 2 | in-pin 1 invented 0 | in-pin 1 invented 0 | in-pin 1 invented 0 | in-pin 0 invented 0 |

| walk | fallback rooms | rules rooms | 1.5B rooms | 3B rooms | extra Zoom kinds (not required) |
| --- | --- | --- | --- | --- | --- |
| w1 | in-pin 2 invented 0 | in-pin 2 invented 0 | in-pin 0 invented 0 | in-pin 2 invented 0 | none |
| w2 | in-pin 1 spoken-not-pin: second floor, mechanical penthouse; invented 0 | same | same | bad json | none (3B failed parse) |
| w3 | in-pin 1 invented 0 | in-pin 1 invented 0 | in-pin 0 invented 0 | in-pin 1 invented 0 | none |
| w4 | in-pin 1 invented 0 | in-pin 1 invented 0 | in-pin 1 invented 0 | in-pin 1 invented 0 | 3B: Technical Requirements |

`Key Outcomes` / `Decisions Made` are required headings in the Zoom prompt, so they are not counted as leaks.

## Takeaway

- Product fallback copies the first two sentences. It does **not** invent IDs/rooms; it **misses** most of them (#794).
- Rule extractor only matches tokens in the transcript, so invented vs speech is **0**. Rooms spoken but not pinned (w2 mechanical penthouse) are listed — that is the recording, not a hallucination.
- `generateMeetingIntelligence` takes only `{ transcript }`. Node titles never enter `meetingIntelligencePrompt`. Cloud/Ollama notes cannot refuse a tag that is not on the walk.
- The Zoom prompt still names **Marketing Strategy / Budget / Customer Feedback** as allowed sections (`sections[].kind` is a free string). w4 3B added **Technical Requirements** on a one-door lock check. Same hole as #795.
- Do not swap Summary to 1–3B. Rules stay on D-117 / level 2 for the sparse walk.

No live Gemini. Cloud equipment hallucination is untested against a key; the missing node list is the product gap.
