# Pass 123 — dialog and popover behavior

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P123ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email. No secret hunting. Keyboard/screen-reader coverage was an earlier pass; this pass is close, scrim, lost input, stack, short windows, and Back.

## Inventory (opened this pass)

| App | Surface | Kind | Escape | Outside click | X / Cancel | Typed input | Reopen | Short window | Back (with extra history) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Survey | Welcome back | dialog | Closes | Scrim closes | X closes; no Cancel | Email **kept** after Escape | Stale email | **800×500 clips Create / Continue without**; inner scroll shows Create, not Continue. 1280×600 clips Continue without | First history → blank (harness). With `pushState`, not retested on auth |
| Survey | Account menu | menu | Closes | — | none | n/a | — | — | First history → blank |
| Survey | New / Import | dialog | Closes | Scrim closes | X closes; no Cancel | Transfer-link field; first probe unmeasured | — | **800×500 clips Choose a file**. 1280×600 fits | Stays **open** after Back (`/?p123hist=1` → `/`) |
| Survey | Create project | dialog | Closes | Scrim closes | X and Cancel close | Silently **dropped** | **Fresh** empty name | Fits 800×500 and 1280×600 | First history → blank |
| Survey | Upload review | dialog | Closes **top only**; New / Import stays | — | Cancel present on open | — | — | Fits at 1440 | First history → blank |
| Survey | Project ⋯ menu | menu | Closes | — | none | n/a | — | — | — |
| Survey | Settings | dialog | Closes | — | X | — | — | — | Clicking New / Import did **not** stack on top |
| Walkthu | Welcome back | **page**, not a modal | n/a | n/a | n/a | n/a | n/a | Fits 800×500 / 1280×600 | n/a |
| Walkthu | Account menu | menu | Closes | — | none | n/a | — | — | First history from home → `/auth` (sign-in was previous entry) |
| Walkthu | New / Import | dialog | Closes | — | X | No text field | — | Fits (Choose file visible) | Stays **open** after Back |
| Walkthu | Rename document | dialog | Closes | Scrim closes | X and Cancel | Silently **dropped** | **Fresh** original name | — | — |
| Walkthu | Share walkthrough | dialog | Closes | — | X / Done | No draft typed | — | — | — |
| Walkthu | Delete confirm | alertdialog | Closes | — | X / Cancel | n/a | — | — | — |
| Plot | Create Project | dialog | Closes | Scrim closes | Cancel (no X) | **Kept** | **Stale** name | Fits 800×500 / 1280×600 | Stays open after Back with extra history unmeasured on landing timeout; first probe Back → blank |
| Plot | Open PLT | dialog | Closes | Scrim closes | Cancel | n/a | — | Fits | First history → blank. Lists P12 **name** only; not opened |
| Plot | File menu | menu | **Stays open** | Desk click **closes** | none | Typed rename **stays** | Menu still open | — | Back to same desk URL; menu closed in first probe |

## Inventory (not opened)

Survey: Bulk move/copy, Manage team, Invite, role explainer, photo lightbox, mark-library save, Walkthru handoff, paper templates, Excel layout, project export, issue create, PDF-viewer dialogs, mobile sheets, toasts (`showToast`). Walkthu: send-to-app, pin delete, audio attach, measure scale, media lightbox, shortcuts sheet, blank page, drawing versions, Drive/OneDrive pickers, upload progress, phone sheets. Plot: print, duplicate, delete, clash, paste, resize, export, calibrate, Issue, phone drawer.

## Stack, scroll-lock, focus

Upload review over New / Import: one Escape closed review only. Settings then New / Import: Import did not open on top; one Escape closed Settings. Survey overlay `overflow` stayed `visible/visible` (no `body` lock). Plot create/open used `hidden/hidden`. Walk home `hidden/visible`. Focus return after stack was not instrumented beyond “top dialog still there.”

## Drafts (read `inputValue`, no `fill("")`)

| Surface | After Escape reopen |
| --- | --- |
| Survey Welcome back email | `P123 draft keep` **kept** (React state while closed) |
| Survey Create project name | `""` **fresh** (`setProjectName('')` on open) |
| Walkthu Rename | original walk name **fresh** |
| Plot Create Project name | `P123 draft keep` **kept** (`closeFileDialog` does not clear `state.projectName`) |

## Caption checks

Dropped shots that did not match: first-run Walk rename/share/delete Escape frames (Welcome back `/auth`, not those dialogs); Survey/Walk account-menu frames (throwaway email on screen); Settings (email on screen); `s-new-doc-*` (empty Documents, dialog never opened). `s-upload-review-esc` is New / Import after review closed, not a closed review. `s-share-open` is the project ⋯ menu, not Share. `p-file-menu-esc` / `p-file-esc-on-button` show File still open.

## Protected / wipe

Eddie `editor` on P13. Sample `E2E Sample Project`. P19 `0` rows. Plot jobs only `P12Pass12Job`. Leftover Pass 123 throwaway users `0`. JWT `3600` before and after.

## GitHub

- Survey [#2602](https://github.com/isaiahcalvo/survey/issues/2602) short-window Welcome back / New / Import.
- Plot [#940](https://github.com/IsaiahCalvo/Plot/issues/940) File Escape + Create Project stale name.
- No comments (nothing new on #2554 Back-from-issue, #2578 F5 issue draft, #1068 drop outline, #834 Export Escape).
