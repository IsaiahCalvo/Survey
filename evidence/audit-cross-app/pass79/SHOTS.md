# Pass 79 screenshots

Every file listed here was opened and matches this caption. Blank `27`, silent-looks-like-hub `25`, Print-not-on-landing `51`, and harness-miss `46` are not cited.

| File | Caption |
| --- | --- |
| `shots/10-survey-empty-signin.png` | Survey Welcome back, empty Sign in. Chrome **Please fill out this field.** on Password. No in-app next step. |
| `shots/11-survey-bad-email.png` | Survey email `not-an-email`. Chrome **Please include an '@' in the email address.** English-only browser jargon. |
| `shots/12-survey-wrong-password.png` | Survey **That email and password don't match. Try again, or use Forgot password.** Stays in the dialog. |
| `shots/13-walk-empty-signin.png` | Walkthru Welcome back, empty Sign in. Chrome **Please fill out this field.** Footer **Docs** / **Contact**. |
| `shots/13b-walk-docs-clicked.png` | Walkthru Docs (aborted). Chrome **This site can’t be reached** for production ref `/docs/walkthru`. |
| `shots/14-walk-bad-email.png` | Walkthru `not-an-email`. Same Chrome **Please include an '@'** bubble. |
| `shots/15-walk-wrong-password.png` | Walkthru **Email or password is incorrect.** No “Forgot password” in the error (link is below). Differs from Survey. |
| `shots/21-survey-create-empty-disabled.png` | Survey Create project, empty name. **Create project** disabled. No “Project name is required”. |
| `shots/22-survey-not-pdf.png` | Survey **“notes.txt” was not added. This file is not a PDF.** Stays in the dialog. |
| `shots/23-survey-postgres-toast.png` | Survey Create project after intercepted 23505: **Couldn’t save the project: duplicate key value violates unique constraint "projects_name_user_id_key". Check your connection and try again.** Postgres text plus a wrong next step. |
| `shots/24-survey-429.png` | Survey toast after 429 on PDF upload: **Couldn't prepare the document in the cloud: Too Many Requests**. No wait / Retry-After. |
| `shots/26-survey-not-found.png` | Survey `/?project=` missing UUID. Still the live **P79ZIG307e job**. No not-found copy. |
| `shots/28-survey-403.png` | Survey toast after 403 `permission denied for table documents`: **Couldn't add the document to your account. Reload Survey and try again.** Reload is the wrong next step. |
| `shots/30-survey-viewer-job.png` | Bravo (viewer) sees **P79ZIG307e sheet.pdf**. Team **PB Bravo Viewer**. **New / Import** still on the bar. |
| `shots/32-survey-menu-no-help-flag.png` | Bravo account menu (no `help-menu` flag): Settings, Connected Storage, Keyboard shortcuts, Sign out. **No Help & support**. |
| `shots/33-survey-shortcuts.png` | Survey **Keyboard shortcuts** overlay from the account menu. |
| `shots/34-survey-crash-reports.png` | Settings → Crash reports. **Nothing is sent anywhere. Copy them and paste them to us.** Empty: **No crashes recorded on this device.** |
| `shots/35-survey-menu-help-on.png` | Alpha menu with throwaway `localStorage` `survey.flag.help-menu=1`: **Help & support** appears. |
| `shots/36-survey-help-dialog.png` | Help & support: start steps, reload, **Questions and answers / Service status / What's new**. Those three hrefs are production ref. |
| `shots/41-walk-svg-reject.png` | Walkthru banner **SVG isn't supported yet — try PDF, PNG, JPG, or HEIC** + Retry. |
| `shots/42-walk-empty-file.png` | Walkthru banner **Empty file** + Retry. No “what to do”. Differs from Survey “This file is empty.” |
| `shots/43-walk-failed-save.png` | Walkthru 500/postgres intercept: **Could not prepare this upload.** + Retry. No raw Postgres. |
| `shots/43b-walk-429.png` | Walkthru 429: the **same** **Could not prepare this upload.** banner. No wait. |
| `shots/44-walk-not-found.png` | Walkthru `/walkthroughs/` missing UUID: **Walkthrough not found** / **It may have been deleted, or you may not have access.** / Go to Home. |
| `shots/45-walk-shortcuts.png` | Walkthru `?` in the viewer: **Keyboard shortcuts**. Not in the Home account menu. |
| `shots/46b-walk-home-menu.png` | Walkthru Home account menu: Settings / Account, Connected Storage, Sign out. **No Help, Docs, or shortcuts.** Banner still **Could not prepare this upload.** |
| `shots/47-walk-offline.png` | Walkthru reload while offline: Chrome dino **ERR_INTERNET_DISCONNECTED**. App copy never appears. |
| `shots/48-walk-viewer.png` | Bravo on Alpha’s walk: **View only. Ask the owner if you need to edit.** Empty state still **Add plan** and “delete this walkthrough from Home”. |
| `shots/49-walk-viewer-upload.png` | Viewer Add plan of a PDF: **Couldn’t prepare the PDF preview. Try the file again.** Not a permission sentence. |
| `shots/50-plot-landing.png` | Plot local landing. **New Project** / Open…. RECENT lists **P12Pass12Job**. No Sign in. No Help / Support / Docs / shortcuts. Did not click Sign in. Did not open P12Pass12Job. |
| `shots/52-plot-empty-create.png` | Plot Create Project, empty fields: red **Job folder is required**. Create stays enabled. |
