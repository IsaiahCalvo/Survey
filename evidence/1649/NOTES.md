# Survey #1649: [Tester] Survey: dragging a signature tile from the Signature panel onto the page places nothing

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1649
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open the project "Pass5 Draw QA" and first-floor.pdf.
3. Open Text > Signature and use a saved signature (here: the QA Tester card).
4. Drag that saved tile from the Signature panel onto the page and let go.

## What went wrong

Dragging a saved signature tile from the Signature panel onto the page places nothing.

Clicking the card and then clicking the page does place an Image mark, with a preview that follows the cursor. Dragging on the page itself (after the signature is already picked) also places it, at the drag start at a fixed size; that path is fine.

In the Nightly code the shared placement layer (`markLibraryPlacement.js`) is supposed to support "press an item and drag it onto the page: it lands where it is let go" via `beginLibraryDrag`. The Mark Library panel starts that drag. The Signature card does not: its tiles only record the pointer type and arm the item on click (`armLibraryItem`). The tile image is `draggable={false}`, so a drag from the panel never becomes a library drop.

Related: https://github.com/IsaiahCalvo/Survey/issues/1647 was closed as not planned; that report was a miss (the tester had clicked the panel header). This report is only the panel-tile drag.

Tested Nov 25 2026, about 4:02 AM ET.

## What it should do

The signature is placed where it is dropped, the same way a tile dragged from the Mark Library lands on the page.

## Files

- `first-floor.pdf`
- `first-floor-2.pdf`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
