# Cross-app audit (Survey × Walkthru × Plot)

Auditor pass notes. Notes only. No product code. Branch `audit/cross-app`.

Date: 2026-12-07. Ran locally in the cloud VM. Did not sign in to production or Nightly. Did not create live accounts.

Clones:

- Survey: this repo, `main` `ae1e379ef`
- Walkthru: `github.com/IsaiahCalvo/Walkthu` `master` `ea1562f` (GitHub access was granted this run; clone succeeded)
- Plot: `github.com/IsaiahCalvo/Plot` live branch `claude/gallant-brahmagupta-12ilw6` `85c5d4a`

Local servers (left running):

- Survey `http://127.0.0.1:5173/` (`npm run dev:ui`)
- Walkthru `http://127.0.0.1:3000/` (Vite bound to 127.0.0.1 after `::1` bind)
- Plot `http://127.0.0.1:5174/` (5173 taken; `PLOT_JOBS_ROOT=/tmp/plot-jobs`)

No Docker, so no local Supabase. Auth is captcha-gated on the live project. Survey `?testPdf=` mock user was used. Walkthru guest “try without an account” was used. Plot desk and Sign in dialog were opened; no live sign-in.

Evidence: `qa-evidence` `evidence/audit-cross-app/` in each repo. Video `cross-app-walkthrough.mp4`.

## Pass 1 — Accounts

What is true:

- All three apps point at the same Survey Supabase project (`cvamwtpsuvxvjdnotbeg`).
- Shared cookie `kv_sb_auth` with `Domain=.kalvoe.com` only when the host is `kalvoe.com` or `*.kalvoe.com`. Localhost uses `localStorage`, so a sign-in on one local app does **not** carry to the others. That is expected for localhost. On `*.kalvoe.com` it should carry.
- Walkthru copy: “The same Kal Voe account works in Walkthru, Survey and Plot.” Plot copy: “Use your Kal Voe account.”
- Survey and Plot sign-in dialogs show Google, Microsoft, and email. Walkthru local dialog showed email + company SSO only (`AUTH_OAUTH_PROVIDERS` unset). Walkthru landing copy still mentions Google and Microsoft.
- Suite switcher is Nightly-only (`suite` flag) in Survey and Walkthru. Plot has no flag and no switcher.
- Survey account menu: **Open Walkthru** only when the flag is on. **No Open Plot** in the account menu. **Open Plot** exists only on a project’s Plot drawings block after a Plot job is linked.
- Walkthru account menu: **Open Survey** only when the flag is on. **No Open Plot**.
- Plot: no Open Survey / Open Walkthru at all.
- Same user does **not** automatically see the same projects, files, and walks in every app. Walks live in Walkthru until sent. Plot jobs live on disk until shared into a Survey Project. Survey projects do not appear as Walkthru walks or Plot jobs unless a hand-off ran.

Issues to file: switching not obvious (all three repos). Do not file localhost cookies as a bug.

## Pass 2 — Data and file handoffs

Directions checked in code (local send needs a real account, which we did not create on production):

