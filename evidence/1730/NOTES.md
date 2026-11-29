# Survey #1730: [Tester] Survey: New note box loses focus mid-typing and keystrokes switch tools

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1730
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a Project and a drawing (here: Pass14 South Amboy Chain — Fake Plan — First Floor) on Survey Nightly `271c310`.
3. Add a Note and, in the New note box, type a full sentence at a normal desktop pace (here: “Check the wombat door hinge”) without clicking away.
4. Look at the saved Note text in Properties, and at which tool is active after Add.

## What went wrong

The first try saved only “Check the womba” (`1695-note-props-truncated.webp`). Properties already showed “1 annotation selected · Note,” so the mark itself was created, but the rest of the sentence was missing. After Add, the toolbar had jumped to Draw with Eraser active (`1695-after-add-tool-switched-eraser.webp`). It looks like the New note box lost focus mid-typing, and the remaining keys (“t door hinge”) were treated as tool shortcuts. A slower retry of the same sentence saved the full text (`1695-note-props-pass.png`).

This is not #1716 (pressing Enter in a marker’s “Add a note…” box does not persist the note). That issue is about a different box and a different failure, and it is already closed. Here the New note composer loses focus while typing, the text is cut short, and the leftover keys switch tools.

Survey Nightly `271c310` (version 0.1.48). About 6:42 PM ET (America/New_York), Nov 25 2026.

## What it should do

The New note box keeps focus while you type. The whole sentence is saved, and leftover keystrokes do not change tools.

## Files

- `1695-note-props-truncated.webp`
- `1695-after-add-tool-switched-eraser.webp`
- `1695-note-props-pass.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
