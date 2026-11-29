# Survey #1767: [Tester] Survey: each layer row's accessible name includes Hide, Rename, and Delete

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1767
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly and hard-reload so the build is a53f968 / 0.1.48.
2. Open a drawing (here: Pass33 Quokka Survey, B02) at desktop 1280×800.
3. Open the Layers panel and add a named layer (here: “Pass79 QA Layer”).
4. Inspect the layer row in the DOM / accessibility tree (Chrome).

## What went wrong

The row is a radio whose accessible name concatenates all of its child buttons, for example: “Hide Pass79 QA Layer Pass79 QA Layer Rename Pass79 QA Layer Delete Pass79 QA Layer”. The child buttons themselves have the right names (Hide/Show, Rename, Delete).

This is not #1759 (Insert Signature/Stamp names). Those tools already have aria-labels on this SHA.

Survey Nightly `a53f968` / 0.1.48. About 1:24 AM ET (America/New_York), Nov 26 2026.

## What it should do

The layer row (a radio) is named after the layer, for example “Pass79 QA Layer”. Hide, Rename, and Delete stay on their own buttons.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
