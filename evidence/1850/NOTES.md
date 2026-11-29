# Survey #1850: [Tester] Survey: at 390, Select's move handle moves only the status dot, not the camera

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1850
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Set DevTools device mode to 390×844 before opening the drawing.
3. Open a project that has cameras on a floor-plan PDF (this pass: Pass274 Alpine Learning, page B01, four cameras already on the plan from a Plot job file).
4. Open Survey mode (bottom-right control) so the status dots are visible.
5. Zoom in on the plan (this pass: Ctrl+wheel), then choose the Select tool and tap a camera until it shows a move handle, a rotate handle, and the action bar.
6. Drag the move handle a short distance (this pass: about 20 px to the right).
7. Press Undo, then Redo, then Done, then reload and reopen the project, B01, and Survey mode.

## What went wrong

Dragging the move handle moved only the small pink status dot about 20 px right. The camera icon and its cone stayed put. Undo put the dot back; Redo moved it again. After Done, a reload, and reopening Survey mode, the dot was still in the new spot, so the camera's data is split (icon in one place, status pin in another).

The selected camera could not be identified. At 390 the page text has no C-1-0x tags, and the action-bar label was too small to read (best guess from list order was C-1-03). This report is about the split move, not the missing tags.

This is not #1815 (marker size at default fit zoom). Here the plan was already zoomed in, the camera selected, and the move handle acted on the status pin instead of the device.

Survey Nightly `3ace92a`. Pass 276c, about 1:15 PM ET (America/New_York), Nov 28 2026. Screenshots described, not uploaded: c-survey-moved.webp, c-survey-undo.webp, c-survey-redo.webp, c-survey-after-reload.webp.

## What it should do

The move handle moves the whole camera — the device icon, its cone, and the Survey-mode status dot — together. Undo, Redo, and a reload keep that one position.

## Files

- `c-survey-moved.webp`
- `c-survey-undo.webp`
- `c-survey-redo.webp`
- `c-survey-after-reload.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
