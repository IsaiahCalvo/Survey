# Pass 150 — Plot file handling (throwaway jobs)

Local e2e only. JWT 3600. leftover 0. P12Pass12Job never opened. production ref unused. Open Plot / Open in Plot to export not clicked.

## GitHub

- New [Plot #951](https://github.com/IsaiahCalvo/Plot/issues/951): File has no Save As or duplicate-job; New Project starts blank.
- New [Plot #952](https://github.com/IsaiahCalvo/Plot/issues/952): Recent is a live alphabetical folder scan, not recency; File Rename does not change the Recent label.
- Comment [Plot #805](https://github.com/IsaiahCalvo/Plot/issues/805): two contexts, no conflict toast, last write wins (7 → 9 devices).
- Comment [Plot #949](https://github.com/IsaiahCalvo/Plot/issues/949): File Rename updates title + plt project.name; folder and filename stay.
- Comment [Plot #896](https://github.com/IsaiahCalvo/Plot/issues/896): Open from Recent of corrupt JSON / version 0 stays on landing with an error; no blank job.
- Comment [Survey #2585](https://github.com/IsaiahCalvo/Survey/issues/2585): Files still name-only; names stay after Plot rename and disk delete of B.
- Comment [Survey #2200](https://github.com/IsaiahCalvo/Survey/issues/2200): local Plot New Project / rename / disk copy never write suite plot.jobs.

Not filed: missing-file error works; corrupt/old version Open path works; save/autosave chips work; #933 overlap not visible at 1440.

## What held

- Save now keeps the desk open. Delayed persist shows Saving… then Saved.
- Open from Recent opens the throwaway .plt. Open another PLT lists local files (P12 listed, not opened).
- Stale Recent click after disk delete: red “That PLT is not on disk”. Reload drops the row.
- Disk rename of the folder is what Recent follows. Disk copy appears in Recent.
- Corrupt .plt: “PLT is not valid JSON”. Version 0: “Unsupported PLT version: 0”.

## What did not

- No Save As / duplicate-job in File (#951).
- Recent is not recency; File Rename does not change folder · filename (#952, #949).
- Two copies of the same .plt: no warning, last write wins (#805).
- Survey Files lists plot.jobs names only and stays stale after local Plot mutations (#2585, #2200).
