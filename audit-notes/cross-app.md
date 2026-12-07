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

## Next (uncovered)

- Wheel / pinch / trackpad zoom and pan side-by-side with a real signed-in job (needs local test users, not production).
- Undo/redo and text-box feel with the same PDF in all three.
- Measure tool icons and colors vs SUITE-RULES colour set.
- Two local users on one Survey project (Yjs) vs Walkthru 409 vs Plot single editor, with made-up data on a local stack.
- Walkthru phone Share menu overflow (existing tester issues #729/#730) only if still broken on current master — already filed.

## Access notes

- `gh` as the cloud `cursor` identity could not view Walkthu/Plot until RequestAccess. After grant, git clone worked. Composio GitHub is IsaiahCalvo for filing issues.
- Did not change Vercel, Cloudflare, Supabase, Entra, or any account settings.
- Walkthru `apps/web/.env.local` was created locally with the public publishable values from `publicDefaults.ts`. Gitignored. Must not be committed.
