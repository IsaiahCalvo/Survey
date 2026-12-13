# Pass 38 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P38ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 37.

---

## Comment — Survey #2484 (Send still does not deliver a transfer; local suite-transfer is 503)

**Body:**

Pass 38, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P38ZIG307e**, not P13. Did not open the production ref or Plot Sign in.

Awkward files were already in the project (49 MiB / 220 pages, rotated 4 pages, mixed-size PDF with a München / 現場図面 / 🔥 name). Files overflow **Send to Plot** and **Send to Walkthru** are both there. The project header has the same two buttons.

Each Send POSTed `http://127.0.0.1:54421/functions/v1/suite-transfer` and got **503**. Five of those in one session. `suite_transfers` stayed **0**. Survey stayed on `:5173`. No assign to the production ref (that host was blocked). Walkthru `/import` never ran because there was no transfer id.

Pass 28 lost the Survey tab to the Plot origin and wrote no row. This pass never leaves Survey and still writes no row. The local function is down; the UI has no clear error (the toast locator only saw empty status nodes for ~90–120 s).

![File menu with Send to Plot and Send to Walkthru](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass38/shots/34-rot-walk-menu.png?raw=true)

![After Send to Walkthru, still on Files](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass38/shots/34-rot-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass38 (`MEASUREMENTS.md`)

---

## Comment — Survey #2230 (a 49 MiB / 220-page sheet is ~90–120 s to first canvas)

**Body:**

Pass 38, local e2e. Olive Owner. Survey `ea0896ff0`. 49 MiB padded 220-page PDF. Upload itself was **1.9 s** (`Added 1 PDF`, `page_count=220`). Opening that file until the page canvas was usable was **~90–120 s**. Heap **252–259 MB**. The sheet itself reads **PAGE 1 / 220**; the right rail shows **220**. No `pageerror`.

Sister of the 23 KB / 3.7 s case: this is wall clock on a large page count, not gzip size.

![PAGE 1 / 220 after a long open](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass38/shots/14-open-49mb.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass38 (`MEASUREMENTS.md`)

---

## New issue — Survey

**Title:** [Audit-CrossApp] 51 MB PDF passes the 60 MB review, then storage rejects at 50 MB and tells you to check your connection

**Labels:** audit

**Body:**

**Severity:** high

Pass 38, local e2e. Olive Owner (Pro). Survey `ea0896ff0`. Did not use production. Throwaway **P38ZIG307e**.

**Steps**
1. New / Import a 61 MiB PDF (220 pages, padded).
2. New / Import a 51 MiB PDF of the same pages.
3. New / Import a 49 MiB PDF of the same pages.

**What went wrong**
Review allows **60 MB** (`UPLOAD_REVIEW_MAX_BYTES`). The `documents` bucket allows **50 MB** (52428800). Those two numbers do not match.

61 MiB: review is clear. Red copy **This PDF exceeds the 60 MB upload review limit.** Thumbnail **Unavailable**. Upload stays off.

51 MiB: review is green. **220 pages**. **Plumbing (from number)**. Upload is on. Then storage 413 and the toast **Couldn’t save the document to the cloud: The object exceeded the maximum allowed size. It was not added. Check your connection and upload it again.** Console `StorageApiError: The object exceeded the maximum allowed size`. No `documents` row. The “check your connection” tail is wrong; the file is 1 MB over the bucket, not offline.

49 MiB: upload **1.9 s**, SQL `51380224` bytes / **220** pages.

**Expected**
One size. If the bucket is 50 MB, review should say 50 MB and refuse 51 MB the same way it refuses 61 MB. The error should name the limit, not the connection.

**Recommended fix**
Set review, pick-check, and `documents.file_size_limit` to the same number. Drop “Check your connection” from a size reject.

**Evidence:** https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass38

![61 MB: 60 MB review limit, Upload off](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass38/shots/05-review-61mb.png?raw=true)

![51 MB: review accepts 220 pages, Upload on](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass38/shots/06-review-51mb.png?raw=true)

![51 MB: size reject plus check your connection](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass38/shots/07-after-51mb.png?raw=true)
