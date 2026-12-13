# Pass 112 — moving between the apps

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600` (grant `expires_in` 3600 for A/B/C before and after). Mailpit `:18025` 200. Did not use the production ref (aborted). Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 name empty. Throwaway `P112ZIG307e` wiped (0 leftover users/projects). No Stripe. No real OAuth. No paid APIs. No real email.

Throwaway owner A, editor B, viewer C on hub `P112ZIG307e job` with linked walk and Plot drawing. Private project `P112ZIG307e private` (A only). Suite flag on in Survey (`survey.flag.suite=1`) and Walk (`walkthrough.flag.suite=1`).

## What was fine

- Owner A and editor B can sign into Survey and Walkthru separately as the seeded names. Chip text matches: **P112 Owner** / **P112 Editor** and **Synced · Pro** on both apps when signed in as the same person.
- Viewer C does not get **Send to Plot** / **Send to Walkthru**. Owner A does.
- Local Walkthru `?project=` of the hub opens that project. Back returns to `?section=projects`.
- Local Plot home has no Sign in and no suite Open links. P12Pass12Job is listed under Recent; it was not opened.
- Guest `?guest=` did not expose suite Open / Send controls (landed signed-out empty Documents).
- Protected projects and Plot-jobs folder unchanged after wipe.

## What went wrong (this pass)

- **Open walk**, **Open Plot**, **Open in Plot to export**, Walkthru **Open in Survey** and **Open in Plot** all point at the production ref (`suiteApps.js` / `suite-apps.ts`). Open walk uses `window.open` (new tab). Open Plot is `target=_blank`. Open in Survey / Open in Plot are same-tab. Not followed.
- Survey account menu with the suite flag on is still Settings / Connected Storage / Keyboard shortcuts / Sign out. No Open Walkthru or Open Plot. `walkthruAppUrl` is imported in HubShell and unused.
- Signing into Survey as A does not sign into Walkthru in the same browser. Walk shows Sign in. Signing Walk as B leaves Survey still A (no shared `kv_sb_auth` on `127.0.0.1`; each origin has `sb-127-auth-token`).
- Signing out of Survey (logout POST) leaves Walk signed in as A even after Walk reload.
- Viewer C still sees **Open walk** and **Open Plot**. The local Walk URL for that walk is **Walkthrough not found** both before and after C is removed from the Survey project.

## New vs already filed

See GitHub. Screenshots in `shots/` match `captions.json`. Blank captures (`s-signout-self`, `s-a-after-w-b-reload`) are labeled as blank; identity claims use the other shots plus `result.json`.
