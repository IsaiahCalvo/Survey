# Pass 39 — comment text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P39ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 38.

No new issue. Unauthorized / fake `?project=` is the same silent fallback as #2194. Open walk 404 is #2458 (now also for the owner). Send 503 is #2484.

---

## Comment — Survey #2458 (Open walk 404s for the project owner too)

**Body:**

Pass 39, local e2e. Olive Owner and Eddie Editor. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P39ZIG307e**, not P13. Did not open the production ref or Plot Sign in.

Survey Files **Open walk** calls `window.open` to the production ref `/survey-projects/{projectId}/walks/{walkthroughId}` in a new tab (`noopener`). The ids were the throwaway project and the linked walk Olive owns.

That host was blocked. The same path on local Walkthu `:3000` (Olive already signed in) took **12.5–15.8 s** and landed on **This page isn't here / The link may be old or mistyped / Go home**. Eddie got the same 404 from the same button. Eddie can open the walk at `/walkthroughs/{id}` (share is editor; pin and plan show). The suite URL Open walk actually emits is the dead one, including for the owner.

New tab Back from that 404 went to `about:blank`.

![Open walk on Files](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/20-survey-files.png?raw=true)

![Local rewrite of Open walk: page isn't here](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/21-open-walk-newtab.png?raw=true)

![Eddie can open the same walk at /walkthroughs/{id}](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/51-eddie-own-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass39 (`MEASUREMENTS.md`)

---

## Comment — Survey #2484 (Send to Plot / Walkthru still 503; Survey tab stays)

**Body:**

Pass 39, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P39ZIG307e**. Did not open the production ref or Plot Sign in.

Project header **Send to Plot** and **Send to Walkthru** are both there. Each POSTed `http://127.0.0.1:54421/functions/v1/suite-transfer` and got **503**. Send to Walkthru toast: **The project transfer could not be completed.** Survey stayed on `:5173` (no assign to the production ref). No transfer id, so Walkthru `/import` never ran.

Same as Pass 28 / 38: the hop does not deliver a file. This pass at least keeps the Survey tab and shows a toast on the Walkthru send.

![Send to Walkthru toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/26-send-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass39 (`MEASUREMENTS.md`)

---

## Comment — Survey #2107 (account menu still has no Open Walkthru / Open Plot)

**Body:**

Pass 39, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production.

Survey account menu is **Settings / Account**, **Connected Storage**, **Keyboard shortcuts**, **Sign out**. No Open Walkthru. No Open Plot. Brand is Survey (not Nightly). Build `ea0896ff0`.

The remaining app links are on New / Import: **Open Walkthru** → production ref `/` `_blank`; **Open Plot** → production ref `/?nightly=0` `_blank`. Those were not followed.

![Survey account menu](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/10-survey-account-menu.png?raw=true)

![New / Import Open Walkthru](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/12-new-import-walkthru.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass39 (`MEASUREMENTS.md`)

---

## Comment — Survey #2202 (switcher still drops the project; Open in Survey at least carries ids)

**Body:**

Pass 39, local e2e. Olive Owner. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P39ZIG307e**. Did not open the production ref.

Survey account menu has no Open Walkthru / Open Survey at this SHA (see #2107). The switcher that remains:

- New / Import **Open Walkthru** is production ref `/` with **no** `project` / `doc`. `_blank`.
- Walkthu project **Open in Survey** is production ref `/?project={pid}&doc={docId}` same tab. That is the current project and the Survey PDF. Local rewrite to `:5173` opened **P39ZIG307e sheet.pdf** with Olive still signed in. Survey then `replaceState`s the query away so the address bar is `/`.
- Survey **Open walk** is production ref `/survey-projects/{pid}/walks/{wid}` `_blank` (ids present; that URL 404s locally, #2458).

![Walkthu Open in Survey on the throwaway](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/40-walk-survey-project.png?raw=true)

![Open in Survey local land: right file, still Olive](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/41-open-in-survey-land.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass39 (`MEASUREMENTS.md`)

---

## Comment — Survey #2236 (Back after a local Open in Survey hop returned to the Walkthu project)

**Body:**

Pass 39, local e2e. Olive Owner. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P39ZIG307e**. Did not click the live host.

**Open in Survey** is same-tab, production ref `/?project=&doc=`. Followed the rewritten local URL from Walkthu `/survey-projects/{pid}` (history entry for that path). Landed on the right Survey sheet, still Olive. Survey strips the query.

**Back** returned to `http://127.0.0.1:3000/survey-projects/{pid}` with **P39ZIG307e proj** still selected (Open in Survey / Import PDF still there). Forward went back to Survey `:5173/`.

This is the local rewrite, not the live host. If live Survey is a different origin, Back should still restore that Walkthu URL; we did not open the production ref to confirm.

![Back: still on the Walkthu project](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/42-open-in-survey-back.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass39 (`MEASUREMENTS.md`)

---

## Comment — Survey #2194 (`?project=` you cannot open, or a fake id, opens a different live project)

**Body:**

Pass 39, local e2e. Vera Viewer. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P39ZIG307e**. Did not open the production ref.

Vera is viewer on the shared throwaway and not on Olive-only **P39ZIG307e secret**. First hop after sign-in (fresh tab, no prior document):

- `/?project={secretId}&doc={secretDoc}` → address becomes `/`. No “you don’t have access”. Projects opens **P39ZIG307e proj** (a project she can open) with `P39ZIG307e sheet.pdf` on Files. Still Vera Viewer.
- `/?project=00000000-0000-4000-8000-000000000099&doc={sharedDoc}` → same: **P39ZIG307e proj**, no error.

Olive on the matching `?project=&doc=` and `?project=&item=&kind=issue` links **does** land on the right file (~5 s to canvas) and the right issue (ISS-1). Query is stripped either way.

Walkthu on `/survey-projects/{secretId}` as Vera is the contrast: **Project not found / It may have been deleted, or you may not have access / Go to Home**. Signed in as e2e-viewer.

Same class as an archived id: the query is consumed, then a live project she can open is shown instead.

![Vera: secret project id, different live project](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/60-vera-denied-fresh.png?raw=true)

![Walkthu: same secret id says Project not found](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/52-vera-secret-walk-project.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass39 (`MEASUREMENTS.md`)

---

## Comment — Survey #2211 (Import PDF into Walkthru hits Free 2-doc while Survey says Pro)

**Body:**

Pass 39, local e2e. Olive Owner. Survey `ea0896ff0`, Walkthu `e3d5943`. Did not use production. Throwaway **P39ZIG307e**.

Survey chip: **Synced · Pro**. Walkthu chip: **Synced · Free**. **Import PDF into Walkthru** on the Survey PDF stayed on the Walkthu project and showed **Free accounts are limited to 2 active documents. Upgrade to Pro for unlimited documents.** Olive already had two Walkthu documents. No import.

The hop is local; it does not need the production ref. The plan mismatch is what blocks it.

![Import PDF: Free 2-doc limit](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass39/shots/44-import-pdf.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass39 (`MEASUREMENTS.md`)
