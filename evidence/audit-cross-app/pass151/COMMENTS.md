# Pass 151 — Walkthru report, next actions, share view

Local e2e only. JWT 3600. leftover 0. P12Pass12Job never opened. production ref unused. Share created in the app (Create link), not a seeded row. Throwaway Vera Viewer only; vault tester accounts untouched.

## GitHub

No new issues (deduped).

- Comment [Walkthu #1034](https://github.com/IsaiahCalvo/Walkthu/issues/1034): in-app Create link still 404s for a signed-out visitor.
- Comment [Walkthu #1000](https://github.com/IsaiahCalvo/Walkthu/issues/1000): CSV vs Excel schemas; Location empty in CSV; Excel Floor = plan name; no measurements.
- Comment [Walkthu #755](https://github.com/IsaiahCalvo/Walkthu/issues/755): no next-action CRUD; seeded action_items never appear; Excel Status hardcoded blank.
- Comment [Walkthu #829](https://github.com/IsaiahCalvo/Walkthu/issues/829): Invite by email no longer 404s; Mailpit still 0; Vera opened the walk View only.

## What held

- Seeded 16 pins on 3 floors match CSV counts and type mix. Notes 8, photos 5.
- CSV after a title rename includes the new Node name.
- Invite by email as Viewer records the person. Throwaway Vera signs in, sees the walk, opens it View only with pins, no Share / Create link / Node / Draw.
- Revoke moves the row to Show revoked / expired (1). Active links (0).
- Plot home lists P12 and does not open it.

## What did not

- Signed-out /shared from in-app Create link is This page isn't here (#1034). Share-after-edit and revoke-404 could not be proven on a working share.
- Excel is a different 8-column sheet from CSV (#1000). No Location, no photos. Status always blank (#755).
- No Add action / assign / due / complete / reorder / delete UI. Seeded action_items never show on the walk or in the reports (#755).
- Invite mail never hits local Mailpit (#829 leftover).
