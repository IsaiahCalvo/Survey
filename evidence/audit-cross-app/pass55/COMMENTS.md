# Pass 55 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaway **`e2e-p55-pro@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaway wiped.

Skip comments that would only say “not retested.” Skipped #2425 (refused and 94 MB files never left a fake-good row). Skipped #2461 (closed; Create project pick check still names empty / password / truncated / MZ). Skipped #2332 / #2538. Skipped Plot #897 (P12 listed, not opened). Skipped Walkthu #779 (stub HEIC, decoder download not measured). Skipped Plot #896 (Place floor plan on an existing sheet; empty file toasted and did not add an underlay).

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] A 94 MB PDF is stuck on Review with Upload disabled, and CAD/HEIC get “try a JPG or PNG”`

**Body:**

Pass 55, local e2e. Throwaway Pro only (`e2e-p55-pro@example.test`). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not use production. Did not change Vault testers or run Stripe.

**Steps**
1. Create project and pick together: 0-byte PDF, truncated PDF, password PDF, MZ renamed `.pdf`, mixed-size/rotated PDF, emoji/café/slash/long/duplicate names.
2. New / Import a HEIC stub, an 8000×8000 JPEG with EXIF Orientation 6, `plan.dxf`, `plan.dwg`, and a 94 MB padded scan PDF.
3. Open the mixed PDF, Export PDF. Place the same JPEG and mixed PDF as a Plot underlay. Drop the same files on Walkthu Home.

**What went wrong**
Create project is specific and does not keep bad files. New / Import is not.

The 94 MB PDF opens **Review the sheet before upload** with *This PDF exceeds the 60 MB upload review limit.*, **Problems 1**, thumbnail *Unavailable*, and **Upload disabled**. Cancel is the only way out. No `documents` row, storage stays at the JPEG (~2.3 MB). `UPLOAD_REVIEW_MAX_BYTES` is 60 MB; the comment says past that size the file name alone decides. The modal still blocks. A Pro 10 GB account cannot finish a file between 60 MB and the storage cap.

DXF, DWG, and the HEIC stub all say *Survey can't read “…”. Try a JPG or PNG.* The picker copy is *PDF, Visio, Excel, Kal Voe job (.kvjob), or photo*. CAD is not a photo.

Walkthu: empty → *Empty file*; truncated / password / MZ → *Couldn’t prepare the PDF preview. Try the file again.*; DXF/DWG → *That file type isn't supported — try PDF, PNG, JPG, or HEIC.*; a valid 431-byte PDF still *Could not prepare this upload.* (Kong **401** on `create_walkthrough_pdf_upload_scaffold`). Zero walks. That 401 is Walkthu #1054.

Plot (after Add Sheet): empty → *That file is empty*; truncated / password / MZ → *That PDF could not be read*; HEIC/DXF/DWG → *Plot can place a PDF or a still image…*; JPEG and mixed PDF placed. Plot does not distinguish password vs truncated vs exe.

Same mixed page 1 looks the same in Survey and Plot (portrait, red T). Export kept the emoji name (`P55 🚧 café-annotated.pdf`, 1735 bytes, 3 pages). Walkthu never got the file, so there was no round-trip.

**Expected**
Over 60 MB should either skip Review and upload, or refuse with a size line and no modal you cannot finish. CAD/HEIC should not be told to try a JPG. Password vs truncated vs “not a PDF” should stay distinct outside Create project too.

**Recommended fix**
- If `file.size > UPLOAD_REVIEW_MAX_BYTES`, skip Review (or allow Upload using the file name) instead of `reviewProblems` disabling the button.
- Map DXF/DWG/Visio to “Survey needs a PDF (or Excel / Visio), not a CAD drawing.” Keep “try a JPG or PNG” for photos only.
- Walkthu: surface the 401 (see #1054) instead of the generic prepare banner for a readable PDF.

**Severity**
high for the 60 MB dead-end (a scanned set that is under Pro storage never lands). Medium for CAD/HEIC copy.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass55 (`MEASUREMENTS.md`)

![Create project names empty, truncated, password, and MZ files](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/11-survey-create-refused.png?raw=true)

![94 MB scan: Review limit, Upload disabled](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/25-survey-fat.png?raw=true)

![DXF: Survey can't read, try a JPG or PNG](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/25-survey-dxf.png?raw=true)

![HEIC stub: same try a JPG or PNG line](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/20-survey-heic.png?raw=true)

![Walkthu valid PDF still Could not prepare this upload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/33-walk-ok.png?raw=true)

![Plot: truncated PDF, That PDF could not be read](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/44-plot-trunc.png?raw=true)

---

## Comment — Walkthu #1054

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/1054

**Body:**

Pass 55, local e2e. Throwaway Pro (`e2e-p55-pro@example.test`, JWT `account_plan=pro`). Walkthu `e3d5943`. Did not use production. Vault testers were not written.

New: it is not only a first PNG. A **431-byte valid PDF** (`ok-letter.pdf`) still banners *Could not prepare this upload.* with Retry. `walkthru.walkthroughs` stayed **0**. Kong: `POST /rest/v1/rpc/create_walkthrough_pdf_upload_scaffold` **401** (93-byte body). Same banner for an 8000px JPEG (45.9 s) and a 94 MB PDF (90 s).

The messy files that fail *before* scaffold have different copy: *Empty file*; *Couldn’t prepare the PDF preview. Try the file again.* (truncated, password, MZ-as-pdf); *That file type isn't supported — try PDF, PNG, JPG, or HEIC.* (DXF/DWG). The generic prepare string is the scaffold 401, not “this PDF is bad.”

![Valid letter PDF, same prepare banner, 0 documents](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/33-walk-ok.png?raw=true)

![Empty file uses its own line](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/31-walk-empty.png?raw=true)

---

## Comment — Survey #2497

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2497

**Body:**

Pass 55, local e2e. Throwaway Pro only. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not use production.

New: the same bad file gets three different sentences, and Plot folds password / truncated / exe into one.

| File | Survey Create / Import | Walkthu | Plot |
| --- | --- | --- | --- |
| 0-byte | *This file is empty.* | *Empty file* | *That file is empty* |
| password PDF | *This PDF is password-protected. Remove the password, then add it again.* | *Couldn’t prepare the PDF preview. Try the file again.* | *That PDF could not be read* |
| truncated | *…damaged, encrypted, or incomplete.* | same preview line | same *could not be read* |
| MZ `.pdf` | *This file is not a PDF.* | same preview line | same *could not be read* |
| DXF | *Try a JPG or PNG.* | *try PDF, PNG, JPG, or HEIC.* | *PDF or a still image (JPEG, PNG, …)* |

Create project is the one place that names the real reason. New / Import and Plot do not.

![Survey Create project: four reasons in one list](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/11-survey-create-refused.png?raw=true)

![Plot empty: That file is empty](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/44-plot-empty.png?raw=true)

---

## Comment — Survey #2450

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2450

**Body:**

Pass 55, local e2e. Throwaway Pro. Survey `ea0896ff0`. Did not use production.

New: Create project never showed the duplicate-file dialog. Two identical mixed PDFs (`P55 same-a.pdf` / `P55 same-b.pdf` / `mixed-rotate.pdf`) and a long café name vs `ok-letter.pdf` became **`name_aliases`** on two rows (`P55 🚧 café.pdf` and `P55/dir/slash.pdf`). Toast: *“… is identical to …, so it was kept as an extra name of that file.”* Two different-byte files both named `P55 dup.pdf` split across those rows (`P55 dup.pdf` vs `P55 dup (1).pdf`). Nothing opened. The dialog this ticket names did not appear on this path.

![Project list: two files, alias toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass55/shots/12-survey-project.png?raw=true)
