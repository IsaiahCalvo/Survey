# Pass 47 — phone and tablet sizes, hand-offs

Local e2e only. Olive Owner (Vault tester). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on :5174. Did not open live Plot Sign in or the production ref. Throwaway **P47ZIG307e**. Harness patches were not applied to product trees. Kong `:54421`. Touch emulation (`hasTouch`, `isMobile` when short side &lt; 600). Screen size set so Survey’s `max-device-width/height: 599px` phone layout can fire. Protected projects were not touched.

## Viewports

| id | CSS viewport | screen | Survey `phoneMedia` | Walk `max-width:639` | Plot `max-width:767` |
| --- | --- | --- | --- | --- | --- |
| se-p | 375×667 | 375×667 | true | true | true |
| se-l | 667×375 | 375×667 | true | **false** | true |
| iph-p | 390×844 | 390×844 | true | true | true |
| iph-l | 844×390 | 390×844 | true | **false** | **false** |
| tab-p | 768×1024 | 768×1024 | **false** | false | false |
| tab-l | 1024×768 | 768×1024 | false | false | false |

Overflow-x was **0** on every surface. Document-level horizontal scroll was not the failure mode; clipping of toolbars and sheets was.

## Sign-in timings (ms)

| | se-p | se-l | iph-p | iph-l | tab-p | tab-l |
| --- | --- | --- | --- | --- | --- | --- |
| Survey | 2007 | 2340 | 1835 | 2307 | 2311 | 1812 |
| Walkthu | 991 | 892 | 881 | 955 | 775 | 851 |
| Plot load (no Sign in) | 861 | 836 | 1404 | 764 | 889 | 813 |

Plot Sign in button **false** on every size. Did not click it.

## Tap targets under 44px (visible controls)

Survey phone: **Open account menu 28×28**, **New project 105×28**, **Select 36×36**, **Drag 24×36**, hidden desktop **Projects 116×23**. Phone More (⋯) **44×36** (height short). Markup **Pan 28×28** (`/mobile` PDF).

Walkthu: **Sort by File 15px** tall; empty-walk **Add plan 91×37**; sync chip **20×20**. Text tools clipped (left 359, right 403 on a 390-wide walk).

Plot: **New Project 122×28**, **Open… 58×27**, Create/Cancel **139×28** (portrait) / **79×28** (landscape card).

## Survey flows (390 portrait → 844 landscape)

Drill into **P47ZIG307e proj** from `.projects-mobile-folder-row` (the desktop `.projects-list-row` is in the DOM and a force-click on it does nothing on the phone). Files: **Send to Plot**, **Send to Walkthru**. Row ⋯: Rename, Duplicate, Share, Add member, Get link to project, Upload, OneDrive, Send back to Plot, Pin, Export, Manage, Settings, Close, Leave, Delete.

ISS-1 opened. Title edit + CDP “keyboard” (height 520): title at y=88–124, **not covered** (it sits at the top of the sheet). Rotate to 844×390 mid-edit: SQL saved **P47ZIG307e rotated**. The issue sheet **does not fit**: project title clipped at the top, description clipped at the bottom. Close (×) still visible.

Issue **+** photo is on the sheet; `setInputFiles` did not insert a `project_photos` row (count 0). Photos tab did not replace the open sheet.

`/mobile?testPdf=clickable-link-test.pdf` loaded in **8432 ms**. Portrait: phone rail 28×28, Pages dock, sheet visible. Landscape: rail still present (not hidden); the page letterboxes. Tablet 768 `/mobile`: **desktop** tab chrome (`phoneMedia` false) — #2191.

## Walkthu flows

390 walk: empty state, **Start**, share menu with Share walkthrough, PPTX/XLSX, **Send to Plot**, **Send to Survey** (project picker + disabled **Send and open Survey**). Mic-blocked toast sits on the lower share rows. Add plan file input accepted a PNG but the walk stayed empty. Landscape 844: one full tool row (no longer clipped), `walkPhone` false.

768 tablet: desktop sidebar (Documents 2, Projects, Templates, Archive, e2e-owner Free). Not the phone chip strip.

## Plot flows

Landing card only. 390: phone-ish card, Create Project, Create/Cancel 28px tall. 844×390: `plotPhone` false — Create Project sits on the desktop landing (New Project / Open still clickable behind). 768: same desktop landing, lots of empty ground. Did not create a job. Did not Sign in.

## Protected / cleanup

Throwaway projects **0**, throwaway walks **0**. P13 Eddie still **editor**. E2E Sample Project intact. P19 pin **P19 Camera pin**. Plot jobs **P12Pass12Job**.
