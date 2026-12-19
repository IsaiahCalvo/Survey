# Survey web audit — coverage notes

Auditor: Cloud agent for Isaiah Calvo. Local Nightly only. No product-code changes. No PR.

Branch: `audit/survey-web`  
App: local Vite `VITE_RELEASE_CHANNEL=nightly` at `http://127.0.0.1:5173`  
Signed-in: local Supabase at `127.0.0.1:54421` + Vite `--mode e2e` at `http://127.0.0.1:5199` (seeded accounts only; no live sign-in)  
Routes: guest home `/`, `?hubPreview=1`, `?testPdf=clickable-link-test.pdf`  
Viewports: desktop 1440 and 1280; phone 390, 430; 844 landscape  
Evidence: `qa-evidence` latest `6ede7b92f` audit-kbd-watch / onboard-watch.

## Existing GitHub state

- `audit` label exists (purple).
- Parallel auditors already filed `[Audit-Arch]`, `[Audit-Agent]`, `[Audit-CrossApp]` (about #2107–#2130).
- This run files `[Audit-UI]`, `[Audit-UX]`, `[Audit-Mobile]`, `[Audit-Compare]`, `[Audit-Feature]` only. Searched before filing; no duplicates.
- Closed audit issues rechecked 2026-12-07 05:03 UTC: #2145 `[Audit-Arch]` three phone paths (`not_planned`); **#2167 closed `not_planned` as a local-stack artifact** (see pass 8). Nothing to reopen.
- Watch 2026-12-07 05:30 UTC: still no product commit on `main` since 2026-12-06. #2131–#2166 open. #2167 stayed closed (second auditor 05:09 confirmed live, did not reopen). #2147 / #2157 AI comments only. New #2178 from this watch’s onboarding probe.
- Watch 2026-12-07 06:00 UTC: newest `main` still `ae1e379ef` (2026-12-06). #2131–#2166 open. #2167 stayed closed. #2147 / #2157 more AI comments, not product fixes. New #2179 from the a11y chip probe.
- Watch 2026-12-07 06:30 UTC: `main` still `ae1e379ef`. No comments claiming a fix on #2131–#2167. #2167 stayed closed. Pages organizer works; commented Pages **Syncing…** onto #2158. No new issue.
- Watch 2026-12-07 07:00 UTC: `main` still `ae1e379ef`. No fix comments on #2131–#2167. #2167 stayed closed. Search text OK; desktop Add bookmark Create disabled without Current page — filed #2188.
- Watch 2026-12-07 07:30 UTC: `main` still `ae1e379ef`. #2167 got a third-auditor keep-closed (live ~2 ms). Fit page/width/height work. Dark pages is a **rollout** flag (not Nightly-auto); with `survey.flag.dark-pages=1` it inverts and keeps mark colours. No new issue. Do not reopen #1643.
- Watch 2026-12-07 08:00 UTC: `main` still `ae1e379ef`. No comments claiming a fix on #2131–#2167. #2167 stayed closed. Paper / Thin PDF lines / Page grid / Hide all marks work with rollout flags. No new issue.
- Watch 08:05 closed. New 3-hour watch `survey-web-audit-watch-2131-2190` until **11:05 UTC**. Recheck #2131–#2190: no fix claims; do not close. `main` still `ae1e379ef`. Snapping probe: desktop Marks/Drawing + 3 px snap work; phone Snap is behind #2133. No new issue.
- Watch 2026-12-07 08:30 UTC: `main` still `ae1e379ef`. Comments on 2133/2168/2170/2171/2180/2183/2157 are other auditors, not product fixes. Filed #2198 (no markup Status vs Bluebeam). Overlay still #2142.
- Watch 2026-12-07 09:00 UTC: `main` still `ae1e379ef`. No fix comments on #2131–#2190 (only our #2142 note). Icon inventory: 79 icon-only; desktop still #2166. Phone bottom Survey is a globe / Spaces unlabeled — filed #2203. Phone View card Grid/Snap/Dark are labelled.
- Watch 2026-12-07 09:30 UTC: `main` still `ae1e379ef`. No fix comments. Pens + handles OK vs Walkthru/Plot copy; no new issue.
- Watch 2026-12-07 10:00 UTC: `main` still `ae1e379ef`. Undo/redo works for Pen/Rectangle/Ellipse/Arrow (~400 ms). After reload marks stay, Undo/Redo disabled — **by design** (`YDocProvider`: history fresh per Y.Doc mount, Figma-like). No new issue. Across devices not re-filed (per-user Y.UndoManager).
- Watch 2026-12-07 10:30 UTC: `main` still `ae1e379ef`. Share menu still #2137. Annotated PDF export 16915 B, **0 `/Annot`** vs fixture 16 — filed #2219. CSV OK 659 B. No xlsx. Print is Cmd+P, not Share.
- Watch 2026-12-07 11:00 UTC: `main` still `ae1e379ef`. Keyboard Tab on chrome has names + 2 px rings. PDF name field has no aria-label and no outline — filed #2221. Do not re-file #2179 / #2166.
- Watch **11:05 UTC closed**. `main` still `ae1e379ef`. No fix claims on #2131–#2190. Did not start another watch. Slowness: editor open consistently **3.5–4.5 s** (flag). Undo ~400 ms. Export PDF dialog 224 ms. Dedicated slowness probe not reached.
- Watch **11:05–14:05 UTC** `survey-web-audit-watch-2222-plus`. Recheck #2131–#2222 only if `main` moves (`ae1e379ef` unchanged — skipped). Probe 1 multi-user: Olive Owner + Eddie Editor on **E2E Survey Agent Drawing.pdf**. Presence OO+EE, Live sync on, WS open. Cable Y → editor **342 ms**. Door N → owner **16 ms**. Pen stroke **29 ms**. Dual-drag converged. Filed **#2226** (Free editor Survey toast). No lost answers.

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
| 7 | Realtime collab (3 users), icon sweep, Walkthru/Plot pen-handle-zoom, closed-issue recheck | done | #2167 was local-stack (closed pass 8); #2166 unlabeled desktop icons; #2110 comment |
| 8 | Trace Live sync vs local stack; retime collab on CLI Realtime; watch-mode keyboard + onboarding probes | done | #2167 closed `not_planned`; shortcuts OK; #2178 sample drawing; #2160 copy comment |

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
| [2167](https://github.com/IsaiahCalvo/Survey/issues/2167) | [Audit-Feature] Presence shows other people while Live sync is offline and new strokes never appear | high — **closed `not_planned` pass 8 (local-stack JWT decrypt, not product)** |
| [2166](https://github.com/IsaiahCalvo/Survey/issues/2166) | [Audit-UI] Desktop toolbars are unlabeled icons a first-time user cannot name | medium |
| [2178](https://github.com/IsaiahCalvo/Survey/issues/2178) | [Audit-UX] Try a sample drawing asks a guest to sign in | high |
| [2179](https://github.com/IsaiahCalvo/Survey/issues/2179) | [Audit-UI] Nightly tag is 4.23:1, under WCAG AA | medium |
| [2188](https://github.com/IsaiahCalvo/Survey/issues/2188) | [Audit-UX] Add bookmark leaves Create off until you press Current page | medium |
| [2198](https://github.com/IsaiahCalvo/Survey/issues/2198) | [Audit-Compare] Marks have no Accepted or Rejected status like Bluebeam’s Markups List | medium |
| [2203](https://github.com/IsaiahCalvo/Survey/issues/2203) | [Audit-Mobile] Phone bottom Survey is a globe and Spaces has no word | medium |
| [2219](https://github.com/IsaiahCalvo/Survey/issues/2219) | [Audit-Feature] Annotated PDF export drops original links and has no mark dictionaries | high |
| [2221](https://github.com/IsaiahCalvo/Survey/issues/2221) | [Audit-A11y] PDF name field has no accessible name and no focus ring | medium |
| [2226](https://github.com/IsaiahCalvo/Survey/issues/2226) | [Audit-UX] Invited Free editor is told Survey is Pro while they can still walk the sheet | medium |
| [2229](https://github.com/IsaiahCalvo/Survey/issues/2229) | [Audit-UX] Making an open editor a Viewer leaves Draw tools on that tab | high |
| [2230](https://github.com/IsaiahCalvo/Survey/issues/2230) | [Audit-UX] Opening a 23 KB drawing takes 3.7 s; 2.6 s of that is after JS has arrived | medium |
| [2237](https://github.com/IsaiahCalvo/Survey/issues/2237) | [Audit-Compare] You can filter marks by kind, but not find a tag, note or photo | medium |
| [2240](https://github.com/IsaiahCalvo/Survey/issues/2240) | [Audit-Compare] Report is a walk table (PPTX/PDF/XLSX/CSV), not a photo or punch PDF | medium |
| [2246](https://github.com/IsaiahCalvo/Survey/issues/2246) | [Audit-UI] Keyboard shortcuts sheet is see-through; the drawing shows through the list | medium |

## Checked and OK (do not re-file)

- Nightly tag on guest and editor (presence). Contrast of that tag is #2179.
- Desktop tooltips use the shared chip (Measure hover at 1440).
- Draw / Shapes / Text / Measure / Insert groups exist on Nightly desktop.
- Pen stroke enables Undo. Rectangle draws and shows a selection bar with author chip. **Handles: 11 px dots, 20 px mouse pads, rotate 28 px; matches Walkthru/Plot copy.** Pen sine ~18.5 ms/sample.
- Hub Documents, Projects, Templates, Archive switch.
- View card: Fit, Pages, Paper, Lines, Grid, Dark, Hide. **Fit page / width / height work.** Dark pages works when rollout flag is on (invert, marks keep colour). **Paper** picker (Blank, notebook, Gregg, Pitman, Cornell, engineering/graph papers). **Thin PDF lines** (off / Thin / Medium / Thick + Ignore line weight). **Page grid** Fine/Normal/Wide + spacing. **Hide all marks** clears ink and shows Marks hidden / Show. All OK.
- Layers panel: PDF opacity, Default layer, Focus on selected layer.
- Annotations list groups by kind with authors. Search + CSV work (546 / 350 ms). **No Status** — #2198. Survey Markers skipped (`SKIP_KINDS`).
- Survey opens a template picker (Walk Template).
- Measure Length, Polylength, Perimeter, Area, Wall area, Volume, Angle, Counter, Ruler, Page scale are present on desktop.
- Insert Note, Camera, Image, Hyperlink, Audio note, Equation, Snapshot, Signature, Stamp are present on desktop.
- 430 portrait matches 390 chrome.
- Export PDF dialog: Annotated / Flattened / Plain, page picks, Restrict editing. Clear in 2 clicks.
- PDF tools: Split, Organize, Rotate, Compress, OCR, Flatten forms, Add password.
- Highlight text: drag on “Interactive” worked.
- Pages rail: thumbnail + overflow on the page. **Organizer works** (blank insert, rotate/delete menu, phone Add/Paste/Select, PDF tools Organize). Syncing… on local is #2158.
- Stamp presets: Draft issue, For review, Check print, Approved, etc. **Placement works** (APPROVED on the page, Undo on). 3 clicks.
- Page scale: architectural presets + Calibrate. **Drag a length, type 10', Apply** → `10' 0"` and a 5' bar. Same idea as Bluebeam / Drawboard calibrate.
- Align: left / centres / right / top / middles / bottom + Space evenly. Arrange bring/send. Group. Matches Drawboard arrange.
- Snapshot: drag box → “Snapshot copied to clipboard”. Drawboard-like.
- Signature Type: “Alex Rivera”, Save, place. Drawboard-like.
- Hyperlink: New hyperlink card, Website radio, `https://example.com`, Create → “Go to example.com”. Drawboard / Bluebeam-like.
- Audio note: Record / Choose file / Insert. Drawboard-like.
- Library: Save to library “Two boxes” appears. Empty starter vs Bluebeam Tool Chest is #2162. Syncing… on mock is #2158.
- Guest Upload PDF: after Continue without an account, Upload opens the editor. Welcome back covering Upload is #2160.
- **Try a sample drawing (guest):** empty home CTA fetches `sample-floor-plan.pdf` then `uploadBrowserPdf` fails without a user (`Please sign in to upload documents.` + Welcome back). Filed #2178.
- Signed-in owner Home Share opens Document access (Invite, people, Guest links). **#2138 does not apply to a signed-in owner.**
- Share or export with `viewer-share` on lists **Share…** first, then exports. **#2137 still applies when that rollout flag is off** (Nightly local default).
- Guest links: Make link copies a one-time URL; a signed-out guest sees “You're invited as a guest”, types a name, agrees, joins as `Guest: Gus Guest` (view-only by default).
- Invite sheet: Copy link, Invite by email, optional message, Send viewer invite. Drawboard-like. Bluebeam Studio still wins on live session presence.
- Seeded editor (once on the tester list) sees the shared drawings under All files / Shared with me and can mark.
- **Realtime (pass 7, unofficial docker-run):** websocket 500; presence HTTP-only; strokes never arrived. Filed #2167.
- **Realtime (pass 8, official `supabase start`):** Live sync banner gone. WS to `127.0.0.1:54421/realtime/v1/websocket` opens. Presence `OO +2` is honest. Owner pen commit 876ms. **Stroke to editor 58ms, to viewer 13ms, rect 36ms.** Viewer has no Draw (OK). Same-mark dual-drag: both windows ended on the same rect (`x=376.78 y=242.57`); no conflict copy (Yjs merge). Side-by-side: `evidence/audit-collab/pass8-side-by-side.webm`. #2167 closed.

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
| Owner PDF open (cloud) | 1226–1762 / 2098–2496 | Fine |
| Share or export menu | 516 | Fine |
| Pass 7 owner/editor/viewer sign-in | 1733 / 2825 / 2857 | Fine |
| Pass 7 pen commit | 810–838 | Fine |
| Pass 7 stroke appear (other user) | null (>12s) | Local-stack; see pass 8 |
| Icon sweep testPdf open | 2019 | Fine |
| Pass 8 owner/editor/viewer sign-in | 2711 / 3320 / 2756 | Fine |
| Pass 8 PDF open | 2597 / 1917 / 1858 | Fine |
| Pass 8 pen commit | 876 | Fine |
| Pass 8 stroke appear editor / viewer | **58 / 13** | Live; no issue |
| Pass 8 rect appear editor | 36 | Live |
| Pass 8 dual-drag | 383 | CRDT merged, no warning |
| Pass 8 `?` shortcuts overlay | 39 | Opens; Esc closes |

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
- Live collab: with CLI Realtime up, strokes land in tens of milliseconds (pass 8). Pass 7 “faces while offline” was a local JWT decrypt miss, not hosted Survey. Dual-drag still has no Bluebeam-style lock; CRDT converges silently — noted, not filed.
- Desktop icons: Bluebeam Tool Chest is named; Drawboard labels Snap / Insert. Survey desktop is icon-only until hover (#2166). Phone Measure unlabeled remains #2134.

## False positives from this pass (do not file)

- Make link “no URL”: the URL was written, then the auditor redacted it before reading.
- Guest join “failed”: join worked; Playwright hit two Close buttons while the PDF was still opening.
- Owner “Share flow failed”: six Draw buttons (strict mode). Product Share… was already open.
- Live sync is offline with `E2E_REALTIME=off` (pass 6): banner was honest then. Pass 7’s unofficial Realtime container 500’d on JWT decrypt (`Crypto.decrypt!` vs hyphenated demo secret). **Pass 8 official stack is live; #2167 closed `not_planned`.**
- Pass 8 shortcuts overlay screenshot looks washed (PDF showing through). Computed style is opaque `--surface-2` `#21252e` / white text. Headless `backdrop-filter` composite — do not file.
- Pass 7 “Comment missing on selection bar”: first run had Comment and posted; retry missed the mark. Do not file.
- Pass 7 “no Lock menuitem”: right-click landed on the page menu (Paste in place / Select all on page), not a mark. Lock exists on the object menu in code. Do not file.
- Owner chip Free: only on the first paint; settled chip is Synced · Pro.

## Limits

- Do not sign in to surveytool.app or surveytool-nightly.vercel.app.
- `computerUseV2` blocked by Claude usage; Playwright + Chrome used instead. Did not enable paid usage.
- Walkthru GitHub repo is `IsaiahCalvo/Walkthu` (one h). Plot live branch `claude/gallant-brahmagupta-12ilw6`.

## Pen / handles / zoom vs Walkthru and Plot

- **Handles:** Survey `HANDLE_RADIUS` 5.5, white fill, `#4a90e2` ring, 20/44 pads, constant on-screen size (Drawboard audit). Walkthru copies that 1:1 (`selection-handle-look.tsx`). Plot `handle-kit.ts` copies the same sizes and zoom rule; adds a Visio pin. No new handle issue. Seen live on the owner rectangle (corner dots, edge pills, rotate).
- **Pen:** Survey Basic / Pro / Calligraphy (Drawboard curves, `pen-types` flag). Walkthru picker is ported 1:1. Plot Pen/Freehand is CAD ink, not those three pens.
- **Zoom:** still split — comment on existing #2110. Survey 1%–4000% (phone 800%), step 1.2. Walkthru 5%–1400%, step 1.2. Plot 4%–3000%, step 1.25, plus extents / window / previous / minimap. Do not file a second zoom-limits ticket.

## Next

Phone 430 is the same chrome as 390 — do not re-file. Do not re-file Export PDF (that dialog is fine). Do not re-file Stamp presets or placement. Do not re-file calibrate, arrange, snapshot, signature, hyperlink, audio once they work. Recheck #2137 after `viewer-share` is defaultOn or on in /flags. #2167 is closed. Watch 08:05–11:05 UTC **closed**. Watch **11:05–14:05** `survey-web-audit-watch-2222-plus` is running. Recheck #2131–#2222 only when `main` moves. Do not re-file live stroke delay (29 ms) or dual-drag CRDT merge. #2226 is the Free-editor Survey toast. `main` still `ae1e379ef`.

## Live sync architecture (pass 8)

Default path is `createSupabaseYjsProvider` (not Hocuspocus). No separate collab server. Env: `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`.

| Path | Topic / table | Notes |
| --- | --- | --- |
| Live sync banner | public Broadcast `yjs:<docId>` | events `sync`, `awareness`, `sync_request`, `update_rejected`; `authSessionBridge` → `realtime.setAuth` |
| Fast ink | private Broadcast `anno-live:<docId>` | RLS `anno_live_receive` / `anno_live_send` on `realtime.messages` |
| Durable | `annotation_updates` WAL + `postgres_changes` | publication `supabase_realtime` |
| Cold load | `doc_yjs_state` | |
| Presence | HTTP seed of `document_presence` | independent of Yjs; 3s fallback if socket never `SUBSCRIBED` |
| Rename | private `doc-names:<userId>` | `doc_names_receive` |

Local: `npm run e2e:stack:up` **without** `E2E_REALTIME=off`. Do not `docker run` Realtime or write the hyphenated demo JWT into `_realtime.tenants.jwt_secret` (must stay encrypted, ~88 chars).

## Keyboard shortcuts probe (watch, nothing else changed)

`?` and the left-rail Keyboard shortcuts button both open the sheet (39ms). Undo / copy / zoom / pen rows present. Esc closes. Contrast OK in computed styles. No new issue.

## Brand-new-user onboarding probe (watch 05:30 UTC)

Fresh browser, no cookies, Nightly `http://127.0.0.1:5173`.

- `/` first paint: **Welcome back** (login), not Create account. `/?signup=1` is Create account. Phone 390 same. Comment on #2160 (copy, not a second ticket).
- Continue without an account → empty Documents home: “No documents yet”, **Upload PDF**, **Try a sample drawing**. Distinct from #2139 (first-paint empty list).
- Try a sample drawing → Welcome back again + toast **Please sign in to upload documents.** Product: `useSampleDrawing` → `onDropFiles(..., { sample: true })` → `uploadBrowserPdf` requires `user` unless `deviceFilesOn()`. Filed #2178.
- Evidence: `qa-evidence` `1c512ea9a` `evidence/audit-onboard/`.

## A11y chrome-chip contrast (watch 06:00 UTC)

Computed WCAG 2.1 contrast on Nightly chrome, `?testPdf=clickable-link-test.pdf`, 1440 and phone 390.

- Tooltip **Nothing to undo**: `--text-2` `#b7bec9` on `--surface-2` `#21252e` = **8.2:1**. Pass. Do not file.
- Hub labels (Documents, All files, Shared with me, Library, 96%): 6.45–13.02:1. Pass.
- **NIGHTLY** tag: white on hardcoded `#8b5cf6` = **4.23:1** at 10px/600. AA needs 4.5:1. Same on phone home. Hidden on phone viewer (line only — by design). Filed #2179. Distinct from #2169 cream `/mobile`.
- Evidence: `qa-evidence` `4f295d47b` `evidence/audit-a11y/`.

## Pages / page organizer (watch 06:30 UTC)

Six-page `?testPdf=e2e/prog-06-mixed-page-sizes.pdf`, 1440 and phone 390.

- Pages rail: numbered thumbnails, **Page N actions** on each. Menu: Cut, Copy, Paste, Duplicate, Blank page above/below, Rotate left/right, Mirror, Reset, Delete. **Blank page below** inserted a 7th card. Works — do not file.
- Phone Pages sheet: 1/6, grid, **Add / Paste / Select**, compact menu (More hides insert/mirror — by design). Jumper `1 / 6` after load. Do not re-file #2133.
- PDF tools… (More export options) → **Organize pages**: six pictures with turn/remove and Organize. Works — do not file.
- Pages strip **Syncing…** on this local drawing: same as Library #2158. Comment only.
- Evidence: `qa-evidence` `b89424c53` `evidence/audit-pages/`.

## Search text + Bookmarks (watch 07:00 UTC)

`?testPdf=clickable-link-test.pdf`, 1440 and phone 390.

- Search text “Interactive”: **1 match**, Page 1 snippet, highlight on the heading. Phone Search same. OK — do not file.
- Desktop Add bookmark: name **Door schedule**, Create **disabled** until **Current page**. Then Door schedule · P 1. Phone Add auto-fills the page (code). Filed #2188.
- Evidence: `qa-evidence` `24d7ffc6f` `evidence/audit-search/`.

## View Fit / Dark pages (watch 07:30 UTC)

- Page fit menu: Fit page / Fit width / Fit height. Fit width 590×763 → 1304×1688 (213%). Fit height back to 590×763. OK.
- Dark pages control missing until rollout flag is on (`stage: 'rollout'`, Nightly does not auto-enable). With `survey.flag.dark-pages=1`: `html[data-dark-pages]`, page `filter: invert(0.9) hue-rotate(180deg)`, red/purple marks stay. OK — do not file; closed #1643 still closed.
- Evidence: `qa-evidence` `evidence/audit-view/`.

## Paper / Thin PDF lines / Page grid / Hide marks (watch 08:00 UTC)

`?testPdf=clickable-link-test.pdf`, 1440, flags `paper-overlays` / `thin-lines` / `hide-marks` / `grid-settings` = 1.

- View rail labels present: Paper, Thin PDF lines, Page grid, Snapping, Hide all marks.
- Page grid menu: Fine / Normal / Wide, Spacing 0.5 in. Toggle off by default — no grid painted until on. OK.
- Paper: Notetaking (Blank, Notebook, Gregg, Pitman, Cornell) + Grids and graphs. OK.
- Thin PDF lines: off / Thin / Medium / Thick, Ignore line weight. OK.
- Hide all marks: rectangle + fixture ink vanish; chip **Marks hidden Show**. OK — do not file.
- Evidence: `qa-evidence` `evidence/audit-view/` (pass10-paper-menu, pass10-thin-menu, pass10-grid-menu, pass10-before-hide, pass10-marks-hidden).

## Snapping (watch 08:05 UTC, new 3-hour cycle)

`?testPdf=clickable-link-test.pdf`. Flag `snap-content=1` for Marks / Drawing. Vault testers / local Nightly only.

| Action | Time |
| --- | --- |
| Open editor (PDF) | 4436–4549 ms — flag for the slowness probe, not Snapping |
| Open Snapping card | **88 ms** |
| Draw first line | 994 ms (gesture) |
| Second line 3 px off | ends coincide (0.000 page units); blue snap ring |
| Shift+S | toast **Snapping off**; Marks and Drawing both false |
| Phone View chevron | 539 ms; card shows Grid / Snap |

- Desktop magnet: `aria-label="Snapping"`, no visible word — same class as #2166, not a second ticket.
- Marks / Drawing both on; hint “Hold Alt to draw without snapping.” Matches Drawboard Snap to annotations / Snap to content.
- 6+6 px offset (~8.5 screen px) missed the 8 px radius — by design (`DRAW_SNAP_SCREEN_PX`). 3 px x-only snapped. Do not file.
- Default Nightly (no snap-content flag): magnet is a pressed toggle, no Marks/Drawing card. Rollout flag, like Dark pages. Do not file.
- Phone: Snap is in the View card behind the **11px** View chevron. Comment on #2133. Owner #1985 put it there. Extra click vs desktop, not a new ticket.
- No new issue.

Evidence: `qa-evidence` `evidence/audit-snap/`.

## Competitor markup flow (watch 08:30 UTC)

Public docs: [Bluebeam Markups List](https://support.bluebeam.com/user-manual/menus/window/markups-list.html), [Compare vs Overlay](https://support.bluebeam.com/revu/features/compare-documents-vs-overlay-pages.html), [Fieldwire punch list](https://www.fieldwire.com/punch-list-app/), [Fieldwire compare plans](https://help.fieldwire.com/hc/en-us/articles/115000652623-How-to-Compare-Plans), [SafetyCulture/Mitti inspections](https://safetyculture.com/inspections-and-reports). Local Nightly `?testPdf=clickable-link-test.pdf`, flags `markup-list` / `markup-group-by` / `survey-report`.

| Job | Competitor | Survey | Extra clicks / gap |
| --- | --- | --- | --- |
| Open mark list | Bluebeam Alt+L | Annotations 1 click, **546 ms** | Fine |
| CSV of marks | Bluebeam Summary CSV/XML | CSV icon **350 ms** | Fine (CSV only, no XML/summary PDF) |
| Status Accepted/Rejected | Bluebeam 1 click in Status cell | **None** on list or Properties | Filed #2198 |
| Overlay / compare sheets | Bluebeam Overlay Pages; Fieldwire Compare | Not in Share / PDF tools / View | Already #2142 (commented) |
| Punch + photo + due on pin | Fieldwire tap-on-plan | Project Issues list | Already #2140 |
| Dynamic stamp name/date | Bluebeam Dynamic Stamps | Static presets | Already #2159 |
| Starter tools | Bluebeam Tool Chest | Empty Library | Already #2162 |
| Inspection score / scheduled check / action from a fail | SafetyCulture 9K templates, every answer can start an action | Walk templates on markers; no score, no schedule on this drawing | Noted, not a second ticket |

Evidence: `qa-evidence` `e1f5f9afd` `evidence/audit-compare/`.

## Icon clarity (watch 09:00 UTC)

79 icon-only buttons on 1440 + 390 (`?testPdf=clickable-link-test.pdf`). Glyph only, no hover.

| Class | Controls |
| --- | --- |
| Clear | Undo, Redo, Pan, Search, Zoom ±, Prev/Next page, Back, Close |
| Guessable | Pages, Bookmarks, Layers, Library, Annotations, Share-or-export, CSV |
| Opaque (already #2166) | Insert, Spaces, Survey, Draw/Shapes/Text/Measure groups, Rectangle Select vs Select, desktop Snap magnet, View chevron |
| Phone View card | Grid / Snap / Dark **have words** — do not file |
| Phone Measure rail | still #2134 |
| Phone 11 px View | still #2133 |
| **New** | Phone bottom: Pages has a word; Spaces is a bounding-box; Survey is a **globe**. Filed #2203 |

Timings: desktop editor 4313 ms; Draw 554; Measure 674; Annotations 494; phone editor 3112 ms.

Evidence: `qa-evidence` `1721ba3e7` `evidence/audit-icons-watch/`.

## Pens and handles (watch 09:30 UTC)

Live Nightly `?testPdf=clickable-link-test.pdf`. Walkthru/Plot not in this VM; GitHub code search for `HANDLE_RADIUS` in Walkthru returned nothing indexed. Prior notes still stand: Walkthru `selection-handle-look.tsx` and Plot `handle-kit.ts` copy Survey’s 5.5 / 20 / 44.

| Check | Result |
| --- | --- |
| Pen arm | Draw → Pen **637 ms** |
| Sine stroke 48 samples | **891 ms** (~18.5 ms/sample); path 283×79, 180 commands |
| Pen types | Desktop pill **Basic** + 3 pt + 100% labelled |
| Handles after draw | 8 corner/edge + rotate; white fill, `#4a90e2` ring |
| Visible dots | **11×11** (= `HANDLE_RADIUS` 5.5 × 2) |
| Mouse hit pads | **20×20** (`HANDLE_HIT_PAD_FINE_PX`) |
| Edge pills | 28×8 / 8×28 |
| Rotate | 28×28 |
| Phone | Same dots; Playwright mouse still 20 px pads (finger 44 is `HANDLE_HIT_PAD_COARSE_PX`, not exercised by mouse) |

No new issue. Do not re-file zoom (#2110) or desktop unlabeled icons (#2166).

Evidence: `qa-evidence` `2bd92a22c` `evidence/audit-pens/`.

## Undo / redo (watch 10:00 UTC)

| Action | Undo | Redo | Notes |
| --- | --- | --- | --- |
| Pen | 412 ms, stroke gone | 412 ms, stroke back | OK |
| Rectangle | 505 ms, rect gone | 409 ms, rect back | OK |
| Ellipse | 519 ms | 415 ms | OK |
| Arrow | 529 ms | 410 ms | OK |
| Stamp | picker opened; stamp not placed in this probe | — | Placement already OK earlier |
| Reload | Undo **disabled**, Redo **disabled** | Marks still on the page | `YDocProvider`: “history fresh per Y.Doc mount (no cross-session persistence)”, cap 100, Figma-like. Do not file. |
| Across devices | not live-tested (no second Vault session on this fixture) | Per-user `Y.UndoManager` + `trackedOrigins` | By design; A’s undo must not erase B |

Evidence: `qa-evidence` `5de3a587b` `evidence/audit-undo/`.

## Export / print / share (watch 10:30 UTC)

Share or export **453 ms**. Menu: Export PDF…, XFDF, ZIP, PDF tools. No Invite (#2137). No Print (Cmd+P / Electron File). No xlsx.

Export PDF dialog **224 ms**: Annotated / Flattened / Plain, page picks, Restrict editing. Export produced `clickable-link-test-annotated.pdf` **16915 B**, `%PDF-1.7`, **0 `/Annot`**. Fixture 23183 B with 16 `/Annot` and the Claude link. Filed #2219.

CSV from Annotations: `clickable-link-test_markups.csv` **659 B** (Page, Kind, Text, Colour, Author…).

Evidence: `qa-evidence` `5772d1057` `evidence/audit-export/`.

## Accessibility (watch 11:00 UTC)

Tab from Pan: Rectangle Select → Draw → … → Pages → Search → link “Open link https://claude.com/” (good) → **name field**.

| Surface | Result |
| --- | --- |
| Tool buttons | aria-label + 2 px `rgb(183,190,201)` ring |
| Zoom in/out | named, ring, tooltip chip |
| Keyboard shortcuts overlay | Shift+? opens named list |
| PDF name field | `pdfjs_internal_id_10R`, `name="name"`, **no aria-label**, outline none — #2221 |
| Nightly tag contrast | already #2179 |
| Unlabeled glyphs | already #2166 |

Evidence: `qa-evidence` `b66b81545` `evidence/audit-a11y-watch/`.

## Slowness log (this watch, flag > 1 s)

| Action | ms | Note |
| --- | --- | --- |
| Open editor (`?testPdf=`) | **3509–4549** | Every tick. Flag. |
| Arm Pen / Draw group | 637 | OK |
| Sine stroke 48 pts | 891 | OK |
| Undo / Redo click | 378–529 | OK |
| Annotations panel | 494 | OK |
| Share menu | 453 | OK |
| Export PDF dialog | **224** | OK once the menu item is hit |
| Reload | **3413** | Flag (same class as open) |

No dedicated slowness probe this window. Do not file a second “open is slow” ticket without a profile; log only.

## Multi-user (watch 11:05 UTC, probe 1)

Two Vault testers on **E2E Survey Agent Drawing.pdf** (local e2e 5199 + CLI Realtime). Official stack up; not a #2167 local-stack miss.

| Check | Result |
| --- | --- |
| Presence | OO + EE, 2 faces, both windows |
| Live sync | on; WS `127.0.0.1:54421/realtime/v1/websocket` open |
| Cable Y owner → editor | **342 ms** |
| Door N editor → owner | **16 ms** (“changed on another screen (EE)”) |
| Concurrent different lines | both answers kept |
| Same-line N vs N/A | converged on N; no conflict copy |
| Pen stroke → editor | **29 ms** + live “Olive” cursor |
| Dual-drag same rect | geoms match; no lock warning (same as pass 8, not re-filed) |
| Free editor taps Survey | Pro upgrade toast — **#2226**. Y/N still work |

Evidence: `qa-evidence` `0638684ba` `evidence/audit-multi/`.

## Sharing and roles (watch 11:35 UTC, probe 2)

| Check | Result |
| --- | --- |
| Vera Viewer open | **View-only access** banner, `data-readonly=true`, no Rectangle. OK |
| Eddie Editor open | Rectangle placed. OK |
| Document access | People list, Make viewer / Remove access, Guest links. 111–129 ms |
| Invite seeded Pro as Viewer | Access granted; local email “couldn’t confirm” (expected). Copy link offered |
| Make viewer while Eddie is in the drawing | Row becomes Viewer. Eddie’s tab: **no banner**, Draw stays, **new rect lands** — **#2229** |
| Manage team Remove | Select path did not enable Remove (Eddie still on project). Skip |

Evidence: `qa-evidence` `92bb99365` `evidence/audit-share-watch/`. Seed restored editor role after the probe.

## Editor open slowness (watch 12:05 UTC, probe 3)

Local Nightly Vite `?testPdf=clickable-link-test.pdf` (23 KB) and local e2e Open file. Distinct from #2120 (production gzip bytes).

| Run | JS lastEnd | FCP | `pdf_loaded` | Draw ready |
| --- | ---: | ---: | ---: | ---: |
| testPdf cold | 659 | 1388 | 3309 | **3715** |
| testPdf warm | 429 | 1092 | 3220 | **3681** |
| Signed-in Open file | 1603 | 2284 | — | **3627** |

HTML TTFB 19 ms. 247 Vite modules, 13.8 MB decoded. After JS arrives there are still **~2.6 s** to `pdf_loaded`. Long tasks 729 ms. Heap 146 MB. Warm cache does not help. Filed **#2230**.

Evidence: `qa-evidence` `a1c70a8e8` `evidence/audit-slow-watch/`.

## Large documents (watch 12:35 UTC, probe 4)

| Check | Result |
| --- | --- |
| 120-page PDF open | Draw **3938 ms**, heap 150 MB. Same class as #2230 |
| Page jump | Probe hit zoom spinner, not the pager — not filed |
| 50 MB PDF (localhost) | Draw **3260 ms**, heap 295 MB. Renders. No WAN, not filed |
| 1,000 rectangles | All land. Heap **3889 / 4192 MB**. Tab lives. Same as **#2176** (commented; pen dies at ~624) |

No new issue. Evidence: `qa-evidence` `0a878f5d0` `evidence/audit-large-watch/`.

## Search and filtering (watch 13:05 UTC, probe 5)

| Check | Result |
| --- | --- |
| Annotations search `Rectangle` | **1 of 9**, 203 ms to open |
| Search `V-104` (tag) | **0 of 9** |
| Home | Search documents… / Ctrl+K. Welcome back (#2160). No photo/tag search |
| vs Fieldwire | No project-wide punch/photo/tag find — **#2237** |
| vs Bluebeam | Kind filter matches Markups List; no comment/subject find |

Evidence: `qa-evidence` `5f5a29be8` `evidence/audit-search-watch/`.

## Reports (watch 13:30 UTC, probe 6)

Survey rail Report: PowerPoint, PDF, Excel with chart, CSV. Menu **165 ms**. CSV `E2E Doors report.csv` 166 B (walk table). No photo report or punch PDF — **#2240**.

Evidence: `qa-evidence` `5cc08050e` `evidence/audit-reports-watch/`.

## Keyboard (watch 14:05 UTC, probe 7)

`?` opens the sheet in **34 ms**. Tools / View / Search / Undo / Save / Print listed. Ctrl+F opens in-app Search text. Completeness OK. Sheet card is see-through — **#2246**.

Evidence: `qa-evidence` `6ede7b92f` `evidence/audit-kbd-watch/`.

## Onboarding (watch 14:05 UTC, probe 8)

No new account. Continue without an account. Empty home: Upload PDF + Try a sample drawing. Sample still opens Welcome back + “Please sign in to upload documents” — **#2178**. First dialog still Welcome back — **#2160**. Phone Continue visible. No tour. No new issue.

Evidence: `qa-evidence` `6ede7b92f` `evidence/audit-onboard-watch/`.

## Watch 11:05–14:05 close-out

`main` stayed `ae1e379ef`. Recheck #2131–#2222 skipped. Timer unsubscribed. Did not start another watch.

| Probe | Result | Issue |
| --- | --- | --- |
| 1 Multi-user | Live sync on; Cable Y 342 ms; Door N 16 ms; pen 29 ms | #2226 |
| 2 Share / roles | Viewer banner OK; live Make viewer leaves Draw | #2229 |
| 3 Open slowness | 3.7 s; 2.6 s after JS | #2230 |
| 4 Large docs | 120p 3.9 s; 50 MB 3.3 s; 1000 rects 3.9 GB | comment #2176 |
| 5 Search | Kind OK; tag/photo/project find missing | #2237 |
| 6 Reports | PPTX/PDF/XLSX/CSV walk table | #2240 |
| 7 Keyboard | Complete; sheet see-through | #2246 |
| 8 Onboarding | Guest empty OK; sample still #2178 | — |

## Watch 14:09–17:09 UTC `survey-web-audit-watch-1709`

Started 2026-12-07 14:09 UTC. Same rules. Timer `sub_e8e22334-4579-46c5-b8e4-bf0a0025e8da`. `main` still `ae1e379ef`. Nightly moved: notes said `c16d19248`, `origin/nightly` is now `9fb44305b` — recheck in probe 8.

## Markup tools vs Bluebeam / Fieldwire / Procore (watch 14:09 UTC, probe 1)

Throwaway `?testPdf=clickable-link-test.pdf`. Open **3480 ms** (#2230).

| Tool | Does the name? | Time | Missing / worse | Issue |
| --- | --- | --- | --- | --- |
| Cloud | Yes — scalloped cloud, Bump 2 | 276 ms | No Cloud+ comment leader | **#2248** |
| Callout | Yes — box + knee + tip, text landed | 486 ms | No extra leaders; box did not grow | noted |
| Arrow | Yes — head + Arrow ends | 259 ms | Fine | — |
| Measure Length/Area | Yes — 3.46 in / 3.66 sq in (no scale), Set scale chip | 227 / 723 ms | No Diameter/Radius. Angle is rollout | — |
| Count | Yes — 1–4, Count 1 series | 1008 ms (4 taps) | No Bluebeam legend export | — |
| Highlighter | Yes — freehand yellow | 336 ms | Highlight text is rollout `text-highlight-tool`; default Text row is Text / Callout / Redact area | not filed (rollout, like Dark pages) |

Evidence: `qa-evidence` `d5f3edf26` `evidence/audit-tools-watch/`.

## Icon clarity (watch 14:09 UTC, probe 2)

Construction PM, no tooltip. 158 controls; **90 icon-only**. Open 3961 / 2942 ms.

Worst without a word: Survey **globe**, Spaces **crop box**, Counter **red 1**. Same class as **#2166** / **#2203** / **#2134**. Commented on #2166. No new issue.

Evidence: `qa-evidence` `bf330d3ab` `evidence/audit-icons-pm/`.

## Issues / punch vs Fieldwire (watch 14:09 UTC, probe 3)

Olive Owner, throwaway **E2E Sample Project**, `project-issues` + `project-photos`. ISS-1 made-up hinge.

| Job | Clicks | Time |
| --- | --- | --- |
| Open Issues | 3 | 763+506 ms |
| Create ISS-1 | 3 | 564 ms |
| Status Open | 2 | 312 ms |
| Assign Eddie | 2 | 309 ms |
| Due 24 Dec | 1 | 23 ms |
| Photo | 2 (+ menu, picker did not open) | 4813 ms |
| Filter hinge | 2 | 529 ms |
| Export CSV | 2 | 321 ms |
| **Total** | **17** | vs Fieldwire ~4–5 on-plan |

Not on the sheet — already **#2140** (commented). CSV not photo punch PDF — **#2240**. Empty state OK. No new issue.

Evidence: `qa-evidence` `a2888e884` `evidence/audit-punch-watch/`.

## Multi-user (watch 14:09 UTC, probe 4)

Olive Owner + Eddie Editor on throwaway **E2E Sample Drawing.pdf**. Local e2e 5199.

| Check | Result | Time |
| --- | --- | --- |
| Presence | Owner `OO EE`; Editor `EE OO`. Live sync on | sign-in 1916 / 3340 ms; open 1951 / 1619 ms |
| Live cursor | Both ways (`data-remote-cursor`) | wiggle 1609 ms |
| Live updates | Owner rectangle on editor | **20 ms** |
| Dual-drag | Geoms match; no conflict copy | 349 ms |
| Comments / @mentions | Left-rail comments icon present. Selection-bar Comment not proven (mark not selected). Not filed. | — |

No new issue. Evidence: `qa-evidence` `935d83259` `evidence/audit-multi2/`.

## Measurement accuracy (watch 14:09 UTC, probe 5)

Throwaway `_audit-scale.pdf`: true 5.00 in line, 2×3 in rect = 6.00 sq in, three dots. Open **2847 ms** (#2230).

| Check | True | Readout | Time |
| --- | --- | --- | --- |
| Calibrate 5 in | 5.00 in paper | Unit `in`; display stayed ft′in″ | drag 366 / apply 148 ms |
| Length | 5.00 in | **5″** | 285 ms |
| Area | 6.00 sq in | **0.04 ft²** (5.76 sq in, 4% off) | 601 ms |
| Count | 3 dots | **1, 2, 3** | 734 ms |

Filed **#2249**. Evidence: `qa-evidence` `af320dad1` `evidence/audit-scale-watch/`.

## Large document (watch 14:09 UTC, probe 6)

Throwaway `_audit-220.pdf` (220 pages, vector text). Heap **210 MB** (limit 4192).

| Check | Time | Note |
| --- | --- | --- |
| Open / first canvas | **3366 / 3196 ms** | Same class as **#2230** |
| Jump page 2 | 560 ms | Landed |
| Jump page 150 | **1123 ms** | Landed; rail shows 150. Flag >1 s |
| Thumbnail strip | 1310 ms (includes 800 ms wait) | 8 thumbs; Pages still **Syncing…** (#2158) |
| Search `PAGE 150` | 1849 ms (includes 1200 ms wait) | **1 match**, yellow highlight |
| Markup rectangle on 150 | 271 ms | 1 mark |
| Memory | 210 MB | Fine vs 1,000-mark 3.9 GB (#2176) |

No new issue (open slowness already #2230). Evidence: `qa-evidence` `148068319` `evidence/audit-large220/`.

## Empty / error / loading (watch 14:09 UTC, probe 7)

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest Documents first paint | Blank pane | No — still **#2139** |
| HubPreview loading | Loading documents… | Yes |
| HubPreview error | Couldn't load documents. Check your connection and try again. Try again | Yes |
| Guest `.txt` / `.png` | Upload takes a PDF or a photo | Yes (+ Welcome back **#2160**) |
| Guest 65 MB PDF | Please sign in to upload documents | No size line — **#2178** |
| Olive `.txt` | Upload takes a PDF or a photo | Yes |
| Olive corrupt / 65 MB PDF | Review: **No picture**, Problems 0, then saved | No — **#2252** |
| After Upload of 65 MB | Couldn't open this PDF (corrupted / not valid) | Yes — but only after it is a document |
| Bookmarks | No bookmarks yet. Create one to get started. | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |
| Labels | No labels yet | Yes |

Evidence: `qa-evidence` `a85885794` `evidence/audit-empty-watch/`.

## Recheck open UI issues (watch 14:09 UTC, probe 8)

`main` still `ae1e379ef`. `origin/nightly` moved from notes `c16d19248` to `9fb44305b` (**docs: standardize free PR checks** — no product UI). No comments claiming a fix. Did not close.

Still true in this watch: **#2166** icons (probe 2), **#2140** punch (probe 3), **#2248** Cloud+ (probe 1), **#2230** open 3.4 s / jump 150 1.1 s (commented), **#2139** blank first paint also on signed-in Olive (commented). **#2167** stays closed.

## Watch 14:09–17:09 close-out

`main` stayed `ae1e379ef`. Nightly is `9fb44305b` (docs only). Timer unsubscribed. Did not start another watch.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Markup vs Bluebeam / Fieldwire | Cloud/Callout/Arrow/Length/Count/Highlighter do what they name. Highlight text is rollout. | Open 3480 ms; Cloud 276; Callout 486; Arrow 259; Length 227; Area 723; Count 1008 | **#2248** |
| 2 Icon clarity | 90 icon-only. Worst: Survey globe, Spaces crop, Counter red 1 | Open 3961 / 2942 ms | comment **#2166** |
| 3 Issues / punch | 17 clicks vs Fieldwire ~4–5 on-plan. CSV not photo punch PDF | ISS-1 564 ms; photo picker 4813 ms (menu) | comment **#2140** / **#2240** |
| 4 Multi-user | OO+EE; live cursors; rect 20 ms; dual-drag match; comments not proven | Sign-in 1916/3340; open 1951/1619; cursor 1609 | — |
| 5 Measure accuracy | Length 5″ OK. Area 6.00 sq in → **0.04 ft²**. Count 1–3 | Open 2847; cal 366/148; length 285; area 601; count 734 | **#2249** |
| 6 220-page PDF | Open 3.4 s; jump 150 1.1 s; search 1 match; markup 271 ms; heap 210 MB | First canvas 3196 ms | comment **#2230** |
| 7 Empty / error / loading | Loading/error/search/bookmarks helpful. 65 MB invalid PDF saved then parse error | Guest home 1709; Olive huge upload 4059 ms | **#2252**; comments **#2139** |
| 8 Recheck | No product UI on nightly. #2166 #2140 #2248 #2230 #2139 still open | — | — |

## Watch 17:12 UTC (24/7 continuation)

Started 2026-12-07 17:12 UTC. Timer `survey-web-audit-watch-2012` until **20:12 UTC**. Local Nightly 5173 + e2e 5199. `main` still `ae1e379ef`. Nightly `9fb44305b`. No product code. Walkthru cloned `/tmp/Walkthu` (`master`); Plot `/tmp/Plot` (`claude/gallant-brahmagupta-12ilw6`). Evidence `qa-evidence` `bfe93e594`.

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3614 / 3128 / 3168 ms** (#2230).

| Item | Survey live | Walkthru (code) | Plot (code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 768 ms; 2 new paths. Basic picker present (`pen-types`) | Same 3 pens (Basic/Pro/Calligraphy) | CAD ink, not those pens | Walkthru same; Plot different by design |
| Highlighter | 161 ms; translucent/yellow | Ported | n/a | Same vs Walkthru |
| Shapes / rect | 204–243 ms | Suite handles | `handle-kit.ts` copies Survey | Same |
| Text | “AUDIT TEXT” on page (type time 1126 ms includes typing) | Ported | Notes box | Same idea |
| Eraser | 235 ms; paths 148→133 | Ported | n/a | Same vs Walkthru |
| Handles | Code `HANDLE_RADIUS` 5.5, pads 20/44, rotate 36 px offset. Live: Rectangle Select armed, `selection-quick-bar` present | `selection-handle-look.tsx` 5.5 / 20 / 44 | `KIT.cornerR` 5.5, `padFine` 20, `padCoarse` 44, Visio pin extra | Same sizes; Plot adds pin |
| Snap | Shift+S 4 ms; Snapping button | `mark-snapping.ts` | CAD osnap (endpoint/mid/center/…) | Survey/Walkthru mark snap; Plot richer |
| Zoom limits | Code 1%–4000% (phone 800%). Live Ctrl+= to **1320%**, Ctrl+wheel 96→**307%** in 169 ms | 5%–1400% | 4%–3000% (`MIN_ZOOM` 0.04, `MAX_ZOOM` 30) | Split — already **#2110** |
| Zoom-to-fit | Fit options 156 ms. Fit page 130 ms (590×763). Fit width 214 ms (**1304×1688**, 213%). Fit height 232 ms (590×763). Ctrl+1 / Ctrl+2 match | Fit Page / Width / Height | Fit page / width / height + extents / window / previous / minimap | Fit three same; Plot extra |
| Ctrl-wheel | Works (96%→307%) | Viewer wheel | Desk zoom | Same |

No new issue. Do not re-file zoom limits (#2110) or unlabeled icons (#2166). Evidence: `evidence/audit-parity-watch/`.

### Probe 2 — Bluebeam Revu + Drawboard PDF (public docs + live)

Public: Bluebeam Markups List (Status Accepted/Rejected, filters, BAX/FDF/CSV, custom columns); Tool Chest with starter sets; Compare Documents + Overlay Pages; Dynamic Stamps; VisualSearch. Drawboard: Markup list (author/date/type/color); Markup Library; Layers (Personal/Public/Focus); calibrated measure; revision compare on Projects.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, filter, export, custom columns | Author/type/color, jump | Export list + CSV; no Accepted/Rejected | **#2198** |
| Tool chest / presets | Ships tools | Markup Library | Home Library empty; Stamp presets (DRAFT ISSUE, FOR REVIEW, …) | **#2162** (library); stamps have presets |
| Measure / calibrate | Viewports, volume/angle | Calibrated length/area | Calibrate + length/area/count exist (prior watch); area 0.04 ft² | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus/print | Layers panel: Default layer, PDF fade 100–Off | Weaker than Drawboard personal/focus |
| Stamps | Dynamic date/user | Stamps | 12 static presets; no date/user | **#2159** |
| Search | Text + VisualSearch | Search | Search text; 1 match on 220p | No symbol search |
| Compare documents | Compare + Overlay | Projects compare | None in Share / rails | **#2142** (commented) |

No new issue.

### Probe 3 — keyboard shortcuts

`?` opens sheet in **77 ms**. Left-rail Keyboard shortcuts button present. 91 rows: Tools / View / Search / Edit / Selecting / Drawing / Polygon / Pages / Document / Help. Ctrl+/ opens sheet. Ctrl+F opens in-app Search text (not browser find). Ctrl+S stays on page. Sheet still see-through — **#2246** (commented). No floating “Press ?” pill (by design; overlay comment). Discoverable via rail + `?`.

### Probe 4 — empty / error / loading

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest `/` first paint | Blank pane | No — **#2139** |
| After Continue | Dump: No documents yet / Upload a PDF. Screenshot still a heading with an empty pane | Mixed — **#2139** |
| Bookmarks | No bookmarks yet. Create one to get started. | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |
| `.txt` / `.png` | Upload takes a PDF or a photo | Yes |
| Guest 65 MB | Sign-in wall, no size line | **#2178** |
| hubPreview empty/loading/error | This run painted NIGHTLY only (flaky vs last watch) | — |

Upload filechooser waits ~5.2 s are not product. Guest home 1161 ms (>1 s).

### Probe 5 — 220-page PDF

Throwaway `_audit-220.pdf`. Heap **224 MB**.

| Check | Time | Note |
| --- | --- | --- |
| First canvas / ready | **3125 / 3211 ms** | **#2230** |
| Jump page 2 | 544 ms | Landed |
| Jump page 150 | **1245 ms** | Flag >1 s |
| Thumbnails | 1266 ms (includes 800 ms wait); 11 thumbs | |
| Search `PAGE 150` | 1770 ms (includes wait); **1 match** | |
| Markup rect on 150 | **293 ms** | 1 mark |
| Memory | 224 MB | Fine vs 1,000-mark 3.9 GB |

### Watch 17:12 tables

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Fit page/width/height work. Zoom range still split. Ctrl-wheel 96→307% | Open 3.2–3.6 s; pen 768; HL 161; rect 204; eraser 235; Fit width 214 | comment **#2110** / **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp presets present. No compare, no markup Status, empty Library | Open 3091 ms | comments **#2142** **#2198** **#2162** **#2159** |
| 3 Keyboard | 91-row sheet; `?` 77 ms; Ctrl+F in-app. Sheet see-through | 77 ms | comment **#2246** |
| 4 Empty/error/loading | Bookmarks/search/type toasts helpful. First paint blank | Guest 1161 ms | comment **#2139** |
| 5 220-page PDF | Open 3.1 s; jump 150 1.2 s; markup 293 ms; 224 MB | First canvas 3125 ms | comment **#2230** |

No new GitHub issue this watch. Comments on **#2246** **#2230** **#2139** **#2142**.

### Cycle 17:37 UTC — retest filed issues

All five probes already done this watch. Local Nightly 5173 still up. Evidence `qa-evidence` `7e4a1e78e` `evidence/audit-retest1737/`. No new issue.

| Issue | Still? | Time | Note |
| --- | --- | --- | --- |
| **#2246** sheet see-through | Yes | `?` 29 ms | `opacity: 1` / `rgb(33,37,46)` but PDF still shows through the list |
| **#2230** open slowness | Yes | first canvas **2697 ms**, ready **2817 ms** | Fixture `clickable-link-test.pdf` (220p earlier 3125 ms) |
| **#2139** blank first paint | Yes | guest wait 601 ms | `innerText` empty; screenshot black pane. After Continue also blank this tick |
| **#2142** no compare | Yes | — | No Compare/Overlay in aria-labels or Share copy |

Comments: [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7490681275) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7490681262) [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7490681416) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7490681259).

### Cycle 18:00 UTC — retest (220-page + library)

Local Nightly 5173. Evidence `qa-evidence` `ace981988` `evidence/audit-retest1800/`. No new issue. Did not treat #2198 as fixed — the “Annotations” click opened Bookmarks (`Marks` matched Bookmarks).

| Issue | Still? | Time | Note |
| --- | --- | --- | --- |
| **#2230** | Yes | 220p first canvas **2716 ms**, ready **2871 ms**, jump 150 **1373 ms**, markup **267 ms** | Heap 147→151 MB |
| **#2139** | Yes | first paint blank; after Continue home **2318 ms** | After Continue now shows “No documents yet / Upload a PDF” |
| **#2246** | Yes | `?` 36 ms | List darker than 17:37; “Opening clickable-link-test…” still bleeds through |
| **#2142** | Yes | — | No Compare / Overlay |
| **#2162** | Yes | — | Home Library: Categories 0, no starter presets |

Comments: [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7491292168) [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7491292167) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7491292272) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7491292148) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7491292694).

## End of watch 17:12–20:12 UTC (closed 2026-12-10 02:37 UTC)

Timer `survey-web-audit-watch-2012` unsubscribed. This close-out is late: the agent VM slept after the 18:00 cycle, so ticks 18:22–20:12 never ran. Last live work: 18:00 retest. No product code. No new issues this watch.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Fit page/width/height work. Zoom range still split | Open 3.2–3.6 s; pen 768; Fit width 214 | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp presets. No compare, no markup Status, empty Library | Open 3091 ms | **#2142** **#2198** **#2162** **#2159** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 77 / 29 / 36 ms | **#2246** |
| 4 Empty/error/loading | First paint blank; after Continue “No documents yet” | Guest first paint blank; after Continue 2318 ms | **#2139** |
| 5 220-page PDF | Open ~2.7–3.1 s; jump 150 ~1.2–1.4 s; markup ~267–293 ms | First canvas 2716–3125 ms | **#2230** |

Last retest 18:00 still-open: **#2230** **#2139** **#2246** **#2142** **#2162**. Evidence `qa-evidence` `ace981988`. Next watch starts 2026-12-10 02:37 UTC.

## Watch 02:37 UTC 2026-12-10 (24/7 continuation)

Started after late close of 17:12–20:12. Timer `survey-web-audit-watch-0537` until **05:37 UTC**. Local Nightly 5173 rebuilt (`npm install` + `VITE_RELEASE_CHANNEL=nightly`). No product code. Evidence `qa-evidence` `cf8b98ffb`.

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live `?testPdf=clickable-link-test.pdf`. Survey code still `HANDLE_RADIUS` 5.5, pads 20/44/32 (pen), zoom `MIN_SCALE` 0.01 / `MAX_SCALE` 40. Walkthru/Plot clones not on this VM; last-watch source: Walkthru 5.5/20/44 and 5–1400%; Plot 5.5/20/44 + Visio pin and 4–3000%.

| Item | Survey live | Walkthru (prior source) | Plot (prior source) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 628 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 574 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 622 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” (1273 ms includes typing) | Ported | Notes box | Same idea |
| Eraser | 605 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 3 ms; “Snapping off” toast | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **785%**, Ctrl-wheel 96→**303%** in 270 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 296 ms. Menu Fit width did not change size this tick (flake). **Ctrl+1** Fit width **475 ms** (1304×1688). Ctrl+2 Fit height 705 ms (590×763) | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Open **3935 / 3754 ms** — comment **#2230**. No new issue.


### Probe 2 — vs Bluebeam Revu and Drawboard PDF (03:00 UTC)

Public docs (Firecrawl, 4 credits): Bluebeam Compare Documents + Overlay Pages, Markups List Status, Tool Chest. Drawboard Layers (separate groups), Measurements (length/area/volume + calibrate), Layers for design variations.

Live Nightly 5173. Open **2591 / 2689 ms**. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group present; Calibrate button 0 this tick | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 391 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `408aa997e` `evidence/audit-compete-0237/`.

### Probe 3 — keyboard shortcuts (03:22 UTC)

`?` opens sheet in **28 ms**. Left-rail Keyboard shortcuts button present. 91 rows: Tools / View / Search / Edit / Selecting / Drawing / Polygon / Pages / Document / Help. No floating “Press ?” pill. Ctrl+/ opens the sheet (378 ms). Ctrl+F opens in-app Search text (not browser find). Ctrl+S stays in the app. Ctrl+P no print dialog this run. Sheet still see-through — **#2246**. Open **2603 ms** — **#2230**. Chord 30 s waits were Playwright waiting on a missing dialog, not product. No new issue.

Evidence `qa-evidence` `da1c747aa` `evidence/audit-kbd-0237/`.

### Probe 4 — empty / error / loading (03:45 UTC)

| Surface | Copy | Helpful? | Time |
| --- | --- | --- | --- |
| Guest `/` first paint | Blank pane | No — **#2139** | — |
| After Continue | No documents yet / Upload a PDF | Yes | 1901 ms settle |
| Guest Projects | No projects yet. Create a project to group related documents. | Yes | — |
| Guest Templates | No templates yet. Create a template… | Yes | — |
| `.txt` | Upload takes a PDF or a photo | Yes | 5.2 s filechooser padding, not product |
| `.png` / corrupt / 65 MB | Sign-in wall | Mixed — **#2178** for size | — |
| Bookmarks | No bookmarks yet. Create one to get started. | Yes | — |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes | — |
| hubPreview empty/loading/error | Still painted Templates this tick (flaky vs intended query) | — | ~735 ms |

Editor open **1930 ms** — **#2230**. No new issue.

Evidence `qa-evidence` `43fe7dbcb` `evidence/audit-empty-0237/`.

### Probe 5 — 220-page PDF (04:07 UTC)

Throwaway `_audit-220.pdf` (128 KB). Heap **154→173 MB**.

| Check | Time | Note |
| --- | --- | --- |
| First canvas / ready | **2563 / 2714 ms** | **#2230** |
| Jump page 2 | 507 ms | Landed |
| Jump page 150 | **1159 ms** | Flag >1 s |
| Markup rect on 150 | **322 ms** | Handles visible |
| Memory | 173 MB | Fine |

Evidence `qa-evidence` `ba91a06ef` `evidence/audit-large-0237/`. No new issue.

### Watch 02:37 tables (probes 1–5)

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom | Handles 5.5/20/44. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3935 ms; pen 628; Ctrl-wheel 270 | **#2110** **#2230** |
| 2 vs Bluebeam/Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2591 ms | **#2142** **#2162** **#2159** **#2198** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 28 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1901 ms | **#2139** |
| 5 220-page PDF | Open 2.6 s; jump 150 1.2 s; markup 322 ms; 173 MB | First canvas 2563 ms | **#2230** |

### 04:30 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0430/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2577 ms**, ready **2675 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **37 ms**; PDF text/arrow show through 91-row sheet | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7575072879) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7575072872) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7575072869) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7575072865) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7575073197). Evidence `qa-evidence` `310f541b7`. Next ticks ~04:52, 05:15, 05:37 (close-out then new watch).

### 04:52 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. Stamp-tool / layers / calibrate-entry flags on. No new issue. Do not close **#2198** — `/Status/` this tick was the Home documents table column.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0452/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2571 ms**, ready **2671 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **34 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Calibrate button 0 with stamp panel open | `stamp.png` |
| **#2198** no markup Status | Yes (trap) | Home table “Sheet Status Project” matched `/Status/` | Do not close |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7575488929) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7575488908) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7575488904) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7575488907) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7575489127) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7575489118) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7575489124) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7575489123). Evidence `qa-evidence` `b4aa6c790`. Next ticks ~05:15, 05:37 (close-out then new watch).

### 05:15 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. Stamp-tool / layers / calibrate-entry / measure-plus on. No new issue. **#2198** still open with a real Export list click (no markup Status), not the Home table trap.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0515/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2714 ms**, ready **2818 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** after Measure | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7575899107) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7575899109) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7575899088) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7575899106) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7575899328) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7575899311) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7575899319) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7575899332). Evidence `qa-evidence` `1ece38f97`. Next tick 05:37 close-out then a new 3-hour watch.

## End of watch 02:37–05:37 UTC (closed 2026-12-10 05:37 UTC)

Timer `survey-web-audit-watch-0537` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 04:30, 04:52, 05:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3935 ms; pen 628; Ctrl-wheel 270 | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2591 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 28 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1901 ms | **#2139** |
| 5 220-page PDF | Open 2.6 s; jump 150 1.2 s; markup 322 ms; 173 MB | First canvas 2563 ms | **#2230** |

Last retest 05:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `1ece38f97`. Next watch starts 2026-12-10 05:37 UTC.

## Watch 05:37 UTC 2026-12-10 (24/7 continuation)

Started after close of 02:37–05:37. Timer `survey-web-audit-watch-0837` (`sub_0dda301d-5d66-48a3-bfd2-147fff5407ff`) until **08:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2513 / 2587 ms**. Menu Fit width did not change size this tick (same flake as 02:37). **Ctrl+1** Fit width **82 ms** (1304×1688, 213%). Ctrl+2 Fit height 590×763. Text 1281 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 632 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 581 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 638 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 579 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **783%**, Ctrl-wheel 96→**303%** in 259 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 311 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `31ae4e767` `evidence/audit-parity-0537/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7576330554) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7576330555).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (06:00 UTC)

Public docs unchanged from 03:00 this watch-day (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2533 / 2633 ms**. Layers 519 ms. Search “Interactive” 389 ms. Library-rail 3304 ms is Home navigation, not a new ticket. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 389 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `ddf3aa1e0` `evidence/audit-compete-0537/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7576768569) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7576768592) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7576768600) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7576768652) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7576769005) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7576769014).

### Probe 3 — keyboard shortcuts (06:22 UTC)

`?` opens sheet in **28 ms**. Left-rail Keyboard shortcuts button present. 91 rows: Tools / View / Search / Edit / Selecting / Drawing / Polygon / Pages / Document / Help. No floating “Press ?” pill. Cheat sheet is the overlay (rail + `?` + Ctrl+/). Sheet still see-through — **#2246**. Open **2516 / 2612 ms** — **#2230**. No new issue.

Tools (from sheet): Pan M, Rectangle Select V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, Rectangle R, Ellipse O, Polygon G, Polyline K, Line L, Arrow A, Counter C, plus Text/Callout. View: zoom, Fit page/width/height, Space pan, Page Up/Down, snapping. Search: Search text, Enter / Shift+Enter. Edit: Undo/Redo/Copy/Cut/Paste/Duplicate/Delete/Backspace, arrows, Esc. Document: Save, Print, Print flattened. Help: `?`.

| Chord | Browser default | Survey | Conflict? |
| --- | --- | --- | --- |
| Ctrl+F | Find in page | In-app Search text (928 ms, stayed on page) | App wins |
| Ctrl+S | Save page | Stays in app (894 ms, no download) | App wins |
| Ctrl+P | Print | No print dialog this run (862 ms) | App swallows |
| Ctrl+/ | n/a | Opens sheet (377 ms) | None |
| `?` | n/a | Opens sheet (28 ms) | None |

Evidence `qa-evidence` `c466fc8b4` `evidence/audit-kbd-0537/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7577309803) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7577309817).

### Probe 4 — empty / error / loading (06:45 UTC)

| Surface | Copy | Helpful? | Time |
| --- | --- | --- | --- |
| Guest `/` first paint | Blank pane | No — **#2139** | — |
| After Continue | No documents yet / Upload a PDF | Yes | 1718 ms settle |
| Guest Projects | No projects yet. Create a project to group related documents. | Yes | — |
| Guest Templates | No templates yet. Create a template… | Yes | — |
| `.txt` | Upload takes a PDF or a photo | Yes | 5.2 s filechooser padding, not product |
| `.png` / corrupt / 65 MB | Sign-in wall | Mixed — **#2178** for size | ~5.2 s padding |
| Bookmarks | No bookmarks yet. Create one to get started. | Yes | — |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes | — |
| hubPreview empty/loading/error | Still painted Templates this tick (flaky vs intended query) | — | ~735–738 ms |

Editor open **1918 ms** — **#2230**. No new issue.

Evidence `qa-evidence` `7a5b3d9f7` `evidence/audit-empty-0537/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7577774423) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7577774417) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7577774414).

### Probe 5 — 220-page PDF (07:07 UTC)

Throwaway `_audit-220.pdf` (128 KB). Heap **145→173 MB**.

| Check | Time | Note |
| --- | --- | --- |
| First canvas / ready | **2560 / 2714 ms** | **#2230** |
| Jump page 2 | 510 ms | Landed (chip 1 while PAGE 2 text true) |
| Jump page 150 | **1106 ms** | Flag >1 s. Chip 148 while PAGE 150 text true — not a new ticket |
| Markup rect on 150 | **316 ms** | Handles visible |
| Memory | 173 MB | Fine |

Evidence `qa-evidence` `452a066bd` `evidence/audit-large-0537/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7578222908). No new issue.

### Watch 05:37 tables (probes 1–5)

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom | Handles 5.5/20/44. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2513 ms; pen 632; Ctrl-wheel 259 | **#2110** **#2230** |
| 2 vs Bluebeam/Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2533 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 28 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1718 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1.1 s; markup 316 ms; 173 MB | First canvas 2560 ms | **#2230** |

### 07:30 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0730/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2630 ms**, ready **2732 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7578698312) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7578695692) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7578698540) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7578698373) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7578696699) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7578696911) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7578696713) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7578696819). Evidence `qa-evidence` `ca24c8948`. Next ticks ~07:52, 08:15, 08:37 close-out.

### 07:52 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0752/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2558 ms**, ready **2658 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7579203705) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7579203701) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7579203711) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7579203718) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7579205124) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7579205103) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7579205092) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7579205084). Evidence `qa-evidence` `1378a20eb`. Next ticks ~08:15, 08:37 close-out.

### 08:15 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0815/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2662 ms**, ready **2766 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **29 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7579696259) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7579696270) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7579696281) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7579696216) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7579698240) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7579698277) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7579698248) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7579698273). Evidence `qa-evidence` `423732b24`. Next tick 08:37 close-out then a new 3-hour watch.

## End of watch 05:37–08:37 UTC (closed 2026-12-10 08:37 UTC)

Timer `survey-web-audit-watch-0837` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 07:30, 07:52, 08:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2513 ms; pen 632; Ctrl-wheel 259 | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2533 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 28 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1718 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1.1 s; markup 316 ms; 173 MB | First canvas 2560 ms | **#2230** |

Last retest 08:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `423732b24`. Next watch starts 2026-12-10 08:37 UTC.

## Watch 08:37 UTC 2026-12-10 (24/7 continuation)

Started after close of 05:37–08:37. Timer `survey-web-audit-watch-1137` (`sub_28470919-08cc-4911-95bd-7832326b1875`) until **11:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2557 / 2664 ms**. Menu Fit width did not change size this tick (same flake as 05:37). **Ctrl+1** Fit width **267 ms** (1304×1688, 213%). Ctrl+2 Fit height 590×763. Text 1303 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 626 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 588 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 629 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 599 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 9 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **813%**, Ctrl-wheel 96→**302%** in 251 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 307 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `a899c40f9` `evidence/audit-parity-0837/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7580234888) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7580234961).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (09:00 UTC)

Public docs unchanged from 03:00 this watch-day (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2537 / 2637 ms**. Layers 518 ms. Search “Interactive” 380 ms. Library-rail 3303 ms is Home navigation, not a new ticket. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 380 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `45e4f87d7` `evidence/audit-compete-0837/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7580750751) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7580750799) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7580750783) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7580752424) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7580752441) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7580752417).

### Probe 3 — keyboard shortcuts (09:22 UTC)

`?` opens sheet in **26 ms**. Left-rail Keyboard shortcuts button present. 91 rows: Tools / View / Search / Edit / Selecting / Drawing / Polygon / Pages / Document / Help. No floating “Press ?” pill. Cheat sheet is the overlay (rail + `?` + Ctrl+/). Sheet still see-through — **#2246**. Open **2536 / 2629 ms** — **#2230**. No new issue.

Tools (from sheet): Pan M, Rectangle Select V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, Rectangle R, Ellipse O, Polygon G, Polyline K, Line L, Arrow A, Counter C, plus Text/Callout. View: zoom, Fit page/width/height, Space pan, Page Up/Down, snapping. Search: Search text, Enter / Shift+Enter. Edit: Undo/Redo/Copy/Cut/Paste/Duplicate/Delete/Backspace, arrows, Esc. Document: Save, Print, Print flattened. Help: `?`.

| Chord | Browser default | Survey | Conflict? |
| --- | --- | --- | --- |
| Ctrl+F | Find in page | In-app Search text (928 ms, stayed on page) | App wins |
| Ctrl+S | Save page | Stays in app (894 ms, no download) | App wins |
| Ctrl+P | Print | No print dialog this run (862 ms) | App swallows |
| Ctrl+/ | n/a | Opens sheet (382 ms) | None |
| `?` | n/a | Opens sheet (26 ms) | None |

Evidence `qa-evidence` `0f2ab0927` `evidence/audit-kbd-0837/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7581298551) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7581298543).

### Probe 4 — empty / error / loading (09:45 UTC)

| Surface | Copy | Helpful? | Time |
| --- | --- | --- | --- |
| Guest `/` first paint | Blank pane | No — **#2139** | — |
| After Continue | No documents yet / Upload a PDF | Yes | 1713 ms settle |
| Guest Projects | No projects yet. Create a project to group related documents. | Yes | — |
| Guest Templates | No templates yet. Create a template… | Yes | — |
| `.txt` | Upload takes a PDF or a photo | Yes | 5.2 s filechooser padding, not product |
| `.png` / corrupt / 65 MB | Sign-in wall | Mixed — **#2178** for size | ~5.2 s padding |
| Bookmarks | No bookmarks yet. Create one to get started. | Yes | — |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes | — |
| hubPreview empty/loading/error | Still painted Templates this tick (flaky vs intended query) | — | ~730–737 ms |

Editor open **1974 ms** — **#2230**. No new issue.

Evidence `qa-evidence` `4e7cba874` `evidence/audit-empty-0837/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7581886948) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7581886966) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7581886959).

### Probe 5 — 220-page PDF (10:07 UTC)

Throwaway `_audit-220.pdf` (128 KB). Heap **145→171 MB**.

| Check | Time | Note |
| --- | --- | --- |
| First canvas / ready | **2599 / 2749 ms** | **#2230** |
| Jump page 2 | 507 ms | Landed (chip 1 while PAGE 2 text true) |
| Jump page 150 | **1109 ms** | Flag >1 s. Chip 148 while PAGE 150 text true — not a new ticket |
| Markup rect on 150 | **261 ms** | Handles visible |
| Memory | 171 MB | Fine |

Evidence `qa-evidence` `2c8c5afce` `evidence/audit-large-0837/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7582451255). No new issue.

### Watch 08:37 tables (probes 1–5)

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom | Handles 5.5/20/44. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2557 ms; pen 626; Ctrl-wheel 251 | **#2110** **#2230** |
| 2 vs Bluebeam/Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2537 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 26 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1713 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1.1 s; markup 261 ms; 171 MB | First canvas 2599 ms | **#2230** |

### 10:30 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1030/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2509 ms**, ready **2606 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7583015518) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7583015485) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7583015616) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7583016132) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7583017976) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7583018015) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7583018025) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7583018124). Evidence `qa-evidence` `9a7b0313e`. Next ticks ~10:52, 11:15, 11:37 close-out.

### 10:52 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1052/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2540 ms**, ready **2617 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7583574256) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7583574305) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7583574261) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7583574314) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7583576016) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7583575805) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7583575789) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7583575818). Evidence `qa-evidence` `e5f8ce7d2`. Next ticks ~11:15, 11:37 close-out.

### 11:15 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1115/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2676 ms**, ready **2792 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **32 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7584144275) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7584144270) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7584144267) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7584144278) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7584145686) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7584145677) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7584145690) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7584145705). Evidence `qa-evidence` `795793139`. Next tick 11:37 close-out then a new 3-hour watch.

## End of watch 08:37–11:37 UTC (closed 2026-12-10 11:37 UTC)

Timer `survey-web-audit-watch-1137` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 10:30, 10:52, 11:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2557 ms; pen 626; Ctrl-wheel 251 | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2537 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 26 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1713 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1.1 s; markup 261 ms; 171 MB | First canvas 2599 ms | **#2230** |

Last retest 11:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `795793139`. Next watch starts 2026-12-10 11:37 UTC.

## Watch 11:37 UTC 2026-12-10 (24/7 continuation)

Started after close of 08:37–11:37. Timer `survey-web-audit-watch-1437` (`sub_09e17177-d513-4a23-9d78-e7d87cd4d0ba`) until **14:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2533 / 2628 ms**. Menu Fit width did not change size this tick (same flake as 08:37). **Ctrl+1** Fit width **264 ms** (1304×1688, 213%). Ctrl+2 Fit height 590×763. Text 1283 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 622 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 587 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 635 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 683 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 5 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **795%**, Ctrl-wheel 96→**303%** in 258 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 311 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `06024d1fb` `evidence/audit-parity-1137/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7584701311) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7584701334).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (12:00 UTC)

Public docs unchanged from 03:00 this watch-day (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2499 / 2597 ms**. Layers 522 ms. Search “Interactive” 386 ms. Library-rail 3303 ms is Home navigation, not a new ticket. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 386 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `1e7d2f600` `evidence/audit-compete-1137/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7585243674) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7585243628) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7585243645) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7585245822) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7585245837) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7585245981).

### Probe 3 — keyboard shortcuts and power-user flow (12:22 UTC)

Live Nightly 5173. Open **2542 / 2636 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **27 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 27 ms |
| Ctrl+/ | none | Same cheat sheet |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View (zoom, Fit page/width/height, Space pan, Page Up/Down, snap), Search (Ctrl+F, Enter / Shift+Enter), Edit (undo/redo, copy/cut/paste, Delete, arrows, Esc), Drawing (width/opacity, polygon click/shift/Enter/Esc), Pages (select all), Document (Save, Print), Help (`?`). Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `cc77067c9` `evidence/audit-kbd-1137/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7585815582) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7585815563).

### Probe 4 — empty / error / loading (12:45 UTC)

Local Nightly 5173. Guest home settle **1737 ms**. Editor open **1961 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `3fee5037f` `evidence/audit-empty-1137/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7586483477) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7586483493) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7586483491).

### Probe 5 — 220-page throwaway PDF (13:07 UTC)

`?testPdf=_audit-220.pdf`. First canvas **2655 ms**, ready **2819 ms**. Jump 2 **498 ms**. Jump 150 **1020 ms** (over 1 s). Markup on page 150 **262 ms**. Heap used **145 → 174 MB** (total 207 MB). No new issue.

| Step | Time | Over 1 s? | Issue |
| --- | --- | --- | --- |
| DOMContentLoaded | 60 ms | No | — |
| First canvas | 2655 ms | Yes | **#2230** |
| Ready (Pan) | 2819 ms | Yes | **#2230** |
| Jump page 2 | 498 ms | No | — |
| Jump page 150 | 1020 ms | Yes | **#2230** |
| Rect markup p150 | 262 ms | No | — |

Evidence `qa-evidence` `f747f2bb1` `evidence/audit-large-1137/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7587043201).

### 13:30 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1330/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2586 ms**, ready **2685 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **28 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7587657749) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7587657756) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7587657774) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7587657752) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7587659405) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7587659359) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7587659389) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7587659370). Evidence `qa-evidence` `a4292b9a8`. Next ticks ~13:52, 14:15, 14:37 close-out.

### 13:52 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1352/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2586 ms**, ready **2684 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **31 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7588251594) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7588251629) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7588251567) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7588251593) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7588253510) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7588253509) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7588253516) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7588253502). Evidence `qa-evidence` `3b8285379`. Next ticks ~14:15, 14:37 close-out.

### 14:15 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1415/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2538 ms**, ready **2637 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **35 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7588878403) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7588878312) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7588878306) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7588878409) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7588880720) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7588880718) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7588880754) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7588880726). Evidence `qa-evidence` `aaf738025`. Next tick 14:37 close-out.

## End of watch 11:37–14:37 UTC (closed 2026-12-10 14:37 UTC)

Timer `survey-web-audit-watch-1437` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 13:30, 13:52, 14:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2533 ms; Ctrl-wheel 258 | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2499 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 27 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1737 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.8 s; jump 150 1.0 s; markup 262 ms; 174 MB | First canvas 2655 ms | **#2230** |

Last retest 14:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `aaf738025`. Next watch starts 2026-12-10 14:37 UTC.

## Watch 14:37 UTC 2026-12-10 (24/7 continuation)

Started after close of 11:37–14:37. Timer `survey-web-audit-watch-1737` (`sub_306fbf92-8ff8-451e-8206-37ac0fef07bc`) until **17:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2548 / 2648 ms**. Menu Fit width did not change size this tick (same flake as 11:37). **Ctrl+1** Fit width **265 ms** (1304×1688, 213%). Ctrl+2 Fit height 590×763. Text 1290 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 643 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 591 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 630 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 590 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 9 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **805%**, Ctrl-wheel 96→**303%** in 254 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 308 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `c86dca2f8` `evidence/audit-parity-1437/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7589590091) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7589590095).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (15:00 UTC)

Public docs unchanged from 03:00 this watch-day (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2527 / 2628 ms**. Layers 509 ms. Search “Interactive” 390 ms. Library-rail 3303 ms is Home navigation, not a new ticket. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 390 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `785c75349` `evidence/audit-compete-1437/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7590276658) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7590276766) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7590276947) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7590280835) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7590281045) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7590280854).

### Probe 3 — keyboard shortcuts and power-user flow (15:22 UTC)

Live Nightly 5173. Open **2509 / 2577 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **25 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 25 ms |
| Ctrl+/ | none | Same cheat sheet |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `9b0769ce0` `evidence/audit-kbd-1437/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7590935564) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7590935570).

### Probe 4 — empty / error / loading (15:45 UTC)

Local Nightly 5173. Guest home settle **1780 ms**. Editor open **1956 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `003f0c8bd` `evidence/audit-empty-1437/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7591635143) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7591635151) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7591635145).

### Probe 5 — 220-page throwaway PDF (16:07 UTC)

`?testPdf=_audit-220.pdf`. First canvas **2630 ms**, ready **2691 ms**. Jump 2 **479 ms**. Jump 150 **1012 ms** (over 1 s). Markup on page 150 **265 ms**. Heap used **146 → 171 MB** (total 201 MB). No new issue.

| Step | Time | Over 1 s? | Issue |
| --- | --- | --- | --- |
| DOMContentLoaded | 64 ms | No | — |
| First canvas | 2630 ms | Yes | **#2230** |
| Ready (Pan) | 2691 ms | Yes | **#2230** |
| Jump page 2 | 479 ms | No | — |
| Jump page 150 | 1012 ms | Yes | **#2230** |
| Rect markup p150 | 265 ms | No | — |

Evidence `qa-evidence` `17b4edd4a` `evidence/audit-large-1437/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7592272294).

