# Pass 124 — dialog behavior part 2 (leftover dialogs)

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Did not use the production ref. Did not open live Plot Sign in. Did not open P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin 0 rows. Throwaway `P124ZIG307e` wiped. No Stripe. No real OAuth (Google/Microsoft hosts aborted). No paid APIs. No real email. No secret hunting. Did not re-file Pass 123 (#2602, #940).

## Inventory (opened this pass)

| App | Surface | Kind | Escape | Outside click | X / Cancel | Typed input | Reopen | Short window | Back (extra history) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Survey | Manage team | dialog | **Stays open** while Find a teammate is focused (search text kept) | First click while typing is meant to end typing; dialog stayed | No X; **Done** closes | Search **kept** | Same filtered list | 1280×600 fit (email frame dropped). 800×500 helper landed on Projects list, dialog not open | Stays open |
| Survey | Invite User (on Manage team) | dialog | One Escape **closes Invite only** (stack OK) when not typing | Stayed (click hit parent card) | X on Invite; Cancel present | Probe typed into parent search | — | — | Stays open |
| Survey | New issue | dialog | Closes | Scrim closes | X and Cancel close | Silently **dropped** | **Fresh** empty title | 1280×600 fit, buttons not clipped. 800×500 helper landed on Projects list | Stays open |
| Survey | Send to Walkthru | toast, not a dialog | n/a | n/a | n/a | n/a | No dialog | — | — |
| Survey | Photos tab | page | n/a | n/a | Add photo (no dialog opened) | n/a | — | — | — |
| Survey | Templates | page | New template did not open a dialog | n/a | n/a | n/a | — | — | — |
| Survey | Export project | — | **Not in menu** (flag / overflow) | — | — | — | — | — | — |
| Survey | PDF viewer | viewer | Auto-opened after upload; More menu not in frame | n/a | Home / Close tab returns to hub | n/a | — | — | — |
| Survey | Bulk move / mark library | — | **Not opened** (upload auto-opened the PDF tab; Documents row count 0 while the viewer covered the hub) | — | — | — | — | — | — |
| Walkthu | Send to Survey | native dialog | Closes | **Stays open** | X closes; no Cancel | No text field | — | Fits 1440 | Stays open |
| Walkthu | Google Drive picker | dialog | Aborted OAuth; local **Finish signing in with Google** | not fully measured | X present | n/a | — | — | stayed on `127.0.0.1:3000` |
| Walkthu | OneDrive picker | dialog | Aborted OAuth; **Checking your Microsoft sign-in** | not fully measured | X present | n/a | — | — | stayed local |
| Walkthu | Pin delete / lightbox | — | Walk had no floor plan; Node Delete had no confirm; no media | — | — | — | — | — | — |
| Walkthu | Phone Share | menu | — | — | — | n/a | — | 390×844 dropdown, not a sheet | — |
| Plot | Issue PDF | dialog | **Closes** | **Closes** | Cancel closes; no X | Page-range number fields skipped | — | **Fits** 1280×600 and 800×500 (buttons not clipped) | Stays open |
| Plot | Duplicate Sheet | dialog | First Escape closed leftover **tab menu**, dialog stayed; Cancel closes | Scrim closes | Cancel closes; no X | Number floor field skipped | — | Fits 1440 | Stays open |
| Plot | Resize this Sheet by ratio | dialog | **Stays open** | Closes | Cancel closes; no X | Ratio **kept** (`P124 draft keep`) | Same text | Fits 1440 | Stays open |
| Plot | Phone File drawer | drawer | **Closes** | — | — | n/a | — | Fits 390×844 | — |
| Plot | Phone Sheets drawer | drawer | — | — | Duplicate… in the sheet list | n/a | — | Fits 390×844 | — |
| Plot | Paste / clash / Export / delete device / calibrate form | — | Paste control did not open; File has no Export (#929/#834); Delete had no confirm; Calibrate start did not open a dialog | — | — | — | — | — | — |

## Stack, scroll-lock, focus

Invite User on Manage team: 2 dialogs. One Escape closed Invite, left Manage team. Survey hub `overflow` `visible/visible`. Plot Issue/Duplicate/Resize `hidden/hidden`. Walk Send `hidden/visible`. Toasts: Send to Walkthru showed **Add a PDF to the project before sending it** / **Preparing the project for Walkthru** instead of a card.

## Drafts (text inputs only; number fields skipped)

| Surface | After Escape reopen |
| --- | --- |
| Survey Manage team search | `P124 draft keep` **kept**; list still filtered |
| Survey New issue title | `""` **fresh** |
| Plot Resize ratio | `P124 draft keep` **kept** |

## Caption checks

Dropped frames with the throwaway owner email: `s-manage-team-open`, `s-manage-team-1280x600`, `s-stack-team-invite-esc`. Recaptioned: `s-toast-after-upload` (PDF tab, not a toast), `s-handoff-*` (toasts, no dialog), `s-pdf-more` (no More menu in frame), `s-new-issue-800x500` / `s-manage-team-800x500` (Projects list, dialog not open), `w-phone-share` (dropdown), `w-phone-more` (empty walk).

## Protected / wipe

Eddie `editor` on P13. Sample `E2E Sample Project`. P19 `0` rows. Plot jobs only `P12Pass12Job`. Leftover Pass 124 throwaway users `0`. JWT `3600` before and after.

## GitHub

- Survey [#2603](https://github.com/isaiahcalvo/survey/issues/2603) Manage team Escape while search is focused.
- Walkthu [#1082](https://github.com/IsaiahCalvo/Walkthu/issues/1082) Send to Survey outside click.
- Plot [#941](https://github.com/IsaiahCalvo/Plot/issues/941) Resize ignores Escape; Issue PDF closes.
- No comments on #2602 / #940 (nothing new: Issue fits short windows; Duplicate's first Escape closed the leftover tab menu, which is stack, not File staying open).
