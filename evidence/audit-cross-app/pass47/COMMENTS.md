# Pass 47 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner (Vault tester). Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P47ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 46. Skipped Plot #897 / Survey #2201 (same landing, nothing new besides sizes already in #889 / #757).

---

## New issue — Survey

**Title:** [Audit-Mobile] Landscape 844×390 cuts the open issue sheet; title and description sit off-screen

**Labels:** audit

**Body:**

**Severity:** medium

Pass 47, local e2e. Olive Owner on throwaway **P47ZIG307e proj**. Survey `ea0896ff0`. 390×844 touch, then rotate to 844×390 mid-edit. Did not use production.

**Steps**
1. Phone layout (short side 390). Open a project, Issues, ISS-1.
2. Change the title. Do not close the sheet.
3. Rotate to 844×390.

**What went wrong**
The issue sheet stays open and the title **does save** (SQL `P47ZIG307e rotated` after Tab). The sheet does not fit the short landscape height: the project name in the header is clipped at the top, Status/Assignee fit, Description is clipped at the bottom. Comment / Send sit off-screen. × is still there, so it is not an unclosable modal — it is a cut-off editor. Portrait 390×844 showed the full sheet including Write a comment.

This is not #2131 (PDF Draw rail). The PDF landscape rail is still visible; this is the hub issue sheet.

**Expected**
The sheet scrolls or detents so the title, description, and close control stay on screen after rotation. An in-progress edit is not clipped.

**Recommended fix**
Cap the sheet to `100dvh`, make the body scroll, and keep the title + × in a sticky header. On landscape, prefer a right-hand sheet or a shorter detent.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

![Portrait issue sheet fits](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/s-iph-p-issue-open.png?raw=true)

![Landscape: title and description clipped](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/s-iph-l-issue-rotate.png?raw=true)

---

## Comment — Survey #2168 (markup rail still 28×28)

**Body:**

Pass 47, local e2e. `/mobile?testPdf=clickable-link-test.pdf` on 390×844 touch. Survey `ea0896ff0`. Did not use production.

After **8432 ms** the sheet is up. **Pan** is **28×28** at (4, 93). Draw / Shapes / Text / Measure / Insert are the same 28-wide rail. Bottom Pages pill is larger. Still in hard reach for a thumb on the left edge.

![Phone PDF, 28px rail](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/s-iph-p-mobile-pdf-loaded.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

---

## Comment — Survey #2131 (landscape Draw rail is still there; the page letterboxes)

**Body:**

Pass 47, local e2e. Same `/mobile` PDF, rotate 390×844 → 844×390. Survey `ea0896ff0`. Did not use production.

Draw / Pan / Insert stay on the left rail. The page sits in a small letterbox with empty ground on both sides. Pages dock stays. So “hides Draw tools” is **not** true on this SHA; “shrinks the page” is. The new cut-off is the **issue sheet** (separate issue).

![Landscape PDF, rail still visible](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/s-iph-l-mobile-pdf-loaded.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

---

## Comment — Survey #2191 (768×1024 /mobile is still the desktop app)

**Body:**

Pass 47, local e2e. Touch + screen 768×1024. Survey `ea0896ff0`. Did not use production.

`phoneMedia` (short side &lt; 600) is **false**. Hub is the desktop split: left rail Documents/Projects/Templates, project detail with Send to Plot / Send to Walkthru / Manage team. `/mobile?testPdf=` is the desktop document tab (Home + filename), not the phone rail. 375 and 390 stay phone (`phoneMedia` true), including landscape 667×375 / 844×390 because the *screen* short side is still 375/390.

Walkthu already flips to desktop at **640 CSS px wide**, so 667×375 landscape is phone Survey and desktop Walkthu. Plot flips at **768**, so 667×375 is still Plot “phone” CSS and 844×390 is not.

![Tablet 768 Survey hub, desktop split](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/s-tab-p-projects.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

---

## Comment — Survey #2275 (row ⋯ is 44×36; drag handle 24×36)

**Body:**

Pass 47, local e2e. 390×844 touch. Survey `ea0896ff0`. Did not use production.

Visible phone row: **More 44×36**, **Drag to rearrange 24×36**. Height under 44 on both. Status chips on the row are the small O / C E V faces; they are not mid-word cut on 390. The ⋯ menu itself is long (Rename through Delete) and covers the list; Escape closes it.

![Phone project ⋯ menu](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/s-iph-p-row-menu.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #842 (768×1024 is desktop Walk home, not phone chrome)

**Body:**

Pass 47, local e2e. Walkthu `e3d5943`. 768×1024 touch. Did not use production.

`usePhoneWidth` is `max-width: 639px`. At 768 the home is the **desktop** sidebar (Documents 2, Projects, Templates, Archive, e2e-owner). 390 portrait is the phone chip strip (Documents / Projects / Templates). 667×375 landscape is already `walkPhone` false. This ticket’s 820×1180 “still phone” is not what 768 does on this SHA — 768 is desktop.

![Walk 768 desktop sidebar](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/w-tab-p-home.png?raw=true)

![Walk 375 phone chips](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/w-se-p-home.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #999 (portrait clips Text tools; landscape fits one row; share + mic toast)

**Body:**

Pass 47, local e2e. Walkthu `e3d5943`. Throwaway **P47ZIG307e walk**. Did not use production.

390×844 empty walk: Text tools clipped (box left 359 / right 403, viewport 390). Bottom dock settings / pin / + / ⋯. Share menu lists Share walkthrough, PPTX, XLSX, **Send to Plot**, **Send to Survey** (project picker, **Send and open Survey** disabled until a project is chosen). A **Microphone access blocked** toast sits on the lower share rows (job-file download). Landscape 844×390: one full tool row, no clip, `walkPhone` false. Add plan **91×37**.

![390 walk, tools cramped](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/w-iph-p-walk.png?raw=true)

![Share + Send to Survey + mic toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/w-iph-p-send-survey.png?raw=true)

![Landscape, one tool row](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/w-iph-l-rotate.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

---

## Comment — Plot #889 (844×390 is the desktop Create Project card)

**Body:**

Pass 47, local e2e. Plot `2671aee1f` on :5174. Did not click Sign in. Did not open the production ref.

`max-width: 767px` is **false** at 844×390, **true** at 390×844 and 667×375. Landscape Create Project is the desktop card sitting on New Project / Open / P12Pass12Job. Create **79×28**, Cancel **68×28**. Portrait Create **139×28**. Sign in count **0**. Did not type in Issue Revision (no job opened), so the keyboard-covering fields in this ticket were not re-timed.

![390 Create Project](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/p-iph-p-create.png?raw=true)

![844×390 desktop Create on the landing card](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/p-iph-l-create.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)

---

## Comment — Plot #757 (tablet and phone landing still a small card on empty ground)

**Body:**

Pass 47, local e2e. Plot `2671aee1f` on :5174. 390×844 and 768×1024. Did not click Sign in. Did not open the production ref.

Home is still the small Plot card (New Project **122×28**, Open… **58×27**, P12Pass12Job) on a large empty field. 768 does not grow a desk; it is the same card. That matches this ticket’s empty-under-tiny-sheet on a taller viewport.

![390 Plot home](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/p-iph-p-home.png?raw=true)

![768 Plot home, same card](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass47/shots/p-tab-p-home.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass47 (`MEASUREMENTS.md`)
