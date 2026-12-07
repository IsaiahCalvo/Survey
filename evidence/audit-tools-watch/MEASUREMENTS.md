# Probe 1 — markup toolset vs Bluebeam Revu / Fieldwire / Procore Drawings

Watch 2026-12-07 14:09 UTC. Local Nightly `http://127.0.0.1:5173/?testPdf=clickable-link-test.pdf`. Throwaway fixture only. Flags: `tool-groups-five` and the usual Nightly chrome flags. Not a live project.

Open editor **3480 ms** (same class as #2230). Every tool arm except Highlight text was **434–782 ms**. Highlight text arm **4601 ms** because the button is not in the Text row on default Nightly (rollout flag `text-highlight-tool`).

## Table

| Tool | Does the name? | Survey (timed) | Missing / worse | Bluebeam Revu | Fieldwire / Procore Drawings |
| --- | --- | --- | --- | --- | --- |
| Cloud | **Yes** — scalloped revision cloud, Bump 2, Style Cloud | Draw **276 ms**. Arm **782 ms**. | No Cloud+ (cloud + comment leader in one tool). Cloud is a rectangle with cloud stroke, not a freeform polygon cloud. | Cloud (polygon) + **Cloud+** (cloud + leader/comment). Any shape can take Cloud style. | Cloud markup on drawings. No bump size, no Cloud+. |
| Callout | **Yes** — box + knee + arrow tip, text typed | Draw **486 ms**. Parts: `line1, line2, textBox, arrowTip, knee`. Text “Move panel to east wall” landed. | No extra / multiple leaders. Box did not grow with the sentence (wraps “ea / st wall”). | Callout with knee, extra leaders, subject/status. | Usually a text pin or punch comment, not a PDF callout. |
| Arrow | **Yes** — line with an arrowhead | Draw **259 ms**. “Arrow ends” control present. | Fine vs Fieldwire. Bluebeam still wins on start/end style presets and dimension arrows. | Arrow + Line with start/end styles. | Simple arrow markup. |
| Measure | **Yes, 1:1** — Length **3.46 in (no scale)**; Area **3.66 sq in (no scale)**; honest “No scale set. Set scale” | Length **227 ms**. Area **723 ms**. | Nightly row is Page scale, Length, Perimeter, Area, Counter. No Diameter / Radius. Angle is rollout `measure-angle`. | Length, Area, Perimeter, Volume, Diameter, Radius, Angle, Count, Polylength, Viewports. | Scale + distance/area on plans. Fewer kinds. |
| Count | **Yes** — taps 1–4, series “Count 1”, Start 1 | Four taps **1008 ms** (includes 90 ms gaps). | No per-page legend export like Bluebeam Count column. Otherwise it does the job. | Count + legend + Markups List column. | Punch pins, not takeoff counts. Procore counting lives in Estimating. |
| Highlight | **Freehand yes.** Text-highlight **not in the Text row** on default Nightly | Highlighter stroke **336 ms**, yellow band. | Highlighter is freehand-only (KAL-240). `text-highlight-tool` is a rollout flag, so a PM on Nightly cannot highlight glyphs like Bluebeam Highlight Text. | Highlight (area) + Highlight Text (glyphs). | Freehand highlighter only. |

## Verdict

Cloud, Callout, Arrow, Length/Area, Counter, and freehand Highlighter all do what their names promise. The construction-PM gap vs Bluebeam is **Cloud+**: you cannot hang a comment on the cloud itself — you draw a Cloud, then a separate Callout. Filed if not already open.

## Evidence

- `cloud.png` `callout.png` `arrow.png` `highlighter.png` `highlight-text.png` `measure-length.png` `measure-area.png` `counter.png`
- `group-draw.png` `group-shapes.png` `group-text.png` `group-measure.png` `group-insert.png`
- `report.json` `tools.webm`
