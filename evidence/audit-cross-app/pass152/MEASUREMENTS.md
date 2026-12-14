# Pass 152 measurements

- Survey SHA `ea0896ff0` Plot `2671aee1f` Walkthu `e3d5943d0`
- JWT GOTRUE_JWT_EXP=3600 before and after
- leftover throwaway users after wipe: 0
- leftover docs / plot.jobs / walks: 0
- Eddie on P13: editor
- E2E Sample Project name unchanged
- P19 Camera pin title unchanged; node count 1
- Plot-jobs after wipe: P12Pass12Job only
- Vault testers not used, not deleted
- Mailpit: local 127.0.0.1:18025 only
- P12Pass12Job never opened; production ref never opened
- No Stripe, no real OAuth, no paid APIs

## Files / folders

- Nested Files folders: 0 New folder buttons. Projects are the folders (#2241 already).
- Duplicate rename: two Files rows both named `P152 issue sheet.pdf` (SQL confirmed).
- Extension rename: display name `P152 marked plan.docx` on a PDF (`file_path` still `.pdf`).
- Move menu A→B: `P152 move me.pdf` `project_id` became hub B. Marks on DOC1 stayed 1. Issue links still `[{document_id: DOC2}]`.
- Project delete: toast `Project moved to Archive Undo`. B gone from the live list. SQL still had the B documents until wipe.
- New / Import hidden input is not `multiple`. Dropping 16 PDFs on Choose a file: `Choose one file at a time.` Docs count stayed 4.
- Mixed .txt+PDF on the same drop: same one-at-a-time error; .txt never named.
- Single Choose a file: Review the sheet before upload with Cancel + Upload. After Upload, documents count still 4 at 2.5 s.
- Throwaway editor: New / Import present; Delete `aria-disabled=true` on owner files.
- Throwaway viewer: no New / Import, no Send to Plot / Walkthru.
- Walkthu signed-in: `P152ZIG307e walk` still on project A after Survey rename/move.
- Files Open all list/grid radios do not change the Files row layout.
