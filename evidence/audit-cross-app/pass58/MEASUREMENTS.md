# Pass 58 — other browsers (Firefox / WebKit vs Chromium)

Local e2e only. Throwaway **`e2e-p58-owner@example.test`** (`c58f0000-0000-4000-8000-000000000001`). Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p58%` auth **0**, `P58ZIG307e` projects **0**, storage leftovers **0**). Did not post tokens or invite links. Token `P58ZIG307e`. JWT 3600.

Playwright: Chromium `channel: chrome` **157.0.8103.50**, Firefox **157.0**, WebKit **27.2**. Desktop **1440×900**. Devices: **iPhone 13**, **iPad Pro 11**.

| Engine | UA / platform | Search chip | `createImageBitmap(HEIC)` | `clipboard.readText` | `showOpenFilePicker` |
| --- | --- | --- | --- | --- | --- |
| Chrome 157 | Linux x86_64, not Mac | **Ctrl K** | `InvalidStateError` | `p58-clip` | function (Survey does not call it) |
| Firefox 157 | Linux x86_64, not Mac | **Ctrl K** | `InvalidStateError` | `p58-clip` | undefined |
| WebKit 27.2 desktop | UA Macintosh, `isMac` true | **⌘K** | `InvalidStateError` | `NotAllowedError` | undefined |
| iPhone 13 (WebKit) | iPhone UA, `isMac` true | no chip; **Meta+K** still focuses | `InvalidStateError` | `NotAllowedError` | undefined |
| iPad Pro 11 (WebKit) | iPad UA, `isMac` true | no chip; **Meta+K** focuses | `InvalidStateError` | `NotAllowedError` | undefined |

`HubShell` `IS_MAC` is `/(Mac|iPhone|iPod|iPad)/i` on platform+UA. Playwright WebKit spoofs Macintosh, so desktop Safari-engine uses ⌘K. Chrome/Firefox on this Linux VM correctly use Ctrl K. That is intended, not a bug.

`navigator.clipboard.writeText` returned ok on every engine. `readText` is Playwright WebKit’s permission model (Safari needs a user gesture). Survey mark copy/paste is the in-app family clipboard, not `readText`. Did not file a clipboard ticket.

File System Access (`showOpenFilePicker` / `showSaveFilePicker`) exists only in Chrome. Survey source does not call it. Firefox/WebKit missing those APIs is not a product bug.

## Sign in / hub / project

Signed-in hub loads on Chrome, Firefox, WebKit desktop, iPhone, and iPad. **Synced · Pro**. Project `P58ZIG307e job` with one PDF and a Walkthru walk linked. Send to Plot / Send to Walkthru buttons render on the project Files tab (Chrome). Clicking them did not open an extra dialog on this pass (no engine split).

First Documents paint can show an empty preview box on **Chrome and WebKit**. Later shots on the same engines show the first-page thumbnail. Do not treat first-paint empty as WebKit-only.

iPhone is the compact Documents card (hamburger, no sidebar Ctrl/⌘ chip). Tap the visible filename opens the viewer (`Draw` true, 9 marks). Open file in the preview pane is desktop/iPad.

iPad keeps the desktop hub with **Open file**.

## PDF viewer and markup

Open file on the throwaway sheet, wait until Draw, then pen / Shapes rectangle / Text `p58-webkit-text`.

| Engine | Viewer | Pen / text | Rectangle | Object chip (color / stroke / copy / delete) |
| --- | --- | --- | --- | --- |
| Chrome | Opens | Yes | Closed red box | **Shown** |
| Firefox | Opens | Yes | Closed red box | **Shown** |
| WebKit desktop | Opens | Text overlaps itself | **Two vertical red bars** | **Missing** |
| iPhone 13 | Opens after tap-row | Same overlapping text | Same two bars | **Missing** |

Guest `?testPdf=clickable-link-test.pdf` also reaches Draw on Chrome, Firefox, and WebKit if you wait ~8–16 s (first-pass 2.5 s shots were still “Opening…” — harness, not engine).

Export PDF from Share did not fire a download on any engine this pass (menu not hit). Not filed as a browser split.

## HEIC / JPEG / dnd

libheif `sample.heic` (718,114 bytes) on Survey New / Import:

Same toast on Chrome, Firefox, WebKit desktop, and iPad: **Survey can't read “sample.heic”. Try a JPG or PNG.** Probe: `createImageBitmap` → `InvalidStateError` on every engine, including Playwright WebKit 27.2 (Macintosh UA). “Safari will just decode it” is **false in this engine**. Comment on Survey #2496. Plot already uses `heic-decode`.

Walkthu Home upload of the same HEIC: **Could not prepare this upload.** + Retry on Chrome, Firefox, and WebKit. Same as Walkthu #1054 (PNG/PDF already fail this toast). Not a new engine ticket.

## Plot

Local `:5174` landing is **New Project / Open… / RECENT P12Pass12Job**. **0** Sign in buttons on Chrome, Firefox, and WebKit. Fonts and layout match. Did not open P12. Did not open the production ref.

## Console / unsupported APIs

Kong realtime `ws://127.0.0.1:54421/realtime/v1/websocket` handshake fails on **all** engines (local stack). Not a product-browser bug.

Firefox `pageerror`: `Acquiring an exclusive Navigator LockManager lock "lock:sb-127-auth-token" immediately failed` after the signed-in session plus guest `?testPdf=` on the same origin. Sign-in still succeeded. Not filed.

WebKit extra CORS `due to access control checks` after mixing the mock `?testPdf=` Dev Test User with the real session. Harness, not Safari-only product.

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p58%` users **0**. `P58ZIG307e` projects **0**. Storage leftovers **0**. P19 pin id already **0** on Pass 57 (not this wipe).
