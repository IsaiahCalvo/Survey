# Pass 55 — messy real-world files

Local e2e only. Throwaway **`e2e-p55-pro@example.test`** (`c55f0000-0000-4000-8000-000000000001`), Survey Pro (`get_user_tier=pro`, 10 GB). JWT `account_plan=pro`. Vault testers / `e2e-free` / `e2e-pro` were not written. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaway wiped (`p55_users=0`, `p55_proj=0`, `p55_walks=0`, Plot job folder gone, P12 dir kept). Did not post tokens or invite links.

JWT 3600. Playwright Chromium `channel: chrome`, 1440×900. Token `P55ZIG307e`. Biggest PDF on this disk: **94 MB** padded scan (`scanned-fat.pdf`). A 1 GB write failed (`EINVAL`). HEIC is a 45-byte `ftypheic` stub, not a Camera Roll photo.

## Fixtures

| File | Bytes | What it is |
| --- | ---: | --- |
| `empty.pdf` | 0 | 0-byte |
| `truncated.pdf` | 143 | `%PDF-` header, no xref |
| `encrypted.pdf` | 764 | password PDF (local-only password, not posted) |
| `not-a-pdf.pdf` | 107 | MZ/PE stub renamed `.pdf` |
| `ok-letter.pdf` | 431 | blank Letter |
| `mixed-rotate.pdf` | 1548 | portrait 612×792, landscape 792×612, rotate-90 page |
| `scanned-fat.pdf` | 98 433 107 | 8 jpeg pages + pad after `%%EOF` |
| `phone.heic` | 45 | HEIC ftyp stub |
| `phone-8000-exif6.jpg` | 7 309 686 | 8000×8000 JPEG, EXIF Orientation=6 |
| `plan.dxf` / `plan.dwg` | 119 / 218 | ASCII DXF / DWG header stub |

Names via Playwright FilePayload: emoji `P55 🚧 café.pdf`, slash `P55/dir/slash.pdf`, 180-char `sheet-`×30 + `café.pdf`, two `P55 dup.pdf` with different bytes, two identical mixed PDFs under `same-a` / `same-b`.

## Error copy (live UI)

| File | Survey | Walkthu | Plot Place floor plan |
| --- | --- | --- | --- |
| 0-byte PDF | *This file is empty.* | *Empty file* | *That file is empty* |
| truncated PDF | *Survey could not read this PDF. It may be damaged, encrypted, or incomplete.* | *Couldn’t prepare the PDF preview. Try the file again.* | *That PDF could not be read* |
| password PDF | *This PDF is password-protected. Remove the password, then add it again.* | *Couldn’t prepare the PDF preview. Try the file again.* | *That PDF could not be read* |
| MZ renamed `.pdf` | *This file is not a PDF.* | *Couldn’t prepare the PDF preview. Try the file again.* | *That PDF could not be read* |
| HEIC stub | *Survey can't read “phone.heic”. Try a JPG or PNG.* | *Could not prepare this upload.* | *Plot can place a PDF or a still image (JPEG, PNG, and other pictures the browser can show)* |
| DXF / DWG | *Survey can't read “plan.dxf”. Try a JPG or PNG.* (same for `.dwg`) | *That file type isn't supported — try PDF, PNG, JPG, or HEIC.* | same still-image line as HEIC |
| 8000px JPEG EXIF 6 | converted to `phone-8000-exif6.pdf`, review then **Added 1 PDF** (2 394 048 bytes, 1 page) | *Could not prepare this upload.* (45.9 s) | **Placed phone-8000-exif6.jpg on B1** (EXIF turn applied: stripes vertical, arrow points right) |
| valid 431 B PDF | (Create project accepts) | *Could not prepare this upload.* Kong **401** `POST /rest/v1/rpc/create_walkthrough_pdf_upload_scaffold` | — |
| mixed 3-page PDF | listed as `P55 🚧 café.pdf`, page_count **3**, viewer Sheet 1/3 matches Plot page 1 | *Could not prepare this upload.* | **Placed mixed-rotate.pdf on B1**, *page 1 of 3* |
| 94 MB PDF | Review: *This PDF exceeds the 60 MB upload review limit.* **Upload disabled**. No document row. Storage unchanged. | *Could not prepare this upload.* (90 s, then same banner; 0 walks) | not tried (94 MB into the sheet) |

## Storage / half-upload

After Create project (good files only): **2** documents, usage **1979** bytes. Refused four (empty / truncated / encrypted / MZ) created **no** rows.

After JPEG upload: **3** documents, usage **2 396 027** bytes (`phone-8000-exif6.pdf` 2 394 048). Fat PDF never landed. DXF/DWG/HEIC never landed. Walkthu `walkthroughs` for this user stayed **0**.

Identical bytes at Create project became `name_aliases` (no duplicate dialog). Slash name stored as `P55/dir/slash.pdf`. Emoji name kept. Long name aliased onto the slash file.

## Send / export

Export PDF of `P55 🚧 café.pdf`: download **`P55 🚧 café-annotated.pdf`**, **1735** bytes, dialog *All pages 3*. Page 1 in Survey matches Plot underlay page 1 (red T, *P55 MIXED portrait 612×792*). Walkthu never received a walk (scaffold 401), so there was no round-trip through Walkthu.

## Attest after wipe

Olive `e2e-owner@example.com`. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. Throwaway user/projects/walks **0**.
