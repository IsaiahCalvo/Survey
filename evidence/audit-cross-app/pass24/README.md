# Pass 24 — concurrent edits, broken links, time zones

Local e2e only. Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Vault testers Olive Owner and Eddie Editor. Throwaway P24 projects, documents, issues, and one linked walk were created and removed. Pin `P19 Camera pin` restored to 0.42, 0.37. E2E Sample Project left untouched. No production writes. No real Stripe. Harness scripts stayed in `/tmp` and were not committed.

## What was probed

1. Two sessions on the same Survey project and its linked Walkthru walk: create an issue, archive it while the other person still edits the title, drag a pin, type a pin title and a pin note.
2. Rename and delete a Survey project and a Survey document that Walkthru Projects lists. Rename the linked walk and see Survey Files / Open walk. Open the deleted project URL in Walkthru. Plot landing.
3. Create issues with due 15 Dec 2026 under America/New_York, Europe/London, and Asia/Tokyo. Compare Activity clocks, due chips, and Last edited after a 1 Dec 2026 23:30 UTC stamp.

## Outcome in one page

- Eddie did not see Olive’s new ISS-12 until reload (#2454). Olive archived that issue (toast **Issue archived**). Eddie’s title **P24 EDDIE STILL EDITING** still saved onto the archived row. No conflict message. After Eddie reloaded, ISS-12 was gone from the list.
- Walkthru pin drag moved the pin on screen only. SQL stayed `0.42, 0.37`. Two title saves: last write won (`P24 EDDIE PIN TITLE`). Two note buffers: each session showed its own text; SQL stayed `P19 walk note on camera`; `sync_conflicts` stayed 0. SQL last-write of x,y landed at `0.28, 0.61` v=3 with no conflict row. Reload showed that position.
- Walkthru Projects kept the old Survey project name and the old Survey document name until reload. After reload the new names showed. Deleting the Survey document dropped it from Survey documents (0, **None linked yet.**). Deleting the Survey project left the Walkthru walk (`deleted_at` false, #2455). The dead `/survey-projects/<id>` URL showed **Project not found**. Survey Files **Open walk** kept the old walk name until reload, then showed **P24 Walk RENAMED**. Plot landing is still local `.plt` only (#897).
- Due dates agree as a calendar day: SQL `2026-12-15`, UI **Dec 15** in all three zones. Activity clocks follow the browser zone (NY **Today, 12:45 AM** / **Yesterday, 11:45 PM**; London **Today, 5:45 AM**; Tokyo **Today, 2:45 PM**). After 7 days Walkthru Last edited is UTC **Dec 1** in NY, London, and Tokyo. Survey Last edited for the same instant is **6:30 PM Dec 1, 2026** in New York and **8:30 AM Dec 2, 2026** in Tokyo.

Ready-to-post text: `COMMENTS.md`. Timings: `MEASUREMENTS.md`.
