# Pass 51 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Fresh throwaway Fay First (`e2e-p51-fresh@example.com`). Vault testers / E2E Sample / P13 / P19 left intact. Throwaway rows 0. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job.

Skip comments that would only say “not retested.” Skipped #2160 (same Welcome back as the #2139 first-paint comment). Skipped #2212 (true empty Projects is clear). Skipped Plot #791 (landing only).

---

## New issue — Walkthu

**Title:** [Audit-CrossApp] A brand-new user's first floor plan fails with "Could not prepare this upload"

**Labels:** audit

**Body:**

**Severity:** high

Pass 51, local e2e. Fresh Free account Fay First (Survey signup, then the same email on Walkthu). Walkthu `e3d5943`. Did not use production. Vault testers were not the subject except one Olive control.

**Steps**
1. Create a new local account in Survey. Sign in to Walkthu with that email. Home is empty: **Drop a floor plan here to start** / **A PDF, JPG, PNG or HEIC.**
2. Upload `icon-192.png` through `home-upload-input`.
3. Upload `clickable-link-test.pdf` the same way.
4. As a control, sign in as Olive Owner (already has seeded walks) and upload the same PNG.

**What went wrong**
PNG **3590 ms** and PDF **5158 ms** both toast **Could not prepare this upload.** with **Retry**. Console: `upload:failed {reason: Could not prepare this upload., code: server}`. `walkthru.walkthroughs` for that user stays **0**. Retry leaves the same empty drop zone. There is no walk, so there is no first pin.

Olive’s extra PNG also fails in **5062 ms** with the same toast. Olive still has her seeded walks (SQL **4**, Home lists **1 document** / Untitled walkthrough), so a tester never hits this as a first-minute dead end. A real new user does.

Empty copy names PNG and PDF as valid. The action `createSignedUploadUrlAction` maps scaffold / signed-URL failures to that one sentence, so the banner never says why.

Not #1007 (slow kvjob import). Not #1012 (transfer issuer). This is Home’s first floor-plan upload.

**Expected**
The formats the empty state names should create a walk, or the banner should say the real reason and a next step. Retry should not loop the same dead end.

**Recommended fix**
Surface the RPC / signed-URL error instead of the generic prepare string. Make the first Home upload succeed for a Free user with zero walks (same path testers skip because they already have seeded rows). If the Vite stack cannot mint a scaffold, disable Drop / New document and say so.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass51 (`MEASUREMENTS.md`)

![New user empty Walkthu, then Could not prepare this upload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/51-first-walk.png?raw=true)

![Olive already has a walk and the same toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/76-olive-upload.png?raw=true)

![Empty Walkthu before the upload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/31-walk-empty-home.png?raw=true)

---

## Comment — Survey #2139

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2139

**Body:**

Pass 51, local e2e. Fresh Fay First, then the signed-out Survey home again. Survey `ea0896ff0`. Did not use production.

New: the first **951 ms** is not even the empty Documents list. It is blank dark chrome — no Sign in, no **No documents yet**, no sample (`00-survey-signed-out.png`). After **2.5 s** Welcome back sits on the empty table, with Sign in also as a small rail button (`00b-survey-signed-out-2s.png`). `getByRole("button", { name: "Sign in", exact: true })` was still false at 2.5 s because the modal’s Sign in is inside the card, not a page-level start.

A brand-new visitor’s first second is a blank app, then a sign-in card over an empty ledger. Same root as this issue; the blank frame is earlier than the empty list.

![Blank Survey chrome at 951 ms](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/00-survey-signed-out.png?raw=true)

![Welcome back over empty Documents at 2.5 s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/00b-survey-signed-out-2s.png?raw=true)

---

## Comment — Survey #2497

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2497

**Body:**

Pass 51, local e2e. Brand-new Fay First (not Olive). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not open live Plot Sign in or the production ref.

The first ten minutes still disagree, now without seeded data:

- Survey Create account: **One free Kal Voe account for Survey, Walkthru and Plot**. Chip **Fay First · Synced · Free**.
- Walkthu Sign in is **Welcome back** on a first visit, chip **e2e-p51-fresh** (email local-part, not Fay First), **Synced · Free**. Home **Documents** is walks. Empty CTA **New document**. Footer still says the same account works in Plot.
- Plot has no Sign in. Landing is **job** / **.plt** and **RECENT P12Pass12Job** — a leftover on this machine, not this person’s data.

Empty copy is clearer than Olive’s seeded hub: Survey **No documents yet** / **No projects yet**; Walkthu **Drop a floor plan**. The names still split. Due on the first issue is still **mm/dd/yyyy**.

![Create account promises Plot](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/10-signup-open.png?raw=true)

![Walkthu Welcome back, same account works in Plot](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/01-walk-signed-out.png?raw=true)

![Plot landing, no account, P12Pass12Job](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/02-plot-landing.png?raw=true)

![Survey empty Documents, Fay First](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/13-survey-empty-home.png?raw=true)

![Walkthu empty Documents, e2e-p51-fresh](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/31-walk-empty-home.png?raw=true)

---

## Comment — Survey #2332

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2332

**Body:**

Pass 51, local e2e. Fresh Free user Fay First, first minute, no PDF open yet. Survey `ea0896ff0`.

Templates on an empty hub already shows **Templates are part of Pro**, **Saving needs Pro**, and a gold **New template**. Signup just said **One free Kal Voe account**. No upgrade button. Same two-story as the issue, now on the first Templates visit before any drawing.

![Empty Templates for a new Free user](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/21-empty-templates.png?raw=true)

---

## Comment — Survey #2478

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2478

**Body:**

Pass 51, local e2e. Fay First’s first project, first share. Survey `ea0896ff0`. Did not post an invite link or token.

Manage team on a one-person project: **Find a teammate…** plus **+ Invite**, **1 member**, Fay First Owner. Typing Olive’s email into Find a teammate **filters the list to empty**. Still **1 member**. SQL `project_collaborators` stays **1 owner**. The field is a member filter, not an invite box. A new owner who types the email they want to add never reaches **+ Invite**.

This is the first-share half of “Invite didn’t add the guest” from this issue, without mail involved.

![Manage team, Find a teammate and + Invite](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/63-manage-team.png?raw=true)

![Typing Olive’s email empties the member list](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/64-invite-type.png?raw=true)

---

## Comment — Plot #897

**Issue:** https://github.com/IsaiahCalvo/Plot/issues/897

**Body:**

Pass 51, local e2e. Brand-new Kal Voe user who has never used Plot. Plot `2671aee1f` on `:5174`. Did not open live Sign in, the production ref, or **P12Pass12Job**.

Signup in Survey and Walkthu both say the Kal Voe account works in Plot. Plot’s first screen has **no Sign in**. **RECENT** still lists **P12Pass12Job · P12Pass12Plot.plt** from this machine’s jobs folder. A person with zero Plot data is offered someone else’s job.

Same `/api/plots` machine-folder leak as this issue; the new angle is a first-ten-minutes visitor, not a second browser of an owner.

![Plot landing for a user with no Plot account](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass51/shots/02-plot-landing.png?raw=true)
