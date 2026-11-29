# Survey #1731: [Tester] Survey: after Rotate right, text boxes and signatures stay upright and drift

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1731
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a Project and a drawing (here: Pass14 South Amboy Chain — Fake Plan — First Floor) on Survey Nightly `271c310`.
3. Place two text boxes and a signature on the unrotated landscape page (here: text boxes “here we see the eraser test” in Conference 104 and Break Room 105, and a signature “QA Tester” in Conference 104).
4. Rotate the page right, and look at those marks on the now-portrait page.

## What went wrong

The page and its thumbnail turned portrait immediately (the #1642 fix itself passed). The two text boxes and the signature stayed upright on the rotated page and drifted out of place (`1642-before-rotate.png`, `1642-rotate-right-thumb-updated.png`). One text box ended up partly off the left edge. The signature “QA Tester” stayed screen-upright instead of turning with the plan text.

This is not #1642 (the thumbnail staying in the old orientation until a reload), which now passes. It is also not #1687 (a blank page 2 thumbnail).

Survey Nightly `271c310` (version 0.1.48). About 6:46 PM ET (America/New_York), Nov 25 2026.

## What it should do

Text boxes and the signature rotate with the page and stay in the same rooms, in the same place relative to the plan.

## Files

- `1642-before-rotate.png`
- `1642-rotate-right-thumb-updated.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
