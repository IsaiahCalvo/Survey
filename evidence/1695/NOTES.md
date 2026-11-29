# Survey #1695: [Tester] Survey: Note text not shown after adding a note

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1695
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open a project PDF.
3. Open More tools > Note, type "Zorvel test note one", click Add, then click the page.
4. Select the note.

## What went wrong

The panel subject says "Rectangle" and the Note field is empty.

Tested Nov 25 2026, about 1:15 PM ET, Nightly build 0.1.48 (SHA c6deab7, deployed from main #1670 around 12:12 PM ET Nov 25).

## What it should do

The panel shows the note's text.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