### 16:30 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1630/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2498 ms**, ready **2545 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7592936215) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7592936228) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7592936393) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7592936224) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7592938892) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7592938859) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7592938872) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7592938845). Evidence `qa-evidence` `7fd2a9522`. Next ticks ~16:52, 17:15, 17:37 close-out.

### 16:52 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1652/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2536 ms**, ready **2585 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7593597699) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7593597778) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7593597657) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7593597652) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7593602044) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7593601599) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7593601864) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7593601660). Evidence `qa-evidence` `5e6072763`. Next ticks ~17:15, 17:37 close-out.

### 17:15 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1715/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2533 ms**, ready **2582 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7594133416) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7594133349) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7594133341) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7594133362) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7594134830) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7594134744) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7594134730) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7594134790). Evidence `qa-evidence` `f276fab3d`. Next tick 17:37 close-out.

## End of watch 14:37–17:37 UTC (closed 2026-12-10 17:37 UTC)

Timer `survey-web-audit-watch-1737` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 16:30, 16:52, 17:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2548 ms; Ctrl-wheel 254 ms to 303%; Ctrl+= 805% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2527 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 25 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1737 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 1.0 s; markup 265 ms; 171 MB | First canvas 2630 ms | **#2230** |

Last retest 17:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `f276fab3d`. Next watch starts 2026-12-10 17:37 UTC.

