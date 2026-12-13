# Pass 63 — keyboard-only / screen-reader (core job flows)

Local e2e only. Throwaway **`e2e-p63-owner@example.test`**. Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p63%` auth **0**, `P63ZIG307e` projects **0**, walks **0**). Did not post tokens or invite links. Token `P63ZIG307e`. Playwright Chromium `channel: chrome`. axe-core wcag2a/aa. No color-contrast hits on the scanned screens.

## Keyboard journeys (no mouse)

| Step | Survey | Walkthu | Plot |
| --- | --- | --- | --- |
| Sign in | **531 ms**, P63 Owner. Welcome back trap **escaped=0**. | **154 ms**. `/auth` is not a dialog (**escaped=7** onto Privacy/Terms/Pricing). | no Sign in (not used) |
| Open project / walk | Tab map hits **Projects** (8th control). Focus + Enter opens **P63ZIG307e job**. | Home shot was empty (Tab stayed on `BODY`). Walk opened by URL. | Tab hits **New Project** / **Open…** / **P12Pass12Job** (not clicked) |
| Open a file | Enter on the row **only previews**. Hint: **Double-click a row to open it**. Tab to **Open file** (2 px ring) + Enter **does** open the PDF (**4007 ms**). | — | — |
| Add / edit an issue | New issue trap **escaped=0**. Keyboard Create issue writes **ISS-2 P63ZIG307e kb-issue**. Escape returns to **New issue**. No live toast (only “Loading documents/projects”). | — | — |
| Place a pin / markup | Tab reaches **Pin a tool**. No mark on the sheet. | **Node tool** named, 2 px ring. Enter/Space do not drop a pin (SQL still **1**). | — |
| Upload | **New / Import** is in the tab order. Native file chooser not finished. | — | — |
| Send between apps | Project chrome has **Send to Plot** / **Send to Walkthru**. Viewer Share is an **Export** menu (PDF / XFDF / ZIP), no Send row. | Share menu includes **Send to Plot** / **Send to Survey**. | — |
| Export | Keyboard opens **Export PDF…** menu. | Share/export menu (PowerPoint, Excel, Send). | — |
| Sign out | Not retested (#2526). | Not retested. | — |

## Focus traps / Escape / return

| Dialog | escaped | Escape |
| --- | ---: | --- |
| Survey Welcome back | 0 | (sign-in used) |
| Survey New issue | 0 | closes; focus back on **New issue** |
| Walkthu `/auth` | 7 | n/a (page, not dialog) |
| Walkthu Share menu | 0 | menu, not `role=dialog` |
| Walkthu Rename document | **6** (Home tab, walk tab, Documents, Projects, Templates) | After Tab has left, Escape does **not** close the card |
| Plot Create Project | **5** (New Project, Open…, **P12Pass12Job**) | closes |

## axe-core (wcag2a / wcag2aa)

| Screen | n | ids |
| --- | ---: | --- |
| Survey Welcome back | 2 | html-has-lang, meta-viewport |
| Survey hub | 3 | + label-content-name-mismatch |
| Survey viewer | 5 | + nested-interactive, scrollable-region-focusable |
| Survey project | 4 | html-has-lang, label-content-name-mismatch, meta-viewport, nested-interactive |
| Survey New issue (Issues list behind) | 6 | + **aria-required-children**, **aria-required-parent** (critical) |
| Walkthu `/auth` / hub | 1 | meta-viewport |
| Walkthu viewer | 2 | label-content-name-mismatch, meta-viewport |
| Plot home / Create Project | 0 | (region not in this tag set) |

Unlabeled icon buttons: Survey hub **3**. Sign-in, viewer, project, Walkthu, Plot **0**. Contrast **0** on every scan. Playwright snapshot: Welcome back has named Email/Password/Sign in; project tablist **Files / Issues / Tasks / Activity / Photos**.

## Skipped

Did not re-file Pass 40 “never reaches Projects” (this pass Tab **does**). Did not retest Sign out. Did not CSS-zoom 200%. Did not click P12Pass12Job. Walk Home blank frame is harness-early, not a new ticket. Repeat-only #695 / #704 / #2402 skipped.

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p63%` users **0**. `P63ZIG307e` projects **0**. Walks **0**.
