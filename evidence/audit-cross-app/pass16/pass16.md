# Pass 16 — tab snap-back, Survey→Walkthru reverse, Send, Vera

Local only. Vault testers (Olive Owner, Vera Viewer). Throwaway P13 `0a6526ab-2f3f-4f88-b1fd-12537a127743`. Seed untouched. No product PRs. Temporary Vite `allowedHosts` patches reverted.

## Snap-back (clean repro)

On `https://survey.kalvoe.com/` (Caddy → local Vite), with P13 open and the Files Walkthru embed showing:

1. Click **Issues**. The Issues tab and `[data-project-items=issue]` come up.
2. Sit still ~6s. Selected tab returns to **Files**. Main frame navigates to `https://survey.kalvoe.com/` about once a second.
3. Same pattern for **Photos**.

Sequence from the first clean sample: `Issues>Issues>Issues>Issues>>>Files>Files>…`.

This is not #2308 (closed: hover CSS `transition: all 0s`, no pressed step). `listTab` is `useState('files')` and is not persisted, so any full reload resets the chrome to Files.

Cause on this stack: Survey only writes `kv_sb_auth` cookies when the Supabase URL host starts with the production ref `cvamwtpsuvxvjdnotbeg`. Local e2e is `sb.kalvoe.com`, so the session lives in `localStorage` key `sb-sb-auth-token`. `watchKalvoeAccount` still runs on `*.kalvoe.com`, reads an empty cookie (`storedUserId === null`), sees that it is not Olive’s id, and calls `location.reload()` every ~1s. Related: #2171 (SSO cookies never written for a non-production issuer). The user-visible tab snap is not described there.

Control: the same click on `http://127.0.0.1:5173/` (not a Kal Voe cookie host) keeps **Issues** selected after 2.5s with the panel still mounted.

## Reverse (Survey → Walkthru)

On localhost Survey, Olive:

- Created **ISS-4** `P16 ISS reverse #2239` (240 ms). Description `P16 Survey note for reverse #2239`. Discussion comment `P16 Survey issue comment / note reverse` (`project_item_comments` `1e1bfebf-…`).
- Uploaded a red PNG on Photos (1 of 1). `project_photos` `72fe3043-…` on P13.
- Walkthru walk `a4f9269c-…` still shows only **P15 Walkthru comment for #2199**. No P16 issue title, note, or Survey photo. Matches #2239 / #2451.

## Send to Plot / Walkthru

Olive can see both buttons. Clicking **Send to Plot** shows `Preparing the project for Plot…`. `POST https://sb.kalvoe.com/functions/v1/suite-transfer` returns **503** (local e2e edge runtime is off). A second click while that request is in flight is ignored (`transferSending`). Plot on this SHA still has no suite/Supabase client.

## Vera (viewer)

Survey P13: **Send to Plot** / **Send to Walkthru** / **+ New / Import** hidden. Issues has no **+ New issue**. Issue detail: title disabled, no comment box. Photos: the red photo is visible, no **Add photo**.

Walkthru: signed in as Vera, opening Olive’s walk shows **Walkthrough not found** / no access. Survey project viewer is not a Walkthru collaborator.

Plot: no accounts. Same local `.plt` picker (`P12Pass12Job`). No role checks.

## Writes

All rows landed on `supabase_db_survey-e2e` (Unix socket, `current_database = postgres`). `sb.kalvoe.com` is Caddy → local Kong `:54421`, not production.
