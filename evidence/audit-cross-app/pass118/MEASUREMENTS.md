# Pass 118 — form validation

Local e2e only. Survey `ea0896ff0` `:5173`, Plot `2671aee1f` `:5174`, Walkthu `e3d5943` `:3000`, Kong `:54421`. JWT `GOTRUE_JWT_EXP=3600`. Mailpit `:18025`. Did not use the production ref. Did not open live Plot Sign in. Did not click P12Pass12Job. Eddie stays editor on P13. E2E Sample Project name unchanged. P19 Camera pin is not in this local DB (0 rows). Throwaway `P118ZIG307e` wiped. No Stripe. No real OAuth. No paid APIs. No real email (Mailpit only). No secret or key hunting. Hostile text not re-run.

## Forms and dialogs (inventory)

| App | Form / dialog | Fields | Required | UI max / min | DB / other | When error | Next to field | Enter | Busy disable |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Survey | Welcome back | Email, Password | both HTML5 required | none | GoTrue | submit (native); mismatch is a **banner** | native on Email; banner not next to Password | untested | Sign in stays enabled |
| Survey | Create account | Email, First, Last, Password, Confirm, I agree | first+last+email+terms required | password 12+ classes | GoTrue | submit native / checklist | checkbox tooltip; checklist under Password | — | Create account enabled |
| Survey | Reset password | Email | required | none | GoTrue / Mailpit | submit native | yes | — | Send enabled until check |
| Survey | Create project | Project name; PDFs optional | trim required (button) | maxlength **255** | `projects.name varchar(255)` | live disable; duplicate **on submit** | duplicate yes | yes if trim | Create disabled until trim |
| Survey | Rename project | Name | trim (Save disabled) | 255 when passed | varchar(255) | live disable | no message | — | — |
| Survey | New issue | Title | trim (Create issue disabled) | maxlength **200** | `project_items.title` CHECK ≤200 | live disable | no message | yes (form) | Creating… |
| Survey | Issue detail | Due date, Description, Labels | due optional | date none; desc unbounded | due `date`; desc `text` | none | — | — | saves on change |
| Survey | Invite User | Emails textarea, optional note | none HTML | emails no max; note 500 | invites | **no message** on `not-an-email` in this pass | no | — | Send Editor invite stayed enabled |
| Survey | Edit profile | First / last | required in UI | — | `users` | — | — | — | — |
| Walkthru | Welcome back | Email, Password | HTML5 required | none | same GoTrue | submit native | yes | — | Sign in enabled |
| Walkthru | Create account | Name **optional**, Email required, Password | Name required=false | password customValidity | same policy as Survey | submit | tooltip on Password | — | Create account enabled |
| Walkthru | Reset password | Email | required | none | Mailpit | submit native | yes | — | Send reset link enabled |
| Walkthru | Create project | Project name (inline, not a dialog) | HTML required + trim disables Create | maxlength **200** | `projects.name varchar(255)` (#1072) | live disable; **duplicate creates a second row** | no duplicate alert | yes | Create disabled until trim |
| Walkthru | Rename document | Name | trim; “Name cannot be blank.” | maxlength 200 | `walkthroughs.name` unbounded `text` | submit | yes (code) | form | Save while saving |
| Walkthru | Share / Members | no email field | — | — | opens Copy link / Manage members in Survey | — | — | — | — |
| Plot | production Sign in | skipped | — | — | production ref | never opened | — | — | — |
| Plot | Create Project | Job folder, Project name | trim after submit | **no** input maxlength; submit **80** | local folder; `plot.jobs.name` CHECK 1–200 (#936) | **submit** | `.field-error` under the field | yes | Create stays enabled |
| Plot | Camera Schedule VLAN | string | optional | none | unconstrained string | none | — | — | — |

## Cross-app same field

| Field | Survey | Walkthru | Plot | Match? |
| --- | --- | --- | --- | --- |
| Project name empty / whitespace | Create disabled, no message | Create project disabled, no message | submit: `Job folder is required` / name required after trim | Plot talks; Survey/Walk stay silent |
| Project name max | 255 = DB | **200** UI vs 255 DB | **80** submit vs `plot.jobs` 200; no maxlength | #1072, #936 |
| Duplicate project name | `A project with this name already exists.` next to field | **creates a second project with the same name** | not re-checked (second Create left the landing page) | **new** |
| Illegal `<>:"/\|?*` | allowed in DB names | allowed | `Project name cannot use these characters` | Plot filesystem vs suite DB |
| Sign-in empty | native “Please fill out this field.” | same native string | no local auth | agree |
| Sign-in bad password | banner above fields | (not re-run signed-in fail) | — | Survey banner not next to Password |
| Sign-up name | First + Last **required** | Name **optional** | none | comment #2550 |
| Password policy | 12+ classes, live checklist | same customValidity “Your password needs every rule below it.” | none | agree |
| Issue title | 200 UI = DB check; whitespace disables | n/a | n/a | OK |
| Issue due | native date, **no min/max**; 1999 and 2099 save | n/a | n/a | no range |
| Invite email | textarea, no maxlength, `not-an-email` showed no error | no invite field on Share / Members | n/a | Survey gap |
| Description | issue textarea unbounded (`maxLength=-1`); project settings 1000 (#2581) | walk name 200 vs unbounded text | — | #2581 |

## Caption checks

- `s-signin-empty.png` Welcome back empty Email/Password.
- `s-signin-bad.png` mismatch **banner** above the fields (caption matches).
- `s-signup-empty.png` Create account; native tooltip on **I agree**.
- `s-reset-empty.png` Reset password empty Email, “Please fill out this field.”
- `w-signin-empty.png` Walk Welcome back empty.
- `w-signup-empty.png` Walk Create account; Name empty (optional); short-password tooltip.
- `w-forgot-empty.png` Reset password empty Email, Send reset link enabled.
- `s-create-empty.png` Create project empty, Create project disabled, no inline error.
- `s-create-dupe.png` red “already exists” under Project name.
- `w-create-empty.png` whitespace name, Create project disabled.
- `w-create-dupe.png` **two** rows named P118ZIG307e job, header “2 projects” (recaptioned to match).
- `w-invite-bad.png` Copy project link / Manage members in Survey; no email field (recaptioned).
- `s-issue-title.png` ISS-3 created after Enter (recaptioned).
- `s-issue-due.png` Due 12/31/2099 (recaptioned; not the 1999 fill).
- `s-invite-bad.png` `not-an-email` masked; Send still enabled; role menu open; no error (recaptioned).
- `p-create-empty.png` empty Job folder + Project name, Create enabled (recaptioned).
- `p-create-81.png` field-error max 80 under Project name.

## What was fine

- Survey Create project maxlength 255 matches `varchar(255)`. Duplicate name surfaces next to the field. Enter submits.
- Survey New issue maxlength 200 matches the DB check. Whitespace disables Create issue. Enter submits a trimmed title.
- Sign-in / reset empty fields use the same native required string in Survey and Walkthru.
- Password rules match (12+, classes, no spaces, not name/email). Walk customValidity is clear.
- Plot empty/81/illegal messages sit under the field in red.
- JWT stayed 3600. Protected rows untouched. Plot-jobs left as `P12Pass12Job` only. Throwaways wiped.

## What went wrong (this pass)

- Walkthru Create project **accepts a duplicate name** that Survey rejects. New issue.
- Project name caps still disagree: Walk 200 vs Survey/DB 255 (#1072); Plot 80 vs `plot.jobs` 200 and no input maxlength (#936).
- Create empty/whitespace: Survey and Walk disable the button with no message; Plot shows a field-error on submit.
- Sign-up: Survey requires first + last (+ Terms); Walk Name is optional and has no Terms tick (#2550).
- Survey Invite by email is a free textarea (`maxLength=-1`); `not-an-email` did not show a field error in this frame.
- Issue due dates have no min/max (1999 and 2099 both save).
- Plot VLAN/switchPort are unconstrained strings; no device row on the throwaway job to type into.
- Plot Sign in is the production ref and was not opened.
