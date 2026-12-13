# Pass 41 — comment / issue text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes.

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P41ZIG307e** none left. Did not open live Plot Sign in or the production ref.

Skip comments that would only say “not retested.” Same SHAs as Pass 40.

---

## New issue — Survey

**Title:** [Audit-A11y] Auth 500 leaves Welcome back stuck on Signing in with no error

**Labels:** audit

**Body:**

**Severity:** high

Pass 41, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P41ZIG307e**.

**Steps**
1. Open local Survey. Welcome back is up.
2. Intercept `POST /auth/v1/token` so it returns **500** `{ message: "p41 injected 500" }`.
3. Type Olive’s email and password. Click **Sign in**.

**What went wrong**
The Sign in button turns into a spinner: **Signing in…**. No toast. No “could not sign in.” Console: `Failed to load resource: the server responded with a status of 500`. After **5 150 ms** the dialog is still open. The Sign in control is gone, so a second click cannot retry. Unrouting the 500 and waiting **30 s** never got a Sign in button back.

This is not #2481 (offline save Failed to fetch). The browser is online. Auth is the thing that 500s. A field tech on a dying Kong/GoTrue never learns why they are stuck.

Unthrottled sign-in on the same build is **4 213 ms**.

**Expected**
Show the 500 (or “Could not sign in. Try again”). Put Sign in back. Keep the password. Do not spin forever.

**Recommended fix**
Treat a non-2xx token response like invalid credentials: stop the spinner, restore the button, toast the server message. Time the wait out after a few seconds.

**Evidence:** https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass41

![Welcome back stuck on Signing in](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/50-signin-500.png?raw=true)

---

## Comment — Survey #2457 (500 on save is the same toast and rollback; foot still Synced)

**Body:**

Pass 41, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P41ZIG307e**. Browser stayed online. REST/storage returned **500**, not Failed to fetch.

PATCH `project_items` **500** in **2 524 ms**: toast **Survey could not save that change. p41 injected 500**. Title rolled back to `P41ZIG307e slow-issue`. SQL unchanged. No retry. Foot stayed **Synced · Pro**.

Storage POST **500** in **3 013 ms**: toast **Survey could not add a photo. p41 injected 500**. Photos SQL **0**. Same foot.

Aborting REST+storage+auth (backend down, tab still “online”) in **4 512 ms**: **no toast**. Cached Issues stayed on screen. Foot still **Synced · Pro**.

Auth token **500** plus reload: Olive still signed in, no toast, foot flipped to **Synced · Free**. Console: many `500 (Internal Server Error)` and Realtime websocket failures.

Slow 3G after the hub was up: issue save **8 026 ms**, SQL kept the new title, no spinner.

Same family as the offline ticket: Issues and Photos do not queue, do not retry, and the footer lies when Kong is the thing that died.

![500 issue toast, title rolled back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/20-500-issue.png?raw=true)

![500 photo toast, No photos yet](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/21-500-photo.png?raw=true)

![REST aborted, still Synced · Pro](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/26-down-open.png?raw=true)

![Token 500 reload, Synced · Free](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/27-refresh-500.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass41 (`MEASUREMENTS.md`)

---

## Comment — Survey #2481 (500 is the same as Failed to fetch: no queue)

**Body:**

Pass 41, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production.

A live **500** on PATCH/POST is the same product hole as offline: toast, rollback, no outbox, footer still Synced. Sister comment on #2457 with shots. This ticket can stay the offline create/edit one; the 500 path does not add a second mechanism.

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass41

---

## Comment — Survey #2389 (Slow 3G desktop is still a blank dark screen at 21 s)

**Body:**

Pass 41, local e2e. Survey `ea0896ff0`. Chrome Slow 3G (2000 ms RTT, 50 KB/s) from the first request. 1440×900. Did not use production.

At **21 193 ms** the page is still blank dark ground with a faint rail line. No spinner. No Welcome back. `html` length **14 063**. Spinner count **0**. Unthrottled sign-in on the next context is **4 213 ms**.

Sister of /mobile Fast 3G #2253. The desktop boot frame is still not a usable first paint.

![Slow 3G Survey at 21 s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/01-cold-survey.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass41 (`MEASUREMENTS.md`)

---

## Comment — Survey #2484 (functions 500: Preparing… then transfer could not be completed; tab stays)

**Body:**

Pass 41, local e2e. Olive Owner. Survey `ea0896ff0`. Did not use production. Throwaway **P41ZIG307e**.

**Send to Walkthru** with `functions/v1` forced to **500**: toast **Preparing the project for Walkthru…** then **The project transfer could not be completed.** Timed **3 551 ms**. Survey tab stayed on `:5173`. No assign to the production ref.

Same dead hop as Pass 38/39 503, now with a 500. The toast is at least clear. It does not retry when functions come back.

![Send 500 toast](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/23-500-send.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass41 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1032 (Slow 3G /auth is a blank white page for 48 s)

**Body:**

Pass 41, local e2e. Walkthu `e3d5943`. Chrome Slow 3G from the first request. Did not use production.

`/auth` `page.goto` hit the **40 s** timeout. After **48 004 ms** the shot is blank white. No spinner. `html` **6 303**. Body text empty. Unthrottled sign-in on the next context is **1 723 ms**.

This ticket already timed Fast 3G JS at 16 s. Slow 3G never reaches the form in this pass.

![Slow 3G Walkthu /auth](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/02-cold-walk.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass41 (`MEASUREMENTS.md`)

---

## Comment — Plot #891 (desktop Slow 3G is the same blank; once JS is up a 500 at least says Internal Server Error)

**Body:**

Pass 41, local e2e. Plot `2671aee1f` on `:5174`. Did not open live Sign in or the production ref. 1440×900, no 4× CPU.

Chrome Slow 3G from the first request: `page.goto` **40 s** timeout, total **48 002 ms**. Shot is blank white. `html` **353**. No spinner. Same empty first paint as the phone Fast 3G ticket, now on desktop.

Once JS is loaded, forcing `/api/**` to **500** is clearer: red **Internal Server Error**, **No recent jobs yet.** **2 430 ms**. Unrouting and reload brings **P12Pass12Job · P12Pass12Plot.plt** back. That recovery is fine. The Slow 3G blank is not.

![Slow 3G Plot home](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/03-cold-plot.png?raw=true)

![API 500: Internal Server Error](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/60-plot-500.png?raw=true)

![After unroute, recent job is back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass41/shots/61-plot-recovered.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass41 (`MEASUREMENTS.md`)
