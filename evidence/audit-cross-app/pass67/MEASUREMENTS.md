# Pass 67 — a brand-new user's first 10 minutes

Local e2e only. Throwaway **`e2e-p67-owner@example.test`**. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive/Eddie/Vera present, P19 pin intact. Throwaways wiped (`e2e-p67%` auth **0**, `P67ZIG307e` projects **0**, Plot jobs only **P12Pass12Job**). Did not post tokens or invite links. Mailpit `:18025` stayed at **0** messages.

**How:** Vite **5173 / 3000 / 5174**. Playwright Chromium `channel: chrome`. Survey `/?signup=1` → Create account (Terms checkbox) as Fay First. Same email signed in on Walkthu. Plot local New Project **P67ZIG307eJob** / **P67ZIG307ePlot** (opened from Recent on the second pass; never P12).

SHAs: Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

## Timings (ms)

| Step | ms | Result |
| --- | ---: | --- |
| Survey first paint (`/?signup=1`) | 99 | Create account dialog |
| Survey Create account (after Terms tick) | **499** | Hub, chip **Fay First · Synced · Free** |
| Survey Try a sample drawing → canvas | **2043** | `Sample floor plan.pdf` |
| Survey Export annotated PDF | **4573** | `Sample floor plan-annotated.pdf` **3327** bytes |
| Walkthu `/auth` paint | 495 | **Welcome back** (Create is a link) |
| Walkthu Sign in with the Survey account | **274** | Empty Home |
| Walkthu first PDF upload | **6575** | **Could not prepare this upload.** Retry. Walks **0** |
| Plot first paint | 290 | No Sign in. Copy: *Shop drawings for a job. One .plt in the job folder.* |
| Plot New Project | 1590 | First run created the PLT |
| Plot open throwaway from Recent | 1227 | *This Project has no Sheets yet* |
| Plot Add Sheet + Place + Issue PDF | ~8 s open path | `P67ZIG307ePlot.pdf` **5763** bytes |

Mailpit after signup, after Walkthu, and at the end: **total 0**. Survey local signup does not send a confirm mail. The account is usable at once.

## Survey (first 10 minutes)

| Surface | Copy / behavior | Shot |
| --- | --- | --- |
| Create account | *One free Kal Voe account for Survey, Walkthru and Plot.* First name + Last name. Google. Guest *Continue without an account*. Terms checkbox. | `01-survey-signup.png` |
| Terms gate | Create without the box: **Tick the box to agree to the Terms of Service and Privacy Policy.** | `01b-survey-terms-gate.png` |
| Empty Home | **No documents yet** / *Upload a PDF, or drag one here, to start marking it up.* **New / Import** + **Try a sample drawing** | `02-survey-after-signup.png` |
| Hover New / Import | No tooltip chip in 700 ms | `03b-survey-newimport-hover.png` |
| Templates (Free) | **Templates are part of Pro** / *A survey starts from a template. On Free you can still mark up drawings.* | `04-survey-templates.png` |
| Archive | **Nothing in Archive** | `05-survey-archive.png` |
| Projects empty | **No projects yet** / *Create a project to group related documents.* | `06-survey-projects-empty.png` |
| Sample | Opens in **2043 ms**. Title *Sample floor plan.pdf*. Export toast *Downloaded Sample floor plan-annotated.pdf* | `08-survey-sample-open.png` `09-survey-after-sample.png` |
| First project | **P67ZIG307e first job**. Files: **No files in this project yet.** Tabs Files / Issues / Tasks / Activity / Photos | `11-survey-first-project.png` |
| Local Terms / Privacy | `/terms.html` **200** *Terms of Service — Kal Voe Suite*. `/privacy.html` **200** | `13-survey-terms.png` `14-survey-privacy.png` |
| Help & support | Not in the default account menu (`help-menu` is not defaultOn). Did not turn the flag on. | — |
| HELP_LINKS (code only) | `https://survey.kalvoe.com/faq\|/status\|/whats-new` curl **403** from this VM | — |

No tour. First useful result is the sample drawing, then export.

## Walkthu (same Kal Voe account)

| Surface | Copy / behavior | Shot |
| --- | --- | --- |
| `/auth` | Heading **Welcome back**. *Sign in to your Kal Voe account.* **Create an account** is a link, not a button. Footer: Privacy, Terms, Pricing, Docs, About, Contact. *The same Kal Voe account works in Walkthru, Survey and Plot, on web and phone.* No Google. | `20-walk-auth.png` |
| `/auth?view=create` | **Create account**. One **Name** field (not first/last). Same password rules. **No Terms checkbox.** Footer legal links only. *Already have one from Survey or Plot?* | `21-walk-signup.png` |
| After sign-in | Chip **e2e-p67-owner · Synced · Free** (not Fay First). Home **Documents** **0** | `22-walk-after-auth.png` |
| Empty Home | **Drop a floor plan here to start** / *A PDF, JPG, PNG or HEIC. Then walk it on your phone and drop a node on each thing you find.* **New document** / **Set up a template**. Subtitle also **No documents yet** | `23-walk-empty-home.png` |
| Templates | **No templates yet.** *Create a template to get started.* (Free can create; Survey Templates is Pro) | `24-walk-templates.png` |
| Projects | **No projects yet.** Sidebar **Survey documents** | `25-walk-projects.png` |
| Account | **e2e-p67-owner** + email. **Settings / Account**, Connected Storage, Sign out. No Help | `26-walk-account.png` |
| First upload | **Could not prepare this upload.** Retry. Still 0 documents | `27-walk-first-upload.png` |
| `/settings` | Page copy **This page isn't here**. curl HTTP **200** (SPA). Menu path `/?section=settings` works; Display name is empty | `29-walk-settings.png` `29d-walk-section-settings.png` |

