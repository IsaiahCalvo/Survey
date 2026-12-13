# Pass 96 — odd and broken files on upload and open

Local e2e only. Throwaway users wiped. Vault testers not deleted. P13 Eddie stays editor. P12Pass12Job listed on Plot landing, never opened. No Stripe. No production writes. JWT `GOTRUE_JWT_EXP=3600`. No harness patches. File size skipped (Pass 38).

## Stack

- Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`
- Kong `:54421`. Survey `:5173`, Walkthu `:3000`, Plot `:5174`

## Survey

| File | Create project | New / Import |
| --- | --- | --- |
| zero-byte PDF | “This file is empty.” Not added | Review: generic unreadable. Upload stays on. Clicking Upload saved 0 rows |
| password PDF | “This PDF is password-protected…” | Same generic unreadable as empty/truncated |
| PNG named .pdf | “This file is not a PDF.” | Same generic unreadable |
| truncated / corrupt PDF | unreadable | Same generic unreadable |
| plan.pdf.exe | “This file is not a PDF.” | “Only PDFs can be added. plan.pdf.exe was skipped.” |
| PLAN.PDF / rotated / unicode / huge page | n/a | Uploaded. Storage key is `userId/documentId.pdf` (no `..` / original name) |

Photos tab: HEIC refused with JPEG/PNG copy. SVG+script did not run; toast is an OffscreenCanvas taint exception. Corrupt JPEG toasted “Photo added” (broken thumb).

## Walkthru

| File | Banner |
| --- | --- |
| empty PDF | Empty file |
| password PDF | Couldn’t prepare the PDF preview. Try the file again. |
| rotated.pdf (Survey opened this) | Could not prepare this upload |
| stub HEIC / EXIF JPEG | Could not prepare this upload |
| SVG+script | SVG isn't supported yet — try PDF, PNG, JPG, or HEIC |
| plan.pdf.exe / WebP | That file type isn't supported |
| walks / floor_assets after refusals | 0 |

## Plot

| File | Result |
| --- | --- |
| broken.plt | “PLT is not valid JSON”. No crash. Dialog stays |
| password / truncated floor-plan PDF | “That PDF could not be read” (same toast) |
| SVG | Refused; script did not run |
| corrupt JPEG | That image could not be read |
| EXIF-rotated JPEG | Placed; displayed as a tall green bar (orientation honoured) |
| WebP | Placed |

## Attest

leftover users 0, leftover projects 0, leftover documents 0, Eddie editor, E2E Sample Project, P19 empty name, Plot jobs `P12Pass12Job` only, JWT 3600.
