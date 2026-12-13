# Pass 110 notes

Theme: activity log and history accuracy.

Harness `/tmp/p110.mjs`, seed `/tmp/p110-seed.sql`, wipe `/tmp/p110-wipe.sql`. Product repos not modified. Harness not committed.

Findings filed vs comments:

- New: member Activity lines use email as the teammate name.
- New: Files "Last edited by" is the document owner.
- New: a viewer who just joined can read the whole `project_events` history for that project.
- Comment #2498: editor title still only in `project_item_events`.
- Comment #2468: comments and photos still omitted from project Activity.
- Comment #2256: Plot/Walkthru still have no suite activity feed.
- Comment #2540: pass tracker.

Skipped: bulk two-row archive (sensible per item). REST 200 empty on history for non-owners (no row changed). Repeat-only live-feed notes.

Shots 02 and 03 match 01 (project Activity, not issue Activity/Discussion). Captions say so. Shot 07 is C Documents, not the Projects list.