## Watch 17:37 UTC 2026-12-10 (24/7 continuation)

Started after close of 14:37–17:37. Timer `survey-web-audit-watch-2037` (`sub_cb4e2e2c-a784-45f6-b3de-1ad0e22476b0`) until **20:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2508 / 2553 ms**. Menu Fit width did not change size this tick (same flake as 14:37). **Ctrl+1** Fit width **261 ms** (1304×1688, 213%). Ctrl+2 Fit height 590×763. Text 1266 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 621 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 574 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 626 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 610 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 7 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **735%**, Ctrl-wheel 96→**303%** in 281 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 307 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `1cba97342` `evidence/audit-parity-1737/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7594858625) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7594858629).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (18:00 UTC)

Public docs unchanged from 03:00 this watch-day (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2574 / 2649 ms**. Layers 507 ms. Search “Interactive” 386 ms. Library-rail 3303 ms is Home navigation, not a new ticket. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 386 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `918f70f88` `evidence/audit-compete-1737/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7595480114) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7595479992) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7595480040) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7595481956) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7595481868) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7595481907).

### Probe 3 — keyboard shortcuts and power-user flow (18:22 UTC)

Live Nightly 5173. Open **2514 / 2559 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **38 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 38 ms |
| Ctrl+/ | none | Same cheat sheet 373 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `0a0305798` `evidence/audit-kbd-1737/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7596099707) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7596099709).

### Probe 4 — empty / error / loading (18:45 UTC)

Local Nightly 5173. Guest home settle **1721 ms**. Editor open **1933 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `d56a15cb9` `evidence/audit-empty-1737/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7596717497) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7596717525) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7596717493).

### Probe 5 — 220-page throwaway PDF (19:07 UTC)

`?testPdf=_audit-220.pdf`. First canvas **2655 ms**, ready **2702 ms**. Jump 2 **485 ms**. Jump 150 **1387 ms** (over 1 s). Markup on page 150 **263 ms**. Heap used **145 → 169 MB** (total 196 MB). No new issue.

| Step | Time | Over 1 s? | Issue |
| --- | --- | --- | --- |
| DOMContentLoaded | 61 ms | No | — |
| First canvas | 2655 ms | Yes | **#2230** |
| Ready (Pan) | 2702 ms | Yes | **#2230** |
| Jump page 2 | 485 ms | No | — |
| Jump page 150 | 1387 ms | Yes | **#2230** |
| Rect markup p150 | 263 ms | No | — |

Evidence `qa-evidence` `515641074` `evidence/audit-large-1737/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7597313209).

### 19:30 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1930/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2562 ms**, ready **2569 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7597908451) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7597908078) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7597908083) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7597908100) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7597909745) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7597909765) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7597909751) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7597909759). Evidence `qa-evidence` `a0bd5f051`. Next ticks ~19:52, 20:15, 20:37 close-out.

### 19:52 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1952/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2524 ms**, ready **2596 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7598515527) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7598515572) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7598515554) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7598515586) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7598517313) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7598517071) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7598517073) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7598517328). Evidence `qa-evidence` `2ee734223`. Next ticks ~20:15, 20:37 close-out.

### 20:15 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2015/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2541 ms**, ready **2587 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7599130022) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7599129998) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7599130032) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7599130003) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7599131832) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7599131778) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7599131815) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7599131794). Evidence `qa-evidence` `b22a0e2d0`. Next tick 20:37 close-out.

## End of watch 17:37–20:37 UTC (closed 2026-12-10 20:37 UTC)

Timer `survey-web-audit-watch-2037` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 19:30, 19:52, 20:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2508 ms; Ctrl-wheel 281 ms to 303%; Ctrl+= 735% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2574 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 38 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1721 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 1.4 s; markup 263 ms; 169 MB | First canvas 2655 ms | **#2230** |

Last retest 20:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `b22a0e2d0`. Next watch starts 2026-12-10 20:37 UTC.

## Watch 20:37 UTC 2026-12-10 (24/7 continuation)

Started after close of 17:37–20:37. Timer `survey-web-audit-watch-2337` (`sub_a57c1473-e0c3-4b0a-9f6a-22231309d362`) until **23:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2573 / 2580 ms**. Menu Fit width did not change size this tick (same flake). **Ctrl+1** Fit width **285 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1265 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 629 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 579 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 631 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 594 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 5 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **747%**, Ctrl-wheel 96→**303%** in 273 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 303 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `295099216` `evidence/audit-parity-2037/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7599740271) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7599740297).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (21:00 UTC)

Public docs unchanged from 03:00 this watch-day (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2586 / 2596 ms**. Layers 506 ms. Search “Interactive” 376 ms. Library-rail 3302 ms is Home navigation, not a new ticket. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 376 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `5cf343028` `evidence/audit-compete-2037/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7600302419) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7600302422) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7600302414) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7600304332) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7600304370) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7600304311).

### Probe 3 — keyboard shortcuts and power-user flow (21:22 UTC)

Live Nightly 5173. Open **2468 / 2514 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **36 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 36 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `acbb35fa8` `evidence/audit-kbd-2037/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7600879472) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7600879487).

### Probe 4 — empty / error / loading (21:45 UTC)

Local Nightly 5173. Guest home settle **1756 ms**. Editor open **1950 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `90ef0961d` `evidence/audit-empty-2037/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7601550183) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7601550193) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7601550189).

### Probe 5 — 220-page throwaway PDF (22:07 UTC)

`?testPdf=_audit-220.pdf`. First canvas **2552 ms**, ready **2648 ms**. Jump 2 **468 ms**. Jump 150 **993 ms** (under 1 s this tick). Markup on page 150 **301 ms**. Heap used **146 → 172 MB** (total 201 MB). No new issue.

| Step | Time | Over 1 s? | Issue |
| --- | --- | --- | --- |
| DOMContentLoaded | 66 ms | No | — |
| First canvas | 2552 ms | Yes | **#2230** |
| Ready (Pan) | 2648 ms | Yes | **#2230** |
| Jump page 2 | 468 ms | No | — |
| Jump page 150 | 993 ms | No | — |
| Rect markup p150 | 301 ms | No | — |

Evidence `qa-evidence` `1a0fc0aa3` `evidence/audit-large-2037/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7602088957).

### 22:30 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2230/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2542 ms**, ready **2549 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7602647367) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7602647372) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7602647378) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7602647505) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7602649052) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7602649083) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7602649086) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7602649029). Evidence `qa-evidence` `3ce48593b`. Next ticks ~22:52, 23:15, 23:37 close-out.

### 22:52 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2252/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2520 ms**, ready **2618 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7603246996) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7603247008) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7603247004) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7603247019) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7603248503) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7603248517) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7603248518) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7603248521). Evidence `qa-evidence` `2748e4a54`. Next ticks ~23:15, 23:37 close-out.

### 23:15 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2315/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2541 ms**, ready **2611 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **28 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7603747364) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7603747314) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7603747332) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7603747299) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7603749083) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7603749101) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7603749140) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7603749077). Evidence `qa-evidence` `99c95cb45`. Next tick 23:37 close-out.

## End of watch 20:37–23:37 UTC (closed 2026-12-10 23:37 UTC)

Timer `survey-web-audit-watch-2337` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 22:30, 22:52, 23:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2573 ms; Ctrl-wheel 273 ms to 303%; Ctrl+= 747% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2586 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 36 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1756 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 993 ms; markup 301 ms; 172 MB | First canvas 2552 ms | **#2230** |

Last retest 23:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `99c95cb45`. Next watch starts 2026-12-10 23:37 UTC.

## Watch 23:37 UTC 2026-12-10 (24/7 continuation)

Started after close of 20:37–23:37. Timer `survey-web-audit-watch-0237` (`sub_69f0e445-66bf-442a-b7da-b5af7b28fc38`) until **02:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2495 / 2591 ms**. Menu Fit width did not change size this tick (same flake). **Ctrl+1** Fit width **266 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1294 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 631 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 588 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 642 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 600 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 8 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **956%**, Ctrl-wheel 96→**303%** in 259 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 309 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `cca91e25c` `evidence/audit-parity-0237/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7604229671) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7604229668).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (00:00 UTC)

Public docs unchanged from 03:00 this watch-day (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2493 / 2590 ms**. Layers 504 ms. Search “Interactive” 372 ms. Library-rail 3303 ms is Home navigation, not a new ticket. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | 12 static presets | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 372 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `5e3c68d2c` `evidence/audit-compete-0237/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7604732759) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7604732753) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7604732744) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7604732707) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7604735195) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7604735217).

### Probe 3 — keyboard shortcuts and power-user flow (00:22 UTC)

Live Nightly 5173. Open **2473 / 2517 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **23 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 23 ms |
| Ctrl+/ | none | Same cheat sheet 374 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `5e3634b62` `evidence/audit-kbd-0237/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7605219208) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7605219225).

### Probe 4 — empty / error / loading (00:45 UTC)

Local Nightly 5173. Guest home settle **1738 ms**. Editor open **1938 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `376b7102c` `evidence/audit-empty-0237/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7605686338) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7605686368) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7605686359).

### Probe 5 — 220-page throwaway PDF (01:07 UTC)

`?testPdf=_audit-220.pdf`. First canvas **2598 ms**, ready **2753 ms**. Jump 2 **470 ms**. Jump 150 **1391 ms** (over 1 s this tick). Markup on page 150 **264 ms**. Heap used **154 → 169 MB** (total 198 MB). No new issue.

