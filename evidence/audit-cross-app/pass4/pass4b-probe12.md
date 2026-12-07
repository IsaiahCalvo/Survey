# Pass 4b probe 12 — create a project in each app

Local e2e, 2026-12-07 08:48 UTC. Olive Owner. Survey-first session. No production. Throwaway names only. Protected seed untouched.

## Create timings

| Created in | Name | Time | What the other two show |
| --- | --- | --- | --- |
| Survey | **P12 Survey 292665** | **586 ms** | Plot lists the same name, **0 documents**, no owner / created / thumbnail. Walkthru lists the name. Open: Walkthroughs / Survey documents / Plot drawings all **None linked yet**. |
| Plot | **P12 Plot 292665** | **2761 ms** | Wrote `/tmp/plot-jobs/P12 Plot 292665/P12 Plot 292665.plt` (plus xlsx). Survey never lists that name. Walkthru never lists that name. Plot Projects folds it into **Local drawings — 2 documents — Dec 7, 2026, 8:48 AM**. |
| Walkthru | Upload `clickable-link-test.pdf` | **8017 ms** | Banner **Could not prepare this upload.** Local `create_walkthrough_upload_scaffold` missing. Seed walk unchanged. Not a product claim. |

## Survey-created project chrome

| Surface | Name | Owner | Created | Thumbnail | File count |
| --- | --- | --- | --- | --- | --- |
| Survey detail | P12 Survey 292665 | Olive Owner | none | none | Files **0** |
| Plot Projects | P12 Survey 292665 | none (header is the email) | none | none | **0 documents** |
| Walkthru list | P12 Survey 292665 | none | none | none | none on the row |
| Walkthru open | same | none | none | none | None linked yet |

Name carries. Owner / created / thumbnail / counts do not. Same chrome gap as [#2174](https://github.com/IsaiahCalvo/Survey/issues/2174). Comment there, no second issue.

## Plot-created project

Plot New Project is a local `.plt`, not a suite `projects` row. After Create, Plot stays on the Blocks editor. Projects list then shows Local drawings **2 documents** dated 8:48 AM (was 1 document at 5:00 AM). The typed name **P12 Plot 292665** is not a row.

New issue for that mismatch.

JSON: `pass4b-probe12-create.json`. Screenshots: `p12b-*.png`.
