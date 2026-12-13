# Pass 37 — losing connection mid-work

Local e2e only. Vault testers: Olive Owner (online), Eddie Editor (offline then reconnect). Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Plot live `57fab2eec`; this pass never opened Sign in (production ref).

Throwaway **P37ZIG307e**. None left. P13 Eddie still editor. E2E Sample Project intact. P13 pin `P19 Camera pin`. P13 photos still **6**.

No product patches. No production writes.

## Told / queued / reconnect / Olive / duplicates

| Surface | Told offline? | Queued? | After reconnect | Olive | Duplicates |
|---|---|---|---|---|---|
| Survey issue title | Foot **Offline · Free**. Toast **Survey could not save that change. TypeError: Failed to fetch**. Title rolled back | No | SQL still seed title. Foot **Synced · Free** in **99 ms**. Nothing retried | Did not see `eddie-offline` live (**6 s**) or after reload | 1 row |
| Survey PDF markup | **Live sync is offline** plus **You are offline. Keep working… sync when you are back** | Local canvas only. `document_annotations` **0**, `doc_yjs_updates` **0** | Still **0** in SQL. Eddie’s reload still showed the local `off-mark` box | Not on that PDF | No server row |
| Survey Photos | Toast **Survey could not add a photo. Failed to fetch**. Panel **Loading photos…** | No | **No photos yet**. SQL **0**. Olive tiles **0** | Never | 0 |
| Walkthu pin title + photo | Foot **Offline · 2 saved locally**. Notes **Couldn’t load notes editor. Retry** | UI showed **OFF PIN** and **Waiting to upload** | Toast **A Node change wasn't saved. Cannot coerce the result to a single JSON object**. Foot **Up to date**. SQL title still seed `v=1`. `media_assets` **0**. Reload lost the local title and photo | Olive’s walk never showed OFF PIN | 0 media rows |
| Flaky abort (first PATCH / first storage POST) | Same **Failed to fetch** toasts. Foot stayed **Synced · Free** | No retry after the abort | SQL title unchanged. Photos still **0** | — | 0 |

## Offline (hard `setOffline`)

Eddie Issues: **Synced · Free** → **Offline · Free** (**19 ms** to match Offline). Enter on `P37ZIG307e eddie-offline` → toast Failed to fetch, UI back to `P37ZIG307e issue`, SQL unchanged.

Markup on the already-open PDF: local `P37ZIG307e off-mark`. Yjs **0**. Keep-working chip plus Live sync banner.

Photos: SQL **0→0**.

Walk: pin visible. Local title **OFF PIN**, photo **Waiting to upload 1/1**. SQL `P37ZIG307e pin|v=1`. Media **0**.

## Reconnect

`setOffline(false)` **0 ms**. Survey foot **Synced · Free** **99 ms**. Issue SQL still seed. Photos **0**. Walk SQL still seed, media **0**. Olive Issues 6 s + reload: no Eddie title. Eddie PDF reload still had the local mark, yjs **0**. Eddie walk reload: pin only, no OFF PIN, no media.

## Flaky

Abort first `PATCH project_items`: toast Failed to fetch, UI rolled back, SQL later still seed (**2.0 s**). Abort first storage POST: **Survey could not add a photo. Failed to fetch**, count **0**. No second try. Slow 2G CDP step did not finish (Issues drawer not open).
