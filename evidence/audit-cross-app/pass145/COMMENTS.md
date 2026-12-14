# Pass 145 — project and account data isolation

Local e2e only. Throwaway Alpha / Bravo, two projects each. Vault testers untouched. JWT 3600. leftover 0 after wipe. P12Pass12Job never opened.

## GitHub

- Comment: Survey #2595 — unauthorized `?docId=` of another account’s real document still has no not-found copy; Walkthru `/walkthroughs/<other-id>` shows Walkthrough not found
- No new issue. Isolation held on lists, search, activity, photos, team autocomplete, walks, and sign-out/in cache.

Skipped as repeat-only: Survey #2547 (guest redeem, not a foreign `?docId=`), #2194 (archived `?project=` swap), #2493 (signed storage URLs — not used this pass), Walkthu #1079 (archived walk still opens — these walks were live drafts).

## What held

- Alpha Documents, Projects, Issues, Activity, Files, Photos, and Walkthru lists never showed Bravo secrets. Bravo after a fresh sign-in never kept Alpha cache.
- Switching Alpha job 1 → job 2 dropped ALPHA-ISS-SECRET and showed ALPHA-JOB2-ISS only.
- Manage team Find a teammate Bravo returned an empty Users table (footer still 1 member). No Bravo row.
- Walkthru foreign-account walk URL: Walkthrough not found / you may not have access. No crash.
- Survey Files Plot cards stayed RLS-scoped (Alpha sees ALPHA-PLOT only). Plot desktop RECENT is machine-scoped and listed both throwaway jobs plus P12; that is not an account leak.
- No notification badge on hub or project chrome. Mailpit 0.

## What did not

- Survey `?docId=` of another account’s document does not show not-found. It lands on the signed-in user’s last project Files with that user’s own names. Walkthru already has the deny screen. Same gap as #2595, now on a real foreign document id, not a garbage path.
