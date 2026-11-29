# Survey #1723: [Tester] Survey: at phone width, reloading a drawing lands on the Projects list

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1723
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Set the window to phone width (here: Chrome DevTools iPhone 16, 393×852, touch).
3. Open a Project and a drawing (here: an existing Project already in the tester account, with Camera markers and a note just saved).
4. Reload the page and look at where you land.

## What went wrong

The reload lands on the Projects list instead of the drawing (`phone-reload-lands-on-projects.webp`). The address bar still shows only the site host, with no drawing path. Opening the Project again does bring back the drawing, and a note saved by tapping away was still there (`phone-note-after-reload.webp`). This is not listed as intended in Known non-issues, and it does not match the desktop reload, which stays in the drawing.

Survey Nightly `4f08def`. About 6:09 PM ET (America/New_York), Nov 25 2026.

## What it should do

A reload leaves you in the same drawing (as it does at desktop width, where a reload stays on the drawing and only turns Survey mode off).

## Files

- `phone-reload-lands-on-projects.webp`
- `phone-note-after-reload.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
