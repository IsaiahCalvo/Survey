# Survey #1802: [Tester] Survey: opening a same-named PDF in a second project focuses the other project's already-open tab

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1802
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly.
2. Have two Projects that each contain a PDF with the same file name (here: Pass222 Camden Academy QA, imported From Walkthru, and Pass222 Camden job file QA, imported From a job file; both files are named Pass222 Camden Academy QA.pdf).
3. Open the From Walkthru project's PDF and leave that in-app tab open (here, Node 1 was already Done with the note “Pass222 review note”).
4. Go to Projects, open the job-file project, and open that project's file of the same name (here: a double-click on the file row).

## What went wrong

The first open from the job-file project switched to the already-open in-app tab for the other project's copy. Node 1 showed Done plus “Pass222 review note” — marks that exist only on the From Walkthru project. I closed that tab, opened the file again from the job-file project's own row, and then got the correct document (Node 1 with no status). No edits were made on the wrong copy.

The two documents are separate: after the second open, the job-file copy did not have the other project's Done/note, and a retag there (Node 1 → Node 1A) did not depend on this. The in-app tab title is only the PDF name, so the two copies look the same in the tab strip.

This is not #1612 (closed). That was two identically named PDFs in one project; the suffix fix is in projectFileName.js. This is across two projects, and opening one focused the other project's already-open tab.

Code notes on live 378e9e6 (not a single proven line for the first click):

- Tab reuse goes through `isSameDocumentTab` / `getDocumentOpenKey` in `src/utils/documentTabIdentity.js`. The file comment and `tests/documentOpenSafety.test.mjs` say document IDs should keep same-name, same-size files (even with shared storage bytes) on separate tabs.
- The Projects file list is filtered by `project_id`, and document-row dedupe is per project, so these should be two rows.
- The remaining gap: `isSameDocumentTab` compares `tab.file.id` and the incoming file's `id`. If either side has an id, it requires both and a match. If neither has an id, it falls back to name, size, and lastModified (or a shared file path). It does not use `tab.documentId`, which restored tabs also store. An already-open tab that has lost `file.id`, plus an open that also lacks an id, would reuse the wrong tab for two same-named PDFs.

Survey Nightly `378e9e6`. About 9:06 AM ET (America/New_York), Nov 27 2026. Evidence (described, not uploaded): the Pass 225 job-file open showed the other project's Done/note until that tab was closed and the file was opened from the job-file row.

## What it should do

The job-file project's own document opens, with its own marks (here: Node 1 with no status and no note). An already-open tab for a different document, even one with the same file name, stays separate.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.

## Recapture review

The original Pass 225 failure screenshot was not saved. This is the later Pass 234 retest of the same same-named-PDF steps (two tabs visible). A fresh capture of the original failure is still useful if it comes back.
