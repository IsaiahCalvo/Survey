# Search and filtering — 2026-12-07 13:05 UTC

Local Nightly `?testPdf=clickable-link-test.pdf`, flags `markup-list` / `markup-group-by` / `mark-note` / `mark-subject` / `project-photos`.

## On the sheet

| Action | Result |
| --- | --- |
| Draw rectangle | Lands; Annotations list **Rectangles 1** |
| Note field after draw | Not in the selection chrome (rect was not left selected) |
| Open Annotations | **203 ms** |
| Search `V-104` | **0 of 9 annotations** (456 ms) |
| Search `Rectangle` | **1 of 9**, author Isaiah Calvo, p. 1 |
| Ctrl+F | Did not open PDF text search while the Annotations box was focused |

Kind search works. A tag / note string does not, because those words are not on the mark.

## Home

Welcome back covers the list (#2160). Placeholder **Search documents…** / **Ctrl+K**. No Photos tab on this guest home. No search of marks, notes, photos or tags.

## vs Fieldwire / Bluebeam

| Job | Fieldwire / Bluebeam | Survey |
| --- | --- | --- |
| Find a punch / mark by tag across a job | Fieldwire project search | Not on home |
| Find a markup by kind on this PDF | Bluebeam Markups List | Annotations search, OK |
| Find by comment / subject / photo | Bluebeam comments; Fieldwire photos | V-104 → 0 of 9; no photo search |
