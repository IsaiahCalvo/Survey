# Survey #1720: [Tester] Survey: at phone width, From Walkthru and other hand-off actions are missing from the project screen

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1720
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Set the window to phone width (here: Chrome DevTools iPhone 16, 393×852, touch).
3. Create or open a Project (here: a new Project named Pass23 Phone Chain) and look at the project screen (Files tab).
4. Compare with the same Project’s row ⋯ menu on the Projects list.

## What went wrong

The project screen shows only “Add files” and a “+” button (`chain-project-no-from-walkthru.webp`). Both open the file picker. From Walkthru, From a job file, OneDrive, and Send back to Plot are not on that screen. The workaround is the Projects list row ⋯ menu, which does have “Add a Walkthru walk,” “Add a job file,” “Add from OneDrive,” and “Send back to Plot” (`chain-project-menu.webp`). That hurts the hand-off on a phone, because the usual project-screen buttons are gone.

Survey Nightly `4f08def`. About 6:13 PM ET (America/New_York), Nov 25 2026.

## What it should do

The project screen still offers the Nightly hand-off actions: From Walkthru, From a job file, OneDrive, and Send back to Plot. Those are how a walk is brought into Survey (the guide starts Walkthru to Survey in the Project, with From Walkthru).

## Files

- `chain-project-no-from-walkthru.webp`
- `chain-project-menu.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
