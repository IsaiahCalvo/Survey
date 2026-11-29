# Survey #1726: [Tester] Survey: annotated PDF export leaves out comments

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1726
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open a drawing that has a comment pin, a Pen stroke, and a Text box (here: Pass14 South Amboy Chain — Fake Plan — First Floor, with GT pins in Office 102 and Lobby 101, red Pen ink, and a Text box “here we see the eraser test”).
3. Share or export > Export PDF > Annotated. Leave “Also save the comments (.csv)” off. Open the downloaded PDF.

## What went wrong

The PDF includes the Pen ink (`/Ink`, subject Pen) and the Text box (`/FreeText`, “here we see the eraser test”). The comment pin is missing entirely: no drawn pin, and no `/Text` or `/Popup` comment annotation (`annotated.pdf`, `export-1.png`). The on-screen drawing still shows the GT pins (`final-desktop-device-mode-off.webp`).

The Export PDF dialog’s Annotated mode says “Marks stay editable in Acrobat, Bluebeam and Survey.” The comments control is “Also save the comments (.csv).” That wording does not say pins are left out of the PDF, and “Also” can be read as in addition to the PDF. This is not #1711–#1714 (Export data summary, XFDF, review ZIP, or the Export data file name).

A earlier tester pass treated the missing pin annotations as intended (comment pins are threads, and the export path for them is Comments CSV, not PDF `/Text`). That is not listed in Known non-issues, and the dialog does not spell it out, so this is filed as minor UX rather than lost work in the PDF.

Survey Nightly. A new deploy of `271c310` (PR #1689) became ready at 6:18:39 PM ET; the prior Nightly SHA was `4f08def`. The export file is timestamped 6:19:29 PM ET (America/New_York), Nov 25 2026.

## What it should do

The annotated PDF includes the comment pin (a drawn pin and/or a comment annotation), the same as it includes the Pen ink and the Text box. If comments are not written into the PDF, the Export PDF dialog should say they go only to the Comments CSV.

## Files

- `annotated.pdf`
- `annotated-2.pdf`
- `annotated-3.pdf`
- `export-1.png`
- `final-desktop-device-mode-off.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
