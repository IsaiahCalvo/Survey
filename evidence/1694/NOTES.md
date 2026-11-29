# Survey #1694: [Tester] Survey: Recolouring selected strikeouts shows no visible change

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1694
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open a project PDF.
3. Make two strikeout marks on text.
4. Shift-click both so they are selected.
5. Choose a new colour.

## What went wrong

There was no visible change.

Related two-marks notes are on https://github.com/IsaiahCalvo/Survey/issues/1650.

Tested Nov 25 2026, about 1:09 PM ET, Nightly build 0.1.48 (SHA c6deab7, deployed from main #1670 around 12:12 PM ET Nov 25).

## What it should do

Both strikeouts change colour.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
