# Survey web audit — coverage notes

Auditor: Cloud agent for Isaiah Calvo. Local Nightly only. No product-code changes. No PR.

Branch: `audit/survey-web`  
App: local Vite `VITE_RELEASE_CHANNEL=nightly` at `http://127.0.0.1:5173`  
Routes: guest home `/`, `?hubPreview=1`, `?testPdf=clickable-link-test.pdf` (mock developer, no live login)  
Viewports: desktop 1440 and 1280; phone 390, 430; 844 landscape  
Evidence: `qa-evidence` commit `f0b1d6dc8` under `evidence/audit-*`

## Existing GitHub state

- `audit` label exists (purple).
- Parallel auditors already filed `[Audit-Arch]`, `[Audit-Agent]`, `[Audit-CrossApp]` (about #2107–#2130).
- This run files `[Audit-UI]`, `[Audit-UX]`, `[Audit-Mobile]`, `[Audit-Compare]`, `[Audit-Feature]` only. Searched before filing; no duplicates.

## Pass log

| Pass | Area | Status | Issues |
| --- | --- | --- | --- |
| 0 | Setup, flags, competitor public pages | done | — |
| 1 | Guest home, hub preview, editor chrome 1440/1280, tool groups | done | first-paint empty home |
| 2 | Confirm Insert/Measure/Share/View/rails; phones 390/430/844 | done | mobile + share + layers + insert |
| 3 | Competitor gaps (public pages only) | done | overlay/compare, System Surveyor, punch-on-plan |
| 4 | Export dialog, text highlight, pages, PDF tools | done | XFDF empty toast |
| 5 | Import, real share, multi-user | blocked without local accounts | menus only |
| 6 | Calibrate + every measure kind drawing for real | queued | |
| 7 | Stamp presets + leftover panel; calibrate card | done | leftover Stamp panel |
| 8 | Arrange / align / group, snapshot, signature, hyperlink | queued | |
| 9 | Library without Pages covering the rail | queued | |

## Issues filed this run

| # | Title | Sev |
| --- | --- | --- |
| [2131](https://github.com/IsaiahCalvo/Survey/issues/2131) | [Audit-Mobile] Landscape phone view hides Draw tools and shrinks the page | high |
| [2134](https://github.com/IsaiahCalvo/Survey/issues/2134) | [Audit-Mobile] Phone Measure tools are unlabeled icons jammed into the left rail | high |
| [2132](https://github.com/IsaiahCalvo/Survey/issues/2132) | [Audit-Mobile] Phone Insert and the floating add are both plus buttons | medium |
| [2133](https://github.com/IsaiahCalvo/Survey/issues/2133) | [Audit-Mobile] Page jumper chevron labelled View is only 11 pixels tall | medium |
| [2137](https://github.com/IsaiahCalvo/Survey/issues/2137) | [Audit-UX] Share or export on a drawing only lists exports, not sharing | high |
| [2138](https://github.com/IsaiahCalvo/Survey/issues/2138) | [Audit-UX] Home file Share icon does nothing | high |
| [2135](https://github.com/IsaiahCalvo/Survey/issues/2135) | [Audit-UX] Insert row has no named Page comment tool | medium |
| [2136](https://github.com/IsaiahCalvo/Survey/issues/2136) | [Audit-UI] Layers panel clips the words New annotations go on | low |
| [2139](https://github.com/IsaiahCalvo/Survey/issues/2139) | [Audit-UX] Signed-out home first shows an empty Documents list | medium |
| [2142](https://github.com/IsaiahCalvo/Survey/issues/2142) | [Audit-Compare] No two-sheet overlay or sheet compare like Bluebeam, PlanGrid, or Fieldwire | high |
| [2141](https://github.com/IsaiahCalvo/Survey/issues/2141) | [Audit-Compare] No camera coverage, DORI, or catalog BOM like System Surveyor | medium |
| [2140](https://github.com/IsaiahCalvo/Survey/issues/2140) | [Audit-Compare] Issues and tasks are a project list, not punch pins on the sheet like Fieldwire | medium |
| [2143](https://github.com/IsaiahCalvo/Survey/issues/2143) | [Audit-Feature] Export annotations says there are no marks while the page is full of them | high |
| [2144](https://github.com/IsaiahCalvo/Survey/issues/2144) | [Audit-UX] Stamp picker stays open after you switch to Measure | medium |

## Checked and OK (do not re-file)

- Nightly tag on guest and editor.
- Desktop tooltips use the shared chip (Measure hover at 1440).
- Draw / Shapes / Text / Measure / Insert groups exist on Nightly desktop.
- Pen stroke enables Undo. Rectangle draws and shows a selection bar with author chip.
- Hub Documents, Projects, Templates, Archive switch.
- View card: Fit, Pages, Paper, Lines, Grid, Dark, Hide.
- Layers panel: PDF opacity, Default layer, Focus on selected layer.
- Annotations list groups by kind with authors.
- Survey opens a template picker (Walk Template).
- Measure Length, Polylength, Perimeter, Area, Wall area, Volume, Angle, Counter, Ruler, Page scale are present on desktop.
- Insert Note, Camera, Image, Hyperlink, Audio note, Equation, Snapshot, Signature, Stamp are present on desktop.
- 430 portrait matches 390 chrome.
- Smart fill exists in Survey marker code — do not file “no Dynamic Fill” without a live miss. Version overlay compare exists for the *same* file’s history (`document-versions`) — filed the two-sheet gap instead.
- Export PDF dialog: Annotated / Flattened / Plain, page picks, Restrict editing. Clear in 2 clicks.
- PDF tools: Split, Organize, Rotate, Compress, OCR, Flatten forms, Add password. Footer honestly says Survey marks are not included in those tools.
- Highlight text: drag on “Interactive” worked (2 clicks + drag).
- Pages rail: thumbnail + overflow on the page.
- Stamp presets: Draft issue, For review, Check print, Approved, etc. Clear in 2 clicks.
- Page scale card: architectural presets + Calibrate instead. 2 clicks from Measure.

## False positives from pass 1 (do not file)

- Tiny File/Sheet/Status/Project hit targets — those are table column headers.
- Measure click timeouts — Page scale modal was still open from the script.
- Insert tools “missing” — same modal covered the row. Pass 2 showed them.

## Limits

- Do not sign in to surveytool.app or surveytool-nightly.vercel.app.
- Sharing, live collab, guest links: local menus only.
- `computerUseV2` blocked by Claude usage; Playwright + Chrome used instead. Did not enable paid usage.

## Next

Place a stamp on the page (picker is good; placement untested). Finish calibrate by drawing a known length. Arrange / align / group on a selected mark. Snapshot, signature, hyperlink, audio note. Library without Pages covering the rail. Import (Upload PDF on guest home). Phone 430 is the same chrome as 390 — do not re-file. Do not re-file Export PDF (that dialog is fine). Do not re-file Stamp presets.