Footer Docs → `https://kalvoe.com/docs/walkthru` **200**, title **Walkthru guide**. Local `/docs` curl **200** but the SPA title is *Walkthru* with no guide body. Local `/privacy` and `/terms` **200**; `/terms` body is real Kal Voe Suite terms.

No first pin. No first export. Dead end is the prepare toast (#1054 still).

## Plot (did not click Sign in; opened only `P67ZIG307eJob`)

| Surface | Copy / behavior | Shot |
| --- | --- | --- |
| Landing | **Plot** / *Shop drawings for a job. One .plt in the job folder.* **New Project** / Open…. RECENT lists **P12Pass12Job** (untouched) and later the throwaway | `30-plot-landing.png` |
| Create Project | Job folder + Project name. No Terms, Privacy, Help, Docs, or Sign in | `31-plot-new-project-form.png` |
| After open | **This Project has no Sheets yet.** **Add Sheet**. Issue already in the title bar | `32-plot-after-create.png` |
| Blank sheet B1 | *Drop a floor-plan PDF or image here, or use Place ▸ Underlay.* **Place floor plan**. Drawing Size **Arch D**. Scale **None** | `33-plot-empty-sheet.png` |
| Place | Viewport · Esc leaves. First useful drawing | `34-plot-placed-plan.png` |
| Issue | *Issue one PDF of this Project's Sheets. Every page is Arch D. Floor plans and Patching Sheets share that size.* **Issue PDF** → `P67ZIG307ePlot.pdf` **5763** bytes | `36-plot-issue-dialog.png` |

Jargon a new person hits in the first minutes: **job**, **.plt**, **Issue**, **Arch D**, **Patching Sheets**, **STENCIL**, **UNPLACED**, **Viewport**.

## Help / Docs / Terms / Privacy (curl, no forms submitted)

| URL | Status | Title / note |
| --- | --- | --- |
| `http://127.0.0.1:5173/terms.html` | 200 | Terms of Service — Kal Voe Suite |
| `http://127.0.0.1:5173/privacy.html` | 200 | Privacy Policy |
| `http://127.0.0.1:3000/terms` | 200 | real terms body |
| `http://127.0.0.1:3000/privacy` | 200 | SPA |
| `http://127.0.0.1:3000/docs` | 200 | title Walkthru, empty shell |
| `https://kalvoe.com/privacy` | 200 | Privacy Policy — Kal Voe Suite |
| `https://kalvoe.com/terms` | 200 | Terms of Service — Kal Voe Suite |
| `https://kalvoe.com/pricing` | 200 | Pricing: Kal Voe Suite, Walkthru, Plot and Survey |
| `https://kalvoe.com/docs` | 200 | Kal Voe Documentation |
| `https://kalvoe.com/docs/walkthru` | 200 | Walkthru guide |
| `https://survey.kalvoe.com/faq` | **403** | Help dialog targets this; flag off for a new user |
| `https://survey.kalvoe.com/status` | **403** | |
| `https://survey.kalvoe.com/whats-new` | **403** | |
| `https://walkthru.kalvoe.com/privacy` | **403** | Walkthu in-app links use kalvoe.com, not this host |
| `https://walkthru.kalvoe.com/terms` | **403** | |

Did not open `plot.kalvoe.com` Sign in. Plot local first screen has **zero** legal or Help links.

## Naming (first 10 minutes)

| Thing | Survey | Walkthu | Plot |
| --- | --- | --- | --- |
| Sign-up | Modal **Create account**, First + Last, Terms box, Google | Full page **Welcome back** first; Create is a link; one Name; no Terms box; no Google | No account |
| Empty start | **No documents yet** + **Try a sample drawing** | **Drop a floor plan here** + **New document** (Home is still labeled Documents) | **New Project** / job / `.plt` |
| Templates | Sidebar always there; Free: **Templates are part of Pro** | **Set up a template** / Free can create | none |
| First useful result | Sample drawing **2.0 s**, export **4.6 s** | Upload fails **6.6 s** | Add Sheet → Place → **Issue PDF** |
| Export word | **Share or export** / Export PDF | none (no walk) | **Issue** / Issue PDF |
| Account chip | **Fay First · Free** | **e2e-p67-owner · Free** (Display name empty) | none |
| Help | none (flag off) | Footer **Docs** → kalvoe.com | none |

## Attest (after wipe)

```
e2e-owner@example.com|c7ef1966-0176-4c09-bb8d-6ee05cd581ed|pro|active
e2e-editor@example.com|f2caad08-b3bf-421c-a1b6-a659d03390d1
e2e-viewer@example.com|75797577-218c-443c-84bb-757ca95a6316
e2e00000-0000-4000-8000-000000000001|E2E Sample Project
P13 Eddie role=editor
P19 Camera pin
e2e-p67% users=0  P67ZIG307e projects=0
Plot-jobs: P12Pass12Job only
```
