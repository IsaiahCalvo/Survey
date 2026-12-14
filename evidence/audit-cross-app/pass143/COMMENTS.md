# Pass 143 — Survey issue lifecycle

Local e2e only. Throwaway Owner / Eddie Editor / Vera Viewer. Vault testers untouched. JWT 3600. leftover 0 after wipe.

## GitHub

- New: Survey #2622 — Page Issue pin saves as a comment face (no ISS-n, no status color) and never becomes an Issues-tab row
- Comment: Survey #2140 — Page Issue composer now exists; punch still does not join the ISS list
- Comment: Survey #2468 — owner’s own status/due/assignee land on project Activity; labels do not; still no Walkthru/Plot fanout
- Comment: Survey #2620 — Issues tab still has no count badge while Unstarted/Started/Done chips count

Skipped as repeat-only: #2478 (assign Mailpit still 0), #2239 (ISS still absent from Walkthru/Plot; called out on #2468).

## What held

- New issue from the Issues tab creates ISS-1 Draft.
- Status set is Draft, Open, Pending, In Review, Closed, Approved, Rejected. Reopen Closed → Open works.
- Unstarted / Started / Done chips follow the group. Closed stays on the live list (Done 1). Archive is a separate hide.
- Owner and Editor can change status. Viewer cannot save Open (row stayed Pending). Viewer has no New issue and no comment box.
- Item Activity subtab logs created, status, assignee, due, labels.
- Project Activity logs the same owner’s status/due/assignee rows immediately.

## What did not

- No Priority field. Labels stand in for category.
- Assign to Editor: Mailpit 0, no toast.
- Home-local PDF: Page Issue tool never appeared (`pinsDocOn` needs a cloud document id).
- Project drawing: Issue composer opens (Issue + Draft). After save the pin is a grey person face, not ISS-n, color does not follow Pending/Closed, Issues tab never got ISS-2.
- Issues / Tasks tabs have no count badge (#2620).
- Walkthru P143-W1 and Plot home show no Survey ISS status (#2239 / #2468).
