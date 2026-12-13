# Pass 48 — offline durations and flaky links

Local e2e only. Olive Owner (Vault tester). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on `:5174`. Did not open live Plot Sign in or the production ref. Throwaway **P48ZIG307e**. Harness patches were not applied to product trees. Kong `:54421`. Playwright `setOffline` (CDP) for 10 s / 60 s / 5 min in all three apps at once, then 30% abort of Kong POST/PATCH/PUT/DELETE plus 2 s delay and CDP `latency: 2000` / `cellular3g`. Protected projects were not touched.

## Timings

| Event | ms |
| --- | --- |
| Sign-in (Survey + Walkthu + Plot load) | 9006 |
| `setOffline` all three contexts | ~10 |
| Offline 10 s checkpoint | 11313 (p48) / 10004 (p48b) |
| Offline 60 s checkpoint | 62349 / 60352 |
| Offline 5 min checkpoint | 303282 |
| Reconnect wait until captured | 8000–8006 |
| Flaky same-title creates (4 clicks) | 19627 |
| Flaky PATCH title (2 s route + 2 s CDP) | 5043 until SQL matched UI |
| Flaky photo attempt 1 | 6012, SQL 0 |
| Flaky photo attempt 2 | 6011, SQL 1 |

## Offline 10 s / 60 s / 5 min (mid-edit)

All three apps were cut together. SQL never changed while offline.

| Surface | 10 s | 60 s | 5 min | After reconnect (~8 s) |
| --- | --- | --- | --- | --- |
| Survey issue title | UI rolled back; toast gone; SQL seed | same | same (sheet still open, **Offline · Pro**) | **Synced · Pro**, SQL still seed, no retry |
| Survey photo | — | — | Failed to fetch, SQL 0 | still 0 tiles, toast remains |
| Walk pin title | UI `off-pin`; foot **Offline · 1 saved locally**; SQL seed | same | UI `off-5min-pin`; SQL seed | SQL **`P48ZIG307e off-5min-pin`** (p48) / **`off-now-pin`** (p48b); foot **Up to date**; **1 row, 0 dups** |
| Plot Create Project | name `P48 offline job` kept; no Sign in; no Offline chip | same | same | still no Sign in; Create only said **Job folder is required** (local) |
| Survey PDF markup (10 s only) | Keep-working chip; local text `P48ZIG307e mark`; `doc_yjs_updates` **0**; `document_annotations` **0** | — | — | still Yjs 0, ann 0 |

Survey title at **600 ms** (p48b): fill took (`uiAfterFill=P48ZIG307e off-now`), then rollback + **Survey could not save that change. TypeError: Failed to fetch**. Duration past that does not matter — there is no outbox.

Walk pin **does** queue for 10 s, 60 s, and 5 min the same way. Olive owner flush on reconnect did not need Retry. Pass 37 Eddie editor did not flush.

## 30% drop + 2 s latency

Route: abort 30% of Kong writes (not OPTIONS/GET); remaining writes delayed 2 s. CDP 2 s extra latency on Survey.

| Action | Result | SQL dups |
| --- | --- | --- |
| New issue ×4, same title `P48ZIG307e same-title` | 4/4 POST aborted; toast **Survey could not add the issue. TypeError: Failed to fetch** (dialog stayed); SQL count **0** | none |
| PATCH existing title | 5043 ms; UI and SQL **`P48ZIG307e flaky-title`**; no toast | 1 row |
| Photo upload ×2 | first SQL 0; second SQL 1, UI **1 of 1** + **Adding 1…**; toast empty on capture | **1** photo, not 2 |
| Walk pin photo | `media_assets` **0**; incomplete-content banner; foot Up to date | none |
| Send to Walkthru (chunk not loaded, full offline) | **Failed to fetch dynamically imported module: …/src/suite/surveyJobExport.js** | n/a |
| Send after PDF open (worker chunk) | **Setting up fake worker failed** / `pdf.worker.min.mjs` | n/a |

Retries of the same new-issue title did **not** insert double rows. The PATCH that got through wrote one title. Photo retry wrote one row.

## User told?

- Survey Issues/Photos: yes, toast, then it vanishes; footer **Offline · Pro**.
- Survey PDF: yes, **You are offline. Keep working…** (over-sells; SQL never got the mark).
- Survey Send/Export: yes, but the toast is a Vite module URL.
- Walkthu: **Offline · N saved locally** plus **Some walkthrough content didn’t load**. After flush still shows incomplete + Retry.
- Plot: **no** network chip. Only local form validation.

## Protected / cleanup

Throwaway projects **0**, throwaway walks **0** (leftover walk row deleted after a failed wipe). P13 Eddie still **editor**. E2E Sample Project intact. P19 pin **P19 Camera pin**. Plot jobs **P12Pass12Job**. JWT left at 3600.
