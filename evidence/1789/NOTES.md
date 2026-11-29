# Survey #1789: [UI] Survey: on a phone the drawing viewer controls are under 44px

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1789
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly.
2. Set the window to 390px wide (phone).
3. Open a drawing.
4. Inspect the top bar, page jump, zoom control, and comment pins, and read their box sizes.

## What went wrong

On a phone-width drawing, frequent viewer controls are under the 44px touch size the suite already uses (Walkthru #405, Survey #1777).

Measured at 390px wide:
- Back, Export, Share, page arrows, Undo, and Redo: 28x28
- Jump to page: 78x20
- Zoom options: 27x20
- Comment pins: 26x26
- Drag handles: 24x36

This is not #1777 (signed-out sign-in dialog and sidebar) and not #1722 (imported plan markers drawing as tiny dots).

## What it should do

Size only: a tap target about 44px tall for these frequent controls, the same rule as #1777 and Walkthru #405. No new layout or wording.

## Files

- `15-phone-drawing-bottombar.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
