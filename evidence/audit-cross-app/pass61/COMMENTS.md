# Pass 61 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Throwaway **`e2e-p61-owner@example.test`**. Vault testers / E2E Sample / P13 left intact. No real payments, no live Stripe, no flag changes on real accounts. Did not open live Plot Sign in or the production ref. Did not open P12Pass12Job. Did not post tokens or invite links. Throwaways wiped.

Skip comments that would only say “not retested.” Skipped #2527 (sign-in 500 spinner). Skipped #2533 (offline import URL). Walk pin 429 not proven.

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] HTTP 429 is one shot: Retry-After is ignored on issue save, photo upload, and Send`

**Body:**

**Severity:** high

Pass 61, local e2e. Throwaway Pro user only (`e2e-p61-owner@example.test`). Survey `ea0896ff0`. Browser stayed online. Playwright fulfilled Kong writes with **429** and `Retry-After: 2`. Did not use production. Did not open Plot Sign in or the production ref. Not a Vault tester.

This is not Pass 48 offline (`Failed to fetch`) and not Pass 41 **500**. Analytics already backs off 429 (`surveyAnalytics.js`). Issues / Photos / Send do not.

**Steps**
1. Sign in. Open the throwaway project. Issues → ISS-1 title. Intercept `PATCH /rest/v1/project_items` as 429 ×3, then 200.
2. Photos → add a JPEG with storage POST 429.
3. **Send to Walkthru** with `functions/v1` 429.

**What went wrong**

| Action | Wait | Attempts | Toast | SQL |
| --- | ---: | ---: | --- | --- |
| Issue title | **8 043 ms** | **1** | **Survey could not save that change. p61 injected 429** | rolled back |
| Photo | **5 016 ms** | **1** | **Survey could not add a photo. p61 photo 429** | **0** |
| Send to Walkthru | **5 047 ms** | **1** | **The project transfer could not be completed.** (no 429) | tab stayed `:5173` |

Footer stayed **Synced · Pro**. No backoff. No second try after 2 s. No duplicate rows.

**Expected**
Honor `Retry-After` (or a short 2/4/8 s backoff) on 429. Keep the typed title / photo / send in a retrying state. Footer should not say Synced while the write died.

**Recommended fix**
Shared write helper: on 429/503, wait `Retry-After` (cap ~15 s), retry once or twice, then toast **Too many requests — try again**. Do not treat 429 like a 500.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass61 (`MEASUREMENTS.md`)

![Issue 429, one attempt, title rolled back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/22-issue-429.png?raw=true)

![Photo 429, No photos yet](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/30-photo-429.png?raw=true)

![Send 429: generic transfer toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/40-send-429.png?raw=true)

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Malformed JSON from Kong is pasted into the save/photo toast`

**Body:**

**Severity:** medium

Pass 61, local e2e. Throwaway `e2e-p61-owner@example.test`. Survey `ea0896ff0`. Did not use production. Route returned HTTP **200** with body `` `{"not json` `` (`Content-Type: application/json`).

**Steps**
1. Issues → change ISS-1 title → Enter, with PATCH fulfilled as that body.
2. Photos → add a file, with storage POST fulfilled the same way.

**What went wrong**
SQL did not change (title rolled back; photos **0**). The person is told a parser stack:

