# Pass 63 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaway **`e2e-p63-owner@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped #695 / #704 (no 200% this pass). Skipped #2402. Skipped Sign out (#2526 still owns that hole).

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-A11y] Enter on a Documents row only previews; a mark still cannot be placed from the keyboard`

**Body:**

**Severity:** high

Pass 63, local e2e. Throwaway Pro `e2e-p63-owner@example.test`. Survey `ea0896ff0`. Did not use production. This is not #2526 (account menu / Sign out) and not #2479 (axe lang/zoom). Pass 40 stopped at the row. This pass finishes the file open, then the markup.

**Steps**
1. Keyboard sign-in. Tab to the **P63ZIG307e sheet.pdf** row (`role=button`, 2 px ring). Press Enter.
2. Tab to **Open file** in the preview pane. Press Enter.
3. Tab looking for Draw / Pen. Press a letter shortcut (`p`). Tab to **Pin a tool**. Press Enter / Space.

**What went wrong**
Enter on the row leaves you on Documents. The preview shows the sheet and the copy **Double-click a row to open it**. Last opened stays **Not opened yet**.

**Open file** (real `<button>`, 2 px ring) + Enter **does** open the PDF (**4007 ms**). The viewer loads **P63 KEYBOARD SHEET**.

Once inside, Tab lands on **Pin a tool**, not a draw tool. No mark is on the page. There is still no keyboard way to drop a pin or a stroke.

Creating an issue **does** work from the keyboard (separate path): New issue trap **escaped=0**, **ISS-2 P63ZIG307e kb-issue** is in SQL. Escape returns to **New issue**. Nothing is announced (`aria-live` stayed on “Loading documents…” / “Loading projects…”).

**Expected**
Enter (or Space) on a Documents row opens that file, the way a phone tap does. A keyboard user can pick a named tool and place a mark without a mouse. Creating an issue is spoken.

**Recommended fix**
Run `onOpenDocument` from the row’s Enter/Space path (or treat keyboard activation like a touch tap in `onDesktopRowClick`). Give draw tools accessible names and a keyboard place action. Announce “Issue ISS-2 created” on the existing toast host (`role=status`).

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass63 (`MEASUREMENTS.md`)

![Enter on the row only previews; Double-click a row to open it](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/05-survey-row-enter.png?raw=true)

![Open file from the keyboard opens the PDF](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/06-survey-open-file.png?raw=true)

![Pin a tool focused; no mark on the sheet](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/07-survey-markup-try.png?raw=true)

---

## Comment — Survey #2526 (Projects and Open file now work; Sign out not retested)

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2526

**Body:**

Pass 63, local e2e. Throwaway `e2e-p63-owner@example.test` (not Olive). Survey `ea0896ff0`. Did not use production. Sign out was **not** retested.

From a fresh hub, 32 Tabs **do** hit **Projects** (after Home, Documents, All files, Shared, Labels). Focus + Enter on Projects opens **P63ZIG307e job**. Keyboard New issue creates **ISS-2**.

Ctrl+K still does not open search.

The leftover file hole is separate: Enter on the row only previews; **Open file** then opens the PDF. Markup still needs a mouse (new issue).

![Projects from the keyboard](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/20-projects-focus-enter.png?raw=true)

![ISS-2 created from the keyboard](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/23-new-issue-after.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass63 (`MEASUREMENTS.md`)

---

## Comment — Survey #2479 (hub axe 3; New issue list adds two critical ARIA hits)

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2479

**Body:**

Pass 63, local e2e. Throwaway `e2e-p63-owner@example.test`. Survey `ea0896ff0`. axe-core wcag2a/aa. Did not use production.

Welcome back **2** (`html-has-lang`, `meta-viewport`). Hub **3** (adds `label-content-name-mismatch` on **Open account menu**). Viewer **5** (adds `nested-interactive`, `scrollable-region-focusable`). New issue over the Issues list **6**, including **critical** `aria-required-children` / `aria-required-parent` on `.item-row--head` and `.project-items__rows`.

No `color-contrast` hits on these screens. Unlabeled hub buttons still **3**. Keyboard sign-in **531 ms**. Welcome back trap still **escaped=0**. New issue trap **escaped=0**; Escape returns to **New issue**.

![New issue dialog](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/22-new-issue.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass63 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #702 (Rename Tab still walks the page behind)

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/702

**Body:**

Pass 63, local e2e. Throwaway `e2e-p63-owner@example.test`. Walkthu `e3d5943`. Did not use production.

**Rename document** on **P63ZIG307e walk**: 8 Tabs **escaped=6** onto Home tab, the walk tab, Documents, Projects, Templates. After focus is behind the card, Escape leaves **Rename document** on screen.

Share is still a menu (not this ticket).

![Rename document; page behind is live](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/45-walk-rename.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass63 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #847 (Node tool is named; Enter still does not drop a pin)

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/847

**Body:**

Pass 63, local e2e. Walkthu `e3d5943`. Did not use production.

Tab reaches **Node tool** (2 px ring, “Node” label). Enter / Space do not place a pin. SQL nodes on the throwaway walk stayed **1** (the seed pin **C**).

![Node tool focused; seed pin C only](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/43-walk-pin-try.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass63 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1028 (Share is still the export menu)

**Issue:** https://github.com/IsaiahCalvo/Walkthu/issues/1028

**Body:**

Pass 63, local e2e. Walkthu `e3d5943`. Did not use production. `/settings` not retested.

Keyboard Share opens **Share or export**: Share walkthrough, PowerPoint, Excel, **Send to Plot**, **Send to Survey**, Download job file. `role=menu`, trap **escaped=0**. No email field.

![Share or export from the keyboard](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/44-walk-share.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass63 (`MEASUREMENTS.md`)

---

## Comment — Plot #922 (Create Project Tab still walks New Project / Open / P12 behind the card)

**Issue:** https://github.com/IsaiahCalvo/Plot/issues/922

**Body:**

Pass 63, local e2e. Plot `2671aee1f` on `:5174`. Did not open live Sign in or the production ref. Did not click **P12Pass12Job**.

Keyboard **New Project** opens **Create Project**. 10 Tabs **escaped=5** onto New Project, Open…, and **P12Pass12Job · P12Pass12Plot.plt**. Escape closes. Plot home axe **0** under wcag2a/aa (Pass 40’s `region` is outside that tag set).

![Create Project; landing still in tab order](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass63/shots/61-plot-create.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass63 (`MEASUREMENTS.md`)
