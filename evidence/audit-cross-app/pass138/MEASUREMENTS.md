# Pass 138 — tasks, due dates and reminders

Local e2e only. Throwaway Survey/Walkthu hub and Plot job name P138ZIG307e. Vault testers untouched. JWT 3600. leftover 0 after wipe. Plot jobs left: P12Pass12Job only. Eddie still editor on P13. E2E Sample Project name unchanged. P19 project row count 0. Never opened P12Pass12Job. Never opened P19 Camera pin. No Stripe, no production writes, no OAuth. production ref never opened. Mailpit `127.0.0.1:18025` only.

SHAs: Survey `ea0896ff0`, Plot `2671aee1f`, Walkthu `e3d5943d0`.

Browser timezone: America/New_York. Frozen local day **2026-12-14**. VM `date` UTC.

## Due matrix (Tasks, date-only)

`DUE_SOON_DAYS = 7`. Labels compare `YYYY-MM-DD` to `localDay()`, not instants. Native due picker is a date with no time.

| Task | Due | List | Overdue | Due soon |
| --- | --- | --- | --- | --- |
| TSK-1 today | 2026-12-14 | Dec 14 | no | yes (orange) |
| TSK-2 tomorrow | 2026-12-15 | Dec 15 | no | yes |
| TSK-3 yesterday | 2026-12-13 | Dec 13 | yes (red) while Open | no |
| TSK-4 far | 2027-12-14 | Dec 14, 2027 | no | no |
| TSK-5 none | — | — | no | no |
| TSK-6 DST spring | 2026-03-08 | Mar 8 | yes | no |
| TSK-7 DST fall | 2026-11-01 | Nov 1 | yes | no |
| TSK-8 plus7 | 2026-12-21 | Dec 21 | no | yes |
| TSK-9 plus8 | 2026-12-22 | Dec 22 | no | no |

Due soon filter kept today, tomorrow, plus7 only. Overdue filter kept yesterday + both DST dates.

Closing TSK-3 dropped red overdue and moved chips Done 1 / Started 7. Reopening restored overdue. Changing TSK-3 due to 2026-12-15 flipped it to orange Due soon without reload.

DST spring input stayed `2026-03-08` / `03/08/2026`. No hour shift. Far future keeps the year.

## Lifecycle

Create (UI): TSK-10 P138 UI create, Draft, due dash.
Edit: title/status/due/assignee save as you go.
Assign TSK-1 → Editor, reassign → Viewer.
Complete / reopen: Closed then Open on TSK-3.
Archive: Select + task-bar Archive (not hub Archive) removed TSK-5. Toast **Task archived Undo**. Show archived listed only TSK-5.
Unarchive: toast **Task unarchived Undo**. Archived list empty.
Delete: not reached in the follow-up (TSK-5 already unarchived). Restore from archive is the Undo on that toast.
Editor: New task yes; more menu is Duplicate only (no Archive/Delete).
Viewer: no New task; list readable.

## Counts vs badges

List chips matched the open list (seed Unstarted 1 Started 8 Done 0; after UI create Unstarted 2 Started 8). Files/Issues/Tasks/Activity/Photos tabs never show a number. `ProjectItemsTabs` supports `counts` but `ProjectsFolderTree.jsx` never passes it.

## Reminders

`item-assign-email` on. Assign and reassign: Mailpit total 0, unread 0, no toast. `notifyItemAssignee` still calls edge `notify-comment-mentions`. No time-of-day reminder. No real email.

## Links and cross-app

Linked drawing showed **P138-A1.pdf**. After deleting that file, the task stayed open and the link read **Removed document**.
Walkthu project shows the walk, the Survey PDF, and the Plot drawing. No TSK list.
Walkthu P138-W1 is an empty walk. No task pins.
Plot home lists P12Pass12Job only. No Survey Tasks.
Issues tab on the same hub is ISS-1 only. TSK rows stay on Tasks.
