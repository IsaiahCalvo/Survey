# Pass 133 — multi-select and bulk actions

Local e2e only. Survey `127.0.0.1:5173`, Walkthu `127.0.0.1:3000`, Plot `127.0.0.1:5174`. JWT 3600. leftover e2e-p133 0. Eddie editor. Sample E2E Sample Project. P19 0. Plot jobs only P12Pass12Job. SHAs Survey `ea0896ff0`, Plot `2671aee1f`, Walkthu `e3d5943d0`.

## Survey Documents

- Ctrl-click toggles. Two files → pane **2 documents selected**.
- Shift-click from last pick fills the range (C–E → **3 documents selected**).
- Ctrl+A selects every visible row (9, including a viewer-owned file in the same job).
- Escape clears checks. Bulk pane goes away.
- Select-mode header Select all checks all 9. Bulk pane is hidden in Select mode; **None** shows.
- File A–Z keeps A, C, E checked.
- Projects then back clears the selection.
- Search `P133-A` leaves **1 file** visible (filter then Select all = visible only).
- Bulk Delete of 3 owner files: no confirm. Toast **Moved 3 documents to Archive**. DB `user_archived_at` 0→3. Undo puts them back (DB 3→0).
- Owner + viewer-owned pair: Delete stays enabled. Toast **Moved 2 documents to Archive** plus **Only the owner of this document can do that**. DB archived the owner file only. → #2613.
- Editor Shared with me, same two owner files: Delete greyed.

## Survey Archive

- Select + All checks all 3 archived files.
- Restore: toast **Restored 3 items.** DB unarchived 0→3. List empty.

## Survey Issues

- Must turn Select on. Shift-click ISS-1 then ISS-3 checks those two; ISS-2 stays off. → #2614.
- Search `P133-1` then Select: **1 selected** of the visible row.
- Archive of the filtered one: toast **Issue archived Undo**. Undo returns DB archived 1→0.

## Survey members / projects

- Manage team: three people, a Select control, no row checks until Select.
- Projects rail: four jobs. Shift/Ctrl on the rail did not keep a multi-select in this pass.

## Walkthu

- Select two owner walks. **Delete (2)**. Confirm **Delete 2 documents?** (can’t be undone). Confirm → **Couldn’t delete: Walkthrough deletion could not be scheduled.** DB still 2. → comment #1076.
- Own walk + shared-in walk: **Delete (2)** stays enabled. Same confirm copy.

## Plot

- Recent lists P12Pass12Job and P133ZIG307e. Did not open P12Pass12Job.
- Sheet tabs are single-select (Ctrl/Shift still one tab).
- Four cameras on A1. Marquee left **Nothing selected** with the Place floor plan overlay up.
