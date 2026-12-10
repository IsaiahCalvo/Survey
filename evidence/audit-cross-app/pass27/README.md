# Pass 27 — offline/flaky network, search, undo/history

Local e2e only. Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Vault testers Olive Owner, Eddie Editor, Vera Viewer. Throwaway **P27ZIG307e proj** / issue / walk were created and removed. E2E Sample Project left untouched. No production writes. No real Stripe. Harness stayed in `/tmp`.

## What was probed

1. Create or edit in Survey and Walkthu while the browser is offline, then reconnect. Is anything lost or duplicated, and does the linked record in the other app reflect it. Time until sync.
2. Search the same project / issue / walk name from each app. Is cross-app content findable, and how fast.
3. An edit in one app, then undo. Does the other app show a stale value.

## Outcome in one page

- Suite rules say every app works offline and syncs later. Survey Issues do not. Hub foot switches to **Offline · Pro** in **809 ms**. Editing ISS-1's summary or clicking **Create issue** toasts **Survey could not save that change / could not add the issue. TypeError: Failed to fetch**. SQL never gets `P27-OFF-ISSUE`. After reconnect the badge is **Synced** in **37–405 ms**, the New issue dialog is still open, and the row is still missing. `useProjectItems` create/update return `{ error: 'offline' }` only when the client is missing; with a live client they fetch, fail, and roll back. There is no project-item outbox.
- Walkthu rename while offline: dialog **Saving...**, SQL name unchanged. After **2006 ms** online the dialog is still **Saving...**. Copy in `sync-status.ts` says new changes are saved on this device. They are not, for rename.
- Flaky: abort the first `PATCH` of `project_items`. Toast **Failed to fetch**. Title rolls back. No duplicate.
- Search is still per-list, ~710–817 ms. Survey Documents: `P27ZIG307e`, issue name, and walk name all **No documents match**. Survey Projects finds `P13` and misses `ISS-1`. Walkthu Documents finds `Untitled` and misses `P13` / `ISS-1`. Walkthu Projects now has a search box and finds `P13` (**720 ms**); `ISS-1` is **No projects match** (detail pane can stay on the previous project). Plot landing has no search.
- Undo: Survey issue title has no history stack. After a successful save, Ctrl+Z in the field is the browser's input undo; Enter can write the old string back. Walkthu rename Ctrl+Z does nothing. Opening Survey Files **after** a completed Walkthu rename showed **P27ZIG307e after** live and after reload — not stale, because undo never ran.

Ready-to-post text: `COMMENTS.md`. Timings: `MEASUREMENTS.md`.
