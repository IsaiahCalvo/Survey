# Survey #1642: [Tester] Survey: after Rotate right, the page thumbnail stays in the old orientation until a reload

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1642
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open the project "Pass5 Draw QA" and first-floor.pdf.
3. Open the page "..." menu for page 2 and choose Rotate right.
4. Look at page 2's thumbnail in the Pages panel, then reload and look again.

## What went wrong

Page 2's thumbnail stays landscape until a reload, then shows the new orientation.

The page menu's Reset stayed greyed out after the rotate. That part matches the Nightly code and is not this bug: Reset only clears a presentation transform (a mirror, or a turn away from the rotation the page was opened with). Rotate right is folded into the PDF itself, so Reset has nothing to undo; Undo is the way to take the rotate back.

Tested Nov 25 2026, about 3:49 AM ET.

## What it should do

The thumbnail turns with the page as soon as Rotate right is used.

## Files

- `first-floor.pdf`
- `first-floor-2.pdf`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
