# Survey #1732: [Tester] Survey: underlines on adjacent words merge into one

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1732
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a Project and a drawing with adjacent room-label words (here: Pass14 South Amboy Chain — Fake Plan — First Floor, “STORAGE 103”) on Survey Nightly `271c310`.
3. Underline the first word, then underline the next word beside it.
4. Click the underline and look at how many annotations are selected and at the width in Properties.

## What went wrong

The two underlines on the adjacent words STORAGE and 103 merged into one underline. Properties showed “1 annotation selected” and Transform W 95.8 (`1650-underlines-merged-1-selected.webp`).

Two underlines on words that were not next to each other (here: on the title line) still stayed separate and a rectangle-select showed “2 annotations selected” (`1650-underlines-2-selected.webp`). That is the #1650 pair-select fix, which passed. This merge is a different problem, only seen on adjacent words.

Survey Nightly `271c310` (version 0.1.48). About 6:45 PM ET (America/New_York), Nov 25 2026.

## What it should do

Each underline stays its own annotation, the same as two underlines on words that are not next to each other.

## Files

- `1650-underlines-merged-1-selected.webp`
- `1650-underlines-2-selected.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
