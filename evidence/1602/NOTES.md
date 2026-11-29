# Survey #1602: Send back to Plot drops red lines: annotations stay empty even when a ring was drawn

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1602
State when backfilled: open

## What went wrong

Both send-back files have `annotations: []`. Plot reported no redline suggestion. The omission is silent: the toast only mentions red lines when `counts.markups` is non-zero.

## Evidence

`src/Dashboard.jsx` `sendBackToPlot` does:

```js
const marks = marksByDoc.get(at.documentId)?.[at.pageNumber] || [];
markups.push(...ret.markupsFromPage(marks, { pageId: at.pageId, page: at.page }));
```

`handle.getByPage()` (`annotationDocSync.js` / `docToByPage` in `annotationDocStore.js`) returns `{ [pageNumber]: { objects: [...] } }`, not an array. `markupsFromPage` in `jobReturn.js` iterates with `list(annotations)`, which is only an array, otherwise `[]`. Passing the page object therefore always yields no markups, even on a page that already has Plot-origin markers (B01, where this ring was drawn).

The conversion itself (`markupsFromPage` / ellipse as two box corners) looks written to handle a ring; the send path never gives it the marks.

Throwaway QA project only. No passwords or share tokens.

## What it should do

The ring (and other page marks that are not Survey Markers) go into `annotations` as `{ kind: "markup", shape, pageId, points, … }` as described in `src/suite/jobReturn.js`. Plot `field-changes` can suggest a red line on the Field marks Layer.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
