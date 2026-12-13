# Pass 40 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P40ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 39.

---

## New issue — Survey

**Title:** [Audit-A11y] Keyboard Sign out never leaves the account; Tab from the menu lands on Documents filters

**Labels:** audit

**Body:**

**Severity:** high

Pass 40, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P40ZIG307e**.

**Steps**
1. Keyboard-only on Welcome back: Tab to Email, type, Tab, password, Tab to Sign in, Enter.
2. From Documents, Tab looking for Projects (or Ctrl+K).
3. Tab to the account chip, Enter, Tab toward Sign out, Enter.

**What went wrong**
Sign-in works (**1064 ms**, Olive Owner). Welcome back trap **escaped=0**. Visible 2 px focus ring on the account rows.

The rest of the hub journey does not. **21 s** of Tab never opened Projects; the page stayed on Documents. Ctrl+K did not open search. Share from Documents is the file access dialog (trap **escaped=0**, Escape returns focus to Share) — not a project, not a markup. Keyboard “open file” left focus on the **E2E Survey Agent Drawing.pdf** row, not the PDF viewer.

Account menu opens from the keyboard (Settings / Account, Connected Storage, Keyboard shortcuts, Sign out). Tab does **not** stay in the menu. It lands on the Documents **Mine** chip. Enter there turns Mine on. The list goes to **0 files / No documents match these filters**. Olive Owner is still signed in. There is no Sign out confirm.

So a keyboard-only user can sign in and cannot sign out, and never reaches a project, a PDF, or a markup.

Walkthu on the same account **does** sign out from the Home account menu (Welcome back). Plot `:5174` has no Sign in (not used).

This is not #2479 (axe / keyboard sign-in) and not #2402 (Safari Welcome/Export trap). Those dialogs still hold in Chrome.

**Expected**
Tab stays in the account menu. Sign out confirms and returns Welcome back. Projects is a small number of Tabs from Documents. A file can be opened, a tool named, and a mark placed without a mouse.

**Recommended fix**
Trap Tab inside the account popup (same as Welcome back). Keep Sign out as the focused control when the confirm row appears. Put Projects in the tab order before the Documents filter chips. Give the split New / Import inner buttons accessible names (hub currently has 3 unlabeled buttons).

**Evidence:** https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40

![Account menu, Settings focused](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/09-survey-account.png?raw=true)

![After keyboard Sign out: Mine on, still Olive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/10-survey-signout-confirm.png?raw=true)

![Still signed in, empty filtered list](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/11-survey-after-signout.png?raw=true)

---

## New issue — Plot

**Title:** [Audit-A11y] Create Project Tab walks New Project / Open behind the card

**Labels:** audit

**Body:**

**Severity:** medium

Pass 40, local e2e. Plot `2671aee1f` on `:5174`. Did not open live Sign in or the production ref.

**Steps**
1. Open local Plot home (no Sign in).
2. Tab to **New Project** (2 px ring, accessible name).
3. Enter. **Create Project** opens (Job folder, Project name, Create, Cancel).
4. Tab through the card.

**What went wrong**
Home axe **1** (`region`). Unlabeled count **0**. New Project / Open… / the recent `.plt` are named.

From Create Project, 10 Tabs **escaped=5** onto the page behind: New Project, Open…, and **P12Pass12Job · P12Pass12Plot.plt**. Escape does close the card.

Closed #853 was Safari Issue Revision. This is Chrome on the home Create Project card.

CSS zoom 200% also shoves the home card off the bottom of the viewport. Viewport meta allows scale (`width=device-width, initial-scale=1`).

**Expected**
Tab wraps inside Create Project (Job folder → Project name → Create → Cancel). The page behind stays inert until Escape or Create.

**Recommended fix**
`role="dialog"` plus a focus trap, or `inert` on the home card while Create Project is open. Same pattern Survey uses on Welcome back.

**Evidence:** https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40

![Create Project; page behind still in tab order](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/32-plot-new.png?raw=true)

![Plot home at 200%](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/33-plot-zoom-200.png?raw=true)

---

## Comment — Survey #2479 (hub axe still 3–5; keyboard sign-in still works)

**Body:**

Pass 40, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production.

