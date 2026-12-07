# Pass 3 probe 2 — invitee across Survey / Walkthru / Plot

2026-12-07 ~07:28 UTC. Official local e2e. Seeded Eddie Editor and Vera Viewer. No new accounts. No production.

## Survey

Editor can mark up (`c4912e54-…`) and sees Add files / From Walkthru / Send to Plot. Viewer gets **View-only access** and cannot add a rectangle. Manage team for both: “Only the owner can invite.”

## Walkthru

UI: Nightly tester gate (local allowlist is owner-only). REST: Vera has no walks. Eddie sees E2E Sample Walk only via a separate `walkthrough_shares` row, not via Survey project collab.

## Plot

Both see E2E Sample Project with 0 documents. No Plot jobs (`plot_list_jobs` empty for owner too).

Confirms #2111 and #2174. No new issue.