| Step | Time | Over 1 s? | Issue |
| --- | --- | --- | --- |
| DOMContentLoaded | 63 ms | No | — |
| First canvas | 2598 ms | Yes | **#2230** |
| Ready (Pan) | 2753 ms | Yes | **#2230** |
| Jump page 2 | 470 ms | No | — |
| Jump page 150 | 1391 ms | Yes | **#2230** |
| Rect markup p150 | 264 ms | No | — |

Evidence `qa-evidence` `a81153467` `evidence/audit-large-0237/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7606116803). Next ticks ~01:30, 01:52, 02:15 cycle retests, 02:37 close-out.

### 01:30 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0130/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2535 ms**, ready **2609 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7606554713) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7606554725) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7606554716) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7606554712) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7606556231) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7606556239) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7606556258) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7606556257). Evidence `qa-evidence` `96125ddf3`. Next ticks ~01:52, 02:15, 02:37 close-out.

### 01:52 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0152/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2531 ms**, ready **2580 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7607000587) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7607000608) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7607000570) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7607000558) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7607002262) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7607002229) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7607002244) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7607002249). Evidence `qa-evidence` `8a387adb4`. Next ticks ~02:15, 02:37 close-out.

### 02:15 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0215/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2524 ms**, ready **2602 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7607422091) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7607422117) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7607422075) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7607422092) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7607423277) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7607423292) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7607423249) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7607423259). Evidence `qa-evidence` `ba216c4a8`. Next tick 02:37 close-out.

## End of watch 23:37–02:37 UTC (closed 2026-12-11 02:37 UTC)

Timer `survey-web-audit-watch-0237` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 01:30, 01:52, 02:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2495 ms; Ctrl-wheel 259 ms to 303%; Ctrl+= 956% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + 12 stamp presets. No compare, empty Library, no Status | Open 2493 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 23 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1738 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1.4 s; markup 264 ms; 169 MB | First canvas 2598 ms | **#2230** |

Last retest 02:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `ba216c4a8`. Next watch starts 2026-12-11 02:37 UTC.

## Watch 02:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 23:37–02:37. Timer `survey-web-audit-watch-0537` (`sub_b5769634-4e36-4a24-b70b-86c16534eabf`) until **05:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2533 / 2583 ms**. Menu Fit width did not change size this tick (same flake). **Ctrl+1** Fit width **273 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1271 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 633 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 573 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 618 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 601 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 3 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **758%**, Ctrl-wheel 96→**303%** in 285 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 305 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `ff4741381` `evidence/audit-parity-0537/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7607838419) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7607838427).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (03:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2617 / 2652 ms**. Layers 528 ms. Search “Interactive” 389 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 389 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `5bccf032a` `evidence/audit-compete-0537/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7608242083) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7608242098) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7608242103) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7608242114) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7608242553) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7608242569).

### Probe 3 — keyboard shortcuts and power-user flow (03:22 UTC)

Live Nightly 5173. Open **2513 / 2563 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **35 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 35 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `4c13602bc` `evidence/audit-kbd-0537/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7608661585) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7608661613).

### Probe 4 — empty / error / loading (03:45 UTC)

Local Nightly 5173. Guest home settle **1742 ms**. Editor open **1950 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `a994a4692` `evidence/audit-empty-0537/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7609068681) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7609068695) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7609068687).

### Probe 5 — 220-page PDF (04:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=`. Open **2555 / 2705 ms** (**#2230**). Jump page 2 **489 ms**. Jump page 150 **992 ms** (under 1 s this tick; prior watches ~1.4 s — still tracked under **#2230**, not a new ticket). Markup 257 ms. Heap 153 → 172 MB. No new issue.

| Step | Timing | Flag |
| --- | --- | --- |
| First canvas | 2555 ms | **#2230** |
| Ready | 2705 ms | **#2230** |
| Jump page 2 | 489 ms | — |
| Jump page 150 | 992 ms | Near 1 s; **#2230** |
| Markup page 150 | 257 ms | — |
| Heap | 153 → 172 MB | — |

Evidence `qa-evidence` `17df5c67e` `evidence/audit-large-0537/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7609487297).

### 04:30 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0430/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2582 ms**, ready **2680 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7609886958) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7609886940) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7609886943) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7609886932) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7609887195) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7609887223) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7609887216) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7609887203). Evidence `qa-evidence` `03361a8ef`. Next ticks ~04:52, 05:15, 05:37 close-out.

### 04:52 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0452/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2491 ms**, ready **2589 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **28 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7610278429) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7610278431) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7610278437) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7610278441) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7610278656) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7610278653) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7610278660) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7610278668). Evidence `qa-evidence` `e9b98063c`. Next ticks ~05:15, 05:37 close-out.

### 05:15 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0515/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2558 ms**, ready **2608 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7610769764) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7610769785) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7610769780) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7610769778) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7610770011) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7610770006) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7610770009) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7610770013). Evidence `qa-evidence` `a2de02eae`. Next tick 05:37 close-out.

## End of watch 02:37–05:37 UTC (closed 2026-12-11 05:37 UTC)

Timer `survey-web-audit-watch-0537` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 04:30, 04:52, 05:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2533 ms; Ctrl-wheel 285 ms to 303%; Ctrl+= 758% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2617 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 35 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1742 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 992 ms; markup 257 ms; 172 MB | First canvas 2555 ms | **#2230** |

Last retest 05:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `a2de02eae`. Next watch starts 2026-12-11 05:37 UTC.

## Watch 05:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 02:37–05:37. Timer `survey-web-audit-watch-0837` (`sub_700a7783-2ef6-4d57-9dda-0d156f3fd74a`) until **08:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2480 / 2574 ms**. Menu Fit width did not change size this tick (same flake). **Ctrl+1** Fit width **275 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1354 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 638 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 602 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 623 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 585 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **814%**, Ctrl-wheel 96→**303%** in 282 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 293 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `0048f5501` `evidence/audit-parity-0837/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7611179248) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7611179234).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (06:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2493 / 2590 ms**. Layers 508 ms. Search “Interactive” 416 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 416 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `ac9673903` `evidence/audit-compete-0837/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7611654663) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7611654587) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7611654627) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7611654610) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7611655004) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7611655060).

### Probe 3 — keyboard shortcuts and power-user flow (06:22 UTC)

Live Nightly 5173. Open **2518 / 2564 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **34 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 34 ms |
| Ctrl+/ | none | Same cheat sheet 374 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `ec687ec74` `evidence/audit-kbd-0837/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7612065976) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7612065982).

### Probe 4 — empty / error / loading (06:45 UTC)

Local Nightly 5173. Guest home settle **1764 ms**. Editor open **1929 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `b845eb71f` `evidence/audit-empty-0837/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7612520892) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7612520905) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7612520973).

### Probe 5 — 220-page PDF (07:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=`. Open **2602 / 2758 ms** (**#2230**). Jump page 2 **512 ms**. Jump page 150 **1028 ms** (over 1 s this tick — still **#2230**, not a new ticket). Markup 260 ms. Heap 145 → 174 MB. No new issue.

| Step | Timing | Flag |
| --- | --- | --- |
| First canvas | 2602 ms | **#2230** |
| Ready | 2758 ms | **#2230** |
| Jump page 2 | 512 ms | — |
| Jump page 150 | 1028 ms | Over 1 s; **#2230** |
| Markup page 150 | 260 ms | — |
| Heap | 145 → 174 MB | — |

Evidence `qa-evidence` `9fe159e71` `evidence/audit-large-0837/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7612943532).

### 07:30 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0730/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2516 ms**, ready **2615 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **31 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7613425275) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7613425282) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7613425293) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7613425271) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7613425559) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7613425557) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7613425561) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7613425550). Evidence `qa-evidence` `47071e0b0`. Next ticks ~07:52, 08:15, 08:37 close-out.

### 07:52 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0752/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2533 ms**, ready **2608 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **32 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7613882169) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7613882149) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7613882181) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7613882160) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7613882387) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7613882381) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7613882412) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7613882395). Evidence `qa-evidence` `22be2fc4a`. Next ticks ~08:15, 08:37 close-out.

### 08:15 UTC cycle retest (watch 05:37–08:37 last)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0815/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2700 ms**, ready **2816 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7614347512) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7614347502) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7614347486) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7614347707) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7614348025) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7614348036) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7614348035) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7614348416). Evidence `qa-evidence` `03e3c6bc1`. Next tick 08:37 close-out.

## End of watch 05:37–08:37 UTC (closed 2026-12-11 08:37 UTC)

Timer `survey-web-audit-watch-0837` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 07:30, 07:52, 08:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2480 ms; Ctrl-wheel 282 ms to 303%; Ctrl+= 814% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2493 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 34 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest settle 1764 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1028 ms; markup 260 ms; 174 MB | First canvas 2602 ms | **#2230** |

Last retest 08:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `03e3c6bc1`. Next watch starts 2026-12-11 08:37 UTC.

## Watch 08:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 05:37–08:37. Timer `survey-web-audit-watch-1137` (`sub_ca97d857-1b87-470e-9eb5-2767d849443d`) until **11:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2544 / 2618 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **267 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1323 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 630 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 595 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 625 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 600 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 5 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **792%**, Ctrl-wheel 96→**303%** in 268 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 299 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `50f9b3aab` `evidence/audit-parity-1137/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7614890628) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7614890681).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (09:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2576 / 2626 ms**. Layers 514 ms. Search “Interactive” 389 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 389 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `6107964f9` `evidence/audit-compete-1137/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7615413961) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7615414055) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7615413943) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7615413901) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7615414906) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7615414847).

### Probe 3 — keyboard shortcuts and power-user flow (09:22 UTC)

Live Nightly 5173. Open **2524 / 2572 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **41 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 41 ms |
| Ctrl+/ | none | Same cheat sheet 379 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `240aa5fd7` `evidence/audit-kbd-1137/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7615958982) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7615958961).

### Probe 4 — empty / error / loading (09:45 UTC)

Local Nightly 5173. Guest home wait **6129 ms** includes Continue settle in this script, not a new ticket. Editor open **1980 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `89eaa18ab` `evidence/audit-empty-1137/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7616505786) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7616505792) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7616505797).

### Probe 5 — 220-page PDF (10:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=`. Open **2582 / 2734 ms** (**#2230**). Jump page 2 **501 ms**. Jump page 150 **1042 ms** (over 1 s this tick — still **#2230**, not a new ticket). Markup 260 ms. Heap 145 → 172 MB. No new issue.

| Step | Timing | Flag |
| --- | --- | --- |
| First canvas | 2582 ms | **#2230** |
| Ready | 2734 ms | **#2230** |
| Jump page 2 | 501 ms | — |
| Jump page 150 | 1042 ms | Over 1 s; **#2230** |
| Markup page 150 | 260 ms | — |
| Heap | 145 → 172 MB | — |

Evidence `qa-evidence` `6d098a92a` `evidence/audit-large-1137/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7616953931). Next ticks ~10:30, 10:52, 11:15 cycle retests, 11:37 close-out.

### 10:30 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1030/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2526 ms**, ready **2575 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7617511038) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7617511009) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7617511037) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7617511137) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7617511571) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7617511621) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7617511602) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7617511708). Evidence `qa-evidence` `ac55e5eaf`. Next ticks ~10:52, 11:15, 11:37 close-out.

### 10:52 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1052/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2537 ms**, ready **2634 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7618112572) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7618112450) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7618112458) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7618112454) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7618113369) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7618113356) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7618113364) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7618113383). Evidence `qa-evidence` `f91b327c5`. Next ticks ~11:15, 11:37 close-out.

### 11:15 UTC cycle retest (watch 08:37–11:37 last)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1115/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2525 ms**, ready **2573 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7618653009) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7618653024) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7618653055) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7618653028) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7618653378) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7618653348) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7618653359) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7618653363). Evidence `qa-evidence` `9d25d384a`. Next tick 11:37 close-out.

## End of watch 08:37–11:37 UTC (closed 2026-12-11 11:37 UTC)

Timer `survey-web-audit-watch-1137` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 10:30, 10:52, 11:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2544 ms; Ctrl-wheel 268 ms to 303%; Ctrl+= 792% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2576 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 41 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1980 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1042 ms; markup 260 ms; 172 MB | First canvas 2582 ms | **#2230** |

Last retest 11:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `9d25d384a`. Next watch starts 2026-12-11 11:37 UTC.

## Watch 11:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 08:37–11:37. Timer `survey-web-audit-watch-1437` (`sub_dfbdadf2-1723-430d-833a-c7958aa0cf37`) until **14:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2528 / 2576 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **281 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1283 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 635 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 583 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 629 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 602 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 6 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **757%**, Ctrl-wheel 96→**303%** in 284 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 307 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `d03e4ceb0` `evidence/audit-parity-1437/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7619183970) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7619183973).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (12:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2612 / 2717 ms**. Layers 526 ms. Search “Interactive” 393 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 393 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `a5474f899` `evidence/audit-compete-1437/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7619799556) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7619799595) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7619799569) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7619799561) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7619799907) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7619799903).

### Probe 3 — keyboard shortcuts and power-user flow (12:22 UTC)

Live Nightly 5173. Open **2538 / 2560 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **26 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 26 ms |
| Ctrl+/ | none | Same cheat sheet 376 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `88ab77f1b` `evidence/audit-kbd-1437/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7620333434) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7620333427).

### Probe 4 — empty / error / loading (12:45 UTC)

Local Nightly 5173. Guest home wait **2461 ms** includes Continue settle in this script, not a new ticket. Editor open **1932 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `579bee594` `evidence/audit-empty-1437/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7620906079) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7620906108) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7620906081).

### Probe 5 — 220-page PDF (13:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=`. Open **2563 / 2723 ms** (**#2230**). Jump page 2 **495 ms**. Jump page 150 **1083 ms** (over 1 s this tick — still **#2230**, not a new ticket). Markup 265 ms. Heap 145 → 152 MB. No new issue.

| Step | Timing | Flag |
| --- | --- | --- |
| First canvas | 2563 ms | **#2230** |
| Ready | 2723 ms | **#2230** |
| Jump page 2 | 495 ms | — |
| Jump page 150 | 1083 ms | Over 1 s; **#2230** |
| Markup page 150 | 265 ms | — |
| Heap | 145 → 152 MB | — |

Evidence `qa-evidence` `8c26c2d15` `evidence/audit-large-1437/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7621469550). Next ticks ~13:30, 13:52, 14:15 cycle retests, 14:37 close-out.

### 13:30 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1330/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2604 ms**, ready **2639 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **36 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7622093291) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7622093263) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7622093297) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7622093269) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7622093599) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7622093607) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7622093638) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7622093609). Evidence `qa-evidence` `59bdfff05`. Next ticks ~13:52, 14:15, 14:37 close-out.

### 13:52 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1352/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2603 ms**, ready **2626 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **46 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7622686862) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7622686857) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7622686858) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7622686859) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7622687184) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7622687202) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7622687204) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7622687190). Evidence `qa-evidence` `f7c799f31`. Next ticks ~14:15, 14:37 close-out.

### 14:15 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue. All eight still open. First attempt hit a hung curl and closed the browser mid-run; clean re-run completed at 14:21 UTC.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1415/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2636 ms**, ready **2658 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **29 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7623423874) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7623423876) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7623423898) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7623423905) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7623424258) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7623424247) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7623424297) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7623424259). Evidence `qa-evidence` `86d0ad58e`. Next tick 14:37 close-out.

## End of watch 11:37–14:37 UTC (closed 2026-12-11 14:37 UTC)

Timer `survey-web-audit-watch-1437` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 13:30, 13:52, 14:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2528 ms; Ctrl-wheel 284 ms to 303%; Ctrl+= 757% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2612 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 26 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1932 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1083 ms; markup 265 ms; 152 MB | First canvas 2563 ms | **#2230** |

Last retest 14:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `86d0ad58e`. Next watch starts 2026-12-11 14:37 UTC.

## Watch 14:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 11:37–14:37. Timer `survey-web-audit-watch-1737` (`sub_70e96a34-7c8a-44ec-b90c-da33d334e767`) until **17:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2522 / 2591 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **265 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1334 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 634 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 596 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 631 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 595 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **794%**, Ctrl-wheel 96→**303%** in 271 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 317 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `170332837` `evidence/audit-parity-1737/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7624000735) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7624000759).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (15:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2511 / 2561 ms**. Layers 522 ms. Search “Interactive” 393 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 393 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `3fbea77bb` `evidence/audit-compete-1737/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7624550170) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7624550156) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7624550168) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7624550203) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7624550801) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7624550620).

### Probe 3 — keyboard shortcuts and power-user flow (15:22 UTC)

Live Nightly 5173. Open **2537 / 2546 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **25 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 25 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `3b94530ae` `evidence/audit-kbd-1737/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7625255762) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7625255734).

### Probe 4 — empty / error / loading (15:45 UTC)

Local Nightly 5173. Guest home wait **24590 ms** includes Continue settle after a blank first paint in this script, not a new ticket (**#2139**). Editor open **1911 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `e23b28e4b` `evidence/audit-empty-1737/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7626020288) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7626020308) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7626020329).

### Probe 5 — 220-page PDF (16:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=`. Open **2605 / 2773 ms** (**#2230**). Jump page 2 **500 ms**. Jump page 150 **1010 ms** (over 1 s this tick — still **#2230**, not a new ticket). Markup 266 ms. Heap 145 → 176 MB. No new issue.

| Step | Timing | Flag |
| --- | --- | --- |
| First canvas | 2605 ms | **#2230** |
| Ready | 2773 ms | **#2230** |
| Jump page 2 | 500 ms | — |
| Jump page 150 | 1010 ms | Over 1 s; **#2230** |
| Markup page 150 | 266 ms | — |
| Heap | 145 → 176 MB | — |

Evidence `qa-evidence` `4dd0dfb9f` `evidence/audit-large-1737/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7626657315). Next ticks ~16:30, 16:52, 17:15 cycle retests, 17:37 close-out.

### 16:30 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1630/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2501 ms**, ready **2602 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **29 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7627257676) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7627257674) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7627257682) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7627257696) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7627258044) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7627258031) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7627258030) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7627258003). Evidence `qa-evidence` `a823de3f2`. Next ticks ~16:52, 17:15, 17:37 close-out.

### 16:52 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1652/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2557 ms**, ready **2635 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **30 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7627846338) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7627846376) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7627846351) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7627846329) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7627846671) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7627846697) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7627846702) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7627846662). Evidence `qa-evidence` `eeb070eba`. Next ticks ~17:15, 17:37 close-out.

### 17:15 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1715/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2534 ms**, ready **2636 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **28 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7628520108) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7628520116) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7628520089) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7628520114) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7628520586) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7628520551) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7628520635) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7628520550). Evidence `qa-evidence` `64f4d40eb`. Next tick 17:37 close-out.

## End of watch 14:37–17:37 UTC (closed 2026-12-11 17:37 UTC)

Timer `survey-web-audit-watch-1737` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 16:30, 16:52, 17:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2522 ms; Ctrl-wheel 271 ms to 303%; Ctrl+= 794% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2511 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 25 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1911 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1010 ms; markup 266 ms; 176 MB | First canvas 2605 ms | **#2230** |

Last retest 17:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `64f4d40eb`. Next watch starts 2026-12-11 17:37 UTC.

## Watch 17:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 14:37–17:37. Timer `survey-web-audit-watch-2037` (`sub_a7904683-bec6-4080-a2f3-bd1de05896f9`) until **20:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2509 / 2558 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **284 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1288 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 618 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 585 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 636 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 585 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **801%**, Ctrl-wheel 96→**303%** in 258 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 307 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `6bfbbffab` `evidence/audit-parity-2037/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7629181081) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7629181097).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (18:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2470 / 2571 ms**. Layers 518 ms. Search “Interactive” 408 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | Text + VisualSearch | Search | Search text field 408 ms | No symbol search |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `05d31ddc6` `evidence/audit-compete-2037/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7629832308) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7629832439) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7629832358) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7629832427) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7629832943) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7629833020).

### Probe 3 — keyboard shortcuts and power-user flow (18:22 UTC)

Live Nightly 5173. Open **2497 / 2570 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **24 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 24 ms |
| Ctrl+/ | none | Same cheat sheet 386 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `64cdc9322` `evidence/audit-kbd-2037/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7630479074) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7630478853).

### Probe 4 — empty / error / loading (18:45 UTC)

Local Nightly 5173. Guest home wait **1768 ms** includes Continue settle after a blank first paint in this script, not a new ticket (**#2139**). Editor open **1945 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `4d53b5147` `evidence/audit-empty-2037/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7631075873) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7631075859) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7631075895).

### Probe 5 — 220-page throwaway PDF (19:07 UTC)

Local Nightly 5173, `_audit-220.pdf`. First canvas **2618 ms**, ready **2676 ms**, jump page 150 **1028 ms** (landed 148). Jump page 2 494 ms, markup page 150 267 ms. Heap 155→168 MB. Same standing **#2230**; no new issue.

Evidence `qa-evidence` `74baddebe` `evidence/audit-large-2037/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7631650812).

### 19:30 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1930/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2615 ms**, ready **2640 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7632191884) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7632191963) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7632191901) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7632191905) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7632192417) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7632192414) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7632192482) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7632192385). Evidence `qa-evidence` `6ee858812`. Next ticks ~19:52, 20:15, 20:37 close-out.

### 19:52 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1952/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2674 ms**, ready **2708 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7632721000) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7632720912) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7632720859) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7632720939) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7632721415) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7632721372) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7632721382) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7632721381). Evidence `qa-evidence` `d0ca2919c`. Next ticks ~20:15, 20:37 close-out.

### 20:15 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2015/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2582 ms**, ready **2589 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7633346167) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7633346150) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7633346151) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7633346183) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7633346466) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7633346431) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7633346439) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7633346453). Evidence `qa-evidence` `b9becd52b`. Next tick 20:37 close-out.

## End of watch 17:37–20:37 UTC (closed 2026-12-11 20:37 UTC)

Timer `survey-web-audit-watch-2037` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 19:30, 19:52, 20:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2509 ms; Ctrl-wheel 258 ms to 303%; Ctrl+= 801% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2470 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 24 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1945 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1028 ms; markup 267 ms; 168 MB | First canvas 2618 ms | **#2230** |

Last retest 20:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `b9becd52b`. Next watch starts 2026-12-11 20:37 UTC.

## Watch 20:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 17:37–20:37. Timer `survey-web-audit-watch-2337` (`sub_8d07ebb7-bfa9-4f63-a619-d76acae61056`) until **23:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2489 / 2555 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **285 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1273 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 633 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 579 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 636 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 612 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **795%**, Ctrl-wheel 96→**303%** in 271 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 297 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `0937ace1b` `evidence/audit-parity-2337/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7634084748) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7634084725).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (21:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2557 / 2564 ms**. Layers 543 ms. Search “Interactive” 387 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 387 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `dc57420d8` `evidence/audit-compete-2337/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7634780981) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7634781077) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7634780992) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7634781043) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7634781775) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7634781768).

### Probe 3 — keyboard shortcuts and power-user flow (21:22 UTC)

Live Nightly 5173. Open **2535 / 2584 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **25 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 25 ms |
| Ctrl+/ | none | Same cheat sheet 377 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `fa973fb28` `evidence/audit-kbd-2337/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7635372817) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7635372801).

### Probe 4 — empty / error / loading (21:45 UTC)

Local Nightly 5173. Guest home wait **2345 ms** includes Continue settle after a blank first paint in this script, not a new ticket (**#2139**). Editor open **1943 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `7b5cf3656` `evidence/audit-empty-2337/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7635925388) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7635925378) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7635925392).

### Probe 5 — 220-page throwaway PDF (22:07 UTC)

Local Nightly 5173, `_audit-220.pdf`. First canvas **2543 ms**, ready **2697 ms**. Jump page 150 **989 ms** this tick (under 1 s; landed 148). Jump page 2 487 ms, markup page 150 262 ms. Heap 154→168 MB. Same standing **#2230**; no new issue.

Evidence `qa-evidence` `89a5c545f` `evidence/audit-large-2337/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7636456610).

### 22:30 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2230/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2561 ms**, ready **2585 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7637072583) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7637072628) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7637072554) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7637072563) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7637073059) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7637072988) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7637073026) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7637073021). Evidence `qa-evidence` `52897c8d8`. Next ticks ~22:52, 23:15, 23:37 close-out.

### 22:52 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2252/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2575 ms**, ready **2582 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7637727158) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7637727126) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7637727118) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7637727133) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7637727602) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7637727587) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7637727575) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7637727589). Evidence `qa-evidence` `ca12ed918`. Next ticks ~23:15, 23:37 close-out.

### 23:15 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest2315/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2572 ms**, ready **2578 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7638374340) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7638374432) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7638374342) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7638374385) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7638374812) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7638374811) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7638374806) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7638374819). Evidence `qa-evidence` `251828356`. Next tick 23:37 close-out.

## End of watch 20:37–23:37 UTC (closed 2026-12-11 23:37 UTC)

Timer `survey-web-audit-watch-2337` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 22:30, 22:52, 23:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2489 ms; Ctrl-wheel 271 ms to 303%; Ctrl+= 795% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2557 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 25 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1943 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.5 s; jump 150 989 ms; markup 262 ms; 168 MB | First canvas 2543 ms | **#2230** |

Last retest 23:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `251828356`. Next watch starts 2026-12-11 23:37 UTC.

## Watch 23:37 UTC 2026-12-11 (24/7 continuation)

Started after close of 20:37–23:37. Timer `survey-web-audit-watch-0237` (`sub_727e8599-ca06-4786-8933-a29648bc77d5`) until **02:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2481 / 2527 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **266 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1270 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 620 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 584 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 637 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 591 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **759%**, Ctrl-wheel 96→**303%** in 281 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 299 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `afc7195e3` `evidence/audit-parity-0237/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7638925626) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7638925634).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (00:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2487 / 2594 ms**. Layers 560 ms. Search “Interactive” 394 ms. Library-rail 3301 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 394 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `b1df36d4e` `evidence/audit-compete-0237/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7639429120) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7639429217) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7639429282) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7639429155) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7639429477) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7639429507).

### Probe 3 — keyboard shortcuts and power-user flow (00:22 UTC)

Live Nightly 5173. Open **2486 / 2531 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **24 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 24 ms |
| Ctrl+/ | none | Same cheat sheet 379 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `a11c81ae7` `evidence/audit-kbd-0237/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7639918131) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7639918138).

### Probe 4 — empty / error / loading (00:45 UTC)

Local Nightly 5173. Guest home wait **1748 ms** includes Continue settle after a blank first paint in this script, not a new ticket (**#2139**). Editor open **1926 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `e0ccd3fff` `evidence/audit-empty-0237/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7640415568) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7640415577) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7640415559).

### Probe 5 — 220-page throwaway PDF (01:07 UTC)

Local Nightly 5173, `_audit-220.pdf`. First canvas **2536 ms**, ready **2696 ms**. Jump page 150 **978 ms** this tick (under 1 s; landed 148). Jump page 2 493 ms, markup page 150 267 ms. Heap 154→167 MB. Same standing **#2230**; no new issue.

Evidence `qa-evidence` `4eb2f637d` `evidence/audit-large-0237/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7640860015).

### 01:30 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0130/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2614 ms**, ready **2621 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7641301166) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7641301189) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7641301174) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7641301202) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7641301444) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7641301420) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7641303489) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7641301425). Evidence `qa-evidence` `442866f72`. Next ticks ~01:52, 02:15, 02:37 close-out.

### 01:52 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0152/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2519 ms**, ready **2568 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7641727591) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7641727589) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7641727573) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7641727595) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7641727833) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7641727837) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7641727821) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7641727822). Evidence `qa-evidence` `f4529e6f8`. Next ticks ~02:15, 02:37 close-out.

### 02:15 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0215/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2517 ms**, ready **2585 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7642140791) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7642140780) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7642140785) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7642140784) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7642141245) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7642141241) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7642141253) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7642141244). Evidence `qa-evidence` `ef3ba7649`. Next tick 02:37 close-out.

## End of watch 23:37–02:37 UTC (closed 2026-12-12 02:37 UTC)

Timer `survey-web-audit-watch-0237` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 01:30, 01:52, 02:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2481 ms; Ctrl-wheel 281 ms to 303%; Ctrl+= 759% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2487 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 24 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1926 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.5 s; jump 150 978 ms; markup 267 ms; 167 MB | First canvas 2536 ms | **#2230** |

Last retest 02:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `ef3ba7649`. Next watch starts 2026-12-12 02:37 UTC.

## Watch 02:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 23:37–02:37. Timer `survey-web-audit-watch-0537` (`sub_9f54cac7-f182-460a-899b-4a1788b3ae0e`) until **05:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2558 / 2566 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **262 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1275 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 621 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 590 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 627 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 596 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **776%**, Ctrl-wheel 96→**303%** in 276 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 311 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `433409d21` `evidence/audit-parity-0537/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7642542779) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7642542777).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (03:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2521 / 2570 ms**. Layers 519 ms. Search “Interactive” 382 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 382 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `b80258d81` `evidence/audit-compete-0537/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7642932462) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7642932383) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7642932402) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7642932452) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7642932794) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7642932749).

### Probe 3 — keyboard shortcuts and power-user flow (03:22 UTC)

Live Nightly 5173. Open **2515 / 2561 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **40 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 40 ms |
| Ctrl+/ | none | Same cheat sheet 375 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `88ea57d72` `evidence/audit-kbd-0537/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7643326287) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7643326286).

### Probe 4 — empty / error / loading (03:45 UTC)

Local Nightly 5173. Guest home wait **1722 ms** includes Continue settle after a blank first paint in this script, not a new ticket (**#2139**). Editor open **1992 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. `hubPreview` empty/loading/error flags still land on Templates (dev preview not firing in this probe). No new issue.

| Surface | Copy | Helpful? | Issue |
| --- | --- | --- | --- |
| Guest `/` first paint | blank | No | **#2139** |
| Guest Documents after Continue | “No documents yet / Upload a PDF” | Yes | — |
| Guest Projects | “No projects yet / Create a project” | Yes | — |
| Guest Templates | “No templates yet / Create a template” | Yes | — |
| `hubPreview` empty/loading/error | Templates empty copy | Flags not applied | — |
| Upload `.txt` | “Upload takes a PDF or a photo.” | Yes | — |
| Upload `.png` / corrupt / 65 MB | Sign-in modal “Please sign in to upload documents.” | Size error missing on 65 MB | **#2178** |
| Bookmarks | “No bookmarks yet. Create one to get started.” | Yes | — |
| Search no match | “No matches for “ZZZ-NO-MATCH-AUDIT”” | Yes | — |

Evidence `qa-evidence` `1738dcae9` `evidence/audit-empty-0537/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7643716256) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7643716020) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7643715942).

### Probe 5 — 220-page throwaway PDF (04:07 UTC)

Local Nightly 5173, `_audit-220.pdf`. First canvas **2550 ms**, ready **2644 ms**. Jump page 150 **1003 ms** this tick (just over 1 s; landed 148). Jump page 2 490 ms, markup page 150 267 ms. Heap 146→171 MB. Same standing **#2230**; no new issue.

Evidence `qa-evidence` `111bb105d` `evidence/audit-large-0537/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7644075863).

