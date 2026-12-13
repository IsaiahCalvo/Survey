# Pass 37 — comment text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes. No new issue (duplicates Survey #2457 / #2490 and Walkthu #1002).

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner online, Eddie Editor offline then reconnect. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P37ZIG307e** none left.

Skip comments that would only say “not retested.” Same Survey/Walkthu SHAs as Pass 36.

---

## Comment — Survey #2457 (offline issue and photo still drop; “keep working” is a lie; flaky abort is the same)

**Body:**

Pass 37, local e2e. Olive online, Eddie offline. Survey `ea0896ff0`. Did not use production. Throwaway **P37ZIG307e**, not P13.

Eddie Issues foot **Synced · Free** → **Offline · Free**. Title Enter toasted **Survey could not save that change. TypeError: Failed to fetch**. The field rolled back. SQL stayed `P37ZIG307e issue`. Reconnect **99 ms** to **Synced · Free**. Nothing retried. Olive’s open Issues tab (6 s) and reload never showed Eddie’s text. One row. No duplicate.

Photos: **Survey could not add a photo. Failed to fetch**. SQL **0**. After reconnect, **No photos yet**. Olive tiles **0**.

A first-request abort (still “online”) is the same: PATCH aborted once, toast Failed to fetch, SQL later still the seed title. Storage POST aborted once, photo count stayed **0**. No retry.

The PDF viewer also showed **You are offline. Keep working: your changes are saved on this device and sync when you are back online.** Issues and Photos do not. Sister of #2481.

![Offline · Free, Failed to fetch, title rolled back](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/24-eddie-issue-offline-save.png?raw=true)

![Photo Failed to fetch](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/26-eddie-photo-offline.png?raw=true)

![Reconnect: No photos yet](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/30-eddie-survey-reconnect.png?raw=true)

![Flaky PATCH, still Failed to fetch](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/50-eddie-flaky-issue.png?raw=true)

![Flaky photo abort](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/51-eddie-flaky-photo.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass37 (`MEASUREMENTS.md`)

---

## Comment — Survey #2490 (browser offline: Live sync banner plus keep-working; Yjs still 0; Olive never sees it)

**Body:**

Pass 37, local e2e. Eddie’s Survey PDF was already open, then the browser went offline. Survey `ea0896ff0`. Did not use production.

Eddie typed `P37ZIG307e off-mark`. Two banners: **Live sync is offline** (queued / stay on this page) and **You are offline. Keep working… sync when you are back**. `document_annotations` **0**. `doc_yjs_updates` **0** while offline, after reconnect, and after reload.

The box stayed on Eddie’s canvas after reload (local). SQL never got a row. Olive was not on that PDF and would have nothing to fetch.

Same second-viewer / no-Yjs hole as this ticket, now with a real offline flag. The keep-working chip oversells markup the way it oversells Issues (#2457).

![Live sync offline + keep working + local text](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/25-eddie-markup-offline.png?raw=true)

![Reload still local, yjs 0](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/36-eddie-pdf-reload.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass37 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1002 (full offline: local title and Waiting to upload; reconnect errors; SQL unchanged; Up to date)

**Body:**

Pass 37, local e2e. Eddie Editor, claimed walk share on throwaway **P37ZIG307e walk**. Walkthu `e3d5943`. Did not use production. Not the P13 pin.

Hard offline (not a mid-POST cut). Foot **Offline · 2 saved locally**. Popup title **P37ZIG307e OFF PIN**. Photo **Waiting to upload**. Notes **Couldn’t load notes editor. Retry**. SQL title stayed `P37ZIG307e pin|v=1`. `media_assets` **0**.

On reconnect: **A Node change wasn't saved. Cannot coerce the result to a single JSON object**. Photo thumb error. Foot **Up to date**. SQL still seed, media **0**. Reload dropped the local title and the waiting photo. Olive never saw OFF PIN. No duplicate rows.

This ticket said a real offline/online switch synced within 15 s. Here the switch came back **Up to date** with the save lost, and no Retry click was needed to hide the queue — the work was just gone.

![Offline: OFF PIN, Waiting to upload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/28-eddie-walk-offline.png?raw=true)

![Reconnect: Node change wasn't saved](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/31-eddie-walk-reconnect.png?raw=true)

![Reload: pin only, local work gone](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass37/shots/39-eddie-walk-reload.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass37 (`MEASUREMENTS.md`)
