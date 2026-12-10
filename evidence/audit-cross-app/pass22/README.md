# Pass 22 — notifications, account lifecycle, #2454 / #2457 retest

Local e2e only. Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Vault testers Olive / Eddie / Vera. Throwaways `p22-pass@example.com` and `p22-del@example.com` were created and removed. E2E Sample Project left untouched. No production writes. Harness scripts stayed in `/tmp` and were not committed.

## What was probed

1. Notifications and activity across apps (owner Olive, editor Eddie).
2. Account lifecycle: sign-out in one app, password and email change on a throwaway, account delete leftover in walks / Plot jobs / Survey projects.
3. Retest of Survey #2454 (live edits) and #2457 (offline retry) on the same Survey SHA.

## Outcome in one page

- Survey Activity lists `issue_created` and member events. It does not list comments. Walkthru comments do not appear there. Walkthru home has no inbox. Plot has no account and no feed.
- Issue create / retitle / photos are still not live (#2454). Unique title ISS-11 missing on Eddie until reload. Olive Photos stayed 5 of 5 while Eddie had 6 of 6.
- Offline photo add still toasts **Failed to fetch** and is not queued (#2457). SQL stayed 6 through reconnect.
- Sign-out is per app on localhost: Survey out leaves Walkthru in; Walkthru out leaves Survey in.
- Password change in Survey works (~7 s). Old password then fails in Survey. New password signs in Survey and Walkthru. Walkthru stayed signed in after the Survey change. Email is locked in both apps.
- Survey Delete account: **We couldn't reach the server, so nothing was deleted.** Local `delete-account` returns 504. Walkthru `prepare_account_deletion` is missing on this e2e DB. GoTrue `admin.deleteUser` returns 23503 (`usage_metrics` insert after the user is gone) until owned rows are removed. Plot `.plt` files stay on disk.

Ready-to-post text: `COMMENTS.md`. Timings: `MEASUREMENTS.md`.
