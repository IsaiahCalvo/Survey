# Pass 134 — drawing revisions and version history

Local e2e only. Throwaway owner. Vault testers untouched. JWT 3600. leftover 0 after wipe. Plot jobs left: P12Pass12Job only. Eddie still editor on P13. E2E Sample Project name unchanged. P19 project row count 0 (same as Pass 133). Never opened P12Pass12Job. No Stripe, no production writes, no OAuth.

SHAs: Survey `ea0896ff0`, Plot `2671aee1f`, Walkthu `e3d5943d0`.

Flag: `survey.flag.document-versions=1` (rollout, not defaultOn). `sheet-revisions` and `version-delete` already defaultOn.

## Survey

Upload path: New / Import → Choose a file → **Review the sheet before upload** → same-name **You already have this file name** → Upload as new version.

| Step | File | Pages | Sheet after check | Result |
| --- | --- | --- | --- | --- |
| v1 | 1-page letter | 1 | A-101 Rev 1 Architectural | One Documents row. Nine user marks drawn. |
| v2 | 1-page landscape (different size) | 1 | P-134 Plumbing (from file name) | Duplicate dialog. Versions chip v2. List shows 0 marks. |
| v3 | 2-page | 2 | P-134 | New version. Versions list later shows 2 pages. |
| fewer | 1-page letter again | — | — | Duplicate dialog stayed up in the harness; chain stayed at 2 pages until the rotated file. |
| v4 | 4-page mixed rotation | 4 | P-134 | Current. Chip v4. Page 1 renders ROTATE 0. |
| other name | 8-page as P134-sheet.pdf | 8 | A-101 Rev 2 | Kept as its own file. No “New revision of sheet A-101” dialog, because the live copy’s sheet is P-134, not A-101. |

Versions dialog (v4): “Each new version brings the marks across. Older versions stay here to open or compare.” Rows: v4 Current · 4 pages; v3 2 pages; v2 1 page; v1 1 page; dates 14 Dec 2026; Compare / Open / delete on older rows.

Compare v1 with v2: overlay with Only in v1 / Only in v2. The nine user marks sit on the v1 layer. They are not on the v2 canvas (list said 0 marks). SQL: v1 had an annotation snapshot; v2 had one WAL row and no snapshot.

Superseded copies: `superseded_by` chain is set. `user_archived_at` is null on every copy. Archive page is empty. Documents list hides superseded rows (only current P134.pdf plus P134-sheet.pdf). Copy on the duplicate dialog (“old copy moves out of your active list”) matches the list, not Archive.

Sheet identity: typing A-101 Rev 1 on v1 does not stick through Upload as new version. Later Review-the-sheet reads P-134 from the file name. A later file with A-101 Rev 2 therefore does not attach to the P134 version chain.

## Walkthu

New / Import → Choose file of a 2-page PDF: banner **Could not prepare this upload.** Retry. Documents 0. Same banner after **Import PDF into Walkthru**.

New / Import Survey source listed **P134-sheet.pdf** and **three P134.pdf rows** (superseded copies) each with Import PDF into Walkthru.

Could not reach Upload new version / Drawing versions / fewer-page refuse (`pagesInUseMessage`) because no walk was created. Closed #345 / #351 not retested.

## Plot

No PDF version history. User path: Place floor plan… then Replace floor plan… (`data-underlay-file`). Title-block Revision is sheet metadata, not a file version.

Place (letter PDF): cameras C-1-01 and C-1-02 stay; Viewport mode; Drawing Scale None; underlay “P134-plan.pdf · page 1 of 1”.
Replace (wider 1-page PDF): letter underlay gone; cameras stay in sheet inches; still no version list; scale still None.

## Cross-app

Walkthu can see every Survey document row for the throwaway, including superseded P134.pdf copies, but cannot import them on this stack (#1054). Plot never pulls the Survey drawing; replacing a Plot underlay is local to the .plt job.

## Attest

leftover e2e-p134 0. Eddie editor. Sample name E2E Sample Project. JWT 3600. Plot jobs: P12Pass12Job only.