- Issue: **Survey could not save that change. {"not json**
- Photo: **Survey could not add a photo. Unterminated string in JSON at position 10 (line 1 column 11)**

No retry. Footer **Synced · Pro**.

**Expected**
**Survey could not save that change. Try again.** Never dump the raw body or a V8 JSON exception.

**Recommended fix**
Catch `JSON.parse` / supabase coerce errors and map them to a product sentence. Log the raw body only in the console.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass61 (`MEASUREMENTS.md`)

![Issue toast dumps {"not json](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/23-issue-malformed.png?raw=true)

![Photo toast dumps Unterminated string in JSON](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/31-photo-malformed.png?raw=true)

---

## New issue — Survey

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Expired JWT mid-save toasts a JSON coerce error and dumps the session`

**Body:**

**Severity:** high

Pass 61, local e2e. Throwaway `e2e-p61-owner@example.test`. Survey `ea0896ff0`. Did not use production. This is not #2527 (sign-in 500 spinner) and not Pass 41 token-500 reload (Olive stayed signed in, footer Synced · Free).

**Steps**
1. Sign in. Open ISS-1. Title is already saved (`P61ZIG307e slow20-issue`).
2. Expire `expires_at` in the supabase auth localStorage key.
3. Intercept `POST /auth/v1/token` as **401** `{ error: invalid_grant }`.
4. Change the title to `P61ZIG307e jwt-401` and press Enter.

**What went wrong**
Refresh ran **once** (**5 081 ms**). SQL stayed `slow20-issue`. Typed title not saved.

Toast: **Survey could not save that change. Cannot coerce the result to a single JSON object.** Then **Welcome back**. Hub shows **0 projects** and **Sign in**. No “session expired.”

Same dump with refresh **429** (37 s, no toast) and malformed refresh JSON (35 s, no toast). Refresh **n=1** — no backoff.

**Expected**
If the session died: **Sign in again to save.** Keep the typed title until they do. Do not show a coerce error. Do not claim the project list is empty while the row is still in SQL.

**Recommended fix**
On 401 from refresh, open Welcome back with a session-expired sentence and stash the in-flight PATCH. Map coerce/JSON errors off the toast.

**Evidence**
https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass61 (`MEASUREMENTS.md`, `result-c.json`)

![Welcome back after expired JWT mid-save; 0 projects](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/50-jwt-401.png?raw=true)

---

## Comment — Survey #2457 (500 and 503 are the same toast + rollback; 20 s delay keeps the title)

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2457

**Body:**

Pass 61, local e2e. Throwaway `e2e-p61-owner@example.test`. Survey `ea0896ff0`. Browser online. Did not use production.

**500** PATCH in **2 825 ms**: toast **Survey could not save that change. p61 injected 500**. Title rolled back. SQL seed. Hits **1**. Footer **Synced · Pro**.

**503** PATCH in **2 841 ms**: same, message **p61 injected 503**. Both 500 and 503 toasts sat on screen together.

A **20 s** delayed 200 then **did** write `P61ZIG307e slow20-issue` at **22 239 ms**. No spinner. Footer still Synced the whole wait. Work kept. No duplicate.

Same no-outbox family as the offline ticket. 429 is a new sibling (separate issue this pass).

![500 toast, title rolled back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/20-issue-500.png?raw=true)

![503 toast stacked on the 500 toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/21-issue-503.png?raw=true)

![20 s later the slow title is in SQL and on screen](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/25-issue-slow-end.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass61 (`MEASUREMENTS.md`)

---

## Comment — Survey #2481 (online 500/503 still no queue)

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2481

**Body:**

Pass 61, local e2e. Throwaway `e2e-p61-owner@example.test`. Survey `ea0896ff0`. Did not use production.

A live **500** or **503** on PATCH is the same hole as offline Failed to fetch: toast, rollback, one attempt, footer still Synced. Sister comment on #2457 with shots. No second mechanism.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass61

---

## Comment — Survey #2484 (Send 429 is the same generic toast; tab stays)

**Issue:** https://github.com/IsaiahCalvo/Survey/issues/2484

**Body:**

Pass 61, local e2e. Throwaway `e2e-p61-owner@example.test`. Survey `ea0896ff0`. Did not use production. Did not assign to the production ref.

**Send to Walkthru** with `functions/v1` **429** + `Retry-After: 2`: **5 047 ms**, **1** POST, toast **The project transfer could not be completed.** Tab stayed `127.0.0.1:5173`. No retry. Status 429 never shown.

Same dead hop as Pass 38/39 503 and Pass 41 500. The toast is at least human. It does not wait 2 s and try again.

![Send 429 generic toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass61/shots/40-send-429.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass61 (`MEASUREMENTS.md`)
