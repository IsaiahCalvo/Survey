# Pass 39 — moving between the apps

Local e2e only. Vault testers: Olive Owner, Eddie Editor, Vera Viewer. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (main). Plot live branch not opened. Kong `:54421`. Throwaway **P39ZIG307e**. Production not written. Live Plot Sign in not opened. Hosted Kal Voe origins aborted (never followed). Write **production ref** for those URLs.

Throwaway: shared project (Olive owner, Eddie editor, Vera viewer) with `P39ZIG307e sheet.pdf` + linked `P39ZIG307e walk`; Olive-only `P39ZIG307e secret` + `P39ZIG307e secret.pdf`. Cleaned at the end.

## Timings

| Hop | ms | Land |
| --- | ---: | --- |
| Sign-in (3 Survey + 3 Walkthu) | 21103 | Olive / Eddie / Vera still signed in |
| Open walk click (Survey) | 26 | `window.open` production ref `/survey-projects/{pid}/walks/{wid}` `_blank` |
| Open walk local rewrite | 12543 | Walkthu **This page isn't here** |
| Survey-project-walk (Olive, later) | 15839 | same 404 |
| Send to Plot | 9726 | POST `suite-transfer` **503**; Survey stayed on `:5173` |
| Send to Walkthru | 8036 | POST **503**; toast **The project transfer could not be completed.** |
| `?project=&doc=` Olive | 1866 then **4918** to canvas | right sheet; query stripped to `/` |
| `?project=&item=&kind=issue` Olive | ~4000 | ISS-1 open on Issues |
| `?project=&doc=` Vera (allowed) | 2317 | right project + sheet; still Vera |
| `?project=` secret (Vera, first hop) | 5000 | **P39ZIG307e proj** (a project she can open); no access copy |
| `?project=` fake UUID (Vera, first hop) | 5000 | same: **P39ZIG307e proj**; no access copy |
| Walkthu `/survey-projects/{pid}` | 1544 | right project; Open in Survey + Import PDF |
| Open in Survey local rewrite | 1995 | right sheet, Olive still signed in; query stripped |
| Back after that hop | — | Walkthu `/survey-projects/{pid}` still on that project |
| Import PDF into Walkthru | 7582 | **Free accounts are limited to 2 active documents** |
| Walkthu `/survey-projects/{secret}` (Vera) | ~4000 | **Project not found** / no access |

## Hops collected

| Control | Where | Href / action | Followed? |
| --- | --- | --- | --- |
| Account menu | Survey | Settings, Connected Storage, shortcuts, Sign out. **No Open Walkthru / Open Plot** | n/a |
| Open Walkthru | Survey New / Import | production ref `/` `_blank` | not followed |
| Open Plot | Survey New / Import | production ref `/?nightly=0` `_blank` | not followed |
| Open walk | Survey Files | production ref `/survey-projects/{pid}/walks/{wid}` `_blank` | rewritten to `:3000`; 404 |
| Open Plot | Survey Files | missing (no Plot drawings) | — |
| Send to Plot / Walkthru | Survey project header | POST local `suite-transfer` | 503; no production assign |
| Open in Survey | Walkthu project | production ref `/?project={pid}&doc={doc}` same tab | rewritten to `:5173`; right file |
| Import PDF into Walkthru | Walkthu project | button | Free 2-doc block |
| Open Survey | Walkthu avatar | not opened this pass (chip present; menu not captured) | — |
| Plot `:5174` | local home | New Project / Open…; no Sign in | not signed in |

## Protected / cleanup

Eddie P13 **editor**. E2E Sample Project present. P13 pin **P19 Camera pin**. `P39ZIG307e` projects **0**.
