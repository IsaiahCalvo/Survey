# Pass 49 — two people editing the same thing

Local e2e only. Olive Owner + Eddie Editor (Vault testers), two Playwright contexts. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` on `:5174`. Did not open live Plot Sign in or the production ref. Throwaway **P49ZIG307e**. Harness patches were not applied. Kong `:54421`. Protected projects were not touched.

## Timings

| Event | ms |
| --- | --- |
| Sign-in (Survey×2, Walkthu×2, Plot load) | 13749 |
| Title+status+assignee clash (both sides) | 15131 to last picker |
| Eddie Issues still stale | **8000** (miss) |
| Eddie reload after clash | **6492** then SQL title |
| Markup drag | 18337 |
| Eddie saw Olive mark | **8000** miss |
| Pin REST DELETE | 32 |
| Dual project rename | 4018 |
| Eddie rename-conflict toast | **4** (waitText hit SQL name already on screen) |
| Archive-vs-photo UI attempt | 2503 |

## Issue clash (title, status, assignee together)

Seed: `P49ZIG307e issue|open|unassigned`.

Olive: title `OLIVE-WIN`, status **Closed**, assignee **Eddie**.
Eddie: title `EDDIE-WIN`, status **Approved**, assignee **Olive**.

SQL after ~1 s: **`OLIVE-WIN|approved|Olive Owner id`**. Torn row: Olive won title, Eddie won status and assignee. No toast on either side.

At 8 s: Olive drawer still Closed / Eddie; Eddie drawer still EDDIE-WIN / Approved / Olive. Neither list updated to the mixed SQL. Reload **6492 ms**: Eddie then **OLIVE-WIN / Approved / Olive Owner** — matches SQL. His title is gone. He was not told.

## Delete vs edit

Olive **Archive** on ISS-2 while Eddie had the sheet open (`eddie-still-editing` dirty). Toast **Issue archived · Undo**. Eddie’s list still showed `doomed`. Eddie Enter: SQL title **`eddie-still-editing`** with `archived_at` set. No toast on Eddie.

Hard REST `DELETE` as Olive returned **200 `[]`** (RLS); row stayed. Eddie PATCH after that still **200**. UI Delete on the archived list was not reached (ISS-2 not in the live list).

## Markup drag

Both on the same PDF. Olive typed `P49ZIG307e mark` and dragged. Eddie dragged. `doc_yjs_updates` **0**, `document_annotations` **0**. Eddie: **Live sync is offline** (Olive did not). Eddie did not see Olive’s text in **8 s**.

## Walk pin

Both open. Olive popup `OLIVE-PIN` flushed (`v=1`). Eddie popup stayed seed `P49ZIG307e pin`. `sync_conflicts` **0**. REST DELETE **200**, SQL count **0**. Eddie still showed the pin popup, no toast.

## Dual project rename

Both Rename dialogs. Olive `olive-name`, Eddie `eddie-name`, save together. SQL **`P49ZIG307e olive-name`**. Eddie toast: **This project was renamed to “P49ZIG307e olive-name” somewhere else, so your rename wasn’t saved.** Loser is told. Olive won.

## Archive vs photo

Eddie Photos upload: SQL **1**, UI **1 of 1**. Olive Archive menu on the (renamed) project did not set `user_archived_at` (confirm dialog miss). Photo landed on the live project.

## Plot

Local home. Sign in **false**. Recent **P12Pass12Job**. Did not Sign in.

## Protected / cleanup

Throwaway projects **0**, throwaway walks **0**. P13 Eddie still **editor**. E2E Sample Project intact. P19 pin **P19 Camera pin**.
