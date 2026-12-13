# Pass 67 GitHub return (copy bodies; do not post tokens)

## New issue — Survey (cross-app)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Survey blocks Create account until Terms are ticked; Walkthu Create account has no checkbox; Plot has no legal links`

**Body:**

**Severity:** medium

Pass 67, local e2e. Fresh throwaway Fay First. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did **not** click live Plot Sign in. Did not use the production ref. Mailpit `:18025` stayed empty (local Survey signup does not send confirm mail).

**Steps**
1. Open Survey `/?signup=1`. Fill email, Fay / First, a valid password. Click **Create account** with the Terms box clear.
2. Tick **I agree to the Terms of Service and Privacy Policy.** Create account. Local `/terms.html` and `/privacy.html` are **200**.
3. Open Walkthu `/auth` (Welcome back). Follow **Create an account** to `/auth?view=create`.
4. Open Plot local `:5174`. Do not click Sign in.

**What went wrong**
Survey will not create the account until the Terms box is ticked (*Tick the box to agree to the Terms of Service and Privacy Policy.*). The same Kal Voe account is then valid in Walkthu.

Walkthu's own Create account has **no Terms checkbox** and no in-form Terms/Privacy links. Legal copy is only the footer (`https://kalvoe.com/privacy` and `/terms`, both **200**). One Name field, no Google. A person who starts in Walkthu can create without ever seeing the box Survey requires.

Plot's first screen has **no** Terms, Privacy, Help, Docs, or Sign in. Copy is *Shop drawings for a job. One .plt in the job folder.*

Survey Help & support is behind `help-menu` (not defaultOn). Did not turn the flag on. The dialog's HELP_LINKS still point at `https://survey.kalvoe.com/faq|/status|/whats-new`, which curl **403** from this VM. Walkthu footer **Docs** is `https://kalvoe.com/docs/walkthru` (**200**, title *Walkthru guide*).

Not #2497 (wording table). This is the first-run legal gate: one app requires a tick, one does not, one has no links.

**Expected**
The same Create account card and the same Terms tick in Survey and Walkthu. Plot's empty desk should link Terms and Privacy, or say it is local files only. Help URLs should be the kalvoe.com pages that actually return 200.

**Recommended fix**
Reuse Survey's Terms checkbox and `/terms.html` `/privacy.html` (or kalvoe.com) on Walkthu Create account. Add the same two links on Plot's start card. Point Survey HELP_LINKS at `kalvoe.com` the way Walkthu already does.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass67

![Survey Create account Terms gate](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass67/shots/01b-survey-terms-gate.png?raw=true)

![Walkthu Create account, no Terms box](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass67/shots/21-walk-signup.png?raw=true)

![Plot start, no legal links](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass67/shots/30-plot-landing.png?raw=true)

![Survey local Terms 200](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass67/shots/13-survey-terms.png?raw=true)

## Comment — Survey #2497

Pass 67, first 10 minutes on a **new** local account (Fay First), not Olive. Same wording split, with first-run facts:

| Thing | Survey | Walkthu | Plot |
| --- | --- | --- | --- |
| Create | Modal, First+Last, Google, Terms box | Welcome back first; Create is a **link**; one Name; no Terms box; no Google | No account |
| Empty | **No documents yet** + **Try a sample drawing** | Home labeled **Documents** but copy is **Drop a floor plan** / **New document** | **New Project** / **job** / `.plt` |
| Templates | Always in the sidebar; Free: **Templates are part of Pro** | **Set up a template**; Free can create | — |
| First result | Sample **2043 ms**, Export PDF **4573 ms** | Upload **6575 ms** then #1054 | Add Sheet → Place → **Issue PDF** |
| Export word | **Share or export** | none | Title-bar **Issue** (collides with Survey Issues) |
| Chip | **Fay First · Free** | **e2e-p67-owner · Free**. Settings Display name is **empty** | — |

Walkthu Projects empty still has a **Survey documents** row. Plot Issue dialog: *Every page is Arch D. Floor plans and Patching Sheets share that size.*

Shots: `02-survey-after-signup.png`, `04-survey-templates.png`, `21-walk-signup.png`, `23-walk-empty-home.png`, `26-walk-account.png`, `29d-walk-section-settings.png`, `36-plot-issue-dialog.png`. Evidence tree pass67.

## Comment — Walkthu #1054

Pass 67, same prepare fail on a **brand-new** Free account (Survey signup, then Walkthu sign-in **274 ms**). Empty Home: **Drop a floor plan here to start** / *A PDF, JPG, PNG or HEIC.* Upload of `clickable-link-test.pdf` via the home file input: **6575 ms**, toast **Could not prepare this upload.** Retry. `walkthru.walkthroughs` for that user stayed **0**. No first pin, no first export.

Olive was not used. Still the first-minute dead end. Shot `27-walk-first-upload.png`. Evidence pass67.

## Comment — Walkthu #1028

Pass 67, brand-new user. Account menu **Settings / Account**. Direct `/settings`: page **This page isn't here** (curl HTTP **200**, SPA). `/?section=settings` opens Settings; Display name is empty even though Survey signup stored **Fay First**.

Still the same 404 copy as Pass 26. First-run extra: the empty Display name is why the chip is the email local-part. Shots `29-walk-settings.png`, `29d-walk-section-settings.png`.

## Skipped

- Survey sample + export worked (2.0 s / 4.6 s). No ticket.
- Plot first useful result (Add Sheet, Place, Issue PDF 5763 bytes) worked. Did not open P12. Did not click Sign in.
- Mailpit **0** after Survey signup: local stack auto-confirms. Not filed.
- `survey.kalvoe.com/faq` **403**: Help dialog is flag-off for a new user. Did not enable `help-menu`.
- Local Walkthu `/docs` empty SPA: footer Docs already goes to kalvoe.com (200). Not filed.
- #2212 empty Files/Documents/walks: first-run copy is in the #2497 comment.
- Repeat-only notes with nothing new: skipped.
