# Survey #1745: [Tester] Survey: Annotated PDF export leaves out Survey markers

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1745
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly (https://surveytool-nightly.vercel.app) with the Grok tester login (`outside-tester-grok@example.com`).
2. Open the project Pass33 Quokka Survey, drawing B02, and confirm Node 2’s Cameras marker is on the plan with the two-line note (“Quokka line one” / “Wombat line two”) and Status Done.
3. Share or export > Export PDF… > Annotated, All pages, and download the PDF.
4. From the Projects list, open that project’s row menu > Export project… (With marks / Current) and download the ZIP.

## What went wrong

Both files download and open, but the Survey marker is missing.

- Annotated PDF (`Pass32 Quokka Import - B02 Pass28 Walk QA, page 1-annotated.pdf`, 1 page): the only PDF annotation is a /Link. The catalog /SurveyAppLayerState has `"surveyMarkers":{}`, `"callouts":[]`, and `"scopedAnnotationsByPage":{}`. The page text still has the Plot-printed labels “Node 1”, “Node 2”, and “A1 N2”, but not the Survey Cameras marker, the two-line note, or Done.
- Export project ZIP (`Pass33 Quokka Survey (10 items).zip`): 10 drawing PDFs under Drawings/, and no CSV or JSON. B02’s layer state is the same empty `surveyMarkers: {}`. B03 is also empty.

This is not #1726 (comment pins), not #1711–#1714 (Export data summary, XFDF, review ZIP, or the Export data file name), and not #1596 (job-file hand-off limits for notes, photos, and status). Status and notes were already left out of the visible Annotated PDF in that earlier pass; the new problem is that the markers themselves are gone.

The earlier Annotated PDF on `4f08def` had three /SurveyMarker annotations and three entries in surveyMarkers. The earlier Export project ZIP already had an empty surveyMarkers list, so the ZIP omission may be older; the Annotated PDF path is a regression on `ac17be6` / 0.1.48.

Tested Nov 25 2026, about 10:05–10:12 PM ET (America/New_York). Files described, not uploaded: `annotated.pdf`, `export-project.zip`, `annotated-p1-1.png`, `export-pdf-dialog.png`.

## What it should do

The Annotated PDF includes the Survey marker as an editable /SurveyMarker annotation, and the embedded SurveyAppLayerState lists that marker. That is what Nightly `4f08def` did in an earlier pass, where “Lobby Cam Quokka” and “Break Door Wombat” appeared both as page text and in the layer data.

## Files

- `annotated.pdf`
- `annotated-2.pdf`
- `annotated-3.pdf`
- `annotated-p1-1.png`
- `export-pdf-dialog.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
