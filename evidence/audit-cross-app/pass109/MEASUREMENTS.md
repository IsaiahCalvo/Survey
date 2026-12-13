# Pass 109 measurements

Local calendar day 13 Dec 2026 UTC. Fake `Date` used only after Issues loaded, for 23:59 then 00:00:30 on 14 Dec.

## Date fields found

| App | Surface | Kind |
| --- | --- | --- |
| Survey | Issues / Tasks `due_date` | `input type=date`, column `date` |
| Survey | Issues chips Due soon / Overdue | 7-day window / due < today, not done |
| Survey | Marker tracking Due soon / Late | 3-day window (code only this pass; no marks seeded) |
| Survey | Photos Filter → Uploaded within → Date range | From / To `type=date` |
| Survey | Files "Edited Today", Walkthru "added Just now" | relative stamps |
| Walkthru | Share custom expiry | `type=date`, min today, max ~+29 days |
| Walkthru | Nodes | no due date (open `#755`) |
| Plot | Title-block revision DATE | free text, not a picker |
| Plot | Schedules | equipment grid, not due dates |

## Checks

- Due today at 21:48 UTC: not overdue, classed Due soon (orange Dec 13). Yesterday overdue (red Dec 12). Closed past-due not overdue.
- Due soon filter: today, +3, +7. Not +8, not yesterday.
- Overdue filter: only ISS-1 yesterday.
- 23:59 UTC: due today still not overdue after a chip click.
- 00:00:30 UTC without click: due today still orange (no live recompute).
- 00:00:30 UTC after Overdue click: ISS-2 Due today is overdue (red). Calendar day, not 11:59-of-due-day.
- Typed 2026-12-13 stored and shown 2026-12-13. Leap 2028-02-29 stores. Native input rejects 2027-02-29 (Malformed value). 9999-12-31, 2026-12-31, 2027-01-01, 2020-01-01 store the same calendar day. Clear sets null.
- CSV Due date column is ISO `YYYY-MM-DD`. Filename used the faked local day `2026-12-14 00-00`.
- Tasks share the same column and overdue class (after midnight both TSK rows were red).
- Walk custom expiry 20 Dec stored `2026-12-20 23:59:59.999+00` (end of local day). Past / far dates invalid against min/max.
- Mailpit `18025` empty (no due-date mail). Plot Sign in not clicked.
- Issues Due soon = 7 days; marker tracking Due soon = 3 days. Same chip words.

Unit: `tests/projectItems.test.mjs` + `tests/markerTracking.test.mjs` 21 pass.
