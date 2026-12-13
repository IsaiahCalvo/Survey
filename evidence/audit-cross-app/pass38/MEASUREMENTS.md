# Pass 38 — big and awkward files between apps

Local e2e only. Olive Owner (`e2e-owner@example.com`). Vault testers. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (main). Plot live branch not opened. Kong `:54421`. Throwaway **P38ZIG307e**. Production not written. Live Plot Sign in not opened.

Fixtures (not committed): 220-page PDF padded to 49 / 51 / 61 MiB; `prog-04-rotated-pages.pdf` (4 pages, Rotate 0/90/180/270); `prog-06-mixed-page-sizes.pdf` (6 pages, mixed MediaBoxes) uploaded as `P38ZIG307e_München_現場図面_🔥_` + 90 `a` + `.pdf` (132 UTF-8 bytes).

## Limits (code + bucket)

| Gate | Limit | Copy |
| --- | ---: | --- |
| Upload review | 60 MiB | `This PDF exceeds the 60 MB upload review limit.` |
| `documents` bucket | 50 MiB (52428800) | Storage: `The object exceeded the maximum allowed size` |
| Suite transfer | 150 MiB | `The job file must be 150 MB or smaller.` |
| One document per page | 200 pages | Button hidden when `pageCount > 200` |

## Upload / open

| File | Review | Upload | SQL name / size / pages | Open |
| --- | ---: | ---: | --- | --- |
| 61 MiB 220p | **4–15 ms** ready; Problems 1; Upload disabled | not clicked | none | — |
| 51 MiB 220p | **1.2–2.1 s**; Upload enabled; “220 pages” | clicked; **8 s** then fail | none | — |
| 49 MiB 220p | **1.2 s**; split button **not shown** | **1.9 s**; toast `Added 1 PDF to P38ZIG307e proj` | `P38-220pages-49mb.pdf\|51380224\|220` | canvas ~**90–120 s**; on-page **PAGE 1 / 220**; rail **220**; heap **252–259 MB** |
| rotated 4p | **1.2 s**; “One document per page (4 pages)” | **1.2 s** | `prog-04-rotated-pages.pdf\|27691\|4` | ROT 180 / ROT 270 pages drawn with rotation |
| unicode mixed 6p | **1.3 s**; full emoji/CJK name | **1.2 s** | full name `\|52999\|6` | tab keeps München / 現場図面 / 🔥 |

51 MiB error toast: **Couldn’t save the document to the cloud: The object exceeded the maximum allowed size. It was not added. Check your connection and upload it again.** Console: `StorageApiError: The object exceeded the maximum allowed size`. Heap after 51 MiB review **192–246 MB**. No `pageerror`.

During the first session the Files list still showed `P38-oversized-51mb.pdf` after that reject while `documents` had no 51 MiB row.

## Send to Walkthru / Plot

File overflow and header both offer **Send to Plot** and **Send to Walkthru**. Five `POST http://127.0.0.1:54421/functions/v1/suite-transfer` → **503**. `suite_transfers` **0**. No `window.location.assign`. Survey stayed on `:5173`. Production hosts aborted. Plot `:5174` home has no Sign in (not used). Walkthru `/import` never reached (no transfer id).

Header Send to Walkthru waited **120 s** with no usable toast (other `role=status` nodes only).

## Protected / cleanup

Eddie P13 **editor**. E2E Sample Project present. P13 pin **P19 Camera pin**. `P38ZIG307e` projects **0**. Document storage objects deleted.
