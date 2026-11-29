# Survey #1753: [Tester] Survey: opening a linked drawing leaves the issue dialog peeking under the viewer toolbar

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1753
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open the project Pass33 Quokka Survey, Issues tab, and the issue ISS-1 (“Pass64 quokka issue”).
3. If it has no linked drawing yet, link B02 (Pass32 Quokka Import - B02 Pass28 Walk QA, page 1.pdf).
4. Click that linked drawing and look at the top of the viewer, behind the tool bar.

## What went wrong

The drawing opens and is usable (B02, with the Pass 61/62 comment thread). The ISS-1 dialog stays open (one dialog still mounted). Its top edge peeks out from behind the viewer toolbar: a wider rounded bar with “…” to the left of the tool icons (`link-opened-b02.png`, and the same while the page is still opening in `link-opening.png`). On a normal viewer with no issue dialog open, that header is flat and has no extra bar or “…” (compare a drawing opened from the project, not from an issue link).

This is not #1660 (the View card opening behind the Properties panel) and not #1743 (a new task/issue row appearing behind the create dialog).

Survey Nightly `ac17be6` / 0.1.48. Tested Nov 25 2026, about 11:49–11:50 PM ET (America/New_York).

## What it should do

The issue dialog closes, or stays fully hidden behind the viewer, so the viewer toolbar sits on a clean header.

## Files

- `link-opened-b02.png`
- `link-opening.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