| Direction | Path | What arrives | What is lost |
| --- | --- | --- | --- |
| Walkthru → Survey | Shared DB (`walkthru` schema / `project_walkthroughs`) | Pages, nodes, notes, photos/video via `media_assets`, audio on markers when `kind=audio` | Closed #1873 covered DB audio count; DB path now attaches audio refs |
| Walkthru → Survey | `.kvjob` | Pages, pins, photo/video files in `media/` | **Audio omitted** (`walk-package-load` queries `photo` and `video` only) |
| Walkthru → Plot | `.kvjob` | Plans, categorized nodes, photo/video | Audio omitted. Uncategorized nodes left out (closed Walkthu #655). |
| Plot → Survey | `.kvjob` | Pages, items, markup annotations as Survey markups | Media files are **counted** in `jobLeftOut`, not attached. Schedule and Riser counted, not imported. Uncategorized items counted out. |
| Survey → Walkthru | `.kvjob` import (`import-kvjob.ts`) | Pins only (`pageId`, `tag`, `position`, `suiteId`, category name, location) | **Markups ignored.** Building/wing/floor ignored. `media/` ignored. `annotations` parsed then unused. |
| Survey → Plot | `.kvjob` (`exportSurveyJob`) | Pages, markers as items, page markups as annotations | **`media: []` always.** Marker `mediaIds: []`. |
| Plot still | `.kvjob` | Devices, markups, media attachments | `plot.schedules` and `plot.riser` still not round-tripped into Survey (same as closed #1596; still true in `jobLeftOut`) |

Same-spot move tolerance still differs: Plot `SAME_SPOT_IN=0.05`, Survey `MOVE_PT=1`. Closed Plot #529 / #538 / #539 cover related field-change bugs; comment only if new.

Do not refile #1596. Comment new facts: Walkthru now writes annotations/media in the package; Survey has Send to Walkthru; remaining losses are the rows above.

## Pass 3 — Shared interactions (code-path diff)

Should feel identical. They do not. Each app has its own copy.

| Thing | Survey | Walkthru | Plot |
| --- | --- | --- | --- |
| Max zoom | 40 (4000%) `pdfZoomMath.js` | 14 (1400%) `viewer-transform.ts` | 30 (3000%) `contracts.ts`; grid overlay 4; riser 2 |
| Min zoom | ~¼ fit-width, floor 0.01 | 0.05 | 0.04 |
| Zoom step | toolbar 1.2 | toolbar 1.2 | `ZOOM_STEP=1.25` |
| Pro pen thin speed | `PRO_FAST=3.5` | `PRO_FAST=1.5` (copy of Survey pen types) | own stroke model |
| Selection handle | `HANDLE_RADIUS=5.5`, ring `#4a90e2` | 5.5, matches Survey | `HANDLE_PX=8` |
| Snap shortcut | Shift+S | Shift+S (F3 is next search) | **F3** (collides with Survey/Walkthru search) |
| Pen / highlighter icon | suite glyphs | suite glyphs | Lucide |
| Tooltip | 400ms then warm 600ms, shared chip | own | own |
| Undo/redo | history engine in PDFViewer | own | own |
| Collab while editing | Yjs | PT409 / 409 revision conflict | single editor |

Recommendation on each: share one module (Survey’s `pdfZoomMath`, `penTypes`, `handleStyle`, `keyboardShortcuts` snap chord) instead of three copies.

Local UI: Survey `?testPdf=` editor at 95% zoom, shortcuts sheet (P/H/R). Plot desk + new project dialog. Walkthru guest PDF markup. Did not complete a three-app stroke comparison under real auth.

## Pass 4 — Multi-user (local only)

- Survey: project collaborators + document collaborators + Yjs simultaneous edit.
- Walkthru: last-write / PT409, not live cursors.
- Plot: one person at a time on a job file. Share is “put this job in a Survey Project” then Survey emails a Plot invite. Invitee must open Plot and sign in with that email.
- A Survey project invite does not grant the Walkthru walks or the Plot job unless those were linked/shared as their own objects.
- Roles differ in name across apps (Survey viewer/editor/admin vs Plot viewer/editor/owner).

No live two-browser collab test (no local auth users). Code-only for this pass.

## Issues filed this pass

Label `audit`. Evidence on `qa-evidence` `evidence/audit-cross-app/`. Comments on closed Survey #1596, #1873, Walkthu #585 with new facts only.

Survey:

- https://github.com/IsaiahCalvo/Survey/issues/2107 — no Open Plot; Open Walkthru Nightly-only
- https://github.com/IsaiahCalvo/Survey/issues/2108 — `exportSurveyJob` writes `media: []`
- https://github.com/IsaiahCalvo/Survey/issues/2109 — job ingest counts media, does not attach
- https://github.com/IsaiahCalvo/Survey/issues/2110 — zoom limits: share one module
- https://github.com/IsaiahCalvo/Survey/issues/2111 — share/invite does not open walks or Plot jobs

Walkthru:

- https://github.com/IsaiahCalvo/Walkthu/issues/741 — no Open Plot; Open Survey Nightly-only
- https://github.com/IsaiahCalvo/Walkthu/issues/742 — kvjob omits audio
- https://github.com/IsaiahCalvo/Walkthu/issues/743 — import job drops marks, floors, photos
- https://github.com/IsaiahCalvo/Walkthu/issues/744 — Pro pen `PRO_FAST` 1.5 vs 3.5
- https://github.com/IsaiahCalvo/Walkthu/issues/745 — zoom 1400% vs Survey 4000%

Plot:

- https://github.com/IsaiahCalvo/Plot/issues/739 — handles 8px vs 5.5px
- https://github.com/IsaiahCalvo/Plot/issues/740 — no app switcher
- https://github.com/IsaiahCalvo/Plot/issues/741 — snap is F3, not Shift+S
- https://github.com/IsaiahCalvo/Plot/issues/742 — pen/highlighter Lucide vs suite glyphs
- https://github.com/IsaiahCalvo/Plot/issues/743 — zoom 3000% vs Survey 4000%

## Pass 2 — Local Supabase, shared cookies, live sends, timings

Date: 2026-12-07. Local only. No production sign-in. No product code. No PRs.

Stack (VM, not production):

- Survey e2e Docker: Kong `127.0.0.1:54421`, Postgres `54422`, Auth, Realtime, Storage, MinIO `54480`, Edge runtime.
- HTTPS Caddy on `443` for `survey.kalvoe.com`, `plot.kalvoe.com`, `walkthru.kalvoe.com`, and `cvamwtpsuvxvjdnotbeg.supabase.co` → local Kong. `/etc/hosts` also has `*.local`.
- Local e2e users (password `E2e-local-only-123!`, never production): `e2e-owner@example.com` (Olive Owner), `e2e-editor@example.com`.
- Nightly gate seeded so those users can open Survey Nightly locally.
- Apps: Survey `127.0.0.1:5173`, Plot `127.0.0.1:5174`, Walkthru `127.0.0.1:3000`.

### Sign in once and move across apps

Survey password dialog signed in in **1917 ms**. Wrote `kv_sb_auth.0` + `kv_sb_auth.1` with `Domain=.kalvoe.com`.

| Hop | Load | Session |
| --- | --- | --- |
| Survey after sign-in | — | Olive Owner, Synced, Free. Nightly chip. |
| Plot `plot.kalvoe.com` | **2130 ms** | Same cookie. Signed in as `e2e-owner@example.com`. No display name “Olive Owner”. No Open Survey / Open Walkthru. |
| Walkthru `walkthru.kalvoe.com` | **400 ms** page | Same cookie on the host. Landing still **Sign in**. |
| Back to Survey | **44 ms** | Session still there. |

Whole sign-in-and-switch loop: **6420 ms**.

`*.local` cannot share: cookie Domain is hardcoded `.kalvoe.com`. Survey `sharedAuthStorage` also requires the Supabase URL hostname first label to be `cvamwtpsuvxvjdnotbeg`. Walkthru `usesSharedAuth` requires that exact issuer host **and** a kalvoe host.

Walkthru own password sign-in on `/auth`: **“Sign-in is temporarily unavailable. Please try again in a moment.”** (11182 ms to that error). Turnstile widget is on the form. kvjob with the Survey cookies: **60 ms, HTTP 401**, body `Sign in to send this walk to Plot.`

### Two-browser multi-user

Owner + editor both opened `E2E Sample Drawing.pdf` on the local stack. Editor then showed an **Olive** presence chip. Footer showed two people. No “Live sync is offline” banner in these screenshots. A mouse drag without first pressing Pen did not add a distinct new stroke (fixture already has red cloud / arrow / purple squiggle). Collab open loop **13750 ms**.

Closed Survey #2167 (presence while live sync offline) is **not reopened**: this local Realtime container was healthy and the offline banner did not show. New stroke sync still unproven if Pen is not armed.

### Wheel / pinch / undo / measure / pens / handles

Survey `?testPdf=clickable-link-test.pdf`: wheel from **96% to 115%**. Measure button present. Pen / highlighter are icon-only (no `Pen` accessible name). Undo control present. Ctrl+Z sent. Max zoom still advertised as 4000% in the dump. Tools loop **12348 ms** then **75577 ms** for the later side-by-side.

Walkthru guest “Try it with no account” did not leave the marketing landing on `walkthru.kalvoe.com` (Host rewrite + unsigned). No canvas, no Pen, no Measure.

Plot signed-in desk showed **Pass2 Job** in Open a Project after copying the CLI job into `PLOT_JOBS_ROOT`. Click did not open the sheet in the timed run (dialog stayed). Pen-named button true from landing chrome, Measure false, no canvas. Snap is still F3. No suite switcher.

Pinch/trackpad: Playwright wheel is the closest we have in this VM (no hardware trackpad). Survey wheel changed zoom. Plot/Walkthru had no sheet canvas in this pass.

### Job-file sends on the local backend (timed)

| Send | How | Time | Result |
| --- | --- | --- | --- |
| Auth password grant | Kong | **105–115 ms** | 200 |
| REST documents | Kong | **37 ms** | 200, 2 docs |
| `suite-transfer` upload | Edge function | **150006 ms** then 504; retry **25011 ms** curl cap | Never returns a transfer id. Hangs. |
| Walkthru GET `.../kvjob` | HTTPS app | **60 ms** | 401, not a zip |
| Plot `job new` | CLI | **2310 ms** | ok |
| Plot `device add` | CLI | **989 ms** | ok |
| Plot `export-kvjob` | CLI | **1045 ms** | 6 pages, 1 item, 0 annotations, `sourceApp: plot`, `media: 0` |
| Plot `import-kvjob` of that Plot zip | CLI | **743 ms** | **FAIL** `This job file comes from Plot, not Walkthru.` |
| Plot `import-kvjob` walk-baseline fixture | CLI | **1289 ms** | ok |
| Plot `field-changes` field-match-only fixture | CLI | **741 ms** | ok, but all 3 items left out (wrong pages; cloud “can't be drawn in Plot”) |

Survey `exportSurveyJob` still writes `media: []` (live code, same as #2108).

Slow enough to file: **suite-transfer 150 s**. App switch Plot 2130 ms is a full Vite load, not a hang. Walkthru kvjob 60 ms is fast and wrong (401).

### Recheck of closed issues

- Survey #1596 (documented transfer limits): still true. Live Plot `field-changes` still drops a Survey cloud and items on pages the job does not have. Comment only. Do not reopen a closed inventory ticket.
- Survey #1873 (Walkthru audio into Survey): kvjob path still omits audio (#742). DB path was the close reason. Comment only.
- Walkthu #585 (Send to Plot left photos/videos out): photos/video are in the package now; audio still omitted. Comment only.
- Survey #2167 (presence vs live sync): not reopened; see above.

Pass 1 open issues 2107–2111, 741–745, 739–743 still open and still true on this live pass.

### Issues filed this pass (pass 2)

Label `audit`. Evidence: `qa-evidence` `evidence/audit-cross-app/pass2/`.

- https://github.com/IsaiahCalvo/Survey/issues/2171 — `*.local` never shares; issuer host must be the production project ref
- https://github.com/IsaiahCalvo/Survey/issues/2172 — `suite-transfer` hangs 150 s then 504
- https://github.com/IsaiahCalvo/Walkthu/issues/830 — Survey cookies do not sign Walkthru; kvjob 401 in 60 ms
- https://github.com/IsaiahCalvo/Plot/issues/787 — Plot `export-kvjob` cannot be imported (`comes from Plot, not Walkthru`)

## Pass 3 — Rule out the local stack (before Claude acts)

Date: 2026-12-07. Same local e2e stack. No production. No product PRs. Template: Survey #2167 (hand-started Realtime, plaintext JWT secret).

### #2172 suite-transfer — local artifact, closed

Function **is** listed and served. Env present. MinIO bucket `survey-e2e-pdfs` exists. OPTIONS still returns 0 bytes. Edge logs `InvalidWorkerCreation: worker did not respond in time`. Worker isolate never boots (`npm:@supabase/supabase-js` cold import, SYN_SENT to Cloudflare :443). Handler OPTIONS 204 never runs. Code has unbounded `getUser` / `putBucketCors` / `r2Request` fetch, but that path did not execute. Closed as local artifact.

### Walkthru unavailable / #830 — local Node TLS, closed

`SIGN_IN_UNAVAILABLE_MESSAGE` from `signInErrorMessage` when `TypeError` (Node `UNABLE_TO_VERIFY_LEAF_SIGNATURE` to mapped issuer). kvjob 401 and landing `user: null` are `getClaims()` on the same Node path (`/api/_page-data/bootstrap`). Cookies `kv_sb_auth.0/.1` Domain=`.kalvoe.com` were present; Plot consumed them. Cookie decoder (`readSharedAuth` join-then-decode) was not the live fault. Remaining product is #2171. Closed #830 as local artifact.

### #787 Plot-origin reject — product, still open

`src/document/walk-import.ts` lines 90–92. CLI `job import-kvjob` calls `readWalkFile(bytes)` default `sourceApp "walkthru"` (`commands-job.ts` 265). Export writes `sourceApp: "plot"` (`kvjob.ts` 162).

### Data carryover (same local user `7a846ec4-e0db-45b9-b18f-9013f7af8081`)

| Surface | Ids | Names | Files |
| --- | --- | --- | --- |
| Survey `public.projects` | `e2e00000-…0001` E2E Sample Project; `9a79aa37-…` Carryover 05:14:34 | yes | 2 PDFs on the seed project; new project empty |
| Plot `plot_my_projects` | **same two ids** | **same names** | Plot home shows **0 documents** for both Survey projects (counts Plot jobs / local drawings, not Survey PDFs) |
| Walkthru | REST `plot_my_projects` would list them | — | Walk `e2e00000-…0201` E2E Sample Walk is owner-scoped, **not** in `suite_list_project_assets` (no `project_walkthroughs` row). UI unsigned (local TLS) |

Account menu still inconsistent: Survey Nightly shows Open Walkthru, no Open Plot. Plot signed-in chrome is email + Sign out, no Open Survey/Walkthru. Walkthru unsigned so no avatar menu; Open Survey is still `suite` flag / Nightly.

Evidence: `qa-evidence` `evidence/audit-cross-app/pass3/`.

Filed https://github.com/IsaiahCalvo/Survey/issues/2174 — ids/names carry to Plot; Survey PDFs show as 0 documents. Recheck comments on #2107, Walkthu #741, Plot #740. Watch mode 3h on the open audit set.

Watch probe (no new commits): sign-out. Cookies clear; the other open app stays signed in until reload. Filed https://github.com/IsaiahCalvo/Survey/issues/2180. Walkthru still unsigned (local TLS).

Watch probe 06:20 UTC (no new product commits; stack Kong/auth/survey/plot/walk HTTPS 200): rename/delete a Survey project. Official local stack first.

- Survey UI: Projects → open `Carryover UI 06:22` (`366996f8-9cc5-46bf-99e1-bf8bc1703546`) → inline rename to `Renamed UI 06:22` (Enter). Survey list updates immediately.
- Plot already open: still shows `Carryover UI 06:22` after 2.5s. Reload Plot: `Renamed UI 06:22`.
- Survey right-click Delete: toast “Project moved to Archive”, list drops it. Plot still lists `Renamed UI 06:22` until reload. Reload: gone. `plot_my_projects` then only `E2E Sample Project`.
- REST PATCH/DELETE of the earlier `Carryover 05:14:34` (`9a79aa37-…`) showed the same Plot no-reload vs reload split.
- Plot `refreshSuite` (`src/suite/suite-account.ts` ~160) pulls `plot_my_projects` on auth/online/send, not on `postgres_changes`. Walkthru REST would match; Walkthru UI still unsigned (local TLS). Same pattern as #2180.

Evidence: `qa-evidence` `evidence/audit-cross-app/pass3/pass3-rn-ui-*.png`, `pass3-del-*.png`, `pass3-rename.json`, `pass3-delete-ui.json`. Filed https://github.com/IsaiahCalvo/Survey/issues/2183. Commented on #2174.

Walkthru TLS (local stack only): Vite restarted with `NODE_EXTRA_CA_CERTS=/tmp/local-certs/rootCA.pem`. Native sign-in works; Home shows E2E Sample Walk. Commented Walkthu #830 (keep closed), #2180, #2183, #2171. Walkthru→Survey/Plot cookies still one-way. First Projects click after native sign-in 401; later load lists Survey projects.

Probe 3 (same user, two apps open, edit in one): Survey documents show in Walkthru project detail (unlike Plot's 0 documents). REST rename of `E2E Sample Drawing.pdf` → Walkthru API is current immediately; the open panel keeps the old name until reload. Filed https://github.com/IsaiahCalvo/Survey/issues/2185. Name restored after the probe.

Probe 4 (Walkthru walk sent to Survey): kvjob GET is 200 after local CA (440 B, empty pages/items/media). Send to Survey cannot load projects (suite-transfer still 503). Survey From Walkthru: 1 node CAM-1 / Cameras, 0 photos; Add walk → no markers added, First floor (no drawing). Filed https://github.com/IsaiahCalvo/Survey/issues/2186.

Probe 5 (`.kvjob` Walkthru → Plot → Survey, 07:13 UTC, no new product commits):

- Seed walk still had no `floor_assets`. Walkthru Home Upload cannot create a walk on this local stack: after demo service-role JWT, PostgREST has no `walkthru.create_walkthrough_upload_scaffold` in the schema cache. Local stack only: attached a PNG plan and a JPEG on CAM-1 via storage + SQL (not product code). Do not reopen #830.
- Walkthru GET `/api/walkthroughs/<id>/kvjob` 200, 2173 B: 1 page P01 (PNG saved as one-page PDF 400×300), 1 item **CAM-1** suiteId `…0204`, Category Cameras, position 0.42 / 0.38, 1 photo `media/<id>.jpg`.
- Plot `job import-kvjob` with `--block Cameras=Verkada CB52-E`: keeps CAM-1 suiteId and mediaId. Adds sheet B02 First floor, plus C01 / G01 / O01 typicals. Re-export is 8 pages, 698727 B, `sourceApp: plot`. Position becomes 0.413 / 0.385 on 1224×792. PNG note is dropped.
- Survey From a job file into E2E Sample Project, Template **E2E Doors**, Module Installation: preview **From Plot · 8 drawings · 1 device**, Cameras **Not in this Module**. Add job still enabled. Result: **No markers added. 1 device not in this Module.** **Not brought in yet: 1 media file.** Eight PDFs land (A01–A03, B01, B02, C01, G01, O01).
- Related: #2186 (From Walkthru, no drawing), #2109 (media counted not attached). Do not refile #1596.

Evidence: `qa-evidence` `evidence/audit-cross-app/pass3/pass3-kvjob-rt3.json`, `pass3-from-walkthru.kvjob`, `pass3-from-plot-rt3.kvjob`, `pass3-kvjob-walk-seeded.png`, `pass3-kvjob-survey-preview-rt3.png`, `pass3-kvjob-survey-result-rt3.png`. Filed https://github.com/IsaiahCalvo/Survey/issues/2189. Comments on #2186 and #2109.

Probe 6 (switcher nightly vs stable hosts, 07:16 UTC): hrefs only; did not click `*-nightly.kalvoe.com` (would leave this local Caddy map).

- Survey Nightly **Open Walkthru** → `https://walkthru-nightly.kalvoe.com` (channel-correct). Still no **Open Plot** (#2107).
- Walkthru Nightly **Open Survey** → `https://survey-nightly.kalvoe.com/` (channel-correct). No Open Plot.
- Plot: email + Sign out, no switcher (Plot #740).
- Product host bug: `suiteTransferUrl` calls `walkthruAppUrl()` with no channel, so **Send to Walkthru** would open stable `walkthru.kalvoe.com` even from Nightly. Survey origin in that helper is hardcoded stable. Plot never gets `?nightly=1`.

Evidence: `qa-evidence` `evidence/audit-cross-app/pass3/pass3-switcher.json`, `pass3-switcher-walk-menu.png`, `pass3-switcher-plot.png`. Filed https://github.com/IsaiahCalvo/Survey/issues/2190. Commented #2107.

The first ordered watch-probe list is complete. New list from 07:17 UTC (one probe per tick, not idle commit-only):

1. Same user, two Survey tabs/devices, one project — **done, pass, no new issue.**
2. Multi-user invitee (seeded Eddie/Vera only) — **done. Live evidence on #2111 / #2174. No new issue. Survey roles hold.**
3. Walkthru offline mid-walk, then sync — **done. Pin outbox works. kvjob still omits uncategorized nodes (#2189). Photos inconclusive.**
4. 50+ item walk with photos through kvjob and suite-transfer (time + size).
5. Deleted project in one app: what the other two show.
6. Expired token in one app; do the others recover or loop?

Watch ticks until 08:17 UTC.

### Probe 1 — two tabs / two windows, same Survey user (07:22 UTC)

Local stack first: Survey/Plot/Walkthru HTTPS 200, Kong auth 200, `supabase_realtime_survey-e2e` healthy. `NODE_EXTRA_CA_CERTS` still set on Walkthru Vite. Olive Owner. Seed drawing `e2e00000-…0101`. No production. No new accounts.

Did **not** reopen #2167: Live sync was **not** offline. Same-browser BroadcastChannel and isolated second context both delivered marks.

| Check | Result |
| --- | --- |
| Tab A draws rectangle | Tab B sees id `4c697db2-…` in ~2 ms |
| Tab B draws | Tab A sees id `72505de0-…` in ~2 ms |
| Both draw at once | Both new ids (`669f143e-…`, `e336fa3e-…`) on both tabs; counts 14/14; no lost write |
| Isolated second window draws | First window count 15→16, id `2174a131-…` live; still there after reload |
| Project rename in tab A | Tab B shows `TwoTab Project 07:22` without reload. Restored to `E2E Sample Project` after. |

Who wins: CRDT merge. New marks from each tab/window all survive. Same-mark opposite drag did not move (select/drag did not take; not filed). Seed name restored.

Evidence: `qa-evidence` `evidence/audit-cross-app/pass3/pass3-twotab*.png`, `pass3-twotab.json`, `pass3-twotab2.json`, `pass3-twotab-rename.json`. Comment on closed #2167.

Remote product commits this tick (not pulled into the running local apps): Walkthu `e2712a0` KAL-906 phone layout; Plot `59c57b9` KAL-908 chrome. Neither is off-stack proof for reopen. Plot still has no switcher in the running copy (#740).

### Probe 2 — invitee across three apps (07:28 UTC)

No new accounts. Seeded Eddie Editor / Vera Viewer already on `E2E Sample Project`. Sign-in via Survey. Local stack 200s. Walkthru Vite still has `NODE_EXTRA_CA_CERTS`.

| App | Editor | Viewer |
| --- | --- | --- |
| Survey project | Add files / From Walkthru / Send to Plot. Drew `c4912e54-…`. Manage team: “Only the owner can invite.” | Those send/add buttons gone. **View-only access**; draw added 0 marks. Same invite lock. |
| Walkthru UI | Nightly gate (“for testers”). Local allowlist is owner-only — not a share-table fault. | Same gate. |
| Walkthru REST | Sees `E2E Sample Walk` because `walkthrough_shares` already lists his email (separate Walkthru grant). | **[]** walks, **[]** shares. Survey `project_collaborators` alone does not grant the walk. |
| Plot | Sees `E2E Sample Project`, **0 documents**. `plot_list_jobs` `[]`. | Same. `plot_my_projects` role=`viewer`. |

No duplicate of #2111. Commented https://github.com/IsaiahCalvo/Survey/issues/2111#issuecomment-7475009184 and #2174.

Evidence: `qa-evidence` `pass3-inv-*.png`, `pass3-invitee.json`, `pass3-invitee-manage.json`.

### Probe 3 — Walkthru offline mid-walk (07:44 UTC)

Local stack 200s. `NODE_EXTRA_CA_CERTS` still set. Olive Owner. E2E Sample Walk.

- Node tool while **online**: **Node 2** at 0.25/0.25 (`275b505c-…`).
- `context.setOffline(true)`: chrome **Offline · 1 saved locally**. Placed **Node 3** at 0.75/0.3 (`b5982c19-…`).
- Back online: **Up to date**. REST has CAM-1 + Node 2 + Node 3.
- Photos: Add media did not add a `media_assets` row (still CAM-1 only). In-app Upload/Link/Media, not a native file picker. Not filed.
- kvjob **2174 B** (unchanged). New pins have **No category**, so the package still only ships CAM-1. Survey/Plot do not see them. Commented https://github.com/IsaiahCalvo/Survey/issues/2189#issuecomment-7475366913.

Evidence: `qa-evidence` `pass3-off3-offline-place.png`, `pass3-off3-online.png`, `pass3-offline3.json`.

## Pass 4 watch (08:17–11:17 UTC)

No product commits claiming SSO/delete/expiry fixes this tick. Survey `main` still `ae1e379ef`. Remote Plot `59c57b9` (KAL-908 layout) and Walkthu `e2712a0` (KAL-906 phone) are chrome, not off-stack proof.

Probe 5 (deleted project) and probe 6 (expired token) are on `audit/cross-app` `pass3-probe5-delete.md` / `pass3-probe6-expiry.md`. Filed #2194 / #2193. No reopen of #2167 / #2172 / #830.

### Probe 7 — one sign-in, each app first (08:18 UTC)

Fresh context per direction. Local e2e Olive. Walkthru CA still set.

| First | Time | Others |
| --- | --- | --- |
| Survey 1863 ms | writes `kv_sb_auth.0/.1` `.kalvoe.com` | Plot in 5319 ms, Walkthru in 2320 ms |
| Plot 5403 ms | same cookie names/domain/sizes, prefix `%7B`, jsonOk | Survey Welcome back, Walkthru Sign in |
| Walkthru 5151 ms (`/auth`→`/`) | same | Survey Welcome back, Plot Sign in |

Not encoding (`{` vs `%7B`). Not #830. Not #2171 `*.local`. Not #2180. New issue for consume failure.

Evidence: `qa-evidence` `evidence/audit-cross-app/pass4/`.

### Probe 8 — account settings parity (08:24 UTC)

Survey last name → **Olive Probe8** / **OP**. Plot still `e2e-owner@example.com`. Walkthru still **E**, Display name empty. Walkthru Display name **Walk Probe8** (“Saved just now”) did not change Survey or Plot. Survey writes `first_name`/`last_name`/`full_name`; Walkthru `display_name`; Plot email. Company tab exists on Survey only; Olive has no company yet (did not create one). Names restored.

Evidence: `qa-evidence` `evidence/audit-cross-app/pass4/p8-*.png`. Filed from this probe.

### Probe 9 — names / dates / counts (08:29 UTC)

Same name **E2E Sample Project** in Survey, Walkthru Projects, and Plot. Counts differ: Survey 14 files + team of 3; Walkthru project detail lists those PDFs but Walkthroughs **None linked yet** (walk is **E2E Sample Walk**, 57/55, 3h ago); Plot **0 documents**. Still [#2174](https://github.com/IsaiahCalvo/Survey/issues/2174). No new issue.

### Probe 10 — comments / mentions (08:31 UTC)

Walkthru posted **Probe10** on E2E Sample Walk (Open 1). Survey drawing viewer has no Comments tab. Plot has no comments UI. The text does not appear in Survey or Plot. Filed from this probe.

### Probe 11 — From a job file timing (08:36 UTC)

The ~8 s number from pass 3 was the probe's `filechooser` 8 s timeout. **From a job file** opens `WalkthruHandoffDialog` (85 ms). Preview after `setInputFiles`: 98 / 50 / 59 / 44 ms (2 KB, same file again, 27 KB 55 devices, 699 KB Plot). Node `JSZip.loadAsync` 6–22 ms. Product line: `src/Dashboard.jsx` `openJobFile` → `supabase/functions/_shared/suite/jobPackage.js` `JSZip.loadAsync`. No timing issue filed.

55 Cameras devices still **Not in this Module** on E2E Doors. Same as #2189 / #2109.

Slowest real cross-app step still Plot sign-in ~5.4 s (probe 7). Local suite-transfer 10 s then 503, not reopened (#2172).

### Probe 12 — Send to Plot (08:40 UTC)

Survey **Send to Plot** on the 14-file seed project: Preparing toast at 33 ms, then **154 s**, toast **The project transfer could not be completed.** `POST /functions/v1/suite-transfer` **504**. Plot still 0 documents. Same closed [#2172](https://github.com/IsaiahCalvo/Survey/issues/2172) local worker. Not reopened. Line: `sendProjectTransfer` → `uploadSuiteTransfer` → `functions.invoke('suite-transfer')`.

### Probe 13 — restore archived project (08:44 UTC)

Restored **Probe5 Delete Me**. Survey lists it at once. Plot and Walkthru do not until reload. `?project=` then opens Probe5, not E2E Sample. Same live-tab gap as #2183. No new issue.

### Probe 14 — Walkthru sign-out (08:45 UTC)

Walkthru Sign out clears cookies and shows `/auth`. Open Survey still Olive Owner; open Plot still Sign out. Reload drops both. Same #2180 with Walkthru as the signer-out. No new issue.

No product commits claiming SSO/delete/expiry fixes. Survey `main` still `ae1e379ef`. List 7–11 already done this watch.

## Access notes

- `gh` as the cloud `cursor` identity could not view Walkthu/Plot until RequestAccess. After grant, git clone worked. Composio GitHub is IsaiahCalvo for filing issues.
- Did not change Vercel, Cloudflare, Supabase, Entra, or any account settings.
- Walkthru `apps/web/.env.local` was created locally with the public publishable values from `publicDefaults.ts`. Gitignored. Must not be committed.
