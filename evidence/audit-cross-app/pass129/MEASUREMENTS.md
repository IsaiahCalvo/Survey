# Pass 129 — old data and migrations

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943d0` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P129ZIG307e` wiped to leftover **0**. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting.

Did not check older app commits onto the running servers. Older schemas came from `supabase/migrations` + git history; throwaway rows and `.plt` files were written in those older shapes, then opened on the current builds.

## Migrations (local replay, no RESET)

| Check | Result |
| --- | --- |
| `schema_migrations` count vs files | 393 / 393 before and after |
| Replay `20260518000002` then `20260602000000` twice | clean; CHECK still `survey-marker`…`form-field` |
| `ADD COLUMN IF NOT EXISTS` pin_* twice | NOTICE already exists, skipping |
| `20261208170000_walkthru_walk_invite_mail_end_date.sql` twice | both OK (file says every step can run twice) |
| Column default `document_annotations.annotation_type` after replay | still `'highlight'::text` |

## Survey SQL (postgres role, throwaway document)

| Insert | Result |
| --- | --- |
| `annotation_type='highlight'` | CHECK fail `document_annotations_annotation_type_check` |
| omit type (column default) | same CHECK fail |
| old enums `'text'` / `'shape'` | same CHECK fail |
| `'survey-marker'` with sparse fabric `annotation_data` | INSERT OK |

App code still treats `'highlight'` as a legacy Survey Marker (`LEGACY_SURVEY_MARKER_TYPE` in `packages/shared/src/surveyMarker.ts`). Migration `20260518000002` backfilled rows and dropped `'highlight'` from CHECK, but never changed the column default from the 2024 create table.

## Plot files

`parsePlot` / `POST /api/plots/open`:

| File | Result |
| --- | --- |
| kind+version+project+sections only (no layers / scheduleCopies / patchingTableStyle / lastOpenSheetId) | 200; in-memory defaults (13 layers) |
| extra `leftoverField` / `oldCameraCount` | 200; extras gone after serialize (`extraStripped: true`) |
| `version: 0` | 400 `Unsupported PLT version: 0` |
| missing `kind` | 400 `File is not a PLT` |

Desk: sparse file opened, “This Project has no Sheets yet”, Issue dialog “This Project has no Sheets to Issue.” Ctrl+S left the on-disk JSON as only `kind/version/project/sections` (defaults stay in memory). Version 0 and no-kind stay on the picker with a red error; P12Pass12Job was not opened.

## Walkthu

| Check | Result |
| --- | --- |
| `status='complete'` | CHECK fail `walkthroughs_status_check` (live set is draft / field-ready / capturing / review from first migration) |
| `kind='rect'` | CHECK fail `annotations_kind_check` (pen / highlighter only; shapes live in `stroke`) |
| sparse pen (no penType / stackOrder) | INSERT OK; kind still `pen` after Open |
| Jan 2024 draft walk | lists and opens; canvas empty because there is no floor asset |

## UI

- P129-null-cols.pdf (1 B, no storage object, created 2024) lists. Preview can show a placeholder drawing. Sheet column shows **P-129 Plumbing** while `sheet_number` stayed NULL (filename guess, `P` → Plumbing in `sheetRegister.js`). Open file does not open a viewer tab (400s). Export list toasted “Exported 1 drawing”.
- New/Import of the fixture PDF opened and exported on the current viewer without a crash.
- `dashboardViewMode=list` is ignored (only `grid` / `table`); the key was rewritten to `grid`.
- Legacy `SMART_FILL_BETA` is still read as the flag override. Old `survey.openTabs` (no `.v1`) is not migrated.
- `walkthrough.homeLayout=grid` is still the live key.