axe-core is still the same family. Welcome back **3** (`html-has-lang` serious, `landmark-unique`, `meta-viewport`). Hub **4** (adds `label-content-name-mismatch` on **Open account menu**). Files, Share, and Manage team **5** (adds `nested-interactive` on ledger rows). `<html>` still has no `lang`. Viewport is still `maximum-scale=1.0, user-scalable=no`.

Keyboard sign-in still works (**1064 ms**). Welcome back trap still **escaped=0**. Manage team trap **escaped=0**; Escape returns focus to **Manage team**. New issue trap **escaped=0**; Escape returns to **New issue**.

The keyboard cannot finish the hub journey (open a project / sign out). That is a separate issue from these five axe hits.

![Welcome back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/01-survey-signin.png?raw=true)

![Manage team trap](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/12-manage-team.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40 (`MEASUREMENTS.md`)

---

## Comment — Survey #2402 (Chrome Tab stays inside Welcome back, Share, Manage team, New issue)

**Body:**

Pass 40, local e2e. Olive Owner. Survey `ea0896ff0`. Chrome, not Safari.

Welcome back **escaped=0** over 12 Tabs (wraps Close → username → password). Document access Share **escaped=0**. Manage team **escaped=0**. New issue **escaped=0**. Escape on those three returns focus to Share / Manage team / New issue.

The account menu is the hole: Tab leaves it onto Documents **Mine**. That is the new Sign-out issue, not this Safari Welcome/Export one.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40 (`result.json` `traps`, shots `01`, `07`, `12`, `14`)

---

## Comment — Walkthu #701 (Home account menu now takes keyboard; Sign out works)

**Body:**

Pass 40, local e2e. Olive Owner. Walkthu `e3d5943`. Did not use production.

On Walkthu Home, Tab reaches **Account menu**. Enter opens Settings / Account, Connected Storage, Sign out. ArrowDown moves. Escape closes and leaves focus on Account menu. Enter on Sign out returns **Welcome back**.

The walk viewer chrome is still icon-only until focus; **Node tool** has an accessible name and a 2 px ring. Share is still the export menu (ArrowDown reaches Send to Plot / Send to Survey). `/auth` is not a dialog: 10 Tabs **escaped=7** onto Privacy / Terms / Pricing.

![Home account menu from the keyboard](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/26-walk-account.png?raw=true)

![After keyboard Sign out](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/27-walk-after-signout.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #695 (viewport still locks zoom)

**Body:**

Pass 40, local e2e. Walkthu `e3d5943`. `meta viewport` is still `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover`. axe `meta-viewport` on `/auth`, Home, and the walk. Survey has the same lock (`maximum-scale=1.0, user-scalable=no`). Plot home does not (`width=device-width, initial-scale=1`).

CSS zoom 200% still paints; pinch/browser zoom stays blocked by the meta tag.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40 (`result.json` `zoom.walk`)

---

## Comment — Walkthu #704 (200% still clips Home)

**Body:**

Pass 40, local e2e. Walkthu `e3d5943`. CSS zoom 200% on Home Documents: Project and Size columns are cut off. The walk tab strip and Select / New sit tight against the edges. Survey Projects at the same 200% stays readable.

![Walkthu Documents at 200%](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/28-walk-zoom-200.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #847 (Node tool is named when focused; the rail is still icons)

**Body:**

Pass 40, local e2e. Walkthu `e3d5943`. Keyboard Tab reaches **Node tool** (visible 2 px ring, “Node” label while focused). There is still no key that drops a pin on the plan. Share is keyboardable as **Share or export**; ArrowDown walks the export / Send to rows. The top rail stays icon-only until a control is focused.

![Node tool focused](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/23-walk-pin-try.png?raw=true)

![Share menu from the keyboard](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/24-walk-share.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1028 (Share is still the export menu)

**Body:**

Pass 40, local e2e. Olive Owner. Walkthu `e3d5943`. Did not use production.

Walk Share is still **Share or export**, not an invite dialog. ArrowDown walks Download PowerPoint, Save to OneDrive, Excel, **Send to Plot**, **Send to Survey**. Trap reports **escaped=0** because it is a menu, not a dialog (`inDialog: null`). Escape returns focus to **Share or export**. No email field. `/settings` was not retested.

![Share or export](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass40/shots/24-walk-share.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass40 (`MEASUREMENTS.md`)
