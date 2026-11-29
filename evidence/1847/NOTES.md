# Survey #1847: [Tester] Survey: a long PDF name overflows the Create project dialog

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1847
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly.
2. At 1280×800, go to Projects and press New project.
3. Enter a short project name (here: Pass265 Collier edge).
4. Choose PDFs and pick a file with a very long name (here: the Pass265 made-up floor-plan PDF whose name is “Pass265 ” plus about 200 characters). Adding two shorter PDFs at the same time is optional.
5. Look at the Create project dialog before pressing Create project.

## What went wrong

The long filename widened the dialog content past the right edge. There is no ellipsis and no wrap. The Project name field and every file row run past the dialog’s right border. The long row ends mid-character (“…job number P265-N”) with no “…”. Cancel and Create project sit to the left of that overflow.

After the project was created, the Files list on this same desktop width did truncate the long name with an ellipsis, and the emoji name showed correctly. The overflow is in the Create project dialog, not the Files list.

This is not #1845. That issue is the project Files list at 390×844, where names cut off at a shared job prefix so sheets can’t be told apart. This is the Create project dialog at desktop 1280×800, where the layout overflows instead of truncating.

It is also not #1790 (the phone document chip) or #1801 (narrow-desktop project actions clipped).

Pass 265, Survey Nightly. Found by: Grok. Screenshot described, not uploaded (survey-create-dialog-overflow.webp).

## What it should do

The Project name field and the file rows stay inside the dialog. A long filename truncates with an ellipsis, or wraps, so the right border, Cancel, and Create project stay aligned.

## Files

- `survey-create-dialog-overflow.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
