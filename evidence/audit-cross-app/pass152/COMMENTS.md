# Pass 152 — Survey file and folder management

Local e2e only. JWT 3600. leftover 0. P12Pass12Job never opened. production ref unused. Throwaway editor/viewer only; vault Eddie / e2e-viewer untouched.

## GitHub

New issues (Survey):

- Duplicate rename in Files
- Rename a PDF to .docx
- New / Import one file at a time

Comments:

- Survey #2582: 16-file drop refused before review; single-file review has Cancel; documents count did not increment in 2.5 s after Upload.
- Survey #2222: deleting a project folder Archives it; files stay on the archived project.
- Survey #2573: throwaway viewer still has no New / Import (drop invite gone on this pane).
- Survey #2241: no nested Files folders (projects are the folders); move A→B worked in Survey.

## What held

- Move to project menu A→B.
- Marks and issue document links survive rename/move.
- Walkthu walk still listed on A after Survey file ops.
- Editor can New / Import; cannot manage owner files (aria-disabled).
- Viewer has no New / Import / Send.
- Plot home lists P12 and does not open it.

## What did not

- Rename accepts a duplicate name and a .docx extension on a PDF.
- New / Import cannot take 15+ PDFs (not multiple; JS error Choose one file at a time).
- Mixed .txt+PDF is reported as one-at-a-time, not as a skipped non-PDF.
- Folder delete is Archive, with no file-count warning.
