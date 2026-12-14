# Pass 152 — Survey file and folder management

Local e2e only. JWT 3600. leftover 0. P12Pass12Job never opened. production ref unused. Throwaway editor/viewer only; vault Eddie / e2e-viewer untouched.

## GitHub

New issues (Survey):

- [#2626](https://github.com/IsaiahCalvo/Survey/issues/2626) Files Rename lets two PDFs in one project share the same name
- [#2627](https://github.com/IsaiahCalvo/Survey/issues/2627) Files Rename saves a PDF as .docx in the list
- [#2628](https://github.com/IsaiahCalvo/Survey/issues/2628) New / Import only takes one file; 16 PDFs get Choose one file at a time

Comments:

- [Survey #2582](https://github.com/IsaiahCalvo/Survey/issues/2582#issuecomment-7692076555): 16-file drop refused before review; single-file review has Cancel; documents count did not increment in 2.5 s after Upload.
- [Survey #2222](https://github.com/IsaiahCalvo/Survey/issues/2222#issuecomment-7692076557): deleting a project folder Archives it; files stay on the archived project.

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
