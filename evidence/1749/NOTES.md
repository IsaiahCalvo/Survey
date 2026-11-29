# Survey #1749: [Tester] Survey: Photos tab thumbnail is a blank grey tile for about 10 seconds after a reload

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1749
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open the project Pass33 Quokka Survey and its Photos tab.
3. Add a small local photo if one is not already there (here: a 320×240 PNG, 3 KB, labeled “PASS63 FAKE QUOKKA PHOTO”). Confirm the thumbnail appears right after the upload.
4. Reload the project, stay on the Photos tab, and watch the tile.

## What went wrong

Right after the upload, the thumbnail is visible (`photo-added.png`). After a reload, the tab already knows the photo is there (“Today 1”, “1 of 1”), but the tile is a plain grey rectangle with no spinner or placeholder image for about 10 seconds (`photo-after-reload-blank-thumb.png`). Then the picture appears (`photo-after-reload.png`). The photo itself is fine: the viewer opens it, and it was uploaded by Grok Tester at 11:39 PM ET.

This is not #1687 (a PDF page thumbnail in the Pages panel that stays blank even after a reload). It is the same kind of empty-during-load, no-indicator problem as Walkthu #395, on Survey’s project Photos tab.

Survey Nightly `ac17be6` / 0.1.48. Tested Nov 25 2026, about 11:39–11:40 PM ET (America/New_York).

## What it should do

The saved photo’s thumbnail appears quickly, or the tile shows a loading indicator while the image is fetched. A 3 KB image should not sit empty for many seconds.

## Files

- `photo-added.png`
- `photo-after-reload-blank-thumb.png`
- `photo-after-reload.png`
- `photo-viewer.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
