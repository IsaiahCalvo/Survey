# Survey #1663: [Tester] Survey: Insert image can't be found, and the Text toolbar's Image button does nothing

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1663
State when backfilled: closed

## Steps taken

1. Look for Insert image in the toolbars, menus and Keyboard shortcuts, and search "image" and "insert" in Find a tool.
2. Pick a Text mark so the wider Text toolbar shows, then press its Image button.

## What went wrong

Find a tool says "No tool matches" for both words. The only Image button is in the Text toolbar, and four presses did nothing visible: no picker, no dialog, no pressed state, no tooltip. This may be a file picker the test browser hides, so a retest with a real image file is needed. Grok's #1633 found the tool another way, so please say where it lives.

## What it should do

Insert image can be found, and pressing Image opens a file picker or arms the tool.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
