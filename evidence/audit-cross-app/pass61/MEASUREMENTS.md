# Pass 61 — server faults mid-action (not Pass 48 offline)

Local e2e only. Throwaway **`e2e-p61-owner@example.test`** (`c61f0000-0000-4000-8000-000000000001`). Survey Pro seed. Vault testers were not written or deleted. No Stripe. No account feature-flag changes. Kong `:54421` only. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive present. Throwaways wiped (`e2e-p61%` auth **0**, `P61ZIG307e` projects **0**). Did not post tokens or invite links. Token `P61ZIG307e`. JWT 3600.

Playwright Chromium `channel: chrome`. Route intercept on local Kong only (500 / 503 / 429 + `Retry-After: 2` / 20 s delay then continue / 200 `{not json`). Browser stayed “online.” Different from Pass 48 CDP offline and from Pass 41 Slow 3G + 500-only.

## Issue PATCH (`project_items`)

| Fault | Time | Attempts | Toast | SQL after | UI | Footer | Spinner |
| --- | ---: | ---: | --- | --- | --- | --- | ---: |
| **500** | **2 825 ms** | **1** | **Survey could not save that change. p61 injected 500** | stayed seed | rolled back | **Synced · Pro** | 0 |
| **503** | **2 841 ms** | **1** | **… p61 injected 503** (500 toast still on screen) | stayed seed | rolled back | **Synced · Pro** | 0 |
| **429** + Retry-After 2 | **8 043 ms** wait | **1** | **… p61 injected 429** | stayed seed | rolled back | **Synced · Pro** | 0 |
| Malformed JSON `{"not json` 200 | **3 037 ms** | **1** | **… {"not json** | stayed seed | rolled back | **Synced · Pro** | 0 |
| Slow **20 s** then 200 | mid **4 040 ms** / end **22 239 ms** | 1 | leftover malformed toast at 4 s; **empty at 22 s** | **`P61ZIG307e slow20-issue`** | matches SQL | **Synced · Pro** | **0** |

429 did **not** retry. Analytics has 429 backoff (`surveyAnalytics.js`); Issues does not. No duplicates. 20 s hang has no Saving chip; work is kept once Kong answers.

## Photo POST (`storage/v1/object/project-photos`)

| Fault | Time | Attempts | Toast | SQL photos |
| --- | ---: | ---: | --- | ---: |
| **429** | **5 016 ms** | **1** | **Survey could not add a photo. p61 photo 429** | **0** |
| Malformed 200 | **4 014 ms** | **1** | **Survey could not add a photo. Unterminated string in JSON at position 10 (line 1 column 11)** | **0** |

## Send / Plot / JWT

| Action | Time | Attempts | Told? | Result |
| --- | ---: | ---: | --- | --- |
| Send to Walkthru **429** | **5 047 ms** | **1** | **The project transfer could not be completed.** (no 429) | Tab stayed `:5173`. No retry. |
| Plot `/api/**` **429** | ~2.5 s | **1** | Red **p61 plot 429**. **No recent jobs yet.** Sign in **0** | Landing only. |
| Expire JWT mid-title + refresh **401** | **5 081 ms** | refresh **1** | Toast **Cannot coerce the result to a single JSON object**. Then **Welcome back**. Projects **0** | SQL still `slow20-issue`. Typed `jwt-401` not saved. |
| Expire JWT + refresh **429** | **37 007 ms** | **1** | No toast. **Welcome back**. | Same dump. |
| Expire JWT + refresh malformed 200 | **35 006 ms** | — | No toast. **Welcome back**. | Same dump. |

Walk pin 429 was not exercised (row click timed out). PDF upload and Issues CSV menu were not proven — skip.

Console: many `500` / websocket handshake fails / leftover `[dev-auto-login] invalid_credentials`. No retry log. Injected 429 body reaches the issue/photo toast; Send drops the status.

## Skipped (nothing new / unproven)

Did not re-file Pass 41 500 (#2457 comment already). Did not caption `24-issue-slow-mid` as a slow-save error (leftover malformed toast). Did not use `60-walk-429.png` (home list, n=0). Did not comment #2527 (sign-in 500 spinner). Did not comment #2533 (offline dynamic import).

## Attest after wipe

Olive `e2e-owner@example.com`. Eddie / Vera present. P13 Eddie **editor**. E2E Sample Project. P12 dir kept. `e2e-p61%` users **0**. `P61ZIG307e` projects **0**. Walks **0**.
