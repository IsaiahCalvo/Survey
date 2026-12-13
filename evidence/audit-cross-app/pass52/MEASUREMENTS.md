# Pass 52 — notifications (mail catcher + in-app)

Local e2e only. Olive Owner, Eddie Editor, Vera Viewer (Vault testers). Throwaway project **P52ZIG307e proj** / ISS-1. Survey `ea0896ff0` (`:5173 --mode e2e`), Walkthu `e3d5943` (`:3000`), Plot `2671aee1f` (`:5174`). Kong `:54421`. Mailpit `p26-mailpit` UI `:18025` (SMTP mapped, e2e stack still excludes Inbucket/Mailpit). Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Did not write production. Harness patches were not applied. Protected projects untouched (E2E Sample, P13 Eddie still editor, P19 pin). Throwaway project rows **0** at the end. Did not post tokens or invite links.

`item-assign-email` SQL mode **on**; browser cache `assign: true` and `survey.flag.item-assign-email=1`. `project-issues` / `project-activity` on. `mark-comments` SQL **off** (override `1` in this session). Issue Discussion comments do not call `notify-comment-mentions`.

## Timings

| Event | ms |
| --- | --- |
| Olive Survey sign-in | 347 |
| Eddie Survey sign-in | 293 |
| Vera Survey sign-in (after remove) | 232 |
| Assign ISS-1 to Eddie (UI) | 2836 |
| Assign + 18 s wait for mailer | 18631 |
| Eddie local item deep link (`?project=&item=&kind=issue`) | 2114 |
| Eddie archived-item deep link | 2027 |

## Mail / function

| Check | Result |
| --- | --- |
| Mailpit before | total 0, unread 0 |
| Mailpit after assign, due, status, @mention, invite dialog, archive, self-assign | total 0, unread 0 (`90-mailpit.png`) |
| `email_send_events` | 0 |
| `project_item_assign_emails` | 0 |
| Playwright `functions/v1` / `notify-comment-mentions` responses | none (not even 504) |
| `itemLink` from local origin | production ref (`?project=&item=&kind=issue` on the hosted Survey origin) |
| Olive toast “will get an email about ISS-1” | never |
| Survey / Walkthu notification bell | 0 |
| Unread count | none |

## What notified whom

| Event | Actor toast | Eddie in-app | Vera | Mail |
| --- | --- | --- | --- | --- |
| Assign ISS-1 to Eddie | none | Issues list stale Unassigned until reload; then name only. No bell. Project Activity “assigned to You” | n/a | 0 |
| Due 2026-12-20 | none | Activity row, no bell | n/a | 0 |
| Status Open → Pending | none | Activity row, no bell | n/a | 0 |
| Discussion `@Eddie Editor` | none | Comment not on project Activity; no toast | n/a | 0 |
| Self-assign Olive | none (actor skip, and mailer never ran) | n/a | n/a | 0 |
| Archive ISS-1 | **Issue archived Undo** | Deep link still opens ISS-1 with **Archived** badge. No mail/bell | n/a | 0 |
| Remove Vera then assign her | **assignee is not on this project** | stays Eddie | P52 gone; item link opens **P13**, not ISS-1 | 0 |
| Invite dialog | none (did not send) | n/a | n/a | 0 |

## Caption check (dropped)

- `21-eddie-after-assign-live.png` = `11-eddie-issues-list.png` (same hash). Kept `11` + `22`.
- `45-olive-people.png` was still ISS-1, not People. Kept `46` / `47`.
- `61-vera-hub-after-remove.png` was an empty Documents load. Kept `62`.

## Cleanup

leftover P52 projects **0**, leftover walks **0**. P13 Eddie **editor**. E2E Sample present, not archived. P19 pin title unchanged. Olive still `e2e-owner@example.com`.