### 04:30 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0430/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2579 ms**, ready **2587 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7644441506) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7644441520) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7644441508) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7644441514) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7644441744) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7644441739) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7644441742) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7644441740). Evidence `qa-evidence` `04bdc223f`. Next ticks ~04:52, 05:15, 05:37 close-out.

### 04:52 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0452/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2530 ms**, ready **2605 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7644799973) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7644799968) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7644799957) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7644799986) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7644800219) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7644800196) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7644800234) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7644800243). Evidence `qa-evidence` `15ddb1af9`. Next ticks ~05:15, 05:37 close-out.

### 05:15 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue. All eight still open.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0515/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2500 ms**, ready **2548 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7645199212) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7645199207) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7645199236) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7645199305) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7645199738) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7645199735) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7645199727) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7645199742). Evidence `qa-evidence` `0351661d8`. Next tick 05:37 close-out.

## End of watch 02:37–05:37 UTC (closed 2026-12-12 05:37 UTC)

Timer `survey-web-audit-watch-0537` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 04:30, 04:52, 05:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2558 ms; Ctrl-wheel 276 ms to 303%; Ctrl+= 776% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2521 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 40 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1992 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.5 s; jump 150 1003 ms; markup 267 ms; 171 MB | First canvas 2550 ms | **#2230** |

Last retest 05:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `0351661d8`. Next watch starts 2026-12-12 05:37 UTC.

## Watch 05:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 02:37–05:37. Timer `survey-web-audit-watch-0837` (`sub_7b574156-4fbd-4b68-9f0e-d0c7fdfe75b6`) until **08:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2445 / 2492 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **283 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1262 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 617 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 581 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 626 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 600 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **788%**, Ctrl-wheel 96→**303%** in 271 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 289 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `9a811d641` `evidence/audit-parity-0837/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7645556538) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7645556540).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (06:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2507 / 2556 ms**. Layers 515 ms. Search “Interactive” 381 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 381 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `04b6a4074` `evidence/audit-compete-0837/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7645906965) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7645906936) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7645906910) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7645906921) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7645907718) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7645907735).

### Probe 3 — keyboard shortcuts and power-user flow (06:22 UTC)

Live Nightly 5173. Open **2515 / 2551 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **32 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 32 ms |
| Ctrl+/ | none | Same cheat sheet 375 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `8a54004a5` `evidence/audit-kbd-0837/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7646267306) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7646267439).

### Probe 4 — empty / error / loading (06:45 UTC)

| Surface | Copy | Helpful? | Time |
| --- | --- | --- | --- |
| Guest `/` first paint | Blank pane | No — **#2139** | — |
| After Continue | Documents 0 files / No documents yet | Yes | 1899 ms settle |
| Guest Projects | No projects yet. Create a project to group related documents. | Yes | — |
| Guest Templates | No templates yet. Create a template… | Yes | — |
| `.txt` | Upload takes a PDF or a photo | Yes | 5.2 s filechooser padding, not product |
| `.png` / corrupt / 65 MB | Sign-in wall | Mixed — **#2178** for size | ~5.2 s |
| Bookmarks | No bookmarks yet. Create one to get started. | Yes | — |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes | — |
| hubPreview empty/loading/error | Still painted Templates this tick (flaky vs intended query) | — | ~728 ms |

Editor open **2150 ms** — **#2230**. No new issue.

Evidence `qa-evidence` `37d154ac8` `evidence/audit-empty-0837/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7646628232) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7646628217) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7646628213) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7646628211).

### Probe 5 — 220-page PDF (07:07 UTC)

Throwaway `_audit-220.pdf` (128 KB). Heap **149→165 MB**.

| Check | Time | Note |
| --- | --- | --- |
| First canvas / ready | **2526 / 2621 ms** | **#2230** |
| Jump page 2 | 492 ms | Landed |
| Jump page 150 | **1016 ms** | Flag >1 s; landed ~148 |
| Markup rect on 150 | **266 ms** | Handles visible |
| Memory | 165 MB | Fine |

Evidence `qa-evidence` `27e7f0199` `evidence/audit-large-0837/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7646963219). No new issue.

### 07:30 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0730/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2489 ms**, ready **2538 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7647304480) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7647304479) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7647304481) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7647304500) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7647304672) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7647304680) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7647304683) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7647304674). Evidence `qa-evidence` `08f65974d`. Next ticks ~07:52, 08:15, 08:37 (close-out then new watch).

### 07:52 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0752/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2475 ms**, ready **2572 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7647657066) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7647657070) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7647657067) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7647657064) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7647657257) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7647657291) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7647657258) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7647657266). Evidence `qa-evidence` `14042bbf8`. Next ticks ~08:15, 08:37 (close-out then new watch).

### 08:15 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest0815/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2507 ms**, ready **2554 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7648022371) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7648022433) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7648022382) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7648022388) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7648022635) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7648022642) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7648022652) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7648022622). Evidence `qa-evidence` `383919252`. Next tick 08:37 close-out then new watch.

## End of watch 05:37–08:37 UTC (closed 2026-12-12 08:37 UTC)

Timer `survey-web-audit-watch-0837` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 07:30, 07:52, 08:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2492 ms; Ctrl-wheel 271 ms to 303%; Ctrl+= 788% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2556 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 32 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 2150 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1016 ms; markup 266 ms; 165 MB | First canvas 2526 ms | **#2230** |

Last retest 08:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `383919252`. Next watch starts 2026-12-12 08:37 UTC.

## Watch 08:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 05:37–08:37. Timer `survey-web-audit-watch-1137` (`sub_9811b805-2e90-4ec9-afec-8ab8956ce509`) until **11:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2489 / 2565 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **259 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1259 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 627 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 577 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 625 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 590 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **729%**, Ctrl-wheel 96→**303%** in 260 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 296 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `66c4ea21d` `evidence/audit-parity-1137/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7648427975) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7648427986).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (09:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2547 / 2554 ms**. Layers 528 ms. Search “Interactive” 378 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 378 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `f33cdeca9` `evidence/audit-compete-1137/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7648781416) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7648781400) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7648781382) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7648781394) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7648781661) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7648781675).

### Probe 3 — keyboard shortcuts and power-user flow (09:22 UTC)

Live Nightly 5173. Open **2440 / 2486 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **24 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 24 ms |
| Ctrl+/ | none | Same cheat sheet 375 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `4c7fe075e` `evidence/audit-kbd-1137/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7649081378) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7649081381).

### Probe 4 — empty / error / loading (09:45 UTC)

| Surface | Copy | Helpful? | Time |
| --- | --- | --- | --- |
| Guest `/` first paint | Blank pane | No — **#2139** | — |
| After Continue | Documents 0 files / No documents yet | Yes | 1488 ms settle |
| Guest Projects | No projects yet. Create a project to group related documents. | Yes | — |
| Guest Templates | No templates yet. Create a template… | Yes | — |
| `.txt` | Upload takes a PDF or a photo | Yes | 5.2 s filechooser padding, not product |
| `.png` / corrupt / 65 MB | Sign-in wall | Mixed — **#2178** for size | ~5.2 s |
| Bookmarks | No bookmarks yet. Create one to get started. | Yes | — |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes | — |
| hubPreview empty/loading/error | Still painted Templates this tick (flaky vs intended query) | — | ~732 ms |

Editor open **1962 ms** — **#2230**. No new issue.

Evidence `qa-evidence` `fbb0d7ec4` `evidence/audit-empty-1137/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7649386599) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7649386614) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7649386618) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7649386622).

### Probe 5 — 220-page PDF (10:07 UTC)

Throwaway `_audit-220.pdf` (128 KB). Heap **155→168 MB**.

| Check | Time | Note |
| --- | --- | --- |
| First canvas / ready | **2600 / 2646 ms** | **#2230** |
| Jump page 2 | 482 ms | Landed |
| Jump page 150 | **996 ms** | Just under 1 s; landed ~148; still slow vs nearby pages |
| Markup rect on 150 | **265 ms** | Handles visible |
| Memory | 168 MB | Fine |

Evidence `qa-evidence` `b9d3d8f6d` `evidence/audit-large-1137/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7649675241). No new issue.

### 10:30 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1030/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2521 ms**, ready **2595 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7649976320) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7649976342) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7649976315) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7649976336) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7649976517) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7649976518) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7649976514) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7649976506). Evidence `qa-evidence` `5c747681b`. Next ticks ~10:52, 11:15, 11:37 (close-out then new watch).

### 10:52 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1052/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2579 ms**, ready **2587 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7650271294) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7650271304) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7650271301) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7650271291) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7650271564) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7650271569) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7650271580) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7650271554). Evidence `qa-evidence` `e276a88b3`. Next ticks ~11:15, 11:37 (close-out then new watch).

### 11:15 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173, guest `/` then `?testPdf=clickable-link-test.pdf`. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest1115/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2592 ms**, ready **2613 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | Stamp panel; no date/user | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list dialog; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7650571851) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7650571863) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7650571855) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7650571866) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7650572087) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7650572071) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7650572073) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7650572070). Evidence `qa-evidence` `0baf0a133`. Next tick 11:37 close-out then new watch.

## End of watch 08:37–11:37 UTC (closed 2026-12-12 11:37 UTC)

Timer `survey-web-audit-watch-1137` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 10:30, 10:52, 11:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2565 ms; Ctrl-wheel 260 ms to 303%; Ctrl+= 729% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2554 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 24 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Editor open 1962 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 996 ms; markup 265 ms; 168 MB | First canvas 2600 ms | **#2230** |

Last retest 11:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `0baf0a133`. Next watch starts 2026-12-12 11:37 UTC.

## Watch 11:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 08:37–11:37. Timer `survey-web-audit-watch-1437` (`sub_ec575767-8ed4-44cc-8992-00266a47922f`) until **14:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2538 / 2545 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **267 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1270 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 630 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 575 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 619 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 592 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 5 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **786%**, Ctrl-wheel 96→**303%** in 255 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 297 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `3db725d7b` `evidence/audit-parity-1437/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7650879615) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7650879607).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (12:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2522 / 2594 ms**. Layers 521 ms. Search “Interactive” 392 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 392 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `2663c1606` `evidence/audit-compete-1437/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7651191077) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7651191108) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7651191082) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7651191052) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7651191340) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7651191371).

### Probe 3 — keyboard shortcuts and power-user flow (12:22 UTC)

Live Nightly 5173. Open **2450 / 2479 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **24 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 24 ms |
| Ctrl+/ | none | Same cheat sheet 381 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `62f948db9` `evidence/audit-kbd-1437/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7651499878) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7651499872).

### Probe 4 — empty, error, and loading states (12:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1877 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1948 ms**. Guest Library still “My library / Categories 0” (**#2162**). No new issue.

Evidence `qa-evidence` `4905fd60e` `evidence/audit-empty-1437/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7651822254) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7651822264) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7651822262) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7651822257).

### Probe 5 — 220-page PDF performance (13:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **56 ms**. First canvas **2471 ms**, ready **2620 ms** (**#2230**). Jump page 2 **474 ms**. Jump page 150 **985 ms** (landed ~148). Markup on page 150 **268 ms**. Heap: open 154/171 MB → page 150 157/183 MB → after markup 168/197 MB. No new issue.

Evidence `qa-evidence` `6f41d975c` `evidence/audit-large-1437/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7652125350).

### 13:30 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1437-1330/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2510 ms**, ready **2557 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7652449788) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7652449766) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7652449775) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7652449787) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7652450055) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7652449981) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7652449973) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7652449980). Evidence `qa-evidence` `0d362c6c3`. Next ticks ~13:52, 14:15, 14:37 close-out.

### 13:52 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1437-1352/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2546 ms**, ready **2554 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7652770856) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7652770883) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7652770875) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7652770896) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7652771048) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7652771050) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7652771085) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7652771049). Evidence `qa-evidence` `8eff905f6`. Next ticks ~14:15, 14:37 close-out.

### 14:15 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1437-1415/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2559 ms**, ready **2566 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **22 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7653098122) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7653098107) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7653098091) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7653098115) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7653098303) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7653098292) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7653098310) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7653098309). Evidence `qa-evidence` `99053c53c`. Next tick 14:37 close-out.

## End of watch 11:37–14:37 UTC (closed 2026-12-12 14:37 UTC)

Timer `survey-web-audit-watch-1437` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 13:30, 13:52, 14:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2538 ms; Ctrl-wheel 255 ms to 303%; Ctrl+= 786% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2522 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 24 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1877 ms; editor 1948 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 985 ms; markup 268 ms; 168 MB | First canvas 2471 ms | **#2230** |

Last retest 14:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `99053c53c`. Next watch starts 2026-12-12 14:37 UTC.

## Watch 14:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 11:37–14:37. Timer `survey-web-audit-watch-1737` (`sub_9305dcc5-9d02-4c7e-a501-7156e7cfb2a3`) until **17:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2569 / 2591 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **265 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1276 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 627 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 584 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 633 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 602 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 9 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **791%**, Ctrl-wheel 96→**303%** in 275 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 301 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `935549e71` `evidence/audit-parity-1737/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7653432778) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7653432777).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (15:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2539 / 2559 ms**. Layers 509 ms. Search “Interactive” 375 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 375 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `37675c7be` `evidence/audit-compete-1737/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7653775676) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7653775742) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7653775775) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7653775695) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7653776011) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7653776037).

### Probe 3 — keyboard shortcuts and power-user flow (15:22 UTC)

Live Nightly 5173. Open **2444 / 2489 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **22 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 22 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `69e931a8f` `evidence/audit-kbd-1737/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7654202706) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7654202719).

### Probe 4 — empty, error, and loading states (15:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1834 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1917 ms**. Guest Library still “My library / Categories 0” (**#2162**). No new issue.

Evidence `qa-evidence` `427a5729e` `evidence/audit-empty-1737/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7654763339) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7654763353) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7654763328) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7654763346).

### Probe 5 — 220-page PDF performance (16:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **48 ms**. First canvas **2544 ms**, ready **2641 ms** (**#2230**). Jump page 2 **484 ms**. Jump page 150 **993 ms** (landed ~148). Markup on page 150 **269 ms**. Heap: open 146/176 MB → page 150 162/182 MB → after markup 171/200 MB. No new issue.

Evidence `qa-evidence` `f3e47f511` `evidence/audit-large-1737/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7655244065).

### 16:30 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1737-1630/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2529 ms**, ready **2536 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7655603204) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7655603201) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7655603202) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7655603214) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7655603470) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7655603425) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7655603408) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7655603391). Evidence `qa-evidence` `41a59cfff`. Next ticks ~16:52, 17:15, 17:37 close-out.

### 16:52 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1737-1652/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2570 ms**, ready **2578 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7655943735) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7655943746) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7655943737) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7655943764) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7655943899) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7655943900) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7655943917) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7655943904). Evidence `qa-evidence` `cf285ae89`. Next ticks ~17:15, 17:37 close-out.

### 17:15 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1737-1715/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2480 ms**, ready **2511 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | 12 static presets | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7656287871) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7656287858) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7656287886) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7656287885) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7656288058) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7656288069) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7656288101) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7656288064). Evidence `qa-evidence` `48286a0c0`. Next tick 17:37 close-out.

## End of watch 14:37–17:37 UTC (closed 2026-12-12 17:37 UTC)

Timer `survey-web-audit-watch-1737` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 16:30, 16:52, 17:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2569 ms; Ctrl-wheel 275 ms to 303%; Ctrl+= 791% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2539 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 22 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1834 ms; editor 1917 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 993 ms; markup 269 ms; 171 MB | First canvas 2544 ms | **#2230** |

Last retest 17:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `48286a0c0`. Next watch starts 2026-12-12 17:37 UTC.

## Watch 17:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 14:37–17:37. Timer `survey-web-audit-watch-2037` (`sub_d8e34bd1-5e05-4358-99ea-221d83b4d362`) until **20:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2477 / 2508 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **284 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1265 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 620 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 573 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 631 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 586 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 3 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **768%**, Ctrl-wheel 96→**303%** in 277 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 295 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `017ac24f2` `evidence/audit-parity-2037/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7656659535) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7656659551).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (18:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2503 / 2598 ms**. Layers 515 ms. Search “Interactive” 393 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 393 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `75a92c9f7` `evidence/audit-compete-2037/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7657010916) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7657010925) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7657010927) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7657010907) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7657011143) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7657011152).

### Probe 3 — keyboard shortcuts and power-user flow (18:22 UTC)

Live Nightly 5173. Open **2587 / 2621 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **25 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 25 ms |
| Ctrl+/ | none | Same cheat sheet 376 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `fa91f20ba` `evidence/audit-kbd-2037/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7657348620) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7657348583).

### Probe 4 — empty, error, and loading states (18:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1905 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1984 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `65414918a` `evidence/audit-empty-2037/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7657703171) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7657703163) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7657703173).

### Probe 5 — 220-page PDF performance (19:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **52 ms**. First canvas **2536 ms**, ready **2629 ms** (**#2230**). Jump page 2 **486 ms**. Jump page 150 **999 ms** (landed ~148). Markup on page 150 **265 ms**. Heap: open 154/171 MB → page 150 157/183 MB → after markup 167/197 MB. No new issue.

Evidence `qa-evidence` `91e0055be` `evidence/audit-large-2037/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7658027598).

### 19:30 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2037-1930/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2580 ms**, ready **2592 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7658368142) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7658368098) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7658368097) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7658368117) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7658368360) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7658368367) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7658368351) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7658368374). Evidence `qa-evidence` `a2831d4d6`. Next ticks ~19:52, 20:15, 20:37 close-out.

### 19:52 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2037-1952/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2556 ms**, ready **2607 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7658729876) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7658729871) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7658729856) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7658729850) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7658730069) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7658730075) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7658730080) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7658730067). Evidence `qa-evidence` `5bb689c1a`. Next ticks ~20:15, 20:37 close-out.

### 20:15 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2037-2015/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2539 ms**, ready **2612 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7659071891) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7659071904) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7659071896) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7659071903) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7659072113) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7659072069) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7659072084) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7659072125). Evidence `qa-evidence` `eb0e28bda`. Next tick 20:37 close-out.

## End of watch 17:37–20:37 UTC (closed 2026-12-12 20:37 UTC)

Timer `survey-web-audit-watch-2037` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 19:30, 19:52, 20:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2477 ms; Ctrl-wheel 277 ms to 303%; Ctrl+= 768% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2503 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 25 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1905 ms; editor 1984 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 999 ms; markup 265 ms; 167 MB | First canvas 2536 ms | **#2230** |

Last retest 20:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `eb0e28bda`. Next watch starts 2026-12-12 20:37 UTC.

## Watch 20:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 17:37–20:37. Timer `survey-web-audit-watch-2337` (`sub_9b77fc04-f2f7-48c9-8b98-ddc6fb12fc75`) until **23:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2541 / 2589 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **287 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1270 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 620 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 593 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 623 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 614 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 3 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **851%**, Ctrl-wheel 96→**303%** in 282 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 291 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `1bac159cb` `evidence/audit-parity-2337/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7659437170) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7659437169).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (21:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2552 / 2574 ms**. Layers 499 ms. Search “Interactive” 385 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 385 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `4196071af` `evidence/audit-compete-2337/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7659768770) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7659768716) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7659768723) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7659768727) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7659768978) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7659768951).

### Probe 3 — keyboard shortcuts and power-user flow (21:22 UTC)

Live Nightly 5173. Open **2509 / 2554 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **22 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 22 ms |
| Ctrl+/ | none | Same cheat sheet 376 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `86863c185` `evidence/audit-kbd-2337/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7660184703) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7660184685).

### Probe 4 — empty, error, and loading states (21:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1913 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1917 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `a77efc75d` `evidence/audit-empty-2337/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7660524784) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7660524778) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7660524782).

### Probe 5 — 220-page PDF performance (22:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **66 ms**. First canvas **2489 ms**, ready **2636 ms** (**#2230**). Jump page 2 **480 ms**. Jump page 150 **983 ms** (landed ~148). Markup on page 150 **266 ms**. Heap: open 145/175 MB → page 150 170/188 MB → after markup 176/209 MB. No new issue.

Evidence `qa-evidence` `6319e044c` `evidence/audit-large-2337/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7660850834).

### 22:30 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2337-2230/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2571 ms**, ready **2622 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7661177588) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7661177563) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7661177578) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7661177571) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7661177748) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7661177744) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7661177747) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7661177750). Evidence `qa-evidence` `a57b3a3b1`. Next ticks ~22:52, 23:15, 23:37 close-out.

### 22:52 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2337-2252/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2496 ms**, ready **2541 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7661499115) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7661499111) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7661499114) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7661499120) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7661499289) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7661499299) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7661499317) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7661499286). Evidence `qa-evidence` `b7384fe46`. Next ticks ~23:15, 23:37 close-out.

### 23:15 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2337-2315/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2549 ms**, ready **2596 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7661817333) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7661817326) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7661817331) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7661817332) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7661817515) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7661817521) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7661817535) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7661817507). Evidence `qa-evidence` `ecf30d9df`. Next tick ~23:37 close-out.

## End of watch 20:37–23:37 UTC (closed 2026-12-12 23:37 UTC)

Timer `survey-web-audit-watch-2337` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 22:30, 22:52, 23:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2541 ms; Ctrl-wheel 282 ms to 303%; Ctrl+= 851% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2552 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 22 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1913 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 983 ms; markup 266 ms; 176/209 MB | First canvas 2489 ms | **#2230** |

Last retest 23:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `ecf30d9df`. Next watch starts 2026-12-12 23:37 UTC.

## Watch 23:37 UTC 2026-12-12 (24/7 continuation)

Started after close of 20:37–23:37. Timer `survey-web-audit-watch-0237` (`sub_792ed34c-36c0-47f8-9362-4a0ef4e7f417`) until **02:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2548 / 2619 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **281 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1262 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 623 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 587 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 635 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 590 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **785%**, Ctrl-wheel 96→**303%** in 267 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 296 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `a7985a527` `evidence/audit-parity-0237/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7662134867) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7662134879).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (00:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2531 / 2581 ms**. Layers 502 ms. Search “Interactive” 381 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 381 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `628a8c606` `evidence/audit-compete-0237/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7662437780) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7662437722) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7662437761) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7662437623) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7662438424) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7662438331).

### Probe 3 — keyboard shortcuts and power-user flow (00:22 UTC)

Live Nightly 5173. Open **2574 / 2582 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **40 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 40 ms |
| Ctrl+/ | none | Same cheat sheet 374 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `29fd96cc9` `evidence/audit-kbd-0237/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7662753748) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7662753751).

### Probe 4 — empty, error, and loading states (00:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1860 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1955 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `743bec144` `evidence/audit-empty-0237/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7663070078) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7663070079) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7663070087).

### Probe 5 — 220-page PDF performance (01:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **62 ms**. First canvas **2514 ms**, ready **2662 ms** (**#2230**). Jump page 2 **481 ms**. Jump page 150 **979 ms** (landed ~148). Markup on page 150 **270 ms**. Heap: open 154/171 MB → page 150 157/183 MB → after markup 167/197 MB. No new issue.

Evidence `qa-evidence` `3cbf481f0` `evidence/audit-large-0237/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7663363150).

### 01:30 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0237-0130/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2510 ms**, ready **2558 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7663668367) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7663668375) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7663668363) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7663668380) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7663668529) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7663668518) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7663668513) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7663668520). Evidence `qa-evidence` `6ac9b5ca8`. Next ticks ~01:52, 02:15, 02:37 close-out.

### 01:52 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0237-0152/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2525 ms**, ready **2572 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **22 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7663952506) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7663952515) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7663952502) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7663952517) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7663952642) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7663952637) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7663952631) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7663952635). Evidence `qa-evidence` `f1618420a`. Next ticks ~02:15, 02:37 close-out.

### 02:15 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0237-0215/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2547 ms**, ready **2597 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7664241169) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7664241184) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7664241175) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7664241182) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7664241346) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7664241349) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7664241368) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7664241345). Evidence `qa-evidence` `b70c7f729`. Next tick ~02:37 close-out.

## End of watch 23:37–02:37 UTC (closed 2026-12-13 02:37 UTC)

Timer `survey-web-audit-watch-0237` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 01:30, 01:52, 02:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2548 ms; Ctrl-wheel 267 ms to 303%; Ctrl+= 785% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2531 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 40 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1860 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 979 ms; markup 270 ms; 167/197 MB | First canvas 2514 ms | **#2230** |

Last retest 02:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `b70c7f729`. Next watch starts 2026-12-13 02:37 UTC.

## Watch 02:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 23:37–02:37. Timer `survey-web-audit-watch-0537` (`sub_33bddd65-906e-4d30-b923-5a57222aae43`) until **05:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2578 / 2585 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **275 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1263 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 613 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 587 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 625 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 575 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **779%**, Ctrl-wheel 96→**303%** in 280 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 301 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `37eaf3d69` `evidence/audit-parity-0537/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7664526230) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7664526224).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (03:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2602 / 2609 ms**. Layers 508 ms. Search “Interactive” 376 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 376 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `09188f3f1` `evidence/audit-compete-0537/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7664802848) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7664802842) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7664802864) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7664802875) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7664803053) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7664803078).

### Probe 3 — keyboard shortcuts and power-user flow (03:22 UTC)

Live Nightly 5173. Open **2523 / 2568 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **25 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 25 ms |
| Ctrl+/ | none | Same cheat sheet 375 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `c5c8005a1` `evidence/audit-kbd-0537/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7665089794) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7665089798).

### Probe 4 — empty, error, and loading states (03:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1873 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1934 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `22e57a1d9` `evidence/audit-empty-0537/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7665375319) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7665375318) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7665375323).

### Probe 5 — 220-page PDF performance (04:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **67 ms**. First canvas **2504 ms**, ready **2655 ms** (**#2230**). Jump page 2 **482 ms**. Jump page 150 **995 ms** (landed ~148). Markup on page 150 **267 ms**. Heap: open 154/171 MB → page 150 157/184 MB → after markup 167/197 MB. No new issue.

Evidence `qa-evidence` `34fc4403c` `evidence/audit-large-0537/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7665648812).

### 04:30 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0537-0430/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2511 ms**, ready **2558 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7665946655) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7665946614) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7665946629) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7665946620) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7665946814) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7665946830) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7665946816) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7665946825). Evidence `qa-evidence` `2d84f9665`. Next ticks ~04:52, 05:15, 05:37 close-out.

### 04:52 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0537-0452/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2502 ms**, ready **2552 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7666250272) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7666250279) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7666250284) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7666250281) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7666250443) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7666250449) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7666250481) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7666250455). Evidence `qa-evidence` `086de2998`. Next ticks ~05:15, 05:37 close-out.

### 05:15 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0537-0515/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2533 ms**, ready **2580 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7666565338) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7666565337) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7666565335) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7666565336) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7666565498) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7666565506) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7666565507) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7666565503). Evidence `qa-evidence` `6b4c23360`. Next tick ~05:37 close-out.

## End of watch 02:37–05:37 UTC (closed 2026-12-13 05:37 UTC)

Timer `survey-web-audit-watch-0537` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 04:30, 04:52, 05:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2578 ms; Ctrl-wheel 280 ms to 303%; Ctrl+= 779% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2602 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 25 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1873 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 995 ms; markup 267 ms; 167/197 MB | First canvas 2504 ms | **#2230** |

Last retest 05:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `6b4c23360`. Next watch starts 2026-12-13 05:37 UTC.

## Watch 05:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 02:37–05:37. Timer `survey-web-audit-watch-0837` (`sub_f526d90a-7674-44f1-9e71-b78353a097d8`) until **08:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2520 / 2567 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **276 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1258 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 631 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 582 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 643 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 601 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **780%**, Ctrl-wheel 96→**303%** in 287 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 293 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `c2f497188` `evidence/audit-parity-0837/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7666850443) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7666850437).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (06:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2588 / 2611 ms**. Layers 540 ms. Search “Interactive” 394 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 394 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `51b6d41d9` `evidence/audit-compete-0837/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7667111237) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7667111241) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7667111193) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7667111256) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7667111715) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7667111738).

### Probe 3 — keyboard shortcuts and power-user flow (06:22 UTC)

Live Nightly 5173. Open **2532 / 2579 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **26 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 26 ms |
| Ctrl+/ | none | Same cheat sheet 373 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `f4cb5e827` `evidence/audit-kbd-0837/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7667385378) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7667385376).

### Probe 4 — empty, error, and loading states (06:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1874 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1966 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `b547e34f0` `evidence/audit-empty-0837/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7667674225) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7667674228) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7667674227).

### Probe 5 — 220-page PDF performance (07:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **65 ms**. First canvas **2486 ms**, ready **2634 ms** (**#2230**). Jump page 2 **489 ms**. Jump page 150 **996 ms** (landed ~148). Markup on page 150 **267 ms**. Heap: open 145/175 MB → page 150 168/186 MB → after markup 174/207 MB. No new issue.

Evidence `qa-evidence` `204fa85b1` `evidence/audit-large-0837/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7667945312).

### 07:30 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0837-0730/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2510 ms**, ready **2558 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7668224674) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7668224661) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7668224659) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7668224660) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7668224833) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7668224832) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7668224870) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7668224850). Evidence `qa-evidence` `5444569e8`. Next ticks ~07:52, 08:15, 08:37 close-out.

### 07:52 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0837-0752/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2558 ms**, ready **2566 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **22 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7668507530) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7668507536) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7668507545) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7668507541) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7668507706) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7668507697) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7668507701) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7668507696). Evidence `qa-evidence` `7f9c1bfdc`. Next ticks ~08:15, 08:37 close-out.

### 08:15 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0837-0815/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2517 ms**, ready **2566 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7668796636) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7668796614) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7668796629) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7668796611) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7668796792) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7668796790) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7668796784) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7668796788). Evidence `qa-evidence` `40d3cfdb0`. Next tick ~08:37 close-out.

## End of watch 05:37–08:37 UTC (closed 2026-12-13 08:37 UTC)

Timer `survey-web-audit-watch-0837` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 07:30, 07:52, 08:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2520 ms; Ctrl-wheel 287 ms to 303%; Ctrl+= 780% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2588 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 26 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1874 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 996 ms; markup 267 ms; 174/207 MB | First canvas 2486 ms | **#2230** |

Last retest 08:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `40d3cfdb0`. Next watch starts 2026-12-13 08:37 UTC.

## Watch 08:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 05:37–08:37. Timer `survey-web-audit-watch-1137` (`sub_e989ddf8-d6e2-42a3-a9e0-414c7bfc7f87`) until **11:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2537 / 2611 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **260 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1349 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 629 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 577 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 626 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 582 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **748%**, Ctrl-wheel 96→**303%** in 259 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 298 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `32e7d7973` `evidence/audit-parity-1137/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7669094569) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7669094570).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (09:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2529 / 2577 ms**. Layers 512 ms. Search “Interactive” 383 ms. Library-rail 3304 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 383 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `3985872c2` `evidence/audit-compete-1137/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7669389047) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7669389060) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7669389057) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7669389073) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7669389253) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7669389238).

### Probe 3 — keyboard shortcuts and power-user flow (09:22 UTC)

Live Nightly 5173. Open **3032 / 3039 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **33 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 33 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `0ade61a33` `evidence/audit-kbd-1137/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7669689141) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7669689151).

