# Pass 136 — activity history and audit trail

Local e2e only. Throwaway owner / editor / viewer. Vault testers untouched. JWT 3600. leftover 0 after wipe. Plot jobs left: P12Pass12Job only. Eddie still editor on P13. E2E Sample Project name unchanged. P19 project row count 0. Never opened P12Pass12Job. No Stripe, no production writes, no OAuth. production ref never opened.

SHAs: Survey `ea0896ff0`, Plot `2671aee1f`, Walkthu `e3d5943d0`.

Browser timezone: America/New_York. VM `date` UTC.

Flags: `project-activity`, `project-issues`, `project-access`, `suite`, `upload-check`, `document-versions`.

## Known sequence

Owner: seed project + members → upload P136.pdf (A-101, rev 1) → rename attempt (did not apply) → open sheet → create ISS-1 P136-ISSUE → status Draft→Open → assign to editor → SQL role viewer→editor then back to viewer.

Editor: open Activity, open sheet, draw attempt.

Viewer: open Activity and Files.

DB vs UI compared on `project_events`, `project_item_events`, `document_history_events`.

## Survey project Activity

Seed wrote three `project_events` (`project_created`, `member_added` editor, `member_added` viewer). Actor_id null → UI **Someone**. Subject names are emails (masked). Bucket **Today, 12:15 AM**. Relative **Just now**.

Upload wrote `document_added` then `document_revision` (set revision to 1). Actor owner → **You** for the owner, **P136 Owner** for editor/viewer. Newest first. No duplicate IDs.

Issue lines: `issue_created`, `issue_status` draft>open, `issue_assignee`. UI matches DB person/action/object. Times are relative, not a clock with zone.

SQL `member_role` viewer>editor and editor>viewer: actor_id null → **Someone**, teammate shown as email. Editor and viewer both see the full 10-line feed, including those role lines.

Deleted/renamed file: rename never wrote `document_renamed`. Issue delete did not run (sidebar Archive). Archive/restore of the file did not write `document_archived`.

## Survey issue Activity

ISS-1 Activity tab (newest first): P136 Owner assigned it to P136 Editor · Just now; changed status from Draft to Open; created the issue. Names, not emails. Matches `project_item_events`. No duplicates.

## Drawing History / last edited

History rail: **0 entries** / No changes yet for owner, editor, and viewer. `document_history_events` 0. `document_annotations` 0. Documents ledger counts **9 marks** on the fixture PDF. Last edited **12:26 AM Dec 14, 2026**. Files **Last edited by** stays **PO P136** (owner) after the editor session.

## Notifications / members

No Notifications or Inbox control. Mailpit count 0 after assign. Manage team: Owner / Editor / Viewer, Added Dec 14, 2026. No member-change log besides Activity.

## Walkthu

P136-W1 Documents: **Last edited 2:00 AM Dec 14, 2026** (seed 07:00 UTC in America/New_York). No Activity/History feed. Survey issue/file lines do not appear. `public.drawing_history_events` is not on this stack.

## Plot

P136ZIG307e desk: Undo/Redo only. Camera C-1-01. No person/time activity list. Survey history does not appear. P12Pass12Job listed on home and not opened.

## Attest

leftover e2e-p136 0. leftover project_events on throwaway hub 0. Eddie editor. Sample name E2E Sample Project. JWT 3600. Plot jobs: P12Pass12Job only.
