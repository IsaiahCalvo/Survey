# Survey #1770: [Tester] Survey: On phone, tapping a comment in the Comments panel resolves it, and Undo doesn't undo

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1770
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly.
2. Set the browser to iPhone 16 width (393×852).
3. Open project Pass33 Quokka Survey and drawing B02.
4. Open the Comments panel (the bottom sheet).
5. Tap the comment body text of an open thread (here: “Pass96 page comment pin”) — not the “Comment on page 1” kind label, and not the Resolve button.
6. When the “Thread resolved” toast appears, tap Undo.

## What went wrong

Tapping the body resolved the thread. A “Thread resolved” toast appeared, the Open count went from 4 to 3 (Resolved 1), and the row left the Open list. Tapping Undo closed the Comments sheet and the thread stayed resolved. It had to be put back with Resolved tab > Reopen. The thread is Open again now.

Tapping the kind label “Comment on page 1” did open the on-page pin card, so that path works. This was reproduced 2 of 2 times on the Pass96 page-comment pin row.

Survey Nightly `bd75379` / 0.1.48 (PR #1756; the page-comments-one flag was already on). Tested Nov 26, 2026, about 3:53 AM ET (America/New_York).

Pass 92, on the older SHA `a53f968` at the same phone size, did not report this, but that pass also did not tap the body text of an existing thread. This is not a claim that PR #1756 caused it. Searched open Survey issues for a phone Comments-panel tap that resolves a thread, or a “Thread resolved” toast whose Undo does not undo; no match. #1664 (closed) is about typing firing tool shortcuts, which did not recur here.

## What it should do

Tapping the comment body opens the thread or its pin card, or at least does not resolve it. Undo in the toast returns the thread to Open and leaves the Comments panel open.

## Files

- `pass96-row-before-tap.webp`
- `pass96-tap-resolves-phone-first.webp`
- `pass96-tap-resolves-phone.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
