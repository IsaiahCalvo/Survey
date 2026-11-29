# Survey #1721: [Tester] Survey: at phone width, the Add a Walkthru walk picker covers the Add walk button

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1721
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Set the window to phone width (here: Chrome DevTools iPhone 16, 393×852, touch).
3. From the Projects list, open a Project’s row ⋯ menu and choose “Add a Walkthru walk” (here: into Pass23 Phone Chain).
4. Open the Walk dropdown (“Pick a walk”) and look at the bottom of the screen before picking a walk.

## What went wrong

The dropdown runs past the bottom of the screen and covers the Add walk button until a walk is picked (`chain-walk-picker-overflows.webp`). After a walk is chosen (here: Pass14 South Amboy Chain), the list closes and Add walk is visible again (`chain-mapping.webp`).

Survey Nightly `4f08def`. About 6:13 PM ET (America/New_York), Nov 25 2026.

## What it should do

The walk list stays inside the dialog (or scrolls inside it) so “Add walk” stays visible and tappable while the list is open.

## Files

- `chain-walk-picker-overflows.webp`
- `chain-mapping.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