### Probe 4 — empty, error, and loading states (09:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1905 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1969 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `6671f9c6d` `evidence/audit-empty-1137/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7669992696) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7669992700) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7669992685).

### Probe 5 — 220-page PDF performance (10:07 UTC)

Live Nightly 5173, `_audit-220.pdf` (126 KB throwaway). DOMContentLoaded **66 ms**. First canvas **2659 ms**, ready **2707 ms** (**#2230**). Jump page 2 **484 ms**. Jump page 150 **976 ms** (landed ~148). Markup on page 150 **264 ms**. Heap: open 145/175 MB → page 150 157/183 MB → after markup 167/197 MB. No new issue.

Evidence `qa-evidence` `b64c08a3f` `evidence/audit-large-1137/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7670282465).

### 10:30 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1137-1030/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2558 ms**, ready **2606 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7670592785) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7670592798) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7670592780) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7670592789) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7670592998) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7670592993) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7670593004) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7670593085). Evidence `qa-evidence` `e15e98b2e`. Next ticks ~10:52, 11:15, 11:37 close-out.

### 10:52 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1137-1052/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2520 ms**, ready **2568 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7670888276) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7670888262) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7670888259) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7670888279) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7670888429) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7670888420) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7670888423) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7670888428). Evidence `qa-evidence` `d45434365`. Next ticks ~11:15, 11:37 close-out.

### 11:15 UTC cycle retest (watch 08:37–11:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1137-1115/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2545 ms**, ready **2593 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7671188791) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7671188788) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7671188787) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7671188782) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7671188993) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7671188980) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7671189008) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7671188981). Evidence `qa-evidence` `54a1cc0f4`. Next tick ~11:37 close-out.

## End of watch 08:37–11:37 UTC (closed 2026-12-13 11:37 UTC)

Timer `survey-web-audit-watch-1137` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 10:30, 10:52, 11:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2537 ms; Ctrl-wheel 259 ms to 303%; Ctrl+= 748% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2529 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 33 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1905 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 976 ms; markup 264 ms; 167/197 MB | First canvas 2659 ms | **#2230** |

Last retest 11:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `54a1cc0f4`. Next watch starts 2026-12-13 11:37 UTC.

## Watch 11:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 08:37–11:37. Timer `survey-web-audit-watch-1437` (`sub_0ea7d23d-297f-490d-a8ca-9ddcf8583e47`) until **14:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2543 / 2591 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **270 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1281 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 630 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 577 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 624 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 590 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **781%**, Ctrl-wheel 96→**303%** in 255 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 306 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `f076199b9` `evidence/audit-parity-1437/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7671498861) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7671498865).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (12:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2626 / 2709 ms**. Layers 510 ms. Search “Interactive” 391 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 391 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `b376c4671` `evidence/audit-compete-1437/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7671799617) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7671799613) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7671799630) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7671799610) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7671799820) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7671799860).

### Probe 3 — keyboard shortcuts and power-user flow (12:22 UTC)

Live Nightly 5173. Open **2503 / 2598 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **27 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 27 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `a05b20c40` `evidence/audit-kbd-1437/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7672114104) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7672114089).

### Probe 4 — empty, error, and loading states (12:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1852 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1902 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `445cee7a0` `evidence/audit-empty-1437/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7672436662) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7672436675) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7672436665).

### Probe 5 — 220-page PDF (13:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=_audit-220.pdf`. First canvas **2631 ms**, ready **2688 ms** (**#2230**). Jump page 2 **483 ms**. Jump page 150 **1001 ms** (landed on 148). Markup on page 150 **264 ms**. Heap 155/173 MB at open → 167/197 MB after markup. No new issue.

Evidence `qa-evidence` `c11b0f880` `evidence/audit-large-1437/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7672820340).

### 13:30 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1437-1330/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2539 ms**, ready **2588 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7673190456) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7673190455) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7673190458) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7673190462) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7673190656) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7673190649) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7673190644) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7673190703). Evidence `qa-evidence` `73eb3951b`. Next ticks ~13:52, 14:15 cycle retests, 14:37 close-out.

### 13:52 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1437-1352/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2549 ms**, ready **2646 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7673522630) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7673522633) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7673522628) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7673522622) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7673522817) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7673522808) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7673522825) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7673522805). Evidence `qa-evidence` `8e884f402`. Next ticks ~14:15 cycle retest, 14:37 close-out.

### 14:15 UTC cycle retest (watch 11:37–14:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1437-1415/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2587 ms**, ready **2649 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7673893420) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7673893418) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7673893408) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7673893434) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7673893584) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7673893591) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7673893594) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7673893586). Evidence `qa-evidence` `3a32307b8`. Next tick ~14:37 close-out.

## End of watch 11:37–14:37 UTC (closed 2026-12-13 14:37 UTC)

Timer `survey-web-audit-watch-1437` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 13:30, 13:52, 14:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2543 ms; Ctrl-wheel 255 ms to 303%; Ctrl+= 781% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2626 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 27 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1852 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.6 s; jump 150 1001 ms; markup 264 ms; 167/197 MB | First canvas 2631 ms | **#2230** |

Last retest 14:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `3a32307b8`. Next watch starts 2026-12-13 14:37 UTC.

## Watch 14:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 11:37–14:37. Timer `survey-web-audit-watch-1737` (`sub_8a34f19a-b95b-41ae-97df-3abe366b83ea`) until **17:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2515 / 2565 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **276 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1276 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 617 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 586 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 635 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 572 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **761%**, Ctrl-wheel 96→**303%** in 284 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 302 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `2f71d7c87` `evidence/audit-parity-1737/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7674243334) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7674243339).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (15:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2581 / 2590 ms**. Layers 549 ms. Search “Interactive” 389 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 389 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `50b503129` `evidence/audit-compete-1737/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7674586503) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7674586495) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7674586463) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7674586478) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7674586718) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7674586739).

### Probe 3 — keyboard shortcuts and power-user flow (15:22 UTC)

Live Nightly 5173. Open **2481 / 2575 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **39 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 39 ms |
| Ctrl+/ | none | Same cheat sheet 376 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `16ec2a954` `evidence/audit-kbd-1737/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7674934727) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7674934768).

### Probe 4 — empty, error, and loading states (15:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1920 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1958 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `c8052d12d` `evidence/audit-empty-1737/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7675290467) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7675290464) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7675290451).

### Probe 5 — 220-page PDF (16:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=_audit-220.pdf`. First canvas **2651 ms**, ready **2709 ms** (**#2230**). Jump page 2 **480 ms**. Jump page 150 **1355 ms** (landed on 148). Markup on page 150 **267 ms**. Heap 155/173 MB at open → 168/198 MB after markup. No new issue.

Evidence `qa-evidence` `ea3ea0922` `evidence/audit-large-1737/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7675629030).

### 16:30 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1737-1630/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2496 ms**, ready **2543 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7675983131) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7675983123) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7675983636) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7675983130) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7675983985) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7675983973) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7675983991) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7675983983). Evidence `qa-evidence` `96f279c80`. Next ticks ~16:52, 17:15 cycle retests, 17:37 close-out.

### 16:52 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1737-1652/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2534 ms**, ready **2583 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7676330223) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7676330235) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7676330229) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7676330214) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7676330382) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7676330384) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7676330381) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7676330370). Evidence `qa-evidence` `db77e6f91`. Next ticks ~17:15 cycle retest, 17:37 close-out.

### 17:15 UTC cycle retest (watch 14:37–17:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1737-1715/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2602 ms**, ready **2609 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7676682899) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7676682859) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7676682862) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7676682874) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7676683122) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7676683095) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7676683091) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7676683090). Evidence `qa-evidence` `331b1a18d`. Next tick ~17:37 close-out.

## End of watch 14:37–17:37 UTC (closed 2026-12-13 17:37 UTC)

Timer `survey-web-audit-watch-1737` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 16:30, 16:52, 17:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2515 ms; Ctrl-wheel 284 ms to 303%; Ctrl+= 761% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2581 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 39 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1920 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 1355 ms; markup 267 ms; 168/198 MB | First canvas 2651 ms | **#2230** |

Last retest 17:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `331b1a18d`. Next watch starts 2026-12-13 17:37 UTC.

## Watch 17:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 14:37–17:37. Timer `survey-web-audit-watch-2037` (`sub_9ca9a8db-b05c-4e19-b156-1a0aa850b10d`) until **20:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2557 / 2604 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **272 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1267 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 628 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 573 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 625 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 585 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **712%**, Ctrl-wheel 96→**303%** in 275 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 296 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `74670e419` `evidence/audit-parity-2037/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7677035614) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7677035627).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (18:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2557 / 2632 ms**. Layers 502 ms. Search “Interactive” 389 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 389 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `9a8d0dee4` `evidence/audit-compete-2037/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7677377712) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7677377686) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7677377638) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7677377741) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7677377956) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7677377930).

### Probe 3 — keyboard shortcuts and power-user flow (18:22 UTC)

Live Nightly 5173. Open **2534 / 2629 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **25 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 25 ms |
| Ctrl+/ | none | Same cheat sheet 379 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `c70e6c6a0` `evidence/audit-kbd-2037/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7677731693) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7677731685).

### Probe 4 — empty, error, and loading states (18:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1922 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1957 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `905716d3a` `evidence/audit-empty-2037/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7678115569) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7678115567) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7678115636).

### Probe 5 — 220-page PDF (19:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=_audit-220.pdf`. First canvas **2647 ms**, ready **2705 ms** (**#2230**). Jump page 2 **478 ms**. Jump page 150 **1017 ms** (landed on 148). Markup on page 150 **266 ms**. Heap 155/173 MB at open → 167/198 MB after markup. No new issue.

Evidence `qa-evidence` `724313ef6` `evidence/audit-large-2037/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7678460389).

### 19:30 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2037-1930/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2574 ms**, ready **2581 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7678863682) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7678863573) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7678863568) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7678863579) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7678863953) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7678863972) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7678863984) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7678864008). Evidence `qa-evidence` `93950b82d`. Next ticks ~19:52, 20:15 cycle retests, 20:37 close-out.

### 19:52 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2037-1952/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2491 ms**, ready **2537 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7679249043) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7679249052) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7679249035) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7679249050) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7679249229) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7679249228) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7679249218) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7679249235). Evidence `qa-evidence` `f412650e1`. Next ticks ~20:15 cycle retest, 20:37 close-out.

### 20:15 UTC cycle retest (watch 17:37–20:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2037-2015/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2564 ms**, ready **2611 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7679587582) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7679587561) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7679587559) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7679587567) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7679587777) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7679587782) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7679587788) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7679587905). Evidence `qa-evidence` `d94c82217`. Next tick ~20:37 close-out.

## End of watch 17:37–20:37 UTC (closed 2026-12-13 20:37 UTC)

Timer `survey-web-audit-watch-2037` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 19:30, 19:52, 20:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2557 ms; Ctrl-wheel 275 ms to 303%; Ctrl+= 712% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2557 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 25 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1922 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 1017 ms; markup 266 ms; 167/198 MB | First canvas 2647 ms | **#2230** |

Last retest 20:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `d94c82217`. Next watch starts 2026-12-13 20:37 UTC.

## Watch 20:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 17:37–20:37. Timer `survey-web-audit-watch-2337` (`sub_bd934b79-db4d-4eeb-8296-749bb2741d9c`) until **23:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2572 / 2640 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **273 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1275 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 616 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 585 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 623 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 578 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 9 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **716%**, Ctrl-wheel 96→**303%** in 261 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 301 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `669681684` `evidence/audit-parity-2337/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7679943599) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7679943614).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (21:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2554 / 2653 ms**. Layers 519 ms. Search “Interactive” 395 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 395 ms | Weaker than Bluebeam |
| Compare | Compare + Overlay | Layers for variations | None in aria/Share | **#2142** |

Evidence `qa-evidence` `77a766114` `evidence/audit-compete-2337/`. Comments [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7680276733) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7680276701) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7680276695) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7680276742) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7680276913) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7680276930).

### Probe 3 — keyboard shortcuts and power-user flow (21:22 UTC)

Live Nightly 5173. Open **2521 / 2568 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **23 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 23 ms |
| Ctrl+/ | none | Same cheat sheet 373 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `b6fb8b768` `evidence/audit-kbd-2337/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7680625341) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7680625343).

### Probe 4 — empty, error, and loading states (21:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **2179 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1932 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `447b6dbc4` `evidence/audit-empty-2337/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7680981185) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7680981203) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7680981192).

### Probe 5 — 220-page PDF (22:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=_audit-220.pdf`. First canvas **2531 ms**, ready **2680 ms** (**#2230**). Jump page 2 **481 ms**. Jump page 150 **989 ms** (landed on 148; under 1 s this tick). Markup on page 150 **267 ms**. Heap 154/171 MB at open → 168/197 MB after markup. No new issue.

Evidence `qa-evidence` `4fc383382` `evidence/audit-large-2337/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7681347444).

### 22:30 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2337-2230/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2531 ms**, ready **2578 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7681700945) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7681700924) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7681700931) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7681700927) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7681701104) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7681701093) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7681701103) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7681701139). Evidence `qa-evidence` `892c4f8c3`. Next ticks ~22:52, 23:15 cycle retests, 23:37 close-out.

### 22:52 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2337-2252/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2476 ms**, ready **2524 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7682048355) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7682048363) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7682048386) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7682048387) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7682048596) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7682048595) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7682048586) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7682048585). Evidence `qa-evidence` `c63e4a68b`. Next ticks ~23:15 cycle retest, 23:37 close-out.

### 23:15 UTC cycle retest (watch 20:37–23:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2337-2315/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2577 ms**, ready **2585 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **28 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7682394876) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7682394899) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7682394885) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7682394884) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7682395132) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7682395137) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7682395149) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7682395146). Evidence `qa-evidence` `aa1a47250`. Next tick 23:37 close-out.

## End of watch 20:37–23:37 UTC (closed 2026-12-13 23:37 UTC)

Timer `survey-web-audit-watch-2337` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 22:30, 22:52, 23:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2572 ms; Ctrl-wheel 261 ms to 303%; Ctrl+= 716% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2554 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 23 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 2179 ms; editor 1932 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 989 ms; markup 267 ms; 154→168 MB | First canvas 2531 ms | **#2230** |

Last retest 23:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `aa1a47250`. Next watch starts 2026-12-13 23:37 UTC.

## Watch 23:37 UTC 2026-12-13 (24/7 continuation)

Started after close of 20:37–23:37. Timer `survey-web-audit-watch-0237` (`sub_4b1a6a49-cdd7-4e48-93b0-9adf51f4730d`) until **02:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2503 / 2551 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **260 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1263 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 614 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 588 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 626 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 598 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **789%**, Ctrl-wheel 96→**303%** in 260 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 292 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `76bb3742a` `evidence/audit-parity-0237/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7682737651) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7682737669).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (00:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2474 / 2573 ms**. Layers 506 ms. Search “Interactive” 397 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 397 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `6a541180e` `evidence/audit-compete-0237/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7683071031) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7683071056) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7683071051) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7683071073) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7683071300) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7683071352).

### Probe 3 — keyboard shortcuts and power-user flow (00:22 UTC)

Live Nightly 5173. Open **2516 / 2591 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **24 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 24 ms |
| Ctrl+/ | none | Same cheat sheet 377 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `6b1b3c391` `evidence/audit-kbd-0237/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7683502852) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7683502844).

### Probe 4 — empty, error, and loading states (00:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1966 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1980 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `8d6936d82` `evidence/audit-empty-0237/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7683881908) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7683881896) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7683881894).

### Probe 5 — 220-page PDF (01:07 UTC)

Throwaway `_audit-220.pdf` via `?testPdf=_audit-220.pdf`. First canvas **2646 ms**, ready **2704 ms** (**#2230**). Jump page 2 **510 ms**. Jump page 150 **1007 ms** (landed on 148; over 1 s this tick). Markup on page 150 **267 ms**. Heap 154/172 MB at open → 167/197 MB after markup. No new issue.

Evidence `qa-evidence` `9ddf7552c` `evidence/audit-large-0237/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7684241290).

### 01:30 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0237-0130/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2551 ms**, ready **2600 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7684615321) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7684615320) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7684615316) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7684615328) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7684615554) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7684615561) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7684615569) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7684615567). Evidence `qa-evidence` `e3c9eea7d`. Next ticks ~01:52, 02:15 cycle retests, 02:37 close-out.

### 01:52 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0237-0152/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2543 ms**, ready **2593 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7684985070) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7684985124) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7684985071) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7684985075) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7684985324) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7684985334) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7684985336) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7684985333). Evidence `qa-evidence` `ae3ee5369`. Next ticks ~02:15 cycle retest, 02:37 close-out.

### 02:15 UTC cycle retest (watch 23:37–02:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0237-0215/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2539 ms**, ready **2587 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7685356043) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7685356062) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7685356072) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7685356063) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7685356233) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7685356234) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7685356230) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7685356232). Evidence `qa-evidence` `0658962b9`. Next tick 02:37 close-out.

## End of watch 23:37–02:37 UTC (closed 2026-12-14 02:37 UTC)

Timer `survey-web-audit-watch-0237` unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 01:30, 01:52, 02:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2503 ms; Ctrl-wheel 260 ms to 303%; Ctrl+= 789% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2474 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 24 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1966 ms; editor 1980 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 1007 ms; markup 267 ms; 154→167 MB | First canvas 2646 ms | **#2230** |

Last retest 02:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `0658962b9`. Next watch starts 2026-12-14 02:37 UTC.

## Watch 02:37 UTC 2026-12-14 (24/7 continuation)

Started after close of 23:37–02:37. Timer `survey-web-audit-watch-0537` (`sub_888c08c4-55e0-42f1-b1f3-94b4cec7095c`) until **05:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2531 / 2580 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **262 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1265 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 633 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 573 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 629 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 594 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **765%**, Ctrl-wheel 96→**303%** in 286 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 301 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `0c2884d9c` `evidence/audit-parity-0537/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7685739138) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7685739149).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (03:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2527 / 2602 ms**. Layers 511 ms. Search “Interactive” 386 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 386 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `8da1a6982` `evidence/audit-compete-0537/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7686109611) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7686109651) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7686109605) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7686109615) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7686109852) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7686109823).

### Probe 3 — keyboard shortcuts and power-user flow (03:22 UTC)

Live Nightly 5173. Open **2570 / 2616 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **24 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 24 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `c6e37f795` `evidence/audit-kbd-0537/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7686491940) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7686491952).

### Probe 4 — empty, error, and loading states (03:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1956 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1899 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `dd249fad8` `evidence/audit-empty-0537/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7686881034) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7686881031) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7686881002).

### Probe 5 — 220-page throwaway PDF (04:07 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **2516 ms**, ready **2666 ms** (**#2230**). Jump page 2 **498 ms** (landed page 1). Jump page 150 **1041 ms** (landed page 148). Markup page 150 **268 ms**. Heap 145 → 162 → 171 MB. No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 2516 | 145 MB |
| ready | 2666 | — |
| jump page 2 | 498 | — |
| jump page 150 | 1041 | 162 MB |
| markup page 150 | 268 | 171 MB |

Evidence `qa-evidence` `3cf8c968b` `evidence/audit-large-0537/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7687243453).

### 04:30 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0537-0430/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2553 ms**, ready **2599 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7687640086) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7687640093) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7687640123) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7687640090) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7687640329) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7687640373) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7687640326) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7687640333). Evidence `qa-evidence` `1cd53670e`. Next ticks ~04:52, 05:15 cycle retests, 05:37 close-out.

### 04:52 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0537-0452/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2548 ms**, ready **2620 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7688019542) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7688019553) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7688019538) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7688019546) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7688019719) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7688019715) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7688019721) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7688019725). Evidence `qa-evidence` `86d956f89`. Next ticks ~05:15 cycle retest, 05:37 close-out.

### 05:15 UTC cycle retest (watch 02:37–05:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0537-0515/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2548 ms**, ready **2595 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **23 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7688413172) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7688413183) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7688413190) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7688413192) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7688413440) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7688413451) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7688413452) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7688413445). Evidence `qa-evidence` `abefe6c6b`. Next tick 05:37 close-out.

## End of watch 02:37–05:37 UTC (closed 2026-12-14 05:37 UTC)

Timer `survey-web-audit-watch-0537` (`sub_888c08c4-55e0-42f1-b1f3-94b4cec7095c`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 04:30, 04:52, 05:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2531 ms; Ctrl-wheel 286 ms to 303%; Ctrl+= 765% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2527 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 24 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1956 ms; editor 1899 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 1041 ms; markup 268 ms; 145→171 MB | First canvas 2516 ms | **#2230** |

Last retest 05:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `abefe6c6b`. Next watch starts 2026-12-14 05:37 UTC.

## Watch 05:37 UTC 2026-12-14 (24/7 continuation)

Started after close of 02:37–05:37. Timer `survey-web-audit-watch-0837` (`sub_151ef513-0787-4759-8a47-2d51f6917864`) until **08:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2514 / 2562 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **280 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1276 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 617 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 571 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 623 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 595 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **758%**, Ctrl-wheel 96→**303%** in 271 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 304 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `7a01e7cee` `evidence/audit-parity-0837/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7688832804) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7688832802).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (06:00 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **2532 / 2610 ms**. Layers 507 ms. Search “Interactive” 389 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 389 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `063c5beb3` `evidence/audit-compete-0837/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7689273180) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7689273189) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7689273190) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7689273160) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7689273585) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7689273594).

### Probe 3 — keyboard shortcuts and power-user flow (06:22 UTC)

Live Nightly 5173. Open **2585 / 2679 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **23 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 23 ms |
| Ctrl+/ | none | Same cheat sheet 377 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `9ec86fbb3` `evidence/audit-kbd-0837/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7689685934) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7689685924).

### Probe 4 — empty, error, and loading states (06:45 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1992 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Editor open **1975 ms**. Upload waits ~5.2 s are script file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `59e8c0420` `evidence/audit-empty-0837/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7690140722) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7690140688) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7690140677).

### Probe 5 — 220-page throwaway PDF (07:07 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **2525 ms**, ready **2673 ms** (**#2230**). Jump page 2 **486 ms** (landed page 1). Jump page 150 **1005 ms** (landed page 148). Markup page 150 **268 ms**. Heap 145 → 161 → 171 MB. No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 2525 | 145 MB |
| ready | 2673 | — |
| jump page 2 | 486 | — |
| jump page 150 | 1005 | 161 MB |
| markup page 150 | 268 | 171 MB |

Evidence `qa-evidence` `c7a9df878` `evidence/audit-large-0837/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7690587045).

### 07:30 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0837-0730/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2584 ms**, ready **2607 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7691056321) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7691056335) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7691056296) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7691056289) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7691056620) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7691056651) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7691056645) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7691056654). Evidence `qa-evidence` `d8b7bec0b`. Next ticks ~07:52, 08:15 cycle retests, 08:37 close-out.

### 07:52 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0837-0752/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2526 ms**, ready **2575 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7691535001) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7691534988) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7691534999) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7691535063) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7691535316) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7691535321) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7691535341) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7691535317). Evidence `qa-evidence` `c4ed2efda`. Next ticks ~08:15 cycle retest, 08:37 close-out.

### 08:15 UTC cycle retest (watch 05:37–08:37)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0837-0815/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2562 ms**, ready **2661 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **28 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7692036290) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7692036319) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7692036337) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7692036310) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7692036758) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7692036762) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7692036763) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7692036741). Evidence `qa-evidence` `d62bdb567`. Next tick 08:37 close-out.

## End of watch 05:37–08:37 UTC (closed 2026-12-14 08:37 UTC)

Timer `survey-web-audit-watch-0837` (`sub_151ef513-0787-4759-8a47-2d51f6917864`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 07:30, 07:52, 08:15.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2514 ms; Ctrl-wheel 271 ms to 303%; Ctrl+= 758% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 2532 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 23 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1992 ms; editor 1975 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 2.7 s; jump 150 1005 ms; markup 268 ms; 145→171 MB | First canvas 2525 ms | **#2230** |

Last retest 08:15 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `d62bdb567`. Next watch starts 2026-12-14 08:37 UTC.

## Watch 08:37 UTC 2026-12-14 (24/7 continuation)

Started after close of 05:37–08:37. Timer `survey-web-audit-watch-1137` (`sub_12f51654-9379-46f2-ab83-25a78a6981db`) until **11:37 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **2493 / 2588 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **266 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1277 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 628 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 572 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 632 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 607 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **771%**, Ctrl-wheel 96→**303%** in 257 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 295 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `6f3e8ac7c` `evidence/audit-parity-1137/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7692562518) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7692562516).

## End of watch 08:37–11:37 UTC (closed late 2026-12-18 08:15 UTC)

Timer `survey-web-audit-watch-1137` (`sub_12f51654-9379-46f2-ab83-25a78a6981db`) unsubscribed after 255 unprocessed deliveries. Agent went dormant after Probe 1 (2026-12-14 08:37). Probes 2–5 and cycle retests 10:30 / 10:52 / 11:15 did not run. No product code. No new issues this watch.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 2493/2588 ms; Ctrl-wheel 257 ms to 303%; Ctrl+= 771% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Not run (agent dormant) | — | — |
| 3 Keyboard | Not run (agent dormant) | — | — |
| 4 Empty/error/loading | Not run (agent dormant) | — | — |
| 5 220-page PDF | Not run (agent dormant) | — | — |

Last live data: Probe 1 2026-12-14. Standing still-open from prior watch: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198** **#2110** **#2178**. Evidence `qa-evidence` `6f3e8ac7c`. Next watch starts 2026-12-18 08:15 UTC.

## Watch 08:15 UTC 2026-12-18 (24/7 continuation)

Started after late close of 08:37–11:37. Timer `survey-web-audit-watch-1115` (`sub_5eba4297-066c-448d-93a7-45bec079e5bf`) until **11:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **4558 / 4594 ms** (slower than the ~2.5 s cluster on 2026-12-14; still **#2230**). Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **272 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1373 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 646 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 613 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 669 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 699 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 3 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **786%**, Ctrl-wheel 96→**303%** in 267 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 311 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `448b5d1d0` `evidence/audit-parity-1115/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7834682211) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7834682222).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (08:38 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **4666 / 4689 ms**. Layers 521 ms. Search “Interactive” 394 ms. Library-rail 3304 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 394 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `b4b4a9e92` `evidence/audit-compete-1115/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7835183806) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7835183763) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7835183735) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7835183723) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7835184104) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7835184103).

### Probe 3 — keyboard shortcuts and power-user flow (09:00 UTC)

Live Nightly 5173. Open **4228 / 4236 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **37 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 37 ms |
| Ctrl+/ | none | Same cheat sheet 381 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `aee4656e9` `evidence/audit-kbd-1115/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7835655818) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7835655903).

### Probe 4 — empty, error, and loading states (09:23 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1978 ms**. Editor open **2500 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Upload waits ~5.2 s are file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `155229906` `evidence/audit-empty-1115/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7836181969) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7836181978).

### Probe 5 — 220-page throwaway PDF (09:45 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **4271 ms**, ready **4436 ms** (**#2230**). Jump page 2 **652 ms** (landed page 1). Jump page 150 **1038 ms** (landed page 148). Markup page 150 **269 ms**. Heap used 156 → 152 → 160 MB (total 173 → 195 MB). No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 4271 | 156 MB |
| ready | 4436 | — |
| jump page 2 | 652 | — |
| jump page 150 | 1038 | 152 MB |
| markup page 150 | 269 | 160 MB |

Evidence `qa-evidence` `c03e6c472` `evidence/audit-large-1115/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7836664353). Next ticks ~10:07 / 10:30 / 10:52 cycle retests, 11:15 close-out.

### 10:07 UTC cycle retest (watch 08:15–11:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1115-1007/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3678 ms**, ready **3801 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **35 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7837212195) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7837212194) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7837212191) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7837212201) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7837212574) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7837212562) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7837212570) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7837212567). Evidence `qa-evidence` `46e0b63bf`. Next ticks ~10:30, 10:52 cycle retests, 11:15 close-out.

### 10:30 UTC cycle retest (watch 08:15–11:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1115-1030/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3602 ms**, ready **3709 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **36 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7837733146) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7837733120) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7837733147) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7837733112) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7837733428) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7837733444) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7837733449) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7837733425). Evidence `qa-evidence` `6613ee4fa`. Next ticks ~10:52 cycle retest, 11:15 close-out.

### 10:52 UTC cycle retest (watch 08:15–11:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1115-1052/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **4139 ms**, ready **4149 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **30 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7838226772) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7838226786) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7838226764) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7838226770) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7838227005) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7838227017) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7838227027) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7838226993). Evidence `qa-evidence` `e56f57fd6`. Next tick 11:15 close-out.

## End of watch 08:15–11:15 UTC (closed 2026-12-18 11:15 UTC)

Timer `survey-web-audit-watch-1115` (`sub_5eba4297-066c-448d-93a7-45bec079e5bf`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 10:07, 10:30, 10:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 4558/4594 ms; Ctrl-wheel 267 ms to 303%; Ctrl+= 786% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 4666 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 37 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1978 ms; editor 2500 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 4.4 s; jump 150 1038 ms; markup 269 ms; 156→160 MB | First canvas 4271 ms | **#2230** |

Last retest 10:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `e56f57fd6`. Next watch starts 2026-12-18 11:15 UTC.

## Watch 11:15 UTC 2026-12-18 (24/7 continuation)

Started after close of 08:15–11:15. Timer `survey-web-audit-watch-1415` (`sub_ed46440e-6978-403c-be10-8528241ff176`) until **14:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **4131 / 4141 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **281 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1403 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 685 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 633 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 674 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 680 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 12 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **832%**, Ctrl-wheel 96→**303%** in 274 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 323 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `3c2de90f7` `evidence/audit-parity-1415/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7838756801) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7838756850).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (11:38 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **4092 / 4147 ms**. Layers 526 ms. Search “Interactive” 396 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 396 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `b28198d25` `evidence/audit-compete-1415/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7839238174) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7839238233) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7839238142) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7839238172) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7839238498) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7839238483).

### Probe 3 — keyboard shortcuts and power-user flow (12:00 UTC)

Live Nightly 5173. Open **4221 / 4259 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **33 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 33 ms |
| Ctrl+/ | none | Same cheat sheet 391 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `b11d5da73` `evidence/audit-kbd-1415/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7839736449) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7839737632).

