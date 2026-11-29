# Survey #1766: [Tester] Survey: a hidden layer's marks flash during Syncing after a reload

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1766
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly and hard-reload so the build is a53f968 / 0.1.48.
2. Open a drawing (here: Pass33 Quokka Survey, B02) at desktop 1280×800.
3. Open the Layers panel, add a layer, and name it (here: “Pass79 QA Layer”).
4. Draw a mark on that layer (here: a red 2 pt rectangle).
5. Hide the layer and confirm the mark disappears.
6. Reload the drawing and watch the Layers panel and the page while the status reads “Syncing…”.

## What went wrong

For about 2 seconds while the status reads “Syncing…”, the Layers panel lists only “Default layer”, and the hidden layer’s rectangle is drawn on the page (reload-while-syncing-flash.png). Once the status reads “Up to date”, the custom layer reappears as hidden and the rectangle disappears again (hidden-after-reload.png).

The layer list and hidden state are correct after sync. This is a brief wrong display during load, not lost data. It is not #1658 (deleted marks coming back after a reload).

Survey Nightly `a53f968` / 0.1.48. About 1:24 AM ET (America/New_York), Nov 26 2026.

## What it should do

While the drawing reloads, a hidden layer stays hidden: it remains in the Layers list, and its marks stay off the page.

## Files

- `reload-while-syncing-flash.png`
- `hidden-after-reload.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
