# Pass 116 — importing varied and odd file formats

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Mailpit `:18025` 200. Did not use the production ref. Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin is not in this local DB (0 rows). Throwaway `P116ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting.

Generated 31 local fixtures (tiny PDFs, images, CSVs, XLSX/XLSM, DXF/DWG, mismatch names, unicode and long names, zero-byte). Fed them to Survey New / Import, Survey Create project, Walkthu New / Import, Plot Place floor plan, and Plot Camera Schedule Import .xlsx. Playwright `setInputFiles` bypasses the accept filter. Hang budget 18 s. Rejects left `documents` and `storage.objects` at 0 extra rows.

## Survey New / Import

| File | Kind | Upload | Notes |
| --- | --- | --- | --- |
| ok-letter, linearized, pdfa, ocg, vector, scan, unicode, long-name | review | on | Clear accept path |
| mixed.pdf | review + uploaded | on | SQL `page_count=2` |
| rotated.pdf | review + uploaded | on | SQL `page_count=1`; viewer shows a blank page |
| webp, avif, cmyk, bit16, exif, xlsx, xlsm | review | on | Photos / Excel become a review sheet |
| password, damaged, zero-page, zero-byte, png-as.pdf | review | **off** | Same Review dialog as #2579; Upload now disabled |
| photo.heic, multi.tiff, pdf-as.png, tiny.dxf, fake.dwg | named refuse | — | `Survey can't read “…”. Try a JPG or PNG.` (not a hang; harness waited 18 s on copy it already had) |
| bom.csv, semi.csv, utf16.csv, zero.bin | named refuse | — | `Only PDFs can be added. “…” was skipped.` |

No orphan `documents` / storage objects on cancel or refuse. mixed/rotated uploads are the two leftover rows, wiped after the pass.

## Survey Create project

Named refusals, same as closed #2461 / #2579 Create path:

- password → password-protected, remove it then add again
- damaged / zero-page → could not read; may be damaged, encrypted, or incomplete
- zero-byte → this file is empty
- png-as.pdf / heic / dxf → this file is not a PDF

## Walkthu New / Import

Tiny valid PDFs (ok-letter, linearized, pdfa, mixed, rotated, ocg, vector, scan, unicode, long-name) all toast **Could not prepare this upload.** Same as #1054. Password / damaged / zero-page: **Couldn’t prepare the PDF preview.** Zero-byte: **Empty file.** TIFF / WebP / AVIF / CSV / DXF / DWG / zero.bin: **That file type isn't supported — try PDF, PNG, JPG, or HEIC.** HEIC (accepted by the picker) still **Could not prepare**. No extra walk rows. No storage orphans.

## Plot Place floor plan (throwaway P116ZIG307e, never P12)

Accept with status `Placed … on B1`: ok-letter, linearized, pdfa, mixed (page 1 of 1), rotated, ocg, vector, scan, unicode, long-name, webp, cmyk.jpg, bit16.png, exif.jpg.

Refuse with a status line, underlay unchanged:

- empty / zero.bin → `That file is empty`
- password / damaged / zero-page / png-as.pdf → `That PDF could not be read`
- pdf-as.png → `That image could not be read`
- HEIC / TIFF / AVIF / DXF / DWG → `Plot can place a PDF or a still image (JPEG, PNG, and other pictures the browser can show)`

## Plot schedule Import .xlsx

CSV / DXF / empty: status `invalid zip data`. Merged XLSX and XLSM parse then `AP-1 has unknown Type Access Point`; Camera Schedule stays 0 rows.

## Caption checks

- `survey-heic.png` matches “Survey can't read photo.heic”.
- `survey-create-password.png` matches the named Create project refusal.
- `walk-mixed.png` matches “Could not prepare this upload.”
- `plot-password.png` matches “That PDF could not be read”.
- `plot-sched-xlsx-merged.png` matches “AP-1 has unknown Type Access Point”.
- Recaptioned `survey-mixed` / `survey-rotated`: those frames are the viewer after Upload, not the Review dialog.

## What was fine

- No hangs. No crashes. JWT 3600.
- Unicode and 180-character PDF names placed on Plot and reached Survey review.
- mixed.pdf stored as 2 pages. Rejects did not leave SQL or storage rows.
- Plot and Survey Create project name refusals clearly.
- Walk unsupported types (TIFF, WebP, AVIF, CSV, DXF) get a short type list.

## What went wrong (this pass)

- Survey New / Import still opens Review on empty / password / damaged / fake PDFs (#2579). Upload is now off on those rows.
- Survey still cannot read HEIC on New / Import (#2496). Drop zone still says “or photo”.
- Walkthu still cannot prepare ordinary tiny PDFs (#1054).
- Plot Place floor plan now names empty / unreadable PDFs instead of leaving a blank underlay (#896 still the home for that path).