### Probe 4 — empty, error, and loading states (12:23 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1889 ms**. Editor open **2551 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Upload waits ~5.2 s are file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `48675f441` `evidence/audit-empty-1415/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7840255419) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7840255415).

### Probe 5 — 220-page throwaway PDF (12:45 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **3695 ms**, ready **3747 ms** (**#2230**). Jump page 2 **551 ms** (landed page 1). Jump page 150 **1249 ms** (landed page 148). Markup page 150 **273 ms**. Heap used 146 → 169 → 174 MB (total 175 → 208 MB). No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 3695 | 146 MB |
| ready | 3747 | — |
| jump page 2 | 551 | — |
| jump page 150 | 1249 | 169 MB |
| markup page 150 | 273 | 174 MB |

Evidence `qa-evidence` `c5d7d8bd4` `evidence/audit-large-1415/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7840754259). Next ticks ~13:07 / 13:30 / 13:52 cycle retests, 14:15 close-out.

### 13:07 UTC cycle retest (watch 11:15–14:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1415-1307/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3125 ms**, ready **3216 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **30 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7841286397) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7841286398) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7841286364) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7841286402) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7841286655) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7841286672) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7841286659) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7841286681). Evidence `qa-evidence` `419b63f21`. Next ticks ~13:30, 13:52 cycle retests, 14:15 close-out.

### 13:30 UTC cycle retest (watch 11:15–14:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1415-1330/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3662 ms**, ready **3718 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **35 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7841841909) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7841841931) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7841841904) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7841841910) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7841842192) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7841842230) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7841842224) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7841842202). Evidence `qa-evidence` `c6a91964a`. Next ticks ~13:52 cycle retest, 14:15 close-out.

### 13:52 UTC cycle retest (watch 11:15–14:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1415-1352/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3166 ms**, ready **3298 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **34 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7842404695) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7842404656) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7842404672) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7842404678) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7842404947) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7842404951) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7842404983) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7842404978). Evidence `qa-evidence` `ee819c85b`. Next tick 14:15 close-out.

## End of watch 11:15–14:15 UTC (closed 2026-12-18 14:15 UTC)

Timer `survey-web-audit-watch-1415` (`sub_ed46440e-6978-403c-be10-8528241ff176`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 13:07, 13:30, 13:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 4131/4141 ms; Ctrl-wheel 274 ms to 303%; Ctrl+= 832% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 4092/4147 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 33 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1889 ms; editor 2551 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.7 s; jump 150 1249 ms; markup 273 ms; 146→174 MB | First canvas 3695 ms | **#2230** |

Last retest 13:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `ee819c85b`. Next watch starts 2026-12-18 14:15 UTC.

## Watch 14:15 UTC 2026-12-18 (24/7 continuation)

Started after close of 11:15–14:15. Timer `survey-web-audit-watch-1715` (`sub_62cf449d-c926-4e7c-80f0-d699df8f2a67`) until **17:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3724 / 3838 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **299 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1364 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 690 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 612 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 653 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 650 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 6 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **850%**, Ctrl-wheel 96→**303%** in 261 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 318 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `dd1f371f1` `evidence/audit-parity-1715/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7842979981) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7842979924).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (14:38 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3332 / 3450 ms**. Layers 531 ms. Search “Interactive” 398 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 398 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `730a8a17e` `evidence/audit-compete-1715/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7843645130) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7843645171) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7843645147) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7843645157) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7843645510) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7843645464).

### Probe 3 — keyboard shortcuts and power-user flow (15:00 UTC)

Live Nightly 5173. Open **3747 / 3782 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **31 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 31 ms |
| Ctrl+/ | none | Same cheat sheet 394 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `c660ae96a` `evidence/audit-kbd-1715/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7844232349) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7844232363).

### Probe 4 — empty, error, and loading states (15:22 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **2026 ms**. Editor open **2564 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | still land on Templates empty, not Documents | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Upload waits ~5.2 s are file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `676bb4904` `evidence/audit-empty-1715/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7844816574) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7844816571).

### Probe 5 — 220-page throwaway PDF (15:45 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **3755 ms**, ready **3877 ms** (**#2230**). Jump page 2 **851 ms** (landed page 1). Jump page 150 **1076 ms** (landed page 148). Markup page 150 **274 ms**. Heap used 155 → 170 → 175 MB (total 173 → 209 MB). No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 3755 | 155 MB |
| ready | 3877 | — |
| jump page 2 | 851 | — |
| jump page 150 | 1076 | 170 MB |
| markup page 150 | 274 | 175 MB |

Evidence `qa-evidence` `8072047d0` `evidence/audit-large-1715/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7845427812). Next ticks ~16:07 / 16:30 / 16:52 cycle retests, 17:15 close-out.

### 16:07 UTC cycle retest (watch 14:15–17:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1715-1607/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3145 ms**, ready **3264 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **31 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7846005938) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7846005887) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7846005854) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7846005877) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7846006225) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7846006226) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7846006252) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7846006240). Evidence `qa-evidence` `096f7de0b`. Next ticks ~16:30, 16:52 cycle retests, 17:15 close-out.

### 16:30 UTC cycle retest (watch 14:15–17:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1715-1630/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3682 ms**, ready **3705 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **35 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7846644196) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7846644218) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7846644191) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7846644171) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7846644528) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7846644538) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7846644515) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7846644534). Evidence `qa-evidence` `50ee34f67`. Next ticks ~16:52 cycle retest, 17:15 close-out.

### 16:52 UTC cycle retest (watch 14:15–17:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1715-1652/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3153 ms**, ready **3269 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7847276139) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7847276176) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7847276181) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7847276180) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7847276585) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7847276560) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7847276558) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7847276569). Evidence `qa-evidence` `49d7f9c6e`. Next tick 17:15 close-out.

## End of watch 14:15–17:15 UTC (closed 2026-12-18 17:15 UTC)

Timer `survey-web-audit-watch-1715` (`sub_62cf449d-c926-4e7c-80f0-d699df8f2a67`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 16:07, 16:30, 16:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3724/3838 ms; Ctrl-wheel 261 ms to 303%; Ctrl+= 850% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3332/3450 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 31 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 2026 ms; editor 2564 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.8 s; jump 150 1076 ms; markup 274 ms; 155→175 MB | First canvas 3755 ms | **#2230** |

Last retest 16:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `49d7f9c6e`. Next watch starts 2026-12-18 17:15 UTC.

## Watch 17:15 UTC 2026-12-18 (24/7 continuation)

Started after close of 14:15–17:15. Timer `survey-web-audit-watch-2015` (`sub_db85b306-6499-40f8-8235-f1cf6d757b0d`) until **20:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3562 / 3590 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **276 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1453 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 704 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 629 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 669 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 660 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **759%**, Ctrl-wheel 96→**303%** in 289 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 315 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `7336d10d2` `evidence/audit-parity-2015/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7847857808) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7847857786).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (17:38 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3088 / 3187 ms**. Layers 555 ms. Search “Interactive” 411 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 411 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `8b6257107` `evidence/audit-compete-2015/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7848445824) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7848445849) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7848445852) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7848445841) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7848446206) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7848446190).

### Probe 3 — keyboard shortcuts and power-user flow (18:00 UTC)

Live Nightly 5173. Open **3278 / 3400 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **32 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 32 ms |
| Ctrl+/ | none | Same cheat sheet 382 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `68160d686` `evidence/audit-kbd-2015/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7849010775) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7849010764).

### Probe 4 — empty, error, and loading states (18:22 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1936 ms**. Editor open **1930 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | dumped blank this tick (same first-paint flake; not Documents) | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Upload waits ~5.2 s are file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `d2fc01469` `evidence/audit-empty-2015/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7849593180) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7849593184).

### Probe 5 — 220-page throwaway PDF (18:45 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **3249 ms**, ready **3426 ms** (**#2230**). Jump page 2 **510 ms** (landed page 1). Jump page 150 **1433 ms** (landed page 148). Markup page 150 **273 ms**. Heap used 154 → 157 → 168 MB (total 171 → 184 → 198 MB). No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 3249 | 154 MB |
| ready | 3426 | — |
| jump page 2 | 510 | — |
| jump page 150 | 1433 | 157 MB |
| markup page 150 | 273 | 168 MB |

Evidence `qa-evidence` `aba78a7e6` `evidence/audit-large-2015/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7850079076). Next ticks ~19:07 / 19:30 / 19:52 cycle retests, 20:15 close-out.

### 19:07 UTC cycle retest (watch 17:15–20:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2015-1907/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **2963 ms**, ready **2984 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7850619796) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7850619795) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7850619790) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7850619800) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7850619978) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7850619974) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7850619973) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7850619990). Evidence `qa-evidence` `6e5d8563d`. Next ticks ~19:30 / 19:52 cycle retests, 20:15 close-out.

### 19:30 UTC cycle retest (watch 17:15–20:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2015-1930/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3523 ms**, ready **3530 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7851177675) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7851177696) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7851177700) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7851177687) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7851178051) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7851178067) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7851178070) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7851178053). Evidence `qa-evidence` `0449f8dd0`. Next ticks ~19:52 cycle retest, 20:15 close-out.

### 19:52 UTC cycle retest (watch 17:15–20:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2015-1952/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3622 ms**, ready **3719 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7851690057) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7851690061) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7851690048) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7851690037) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7851690381) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7851690375) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7851690456) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7851690395). Evidence `qa-evidence` `57fa1d556`. Next tick 20:15 close-out.

## End of watch 17:15–20:15 UTC (closed 2026-12-18 20:15 UTC)

Timer `survey-web-audit-watch-2015` (`sub_db85b306-6499-40f8-8235-f1cf6d757b0d`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 19:07, 19:30, 19:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3562/3590 ms; Ctrl-wheel 289 ms to 303%; Ctrl+= 759% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3088/3187 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 32 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1936 ms; editor 1930 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.4 s; jump 150 1433 ms; markup 273 ms; 154→168 MB | First canvas 3249 ms | **#2230** |

Last retest 19:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `57fa1d556`. Next watch starts 2026-12-18 20:15 UTC.

## Watch 20:15 UTC 2026-12-18 (24/7 continuation)

Started after close of 17:15–20:15. Timer `survey-web-audit-watch-2315` (`sub_9a0da6d4-b5bf-43fb-8162-507df289f31c`) until **23:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3503 / 3511 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **263 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1286 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 633 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 584 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 630 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 604 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **796%**, Ctrl-wheel 96→**303%** in 289 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 298 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `eaea13859` `evidence/audit-parity-2315/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7852179833) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7852179802).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (20:38 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3523 / 3530 ms**. Layers 528 ms. Search “Interactive” 381 ms. Library-rail 3304 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Feature | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 381 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `4c2f4856a` `evidence/audit-compete-2315/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7852702502) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7852702549) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7852702534) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7852702535) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7852702862) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7852702884).

### Probe 3 — keyboard shortcuts and power-user flow (21:00 UTC)

Live Nightly 5173. Open **3579 / 3674 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **41 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 41 ms |
| Ctrl+/ | none | Same cheat sheet 377 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `e0f3d78f4` `evidence/audit-kbd-2315/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7853238191) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7853240038).

### Probe 4 — empty, error, and loading states (21:22 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **2464 ms**. Editor open **1926 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | NIGHTLY / blank this tick (not Documents) | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Upload waits ~5.2 s are file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `3fd42bfc7` `evidence/audit-empty-2315/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7853743731) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7853743717).

### Probe 5 — 220-page throwaway PDF (21:45 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **3728 ms**, ready **3894 ms** (**#2230**). Jump page 2 **608 ms** (landed page 1). Jump page 150 **988 ms** (landed page 148). Markup page 150 **264 ms**. Heap used 151 → 154 → 165 MB (total 174 → 196 → 211 MB). No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 3728 | 151 MB |
| ready | 3894 | — |
| jump page 2 | 608 | — |
| jump page 150 | 988 | 154 MB |
| markup page 150 | 264 | 165 MB |

Evidence `qa-evidence` `7a43c610e` `evidence/audit-large-2315/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7854225480). Next ticks ~22:07 / 22:30 / 22:52 cycle retests, 23:15 close-out.

### 22:07 UTC cycle retest (watch 20:15–23:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2315-2207/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3219 ms**, ready **3343 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **24 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7854688827) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7854688822) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7854688843) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7854688825) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7854689068) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7854689050) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7854689080) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7854689087). Evidence `qa-evidence` `25b99dd77`. Next ticks ~22:30 / 22:52 cycle retests, 23:15 close-out.

### 22:30 UTC cycle retest (watch 20:15–23:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2315-2230/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3093 ms**, ready **3174 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **25 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7855152564) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7855152573) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7855152568) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7855152570) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7855152837) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7855152808) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7855152813) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7855152814). Evidence `qa-evidence` `afa95ad1e`. Next ticks ~22:52 cycle retest, 23:15 close-out.

### 22:52 UTC cycle retest (watch 20:15–23:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2315-2252/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3231 ms**, ready **3359 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **27 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7855638755) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7855638743) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7855638716) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7855638727) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7855638956) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7855638945) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7855638947) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7855638937). Evidence `qa-evidence` `2d7469a23`. Next tick 23:15 close-out.

## End of watch 20:15–23:15 UTC (closed 2026-12-18 23:15 UTC)

Timer `survey-web-audit-watch-2315` (`sub_9a0da6d4-b5bf-43fb-8162-507df289f31c`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 22:07, 22:30, 22:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3503/3511 ms; Ctrl-wheel 289 ms to 303%; Ctrl+= 796% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3523/3530 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 41 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 2464 ms; editor 1926 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.9 s; jump 150 988 ms; markup 264 ms; 151→165 MB | First canvas 3728 ms | **#2230** |

Last retest 22:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `2d7469a23`. Next watch starts 2026-12-18 23:15 UTC.

## Watch 23:15 UTC 2026-12-18 (24/7 continuation)

Started after close of 20:15–23:15. Timer `survey-web-audit-watch-0215` (`sub_7a110149-1902-43a2-8d83-906cc243bf4d`) until **02:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3833 / 3928 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **266 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1319 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 663 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 582 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 646 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 592 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 5 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **751%**, Ctrl-wheel 96→**303%** in 275 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 301 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `40d2dd1b2` `evidence/audit-parity-0215/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7856071279) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7856071272).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (23:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3156 / 3282 ms**. Layers 526 ms. Search “Interactive” 384 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 384 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `40ae7d29e` `evidence/audit-compete-0215/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7856455016) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7856455019) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7856455031) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7856455054) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7856455362) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7856455366).

### Probe 3 — keyboard shortcuts and power-user flow (00:00 UTC)

Live Nightly 5173. Open **3748 / 3783 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **31 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 31 ms |
| Ctrl+/ | none | Same cheat sheet 382 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `43332a2db` `evidence/audit-kbd-0215/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7856859448) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7856859446).

### Probe 4 — empty, error, and loading states (00:22 UTC)

Live Nightly 5173. Guest `/` first paint still blank (**#2139**); Continue without an account visible. After continue: Documents empty “No documents yet” (helpful). Guest home **1932 ms**. Editor open **1942 ms**.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | no — #2139 |
| Guest Documents | No documents yet | yes |
| Guest Projects | No projects yet. Create a project to group related documents. | yes |
| Guest Templates | No templates yet. Create a template to define your survey structure. | yes |
| hubPreview empty/loading/error | NIGHTLY / blank this tick (not Documents) | no |
| upload txt | “Upload takes a PDF or a photo.” | yes |
| upload png / corrupt / 65 MB | guest sign-in modal, not size/type error | no — #2178 |
| Bookmarks | No bookmarks yet. Create one to get started. | yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | yes |

Upload waits ~5.2 s are file-chooser timeouts, not product. No new issue.

Evidence `qa-evidence` `45731ae6b` `evidence/audit-empty-0215/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7857280710) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7857280713).

### Probe 5 — 220-page throwaway PDF (00:45 UTC)

Live Nightly 5173. Fixture `debug/fixtures/_audit-220.pdf` (126 KB, 220 pages). Open first canvas **3141 ms**, ready **3221 ms** (**#2230**). Jump page 2 **488 ms** (landed page 1). Jump page 150 **1122 ms** (landed page 148). Markup page 150 **265 ms**. Heap used 146 → 169 → 175 MB (total 175 → 187 → 208 MB). No new issue.

| Step | ms | Heap used |
| --- | --- | --- |
| first canvas | 3141 | 146 MB |
| ready | 3221 | — |
| jump page 2 | 488 | — |
| jump page 150 | 1122 | 169 MB |
| markup page 150 | 265 | 175 MB |

Evidence `qa-evidence` `b8100f487` `evidence/audit-large-0215/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7857699659). Next ticks ~01:07 / 01:30 / 01:52 cycle retests, 02:15 close-out.

### 01:07 UTC cycle retest (watch 23:15–02:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0215-0107/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3034 ms**, ready **3072 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **35 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7858058077) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7858058058) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7858058097) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7858058067) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7858058259) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7858058253) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7858058277) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7858058251). Evidence `qa-evidence` `0365159e5`. Next ticks ~01:30 / 01:52 cycle retests, 02:15 close-out.

### 01:30 UTC cycle retest (watch 23:15–02:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0215-0130/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3072 ms**, ready **3125 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **28 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7858399566) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7858399563) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7858399546) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7858399579) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7858399875) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7858399851) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7858399848) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7858399867). Evidence `qa-evidence` `7b694eb64`. Next ticks ~01:52 cycle retest, 02:15 close-out.

### 01:52 UTC cycle retest (watch 23:15–02:15)

Local Nightly 5173. No new issue.

| Issue | Still? | Time | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0215-0152/guest-first.png` |
| **#2230** open slowness | Yes | First canvas **3004 ms**, ready **3038 ms** | `report.json` |
| **#2142** no Compare | Yes | aria Compare/Overlay false | — |
| **#2246** see-through shortcuts | Yes | `?` **26 ms** | `sheet.png` |
| **#2162** empty Library | Yes | “My library / Categories 0” | `library.png` |
| **#2159** no dynamic stamps | Yes | stamp btn 1; no date/user tokens | `stamp.png` |
| **#2249** measure/calibrate | Yes | Measure group present; Calibrate **0** | `measure.png` |
| **#2198** no markup Status | Yes | Export list click; no Accepted/Rejected/Open | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7858784385) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7858784388) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7858784384) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7858785054) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7858785190) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7858785188) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7858785176) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7858785193). Evidence `qa-evidence` `49471de95`. Next tick 02:15 close-out.

## End of watch 23:15–02:15 UTC (closed 2026-12-19 02:15 UTC)

Timer `survey-web-audit-watch-0215` (`sub_7a110149-1902-43a2-8d83-906cc243bf4d`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 01:07, 01:30, 01:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3833/3928 ms; Ctrl-wheel 275 ms to 303%; Ctrl+= 751% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3156/3282 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 31 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1932 ms; editor 1942 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.2 s; jump 150 1122 ms; markup 265 ms; 146→175 MB | First canvas 3141 ms | **#2230** |

Last retest 01:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `49471de95`. Next watch starts 2026-12-19 02:15 UTC.

## Watch 02:15 UTC 2026-12-19 (24/7 continuation)

Started after close of 23:15–02:15. Timer `survey-web-audit-watch-0515` (`sub_ed69432e-1b38-453d-bc42-24966e33f796`) until **05:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3018 / 3052 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **275 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1288 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 638 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 593 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 633 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 594 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 3 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **788%**, Ctrl-wheel 96→**303%** in 269 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 308 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `692ebbfb1` `evidence/audit-parity-0515/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7859101001) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7859100986).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (02:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3054 / 3102 ms**. Layers 520 ms. Search “Interactive” 408 ms. Library-rail 3303 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 408 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `8b8b0ce88` `evidence/audit-compete-0515/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7859400329) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7859400443) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7859400245) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7859400240) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7859400653) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7859400710).

### Probe 3 — keyboard shortcuts and power-user flow (03:00 UTC)

Live Nightly 5173. Open **3018 / 3050 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **39 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 39 ms |
| Ctrl+/ | none | Same cheat sheet 379 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `ddba1e1db` `evidence/audit-kbd-0515/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7859703777) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7859703776).

### Probe 4 — empty / error / loading (03:22 UTC)

Live Nightly 5173. Guest first paint still blank (**#2139**). After Continue: Documents “No documents yet” in **1827 ms**. Projects “No projects yet Create a project…”. Templates “No templates yet…”. Bookmarks “No bookmarks yet.” Search no match “No matches for “ZZZ-NO-MATCH-AUDIT””. Editor open **1948 ms**. 65 MB throwaway PDF still opens sign-in modal (**#2178**). Upload waits ~5.2 s are file-chooser timeouts, not product. Hub preview empty/loading/error routes not helpful this tick (script flake / blank). No new issue.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | No — **#2139** |
| Guest Documents | No documents yet | Yes |
| Guest Projects | No projects yet Create a project… | Yes |
| Guest Templates | No templates yet… | Yes |
| Upload txt | Upload takes a PDF or a photo | Yes |
| Upload png / corrupt / 65 MB | Please sign in to upload documents | Size-limit missing — **#2178** |
| Bookmarks | No bookmarks yet | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |

Evidence `qa-evidence` `eb3b1e00a` `evidence/audit-empty-0515/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7860016816) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7860016815) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7860016812).

### Probe 5 — 220-page PDF (03:45 UTC)

Throwaway `_audit-220.pdf` (126 KB, 220 pages) on Nightly `?testPdf=_audit-220.pdf`. First canvas **3075 ms**, ready **3229 ms** (**#2230**). Jump page 2 520 ms. Jump page 150 **1093 ms** (chrome landed 148). Markup 263 ms. Heap 145→174 MB. No new issue.

| Step | Timing |
| --- | --- |
| DOMContentLoaded | 100 ms |
| First canvas | **3075 ms** |
| Ready (Pan) | **3229 ms** |
| Jump page 2 | 520 ms |
| Jump page 150 | **1093 ms** |
| Markup page 150 | 263 ms |
| Heap | 145 → 174 MB |

Evidence `qa-evidence` `7486dfdf8` `evidence/audit-large-0515/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7860290408). Next ticks ~04:07 / 04:30 / 04:52 cycle retests, 05:15 close-out.

### 04:07 UTC cycle retest (watch 02:15–05:15)

Live Nightly 5173. All eight still open. Open **2816 / 2905 ms**. `?` 26 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0515-0407/guest-first.png` |
| **#2230** open slowness | Yes | 2816 / 2905 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 26 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7860577469) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7860577477) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7860577459) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7860577473) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7860577614) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7860577618) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7860577648) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7860577621). Evidence `qa-evidence` `6575aee04`. Next ticks ~04:30 / 04:52 cycle retests, 05:15 close-out.

### 04:30 UTC cycle retest (watch 02:15–05:15)

Live Nightly 5173. All eight still open. Open **2769 / 2885 ms**. `?` 24 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0515-0430/guest-first.png` |
| **#2230** open slowness | Yes | 2769 / 2885 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 24 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7860862759) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7860862748) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7860862757) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7860862746) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7860862948) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7860862925) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7860862926) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7860862928). Evidence `qa-evidence` `4dab1fbb3`. Next ticks ~04:52 cycle retest, 05:15 close-out.

### 04:52 UTC cycle retest (watch 02:15–05:15)

Live Nightly 5173. All eight still open. Open **3077 / 3085 ms**. `?` 28 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0515-0452/guest-first.png` |
| **#2230** open slowness | Yes | 3077 / 3085 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 28 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7861136725) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7861136713) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7861136714) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7861136717) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7861136856) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7861136852) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7861136853) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7861136855). Evidence `qa-evidence` `7cd8fd1ca`. Next tick 05:15 close-out.

## End of watch 02:15–05:15 UTC (closed 2026-12-19 05:15 UTC)

Timer `survey-web-audit-watch-0515` (`sub_ed69432e-1b38-453d-bc42-24966e33f796`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 04:07, 04:30, 04:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3018/3052 ms; Ctrl-wheel 269 ms to 303%; Ctrl+= 788% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3054/3102 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 39 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1827 ms; editor 1948 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.2 s; jump 150 1093 ms; markup 263 ms; 145→174 MB | First canvas 3075 ms | **#2230** |

Last retest 04:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `7cd8fd1ca`. Next watch starts 2026-12-19 05:15 UTC.

## Watch 05:15 UTC 2026-12-19 (24/7 continuation)

Started after close of 02:15–05:15. Timer `survey-web-audit-watch-0815` (`sub_c63a2895-7567-46ab-9494-5c1e945e513c`) until **08:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3043 / 3095 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **267 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1292 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 640 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 593 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 644 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 624 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **776%**, Ctrl-wheel 96→**302%** in 260 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 301 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `94e33537c` `evidence/audit-parity-0815/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7861440865) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7861440851).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (05:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3011 / 3061 ms**. Layers 521 ms. Search “Interactive” 389 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 389 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `1ed85cbfd` `evidence/audit-compete-0815/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7861709794) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7861709800) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7861709805) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7861709795) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7861709929) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7861709930).

### Probe 3 — keyboard shortcuts and power-user flow (06:00 UTC)

Live Nightly 5173. Open **3078 / 3132 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **42 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 42 ms |
| Ctrl+/ | none | Same cheat sheet 381 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `896269e36` `evidence/audit-kbd-0815/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7861990581) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7861990641).

### Probe 4 — empty / error / loading (06:22 UTC)

Live Nightly 5173. Guest first paint still blank (**#2139**). After Continue: Documents “No documents yet” in **1938 ms**. Projects “No projects yet Create a project…”. Templates “No templates yet…”. Bookmarks “No bookmarks yet.” Search no match “No matches for “ZZZ-NO-MATCH-AUDIT””. Editor open **1933 ms**. 65 MB throwaway PDF still opens sign-in modal (**#2178**). Upload waits ~5.2 s are file-chooser timeouts, not product. Hub preview empty/loading/error routes not helpful this tick (script flake / blank). No new issue.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | No — **#2139** |
| Guest Documents | No documents yet | Yes |
| Guest Projects | No projects yet Create a project… | Yes |
| Guest Templates | No templates yet… | Yes |
| Upload txt | Upload takes a PDF or a photo | Yes |
| Upload png / corrupt / 65 MB | Please sign in to upload documents | Size-limit missing — **#2178** |
| Bookmarks | No bookmarks yet | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |

Evidence `qa-evidence` `0277565af` `evidence/audit-empty-0815/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7862312398) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7862312394) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7862312390).

### Probe 5 — 220-page PDF (06:45 UTC)

Throwaway `_audit-220.pdf` (126 KB, 220 pages) on Nightly `?testPdf=_audit-220.pdf`. First canvas **3129 ms**, ready **3202 ms** (**#2230**). Jump page 2 519 ms. Jump page 150 **1083 ms** (chrome landed 148). Markup 266 ms. Heap 146→175 MB. No new issue.

| Step | Timing |
| --- | --- |
| DOMContentLoaded | 89 ms |
| First canvas | **3129 ms** |
| Ready (Pan) | **3202 ms** |
| Jump page 2 | 519 ms |
| Jump page 150 | **1083 ms** |
| Markup page 150 | 266 ms |
| Heap | 146 → 175 MB |

Evidence `qa-evidence` `54680dc9b` `evidence/audit-large-0815/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7862580644). Next ticks ~07:07 / 07:30 / 07:52 cycle retests, 08:15 close-out.

### 07:07 UTC cycle retest (watch 05:15–08:15)

Live Nightly 5173. All eight still open. Open **2993 / 3002 ms**. `?` 28 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0815-0707/guest-first.png` |
| **#2230** open slowness | Yes | 2993 / 3002 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 28 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7862872892) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7862872895) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7862872891) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7862872902) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7862873020) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7862873033) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7862873023) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7862873026). Evidence `qa-evidence` `5b00b0ada`. Next ticks ~07:30 / 07:52 cycle retests, 08:15 close-out.

### 07:30 UTC cycle retest (watch 05:15–08:15)

Live Nightly 5173. All eight still open. Open **3025 / 3032 ms**. `?` 29 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0815-0730/guest-first.png` |
| **#2230** open slowness | Yes | 3025 / 3032 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 29 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7863164365) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7863164360) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7863164366) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7863164373) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7863164627) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7863164628) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7863164641) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7863164638). Evidence `qa-evidence` `e99b28867`. Next ticks ~07:52 cycle retest, 08:15 close-out.

### 07:52 UTC cycle retest (watch 05:15–08:15)

Live Nightly 5173. All eight still open. Open **2747 / 2835 ms**. `?` 28 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-0815-0752/guest-first.png` |
| **#2230** open slowness | Yes | 2747 / 2835 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 28 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7863448498) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7863448505) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7863448494) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7863448500) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7863448656) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7863448633) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7863448648) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7863448637). Evidence `qa-evidence` `fc3c854ca`. Next tick 08:15 close-out.

## End of watch 05:15–08:15 UTC (closed 2026-12-19 08:15 UTC)

Timer `survey-web-audit-watch-0815` (`sub_c63a2895-7567-46ab-9494-5c1e945e513c`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 07:07, 07:30, 07:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3043/3095 ms; Ctrl-wheel 260 ms to 302%; Ctrl+= 776% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3011/3061 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 42 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1938 ms; editor 1933 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.2 s; jump 150 1083 ms; markup 266 ms; 146→175 MB | First canvas 3129 ms | **#2230** |

Last retest 07:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `fc3c854ca`. Next watch starts 2026-12-19 08:15 UTC.

## Watch 08:15 UTC 2026-12-19 (24/7 continuation)

Started after close of 05:15–08:15. Timer `survey-web-audit-watch-1115` (`sub_4a048bb2-dea2-43ae-8dc9-1f79ad7d8f5b`) until **11:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3017 / 3066 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **264 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1314 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 639 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 588 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 631 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 608 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **789%**, Ctrl-wheel 96→**302%** in 252 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 303 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `ac3e219c2` `evidence/audit-parity-1115/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7863730725) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7863730728).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (08:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3026 / 3061 ms**. Layers 520 ms. Search “Interactive” 392 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 392 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `689ebc1c8` `evidence/audit-compete-1115/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7864009920) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7864009904) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7864009919) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7864009916) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7864010070) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7864010062).

### Probe 3 — keyboard shortcuts and power-user flow (09:00 UTC)

Live Nightly 5173. Open **3050 / 3070 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **28 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 28 ms |
| Ctrl+/ | none | Same cheat sheet 378 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `ae9198f9d` `evidence/audit-kbd-1115/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7864284860) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7864284886).

