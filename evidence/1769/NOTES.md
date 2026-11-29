# Survey #1769: [Tester] Survey: Flattened PDF burns in only the marks of the current mode

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1769
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a drawing that has both a Survey Marker and a drawn rectangle on a custom layer (here: Pass33 Quokka Survey, sheet B02, with the Cameras marker near Node 2 and the Pass79 QA Layer rectangle).
3. Click Survey (right rail) to enter Survey mode. The marker shows; the rectangle is hidden.
4. Share or export > Export PDF… > Flattened. In Layers, Default layer (1) and Pass79 QA Layer (1) are both checked. Click Export and open the PDF.
5. Click Exit (normal mode) and repeat step 4.

## What went wrong

The Flattened PDF burns in only the marks of the current mode. No single export holds both marks.

- Exported from Survey mode (`pass33-flattened.pdf`, 1 page, 1224×792): the plan and the Survey marker (pink filled square near Node 2) are there, but the Pass79 red rectangle is missing (`flattened-b02-1.png`).
- Exported again right after Exit, in normal mode (`pass33-flattened-retry-normalmode.pdf`): the red rectangle is there, but the Survey marker is missing (`flattened-retry-1.png`).
- Both times the dialog listed Default layer (1) and Pass79 QA Layer (1) as checked, and the Flattened footer said “1 page · marks burned in” (read from the accessibility tree).

On-screen, markers showing only in Survey mode and drawn marks hiding in Survey mode is intended (#1613 / PR 1614). #1613 does not say Flattened PDF export should follow the current mode. This is also not #1745 (Annotated PDF and Export project ZIP leave Survey markers out entirely; here the marker does burn in when exported from Survey mode) and not #1726 (comment pins in Annotated PDF).

A Plain PDF of the same page is the bare drawing, with no marker and no rectangle, which matches the dialog text “Just the drawing, with no marks at all.”

Tested Nov 26 2026, about 2:18–2:20 AM ET (America/New_York), Survey Nightly `a53f968` / 0.1.48.

## What it should do

Every checked layer's marks are burned into the Flattened PDF, whatever the current mode. The dialog lists both layers as included, so one Flattened export should hold both the Survey marker and the drawn rectangle.

## Files

- `pass33-flattened.pdf`
- `flattened-b02-1.png`
- `pass33-flattened-retry-normalmode.pdf`
- `flattened-retry-1.png`
- `survey-b02-before-export.png`
- `survey-b02-before-export-2.png`
- `survey-b02-normal-mode-rect-visible.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
