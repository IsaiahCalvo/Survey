# Pass 58 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaway **`e2e-p58-owner@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped Walkthu #1054 (same **Could not prepare this upload** toast on Chrome, Firefox, and WebKit — no new engine split). Skipped Survey #2402 (did not Tab the Welcome dialog). Skipped Plot #922. Skipped #2540 / #2539. Skipped File System Access (Chrome-only APIs; Survey does not call them). Skipped clipboard `readText` `NotAllowedError` on Playwright WebKit (writeText ok; mark copy is in-app). Cmd vs Ctrl is `IS_MAC` from UA — intended.

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] WebKit/Safari: rectangle stroke splits and the object chip never appears after markup`

**Body:**

Pass 58, local e2e. Throwaway Pro user only (`e2e-p58-owner@example.test`). Survey `ea0896ff0`. Playwright Chrome 157 vs Firefox 157 vs WebKit 27.2 (desktop 1440×900 and iPhone 13). Did not use production. Did not touch Vault testers. Did not run Stripe.

**Steps**
1. Sign in. Documents → **Open file** on `P58ZIG307e sheet.pdf`. Wait until **Draw** is in the toolbar.
2. Draw a pen stroke. Shapes: drag a rectangle. Text: type `p58-webkit-text`.
3. Repeat on Chrome, Firefox, and WebKit. On iPhone 13, tap the visible filename (compact hub has no Open file button).

**What went wrong**

Chrome and Firefox show a **closed red rectangle** and the dark **object chip** (color, stroke, copy, delete) under the selected text.

WebKit 27.2 (Macintosh UA) and iPhone 13 (same engine) do **not**:

- The rectangle is **two vertical red bars** (left and right only).
- Typed text **overlaps itself**.
- The object chip **never appears**, even though the text box still has the blue selection handles.

Open file itself works on all three desktops. iPhone opens the same sheet after a tap on the card. Sign-in, hub layout, and Plot landing did not split. This is markup chrome / stroke on WebKit only.

**Expected**
The same pen, rectangle, and text on Safari/WebKit should match Chrome: a closed shape and the object chip so you can recolor, copy, or delete.

**Recommended fix**
Check the SVG/Fabric object overlay on WebKit (selection HUD + rectangle stroke). Do not gate the chip on Chrome-only APIs. Re-test Playwright WebKit 27.2 and iPhone 13 after the chip and a closed rectangle both show.

**Severity**
high for anyone marking up in Safari or on iPhone Safari. Chrome/Firefox are fine.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass58 (`MEASUREMENTS.md`)

![Chrome: closed rectangle and object chip](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/chr-33-markup.png?raw=true)

![Firefox: same chip and closed rectangle](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/ff-33-markup.png?raw=true)

![WebKit desktop: two vertical bars, overlapping text, no chip](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/wk-33-markup.png?raw=true)

![iPhone 13 WebKit: same split rectangle and overlapping text](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/iph-33-tap-row.png?raw=true)

---

## Comment — Survey #2496

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2496

**Body:**

Pass 58, local e2e. Throwaway `e2e-p58-owner@example.test`. Survey `ea0896ff0`. Same libheif `sample.heic` (718,114 bytes) as the original ticket. Did not use production.

HEIC is **not** a Chromium-only miss. `photoToPdf.js` `createImageBitmap` throws **`InvalidStateError`** on:

| Engine | Toast |
| --- | --- |
| Chrome 157 | Survey can't read “sample.heic”. Try a JPG or PNG. |
| Firefox 157 | same |
| WebKit 27.2 desktop (Macintosh UA) | same |
| iPad Pro 11 (WebKit) | same |

Playwright WebKit still reports Macintosh, so this is the Safari engine, not a Linux-Chrome quirk. **Safari will not just decode the file** in this build. Plot’s `heic-decode` path remains the right fix.

Walkthru Home on the same file toasts **Could not prepare this upload** on Chrome, Firefox, and WebKit — that is Walkthu #1054, not this Survey decoder.

![Chrome HEIC toast, preview filled](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/chr-15-heic.png?raw=true)

![Firefox same HEIC toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/ff-15-heic.png?raw=true)

![WebKit 27.2 same HEIC toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/wk-15-heic.png?raw=true)

![iPad WebKit same HEIC toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass58/shots/ipad-15-heic.png?raw=true)