### Probe 4 — empty / error / loading (09:22 UTC)

Live Nightly 5173. Guest first paint still blank (**#2139**). After Continue: Documents “No documents yet” in **1884 ms**. Projects “No projects yet Create a project…”. Templates “No templates yet…”. Bookmarks “No bookmarks yet.” Search no match “No matches for “ZZZ-NO-MATCH-AUDIT””. Editor open **1974 ms**. 65 MB throwaway PDF still opens sign-in modal (**#2178**). Upload waits ~5.2 s are file-chooser timeouts, not product. Hub preview empty/loading/error routes not helpful this tick (script flake / blank). No new issue.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | No — **#2139** |
| Guest Documents | No documents yet | Yes |
| Guest Projects | No projects yet Create a project… | Yes |
| Guest Templates | No templates yet… | Yes |
| Upload txt | Upload takes a PDF or a photo | Yes |
| Upload png / corrupt / 65 MB | Please sign in to upload documents | Size-limit missing — **#2178** |
| Bookmarks | No bookmarks yet | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |

Evidence `qa-evidence` `93345a627` `evidence/audit-empty-1115/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7864583658) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7864583664) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7864583669).

### Probe 5 — 220-page PDF (09:45 UTC)

Throwaway `_audit-220.pdf` (126 KB, 220 pages) on Nightly `?testPdf=_audit-220.pdf`. First canvas **3099 ms**, ready **3196 ms** (**#2230**). Jump page 2 535 ms. Jump page 150 **977 ms** (chrome landed 148). Markup 267 ms. Heap 154→175 MB. No new issue.

| Step | Timing |
| --- | --- |
| DOMContentLoaded | 91 ms |
| First canvas | **3099 ms** |
| Ready (Pan) | **3196 ms** |
| Jump page 2 | 535 ms |
| Jump page 150 | 977 ms |
| Markup page 150 | 267 ms |
| Heap | 154 → 175 MB |

Evidence `qa-evidence` `3a7797805` `evidence/audit-large-1115/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7864862911). Next ticks ~10:07 / 10:30 / 10:52 cycle retests, 11:15 close-out.

### 10:07 UTC cycle retest (watch 08:15–11:15)

Live Nightly 5173. All eight still open. Open **2778 / 2896 ms**. `?` 27 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1115-1007/guest-first.png` |
| **#2230** open slowness | Yes | 2778 / 2896 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 27 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7865143401) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7865143427) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7865143413) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7865143402) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7865143555) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7865143569) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7865143563) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7865143568). Evidence `qa-evidence` `399940f19`. Next ticks ~10:30 / 10:52 cycle retests, 11:15 close-out.

### 10:30 UTC cycle retest (watch 08:15–11:15)

Live Nightly 5173. All eight still open. Open **3157 / 3165 ms**. `?` 29 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1115-1030/guest-first.png` |
| **#2230** open slowness | Yes | 3157 / 3165 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 29 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7865424486) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7865424492) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7865424466) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7865424477) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7865424675) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7865424673) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7865424688) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7865424659). Evidence `qa-evidence` `c9f136402`. Next ticks ~10:52 cycle retest, 11:15 close-out.

### 10:52 UTC cycle retest (watch 08:15–11:15)

Live Nightly 5173. All eight still open. Open **3018 / 3025 ms**. `?` 27 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1115-1052/guest-first.png` |
| **#2230** open slowness | Yes | 3018 / 3025 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 27 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7865710902) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7865710903) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7865710900) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7865710897) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7865711032) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7865711033) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7865711041) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7865711043). Evidence `qa-evidence` `a5f9cdf7a`. Next tick 11:15 close-out.

## End of watch 08:15–11:15 UTC (closed 2026-12-19 11:15 UTC)

Timer `survey-web-audit-watch-1115` (`sub_4a048bb2-dea2-43ae-8dc9-1f79ad7d8f5b`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 10:07, 10:30, 10:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3017/3066 ms; Ctrl-wheel 252 ms to 302%; Ctrl+= 789% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3026/3061 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 28 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1884 ms; editor 1974 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.2 s; jump 150 977 ms; markup 267 ms; 154→175 MB | First canvas 3099 ms | **#2230** |

Last retest 10:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `a5f9cdf7a`. Next watch starts 2026-12-19 11:15 UTC.

## Watch 11:15 UTC 2026-12-19 (24/7 continuation)

Started after close of 08:15–11:15. Timer `survey-web-audit-watch-1415` (`sub_abbe49d3-1466-4516-bbab-e5d595cdff7e`) until **14:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3026 / 3075 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **264 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1291 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 619 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 589 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 644 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 584 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 6 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **762%**, Ctrl-wheel 96→**303%** in 287 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 317 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `d66286649` `evidence/audit-parity-1415/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7865999888) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7865999885).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (11:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3043 / 3075 ms**. Layers 514 ms. Search “Interactive” 404 ms. Library-rail 3302 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 404 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `cc72187be` `evidence/audit-compete-1415/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7866287640) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7866287635) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7866287633) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7866287649) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7866287791) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7866287786).

### Probe 3 — keyboard shortcuts and power-user flow (12:00 UTC)

Live Nightly 5173. Open **3030 / 3078 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **24 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 24 ms |
| Ctrl+/ | none | Same cheat sheet 382 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `7b023105a` `evidence/audit-kbd-1415/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7866674469) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7866674412).

### Probe 4 — empty / error / loading (12:22 UTC)

Live Nightly 5173. Guest first paint still blank (**#2139**). After Continue: Documents “No documents yet” in **1908 ms**. Projects “No projects yet Create a project…”. Templates “No templates yet…”. Bookmarks “No bookmarks yet.” Search no match “No matches for “ZZZ-NO-MATCH-AUDIT””. Editor open **1981 ms**. 65 MB throwaway PDF still opens sign-in modal (**#2178**). Upload waits ~5.2 s are file-chooser timeouts, not product. Hub preview empty/loading/error routes not helpful this tick (script flake / blank). No new issue.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | No — **#2139** |
| Guest Documents | No documents yet | Yes |
| Guest Projects | No projects yet Create a project… | Yes |
| Guest Templates | No templates yet… | Yes |
| Upload txt | Upload takes a PDF or a photo | Yes |
| Upload png / corrupt / 65 MB | Please sign in to upload documents | Size-limit missing — **#2178** |
| Bookmarks | No bookmarks yet | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |

Evidence `qa-evidence` `6a911f5f5` `evidence/audit-empty-1415/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7866982490) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7866982500) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7866982507).

### Probe 5 — 220-page PDF (12:45 UTC)

Throwaway `_audit-220.pdf` (126 KB, 220 pages) on Nightly `?testPdf=_audit-220.pdf`. First canvas **3108 ms**, ready **3214 ms** (**#2230**). Jump page 2 490 ms. Jump page 150 **1071 ms** (chrome landed 148). Markup 268 ms. Heap 154→167 MB. No new issue.

| Step | Timing |
| --- | --- |
| DOMContentLoaded | 94 ms |
| First canvas | **3108 ms** |
| Ready (Pan) | **3214 ms** |
| Jump page 2 | 490 ms |
| Jump page 150 | **1071 ms** |
| Markup page 150 | 268 ms |
| Heap | 154 → 167 MB |

Evidence `qa-evidence` `bae9c8d48` `evidence/audit-large-1415/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7867275986). Next ticks ~13:07 / 13:30 / 13:52 cycle retests, 14:15 close-out.

### 13:07 UTC cycle retest (watch 11:15–14:15)

Live Nightly 5173. All eight still open. Open **3000 / 3008 ms**. `?` 29 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1415-1307/guest-first.png` |
| **#2230** open slowness | Yes | 3000 / 3008 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 29 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7867579712) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7867579702) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7867579709) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7867579729) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7867579890) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7867579878) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7867579876) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7867579880). Evidence `qa-evidence` `dfe32e19c`. Next ticks ~13:30 / 13:52 cycle retests, 14:15 close-out.

### 13:30 UTC cycle retest (watch 11:15–14:15)

Live Nightly 5173. All eight still open. Open **2821 / 2934 ms**. `?` 27 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1415-1330/guest-first.png` |
| **#2230** open slowness | Yes | 2821 / 2934 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 27 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7867952923) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7867952915) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7867952932) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7867952925) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7867953123) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7867953141) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7867953140) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7867953128). Evidence `qa-evidence` `7cfb0b76f`. Next ticks ~13:52 cycle retest, 14:15 close-out.

### 13:52 UTC cycle retest (watch 11:15–14:15)

Live Nightly 5173. All eight still open. Open **3031 / 3067 ms**. `?` 27 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1415-1352/guest-first.png` |
| **#2230** open slowness | Yes | 3031 / 3067 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 27 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7868299347) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7868299298) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7868299307) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7868299310) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7868299533) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7868299493) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7868299495) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7868299488). Evidence `qa-evidence` `f43ffc44b`. Next tick 14:15 close-out.

## End of watch 11:15–14:15 UTC (closed 2026-12-19 14:15 UTC)

Timer `survey-web-audit-watch-1415` (`sub_abbe49d3-1466-4516-bbab-e5d595cdff7e`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 13:07, 13:30, 13:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3026/3075 ms; Ctrl-wheel 287 ms to 303%; Ctrl+= 762% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3043/3075 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 24 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1908 ms; editor 1981 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.2 s; jump 150 1071 ms; markup 268 ms; 154→167 MB | First canvas 3108 ms | **#2230** |

Last retest 13:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `f43ffc44b`. Next watch starts 2026-12-19 14:15 UTC.

## Watch 14:15 UTC 2026-12-19 (24/7 continuation)

Started after close of 11:15–14:15. Timer `survey-web-audit-watch-1715` (`sub_cd411518-a6a0-4427-901b-05758fa522ea`) until **17:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3018 / 3064 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **269 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1291 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 630 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 584 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 641 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 618 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 4 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **769%**, Ctrl-wheel 96→**303%** in 265 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 310 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `7cb0eee90` `evidence/audit-parity-1715/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7868619262) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7868619267).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (14:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3056 / 3111 ms**. Layers 516 ms. Search “Interactive” 385 ms. Library-rail 3301 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 385 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `e548fa3ea` `evidence/audit-compete-1715/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7868941163) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7868941160) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7868941159) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7868941172) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7868941310) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7868941293).

### Probe 3 — keyboard shortcuts and power-user flow (15:00 UTC)

Live Nightly 5173. Open **3017 / 3048 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **39 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 39 ms |
| Ctrl+/ | none | Same cheat sheet 384 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `0295504d3` `evidence/audit-kbd-1715/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7869259541) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7869259562).

### Probe 4 — empty / error / loading (15:22 UTC)

Live Nightly 5173. Guest first paint still blank (**#2139**). After Continue: Documents “No documents yet” in **1904 ms**. Projects “No projects yet Create a project…”. Templates “No templates yet…”. Bookmarks “No bookmarks yet.” Search no match “No matches for “ZZZ-NO-MATCH-AUDIT””. Editor open **1987 ms**. 65 MB throwaway PDF still opens sign-in modal (**#2178**). Upload waits ~5.2 s are file-chooser timeouts, not product. Hub preview empty/loading/error routes not helpful this tick (script flake / blank). No new issue.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | No — **#2139** |
| Guest Documents | No documents yet | Yes |
| Guest Projects | No projects yet Create a project… | Yes |
| Guest Templates | No templates yet… | Yes |
| Upload txt | Upload takes a PDF or a photo | Yes |
| Upload png / corrupt / 65 MB | Please sign in to upload documents | Size-limit missing — **#2178** |
| Bookmarks | No bookmarks yet | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |

Evidence `qa-evidence` `0a9d10bea` `evidence/audit-empty-1715/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7869611404) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7869611411) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7869611407).

### Probe 5 — 220-page PDF (15:45 UTC)

Throwaway `_audit-220.pdf` (126 KB, 220 pages) on Nightly `?testPdf=_audit-220.pdf`. First canvas **3123 ms**, ready **3230 ms** (**#2230**). Jump page 2 612 ms. Jump page 150 **1010 ms** (chrome landed 148). Markup 267 ms. Heap 154→176 MB. No new issue.

| Step | Timing |
| --- | --- |
| DOMContentLoaded | 91 ms |
| First canvas | **3123 ms** |
| Ready (Pan) | **3230 ms** |
| Jump page 2 | 612 ms |
| Jump page 150 | **1010 ms** |
| Markup page 150 | 267 ms |
| Heap | 154 → 176 MB |

Evidence `qa-evidence` `b6b7d92d4` `evidence/audit-large-1715/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7869923283). Next ticks ~16:07 / 16:30 / 16:52 cycle retests, 17:15 close-out.

### 16:07 UTC cycle retest (watch 14:15–17:15)

Live Nightly 5173. All eight still open. Open **3076 / 3084 ms**. `?` 26 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1715-1607/guest-first.png` |
| **#2230** open slowness | Yes | 3076 / 3084 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 26 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7870271238) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7870271251) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7870271244) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7870271247) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7870271421) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7870271429) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7870271425) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7870271440). Evidence `qa-evidence` `729e915e1`. Next ticks ~16:30 / 16:52 cycle retests, 17:15 close-out.

### 16:30 UTC cycle retest (watch 14:15–17:15)

Live Nightly 5173. All eight still open. Open **3050 / 3071 ms**. `?` 31 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1715-1630/guest-first.png` |
| **#2230** open slowness | Yes | 3050 / 3071 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 31 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7870606934) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7870606941) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7870606933) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7870606932) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7870607109) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7870607118) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7870607117) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7870607116). Evidence `qa-evidence` `22f53c760`. Next ticks ~16:52 cycle retest, 17:15 close-out.

### 16:52 UTC cycle retest (watch 14:15–17:15)

Live Nightly 5173. All eight still open. Open **2985 / 2992 ms**. `?` 29 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-1715-1652/guest-first.png` |
| **#2230** open slowness | Yes | 2985 / 2992 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 29 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7870939061) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7870939070) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7870939071) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7870939067) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7870939259) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7870939260) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7870939256) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7870939253). Evidence `qa-evidence` `f28792b37`. Next tick 17:15 close-out.

## End of watch 14:15–17:15 UTC (closed 2026-12-19 17:15 UTC)

Timer `survey-web-audit-watch-1715` (`sub_cd411518-a6a0-4427-901b-05758fa522ea`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 16:07, 16:30, 16:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3018/3064 ms; Ctrl-wheel 265 ms to 303%; Ctrl+= 769% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3056/3111 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 39 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1904 ms; editor 1987 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.2 s; jump 150 1010 ms; markup 267 ms; 154→176 MB | First canvas 3123 ms | **#2230** |

Last retest 16:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `f28792b37`. Next watch starts 2026-12-19 17:15 UTC.

## Watch 17:15 UTC 2026-12-19 (24/7 continuation)

Started after close of 14:15–17:15. Timer `survey-web-audit-watch-2015` (`sub_9c992f91-9e13-4beb-ba1c-c24d63189a60`) until **20:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3024 / 3058 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **267 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1282 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 631 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 598 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 637 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 590 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 5 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **784%**, Ctrl-wheel 96→**303%** in 258 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 307 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `aeca4e06a` `evidence/audit-parity-2015/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7871303753) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7871303731).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (17:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3034 / 3062 ms**. Layers 516 ms. Search “Interactive” 390 ms. Library-rail 3301 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 390 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `7a74f7cba` `evidence/audit-compete-2015/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7871640596) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7871640618) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7871640619) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7871640626) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7871640764) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7871640773).

### Probe 3 — keyboard shortcuts and power-user flow (18:00 UTC)

Live Nightly 5173. Open **3012 / 3059 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **27 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 27 ms |
| Ctrl+/ | none | Same cheat sheet 376 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `43fd4342e` `evidence/audit-kbd-2015/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7871984805) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7871984801).

### Probe 4 — empty / error / loading (18:22 UTC)

Live Nightly 5173. Guest first paint still blank (**#2139**). After Continue: Documents “No documents yet” in **1800 ms**. Projects “No projects yet Create a project…”. Templates “No templates yet…”. Bookmarks “No bookmarks yet.” Search no match “No matches for “ZZZ-NO-MATCH-AUDIT””. Editor open **1978 ms**. 65 MB throwaway PDF still opens sign-in modal (**#2178**). Upload waits ~5.2 s are file-chooser timeouts, not product. Hub preview empty/loading/error routes not helpful this tick (script flake / blank). No new issue.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | No — **#2139** |
| Guest Documents | No documents yet | Yes |
| Guest Projects | No projects yet Create a project… | Yes |
| Guest Templates | No templates yet… | Yes |
| Upload txt | Upload takes a PDF or a photo | Yes |
| Upload png / corrupt / 65 MB | Please sign in to upload documents | Size-limit missing — **#2178** |
| Bookmarks | No bookmarks yet | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |

Evidence `qa-evidence` `3ab28ba09` `evidence/audit-empty-2015/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7872398794) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7872398779) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7872398790).

### Probe 5 — 220-page PDF (18:45 UTC)

Throwaway `_audit-220.pdf` (126 KB, 220 pages) on Nightly `?testPdf=_audit-220.pdf`. First canvas **3128 ms**, ready **3206 ms** (**#2230**). Jump page 2 509 ms. Jump page 150 **1030 ms** (chrome landed 148). Markup 264 ms. Heap used 146→157 MB (total 175→214). No new issue.

| Step | Timing |
| --- | --- |
| DOMContentLoaded | 84 ms |
| First canvas | **3128 ms** |
| Ready (Pan) | **3206 ms** |
| Jump page 2 | 509 ms |
| Jump page 150 | **1030 ms** |
| Markup page 150 | 264 ms |
| Heap | 146 → 157 MB used (total 214) |

Evidence `qa-evidence` `cb2fb039d` `evidence/audit-large-2015/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7872716719). Next ticks ~19:07 / 19:30 / 19:52 cycle retests, 20:15 close-out.

### 19:07 UTC cycle retest (watch 17:15–20:15)

Live Nightly 5173. All eight still open. Open **2663 / 2783 ms**. `?` 27 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2015-1907/guest-first.png` |
| **#2230** open slowness | Yes | 2663 / 2783 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 27 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7873043394) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7873043383) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7873043407) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7873043384) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7873043563) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7873043565) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7873043548) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7873043570). Evidence `qa-evidence` `848eee299`. Next ticks ~19:30 / 19:52 cycle retests, 20:15 close-out.

### 19:30 UTC cycle retest (watch 17:15–20:15)

Live Nightly 5173. All eight still open. Open **2994 / 3047 ms**. `?` 28 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2015-1930/guest-first.png` |
| **#2230** open slowness | Yes | 2994 / 3047 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 28 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7873359730) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7873359734) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7873359735) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7873359731) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7873359873) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7873359897) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7873359891) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7873359880). Evidence `qa-evidence` `a58335ab8`. Next ticks ~19:52 cycle retest, 20:15 close-out.

### 19:52 UTC cycle retest (watch 17:15–20:15)

Live Nightly 5173. All eight still open. Open **2813 / 2925 ms**. `?` 25 ms. No new issue.

| Issue | Still? | Timing | Evidence |
| --- | --- | --- | --- |
| **#2139** blank first paint | Yes | — | `evidence/audit-retest-2015-1952/guest-first.png` |
| **#2230** open slowness | Yes | 2813 / 2925 ms | `editor.png` |
| **#2142** no Compare/Overlay | Yes | — | aria scan |
| **#2246** cheat sheet see-through | Yes | 25 ms | `sheet.png` |
| **#2162** Library Categories 0 | Yes | — | `library.png` |
| **#2159** no dynamic stamps | Yes | — | `stamp.png` |
| **#2249** Calibrate 0 | Yes | — | `measure.png` |
| **#2198** no Status in Export list | Yes | — | `export-list.png` |

Comments: [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7873678482) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7873678479) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7873678467) [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7873678490) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7873678628) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7873678650) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7873678631) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7873678636). Evidence `qa-evidence` `a0f219e6d`. Next tick 20:15 close-out.

## End of watch 17:15–20:15 UTC (closed 2026-12-19 20:15 UTC)

Timer `survey-web-audit-watch-2015` (`sub_9c992f91-9e13-4beb-ba1c-c24d63189a60`) unsubscribed. No product code. No new issues this watch. Probes 1–5 plus cycle retests at 19:07, 19:30, 19:52.

| Probe | Result | Timing | Issue |
| --- | --- | --- | --- |
| 1 Pens/handles/zoom vs Walkthru/Plot | Handles 5.5/20/44 same. Ctrl+1 Fit width 1304×1688. Zoom range still split | Open 3024/3058 ms; Ctrl-wheel 258 ms to 303%; Ctrl+= 784% | **#2110** **#2230** |
| 2 vs Bluebeam / Drawboard | Layers + stamp control. No compare, empty Library, no Status | Open 3034/3062 ms | **#2142** **#2162** **#2159** **#2198** **#2249** |
| 3 Keyboard | 91-row sheet; Ctrl+F in-app; sheet see-through | `?` 27 ms | **#2246** |
| 4 Empty/error/loading | After Continue/Projects/Templates/Bookmarks/Search helpful. First paint blank | Guest home 1800 ms; editor 1978 ms | **#2139** **#2178** |
| 5 220-page PDF | Open 3.2 s; jump 150 1030 ms; markup 264 ms; 146→157 MB used | First canvas 3128 ms | **#2230** |

Last retest 19:52 still-open: **#2139** **#2230** **#2142** **#2246** **#2162** **#2159** **#2249** **#2198**. Evidence `qa-evidence` `a0f219e6d`. Next watch starts 2026-12-19 20:15 UTC.

## Watch 20:15 UTC 2026-12-19 (24/7 continuation)

Started after close of 17:15–20:15. Timer `survey-web-audit-watch-2315` (`sub_75f6a4f6-a5e0-4ccf-8416-220961badb10`) until **23:15 UTC**. Local Nightly 5173 still up. No product code. Walkthru/Plot clones not on this VM; suite numbers from prior watch code (Walkthru 5.5/20/44, 5–1400%; Plot 5.5/20/44 + pin, 4–3000%).

### Probe 1 — pens / handles / zoom vs Walkthru and Plot

Live Nightly `?testPdf=clickable-link-test.pdf`. Open **3064 / 3113 ms**. Menu Fit width/page/height stayed 590×763 this tick (same flake). **Ctrl+1** Fit width **265 ms** (1304×1688). Ctrl+2 Fit height 590×763. Text 1291 ms includes typing delay, not product. No new issue.

| Item | Survey live | Walkthru (prior code) | Plot (prior code) | Same? |
| --- | --- | --- | --- | --- |
| Pen | Stroke 633 ms; paths 26→28; Basic picker | Same 3 pens | CAD ink | Walkthru same |
| Highlighter | 588 ms; yellow bar | Ported | n/a | Same vs Walkthru |
| Rect | 632 ms | Suite handles | handle-kit copies Survey | Same |
| Text | “AUDIT TEXT” | Ported | Notes box | Same idea |
| Eraser | 581 ms; paths 40→30 | Ported | n/a | Same vs Walkthru |
| Handles | `selection-quick-bar` + Rectangle Select pressed; DOM handle count 0 this tick. Code `HANDLE_RADIUS` 5.5, pads 20/44/32 | 5.5 / 20 / 44 | Same + pin | Sizes same in code |
| Snap | Shift+S 5 ms | Mark snap | CAD osnap | Survey/Walkthru mark snap |
| Zoom limits | Code 1–4000%. Live Ctrl+= to **946%**, Ctrl-wheel 96→**303%** in 288 ms | 5–1400% | 4–3000% | Split — **#2110** |
| Zoom-to-fit | Fit options 299 ms. Menu Fit width flake. **Ctrl+1** 1304×1688 | Fit Page/Width/Height | + extents/window/previous | Fit three same; Plot extra |

Evidence `qa-evidence` `d80ae16e5` `evidence/audit-parity-2315/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7874005397) [#2110](https://github.com/IsaiahCalvo/Survey/issues/2110#issuecomment-7874005392).

### Probe 2 — vs Bluebeam Revu and Drawboard PDF (20:37 UTC)

Public docs unchanged from prior watches (no new Firecrawl spend): Bluebeam Compare + Overlay, Markups List Status, Tool Chest, Dynamic Stamps, VisualSearch. Drawboard Layers (Public/Personal/Focus), calibrated measure, Markup Library.

Live Nightly 5173. Open **3015 / 3066 ms**. Layers 509 ms. Search “Interactive” 398 ms. Library-rail 3301 ms is Home navigation, not a new ticket. Stamp overlay copy stayed under Layers this tick (script flake); stamp btn 1 and no dynamic tokens. No new issue.

| Area | Bluebeam | Drawboard | Survey live | Gap |
| --- | --- | --- | --- | --- |
| Markups list | Status, compare results in list | Author/type | Export list only; no Status | **#2198** |
| Tool chest / library | Tool Chest + community libraries | Markup Library | Home Library Categories 0 | **#2162** |
| Measure / calibrate | Viewports | Calibrate + length/area/volume | Measure group (2 pt / Solid); Calibrate **0** | **#2249** |
| Layers | Assign + flatten | Public/Personal/Focus | Default layer + PDF fade 100–Off; hidden left out of exports | Weaker than Drawboard |
| Stamps | Dynamic date/user | Stamps | Stamp control; no `{date}` / username tokens | **#2159** |
| Search | VisualSearch | Text search | Search text 398 ms | Weaker than Bluebeam |
| Compare documents | Compare + Overlay | Side-by-side | No Compare/Overlay in aria or Share | **#2142** |

Evidence `qa-evidence` `4697b8ef8` `evidence/audit-compete-2315/`. Comments [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7874314538) [#2142](https://github.com/IsaiahCalvo/Survey/issues/2142#issuecomment-7874314544) [#2162](https://github.com/IsaiahCalvo/Survey/issues/2162#issuecomment-7874314554) [#2159](https://github.com/IsaiahCalvo/Survey/issues/2159#issuecomment-7874314612) [#2249](https://github.com/IsaiahCalvo/Survey/issues/2249#issuecomment-7874314804) [#2198](https://github.com/IsaiahCalvo/Survey/issues/2198#issuecomment-7874314797).

### Probe 3 — keyboard shortcuts and power-user flow (21:00 UTC)

Live Nightly 5173. Open **3106 / 3155 ms**. Rail “Keyboard shortcuts” button present. `?` opens sheet in **26 ms** (91 rows). Dialog node style `bg rgb(33, 37, 46)` / opacity 1, but the panel is still see-through — PDF title, link, checkboxes, and markups show through (**#2246**). No on-screen “Press ?” pill. No new issue.

| Chord | Browser conflict? | Result |
| --- | --- | --- |
| `?` | none | Cheat sheet 26 ms |
| Ctrl+/ | none | Same cheat sheet 380 ms |
| Ctrl+F | stays in-app | Search text field; URL unchanged |
| Ctrl+S | stays in-app | URL unchanged; no native save |
| Ctrl+P | stays in-app | URL unchanged; no native print dialog in this headless run |

Sheet lists Tools (Pan M, Rect V, Lasso Alt+V, Text Select Shift+V, Pen P, Highlighter H, Eraser E, Partial erase Shift+E, shapes R/O/G/K/L/A, Counter C), View, Search, Edit, Drawing, Pages, Document, Help. Customizable: “To change a shortcut, click it, then press the new keys.”

Evidence `qa-evidence` `fc99f40d9` `evidence/audit-kbd-2315/`. Comments [#2246](https://github.com/IsaiahCalvo/Survey/issues/2246#issuecomment-7874628002) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7874627964).

### Probe 4 — empty / error / loading (21:22 UTC)

Live Nightly 5173. Guest first paint still blank (**#2139**). After Continue: Documents “No documents yet” in **1808 ms**. Projects “No projects yet Create a project…”. Templates “No templates yet…”. Bookmarks “No bookmarks yet.” Search no match “No matches for “ZZZ-NO-MATCH-AUDIT””. Editor open **1931 ms**. 65 MB throwaway PDF still opens sign-in modal (**#2178**). Upload waits ~5.2 s are file-chooser timeouts, not product. Hub preview empty/loading/error routes not helpful this tick (script flake / blank). No new issue.

| Surface | Copy | Helpful? |
| --- | --- | --- |
| Guest first paint | (blank) | No — **#2139** |
| Guest Documents | No documents yet | Yes |
| Guest Projects | No projects yet Create a project… | Yes |
| Guest Templates | No templates yet… | Yes |
| Upload txt | Upload takes a PDF or a photo | Yes |
| Upload png / corrupt / 65 MB | Please sign in to upload documents | Size-limit missing — **#2178** |
| Bookmarks | No bookmarks yet | Yes |
| Search no match | No matches for “ZZZ-NO-MATCH-AUDIT” | Yes |

Evidence `qa-evidence` `68541811a` `evidence/audit-empty-2315/`. Comments [#2139](https://github.com/IsaiahCalvo/Survey/issues/2139#issuecomment-7874955437) [#2178](https://github.com/IsaiahCalvo/Survey/issues/2178#issuecomment-7874955441) [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7874955440).

### Probe 5 — 220-page PDF (21:45 UTC)

Throwaway `_audit-220.pdf` (126 KB, 220 pages) on Nightly `?testPdf=_audit-220.pdf`. First canvas **3078 ms**, ready **3158 ms** (**#2230**). Jump page 2 501 ms. Jump page 150 **1015 ms** (chrome landed 148). Markup 259 ms. Heap used 146→171 MB (total 175→201). No new issue.

| Step | Timing |
| --- | --- |
| DOMContentLoaded | 88 ms |
| First canvas | **3078 ms** |
| Ready (Pan) | **3158 ms** |
| Jump page 2 | 501 ms |
| Jump page 150 | **1015 ms** |
| Markup page 150 | 259 ms |
| Heap | 146 → 171 MB used (total 201) |

Evidence `qa-evidence` `48021dfa0` `evidence/audit-large-2315/`. Comment [#2230](https://github.com/IsaiahCalvo/Survey/issues/2230#issuecomment-7875260171). Next ticks ~22:07 / 22:30 / 22:52 cycle retests, 23:15 close-out.











