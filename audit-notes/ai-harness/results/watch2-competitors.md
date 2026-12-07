# Probe 12 — Survey Talk/Look and Walkthru Summary vs competitor AI/voice

Spend **$0** product AI. Public pages + videos, 2026-12-07 (Firecrawl search excerpts).

Ours: Survey Talk writes checklist answers with tools; Look is free-text vision on one photo; Walkthru Transcribe + Zoom-style Summary JSON.

## What they ship (public)

| vendor | AI / voice today | source |
| --- | --- | --- |
| Bluebeam Max | Revu connected to Claude (and Copilot / AnythingLLM) over MCP: prompt to update markups and make reports. OCR in Revu is old (text on PDFs), not a new vision chat. | [bluebeam.com/bluebeam-max](https://www.bluebeam.com/bluebeam-max/), [support MCP + Claude](https://support.bluebeam.com/revu/how-to/mcp-claude.html) |
| Fieldwire Field Intelligence | Search plans / tasks / photos. **Voice-driven task creation and updates** — log progress, assign work, capture issues with no typing. | [fieldwire.com/ai](https://www.fieldwire.com/ai/), video [AI on the jobsite](https://www.youtube.com/watch?v=ZyorNiQu6PM) |
| SafetyCulture / Mitti | AI inspection summary; hazard report **from a photo or a voice note**; agents that write the description. | [mitti.com/ai](https://mitti.com/ai), [AI safety inspection](https://mitti.com/topics/safety-management-system/ai-safety-inspection) |
| OpenSpace | Spatial AI maps 360 captures onto the plan. **AI Autolocation pins issues** where GPS cannot. | [openspace.ai/why-choose-openspace](https://www.openspace.ai/why-choose-openspace/), [platform](https://www.openspace.ai/platform/) |
| Procore AI | Side-panel agents. **Cites sources and stages every proposed change for human review.** Dictate / voice memos into daily logs. Not Talk-style tools that write immediately. | [support.procore.com/products/online/procore-ai](https://support.procore.com/products/online/procore-ai), [procore.com/ai](https://www.procore.com/ai), [Daily Log agent](https://www.procore.com/ai/agents/daily-log) |

## Ours vs them

| job | we are better | we are worse |
| --- | --- | --- |
| Speak a door and fill a survey | Talk has tools (`set_answers`) on the live item. Bluebeam MCP is a chat next to Revu, not a field checklist. | Procore **stages** the write. Talk applies the tool as soon as the model calls it (#2184 is the delete case of the same shape). |
| Read a tag / sheet | Look can answer “what does this plate say” in two sentences. | Bluebeam already has **PDF text/OCR**. Look sends the whole JPEG and skips Survey’s own Tesseract / pdf.js text (probe 14). |
| Walk recording → tasks | Local whisper.cpp exists; Summary can run without OpenAI. | Fieldwire **creates assigned tasks from voice**. Walkthru Summary is Zoom notes; fallback captures **43%** of gold actions and **0** owners (probe 13, #794/#795). Punch assign/due is already #755. |
| Photo of a hazard | Look answers one question about one photo. | Mitti writes a hazard description from a photo or voice note and ties it to an inspection. Output gap is #845. |
| 360 walk → pin on plan | — | OpenSpace Autolocation. Walkthru is a 2D PDF + manual Nodes (#754). Not an AI-model swap; skip as a Talk/Look ticket. |
| Cite where the answer came from | — | Procore Deep Search cites project files. Talk/Look/Summary return prose with no source chips. |

## Gaps worth building (AI-specific, not already a compare ticket)

1. **OCR/text first on Look** — printed tags and vector sheets. New Survey issue. Do not duplicate #2150 (guessing).
2. **Stage + cite before Talk writes** — Procore’s control model. New Survey issue (adjacent to #2184, not the poison-note case).
3. **Voice → assigned task on a Node** — Fieldwire Field Intelligence. Comment on #755; do not refile punch status.
4. **Construction Summary (rooms, devices, owners)** — already #795 / #794. Probe 13 scores it; no third ticket.
5. **Photo/voice hazard write-up** — comment on #845. Do not refile the branded-report ticket.
6. **360 Autolocation** — already #754. Out of this watch’s Talk/Look/Summary slice.

Prices on those public pages were marketing, not a rate card. Not used here.
