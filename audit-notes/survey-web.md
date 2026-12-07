# Survey web audit — coverage notes

Auditor: Cloud agent for Isaiah Calvo. Local Nightly only. No product-code changes. No PR.

Branch: `audit/survey-web`  
App: local Vite `VITE_RELEASE_CHANNEL=nightly` at `http://127.0.0.1:5173`  
Signed-in: local Supabase at `127.0.0.1:54421` + Vite `--mode e2e` at `http://127.0.0.1:5199` (seeded accounts only; no live sign-in)  
Routes: guest home `/`, `?hubPreview=1`, `?testPdf=clickable-link-test.pdf`  
Viewports: desktop 1440 and 1280; phone 390, 430; 844 landscape  
Evidence: `qa-evidence` commit `b1fac65f5` under `evidence/audit-*`

## Existing GitHub state

- `audit` label exists (purple).
- Parallel auditors already filed `[Audit-Arch]`, `[Audit-Agent]`, `[Audit-CrossApp]` (about #2107–#2130).
- This run files `[Audit-UI]`, `[Audit-UX]`, `[Audit-Mobile]`, `[Audit-Compare]`, `[Audit-Feature]` only. Searched before filing; no duplicates.
- Closed audit issues rechecked: only #2145 `[Audit-Arch]` three phone paths (not this run, closed `not_planned`). None of #2131–2144 / #2158–2162 are closed, so nothing to reopen.

## Pass log

| Pass | Area | Status | Issues |
| --- | --- | --- | --- |
| 0 | Setup, flags, competitor public pages | done | — |
| 1 | Guest home, hub preview, editor chrome 1440/1280, tool groups | done | first-paint empty home |
| 2 | Confirm Insert/Measure/Share/View/rails; phones 390/430/844 | done | mobile + share + layers + insert |
| 3 | Competitor gaps (public pages only) | done | overlay/compare, System Surveyor, punch-on-plan |
| 4 | Export dialog, text highlight, pages, PDF tools | done | XFDF empty toast |
| 5 / 5b / 5c | Stamp, calibrate, arrange/align/group, snapshot, signature, hyperlink, audio, Library, guest Upload PDF, timings | done | leftover Stamp panel, Library, Welcome back, 2 people, stamps vs Dynamic |
| 6 / 6b / 6c | Local signed-in share, guest links, collab, timings | done | Nightly tester gate, guest-join overlap; Share… works with `viewer-share` |

## Issues filed this run

| # | Title | Sev |
| --- | --- | --- |
| [2131](https://github.com/IsaiahCalvo/Survey/issues/2131) | [Audit-Mobile] Landscape phone view hides Draw tools and shrinks the page | high |
| [2134](https://github.com/IsaiahCalvo/Survey/issues/2134) | [Audit-Mobile] Phone Measure tools are unlabeled icons jammed into the left rail | high |
| [2132](https://github.com/IsaiahCalvo/Survey/issues/2132) | [Audit-Mobile] Phone Insert and the floating add are both plus buttons | medium |
| [2133](https://github.com/IsaiahCalvo/Survey/issues/2133) | [Audit-Mobile] Page jumper chevron labelled View is only 11 pixels tall | medium |
| [2137](https://github.com/IsaiahCalvo/Survey/issues/2137) | [Audit-UX] Share or export on a drawing only lists exports, not sharing | high |
| [2138](https://github.com/IsaiahCalvo/Survey/issues/2138) | [Audit-UX] Home file Share icon does nothing | high |
| [2135](https://github.com/IsaiahCalvo/Survey/issues/2135) | [Audit-UX] Insert row has no named Page comment tool | medium |
| [2136](https://github.com/IsaiahCalvo/Survey/issues/2136) | [Audit-UI] Layers panel clips the words New annotations go on | low |
| [2139](https://github.com/IsaiahCalvo/Survey/issues/2139) | [Audit-UX] Signed-out home first shows an empty Documents list | medium |
| [2142](https://github.com/IsaiahCalvo/Survey/issues/2142) | [Audit-Compare] No two-sheet overlay or sheet compare like Bluebeam, PlanGrid, or Fieldwire | high |
| [2141](https://github.com/IsaiahCalvo/Survey/issues/2141) | [Audit-Compare] No camera coverage, DORI, or catalog BOM like System Surveyor | medium |
| [2140](https://github.com/IsaiahCalvo/Survey/issues/2140) | [Audit-Compare] Issues and tasks are a project list, not punch pins on the sheet like Fieldwire | medium |
| [2143](https://github.com/IsaiahCalvo/Survey/issues/2143) | [Audit-Feature] Export annotations says there are no marks while the page is full of them | high |
| [2144](https://github.com/IsaiahCalvo/Survey/issues/2144) | [Audit-UX] Stamp picker stays open after you switch to Measure | medium |
| [2158](https://github.com/IsaiahCalvo/Survey/issues/2158) | [Audit-UX] Library says Syncing on a local drawing with no cloud | low |
| [2159](https://github.com/IsaiahCalvo/Survey/issues/2159) | [Audit-Compare] Stamps have no date or user like Bluebeam Dynamic Stamps | medium |
| [2160](https://github.com/IsaiahCalvo/Survey/issues/2160) | [Audit-UX] Welcome back covers Upload PDF on a signed-out visit | medium |
| [2161](https://github.com/IsaiahCalvo/Survey/issues/2161) | [Audit-UX] Two marks you just drew are labelled 2 people | medium |
| [2162](https://github.com/IsaiahCalvo/Survey/issues/2162) | [Audit-Compare] Markup Library starts empty; Bluebeam Tool Chest ships stamps you can drop | medium |

| [2164](https://github.com/IsaiahCalvo/Survey/issues/2164) | [Audit-UX] Nightly blocks an invited editor who is not on the tester list | high |
| [2163](https://github.com/IsaiahCalvo/Survey/issues/2163) | [Audit-UI] Guest join card sits under Upload PDF on an empty Documents home | medium |

## Checked and OK (do not re-file)

- Nightly tag on guest and editor.
- Desktop tooltips use the shared chip (Measure hover at 1440).
- Draw / Shapes / Text / Measure / Insert groups exist on Nightly desktop.
- Pen stroke enables Undo. Rectangle draws and shows a selection bar with author chip.
- Hub Documents, Projects, Templates, Archive switch.
- View card: Fit, Pages, Paper, Lines, Grid, Dark, Hide.
- Layers panel: PDF opacity, Default layer, Focus on selected layer.
- Annotations list groups by kind with authors.
- Survey opens a template picker (Walk Template).
- Measure Length, Polylength, Perimeter, Area, Wall area, Volume, Angle, Counter, Ruler, Page scale are present on desktop.
- Insert Note, Camera, Image, Hyperlink, Audio note, Equation, Snapshot, Signature, Stamp are present on desktop.
- 430 portrait matches 390 chrome.
- Export PDF dialog: Annotated / Flattened / Plain, page picks, Restrict editing. Clear in 2 clicks.
- PDF tools: Split, Organize, Rotate, Compress, OCR, Flatten forms, Add password.
- Highlight text: drag on “Interactive” worked.
- Pages rail: thumbnail + overflow on the page.
- Stamp presets: Draft issue, For review, Check print, Approved, etc. **Placement works** (APPROVED on the page, Undo on). 3 clicks.
- Page scale: architectural presets + Calibrate. **Drag a length, type 10', Apply** → `10' 0"` and a 5' bar. Same idea as Bluebeam / Drawboard calibrate.
- Align: left / centres / right / top / middles / bottom + Space evenly. Arrange bring/send. Group. Matches Drawboard arrange.
- Snapshot: drag box → “Snapshot copied to clipboard”. Drawboard-like.
- Signature Type: “Alex Rivera”, Save, place. Drawboard-like.
- Hyperlink: New hyperlink card, Website radio, `https://example.com`, Create → “Go to example.com”. Drawboard / Bluebeam-like.
- Audio note: Record / Choose file / Insert. Drawboard-like.
- Library: Save to library “Two boxes” appears. Empty starter vs Bluebeam Tool Chest is #2162. Syncing… on mock is #2158.
- Guest Upload PDF: after Continue without an account, Upload opens the editor. Welcome back covering Upload is #2160.
- Signed-in owner Home Share opens Document access (Invite, people, Guest links). **#2138 does not apply to a signed-in owner.**
- Share or export with `viewer-share` on lists **Share…** first, then exports. **#2137 still applies when that rollout flag is off** (Nightly local default).
- Guest links: Make link copies a one-time URL; a signed-out guest sees “You're invited as a guest”, types a name, agrees, joins as `Guest: Gus Guest` (view-only by default).
- Invite sheet: Copy link, Invite by email, optional message, Send viewer invite. Drawboard-like. Bluebeam Studio still wins on live session presence.
- Seeded editor (once on the tester list) sees the shared drawings under All files / Shared with me and can mark. Owner does not see that stroke while Live sync is offline (realtime was off in this local stack — not filed).

## Timings (local Nightly / local e2e)

| Action | ms | Note |
| --- | --- | --- |
| Guest home first paint | 873 | Empty/black; see #2139 |
| testPdf open | 2732 / 5914 | Variance; not filed |
| Tool switch Draw → Measure / Pen | 570 / 424 | Fine |
| Pen commit | 267 / 204 | Fine |
| Undo | 438 / 500 | Fine |
| Export PDF dialog | 664 / 639 | Fine |
| Owner sign-in | 1907–3289 | Includes Welcome back |
| Owner home list after chip | 254 | First screenshot still empty |
| Owner PDF open (cloud) | 1226–1762 | Fine |
| Share or export menu | 516 | Fine |

Videos: `evidence/audit-perf/pass5-full.webm`, `pass5b-leftover.webm`, `pass6b-*.webm`, `evidence/audit-share/pass6c-*.webm`.

Nothing in the timed set was slow enough to file except the empty first paint.

## Competitor notes (this leftover + share pass)

- Calibrate ≈ Bluebeam Revu / Drawboard (known length → scale).
- Stamps = Drawboard static presets; **gap vs Bluebeam Dynamic Stamps** (#2159).
- Library empty vs Bluebeam Tool Chest (#2162).
- Snapshot / signature / audio / hyperlink ≈ Drawboard.
- Guest Upload needs Continue without an account first vs Drawboard open-file-first (#2160).
- Share: Drawboard-like invite + guest link once `viewer-share` / Home Share is used. Bluebeam Studio / PlanGrid / Fieldwire still win on *anyone invited can join live* — Nightly’s tester gate blocks a seeded editor until their email is on `feature_flags.tester_emails`.
- Align/arrange/group ≈ Drawboard / Bluebeam.

## False positives from this pass (do not file)

- Make link “no URL”: the URL was written, then the auditor redacted it before reading.
- Guest join “failed”: join worked; Playwright hit two Close buttons while the PDF was still opening.
- Owner “Share flow failed”: six Draw buttons (strict mode). Product Share… was already open.
- Live sync is offline: this stack started with `E2E_REALTIME=off`. Banner is honest. Not a product bug of the Nightly build.
- Owner chip Free: only on the first paint; settled chip is Synced · Pro.

## Limits

- Do not sign in to surveytool.app or surveytool-nightly.vercel.app.
- `computerUseV2` blocked by Claude usage; Playwright + Chrome used instead. Did not enable paid usage.
- Live mark-to-mark presence was not verified (no realtime container).

## Next

Phone 430 is the same chrome as 390 — do not re-file. Do not re-file Export PDF (that dialog is fine). Do not re-file Stamp presets or placement. Do not re-file calibrate, arrange, snapshot, signature, hyperlink, audio once they work. Recheck #2137 after `viewer-share` is defaultOn or on in /flags.
