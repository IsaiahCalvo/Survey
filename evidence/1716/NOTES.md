# Survey #1716: [Tester] Survey: pressing Enter in Add a note does not save the note

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1716
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a Project with a Survey Marker (here: Pass19 South Amboy, Camera 1 on B02).
3. In that marker’s “Add a note…” box, type a note (here: “Quibble slow note”) and press Enter.
4. The text appears in the box. Reload right away (about 0.7 s), or wait 5 s and then reload.
5. Compare with typing a note and clicking away instead of pressing Enter.

## What went wrong

After Enter, the text shows in the box (`s2-note-enter-before-reload.png`, “Quibble slow note”). After a reload the box is back to “Add a note…” and the note is gone (`s2-note-enter-lost-after-reload.png`). There is no warning. The same happens after waiting 5 s before the reload. Clicking away does save the note (a later note, “Quibble blur note fastreload,” was saved that way).

This is not #1713 (a saved note missing from the review package). Here the note never persists.

Survey Nightly `4f08def`. About 5:55 PM ET (America/New_York), Nov 25 2026.

## What it should do

Pressing Enter saves the note, the same as clicking away. A reload should still show the text. If it is not saved, there should be a warning.

## Files

- `s2-note-enter-before-reload.png`
- `s2-note-enter-lost-after-reload.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
