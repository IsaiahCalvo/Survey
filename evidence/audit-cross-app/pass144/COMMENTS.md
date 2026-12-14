# Pass 144 — labels, categories and project customization

Local e2e only. Throwaway Owner / Eddie Editor / Vera Viewer. Vault testers untouched. JWT 3600. leftover 0 after wipe. P12Pass12Job never opened.

## GitHub

- New: Survey #2623 — Survey Home and Issues labels have no rename, recolor, or merge; Walkthru Templates does for pin categories; Plot layers stay hide/lock
- Comment: Survey #2239 — clash/high/emoji labels still do not appear in Walkthru or Plot
- Comment: Plot #946 — stencil groups still built-in; Layers rail is hide/lock only (no rename/recolor)

Skipped as repeat-only: Survey #2585 (Files Plot card is still a name), #2472 (Documents search was not the new surface).

## What held

- Home labels: add, comma parse, emoji, 40-char slice, Clash vs clash as one chip, sidebar counts, site filter (1 file), persist after reload.
- Home labels are personal (`document_tags` per user). Editor and viewer see “No labels yet” on the same files.
- Issue labels: per project (second job has none), shared with editor, viewer read-only (no Add / Remove).
- Removing clash from ISS-1 leaves it on ISS-3 and TSK-1; the clash chip stays.
- Walkthru Templates: create category, rename, Ring color (#16a34a). Editor/viewer do not see the owner’s unshared templates.
- Plot throwaway job: Layers hide/lock; stencil CAMERAS/DOORS built-in.

## What did not

- No rename / recolor / merge UI on Survey Home or Issues labels. “Rename” is remove-old + add-new on each item.
- Labels do not carry to Walkthru or Plot (#2239).
- Plot layer names cannot be renamed.
- Left-rail Select on Walkthru Templates selects templates, not pin categories, so category delete was not completed in this pass.
