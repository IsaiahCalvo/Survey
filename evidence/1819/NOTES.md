# Survey #1819: [Tester] Survey: tapping the phone Pages pill with a PDF open crashes to Oops

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1819
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly and open Pass222 Camden job file QA.
2. Open the job-file PDF from inside that project, at 390×844.
3. Tap the bottom Pages pill (the phone document hub).

## What went wrong

The app crashed to “Oops! Something went wrong” (Reload page / Try again), 2 of 2 times:
1. About 3:00 PM ET, while the page counter still read “1 / –”.
2. About 3:01 PM ET, after a 10 s wait with the PDF fully drawn (“1 / 1”).

“Try again” recovered to the Projects list both times. No data loss was seen. The hub never opened, so #1767 and #1768 could not be retested on the phone.

Error details:
`TypeError: Cannot read properties of undefined (reading 'default')`
at Lazy → Suspense → `assets/PDFSidebar-BFoV5nG1.js:180:33586`.

Cause
Opening the phone Pages hub mounts every hub panel and hides the inactive ones with `display: none` (`PDFSidebar.jsx`). That includes a `React.lazy` load of `SearchTextPanel` under `Suspense`, even when the Search tab is not selected:

```js
const SearchTextPanel = lazy(() => import('./sidebar/SearchTextPanel'));
```

`MarkLibraryPanel` is also lazy, but it is only mounted when the Library tab is active, so it is not on this path. `SearchTextPanel.jsx` does have `export default SearchTextPanel` in source (unchanged on the SHAs below). React.lazy still threw while reading the dynamic module’s `.default`, which is what happens when that import resolves to `undefined` or to a module with no usable default export (failed or empty chunk, or a circular-init miss).

Mid-pass deploy note
The window was a fresh load at 2:59 PM ET on Nightly **5b86f39** (`PDFSidebar-BFoV5nG1.js`). Nightly then moved to **d285256** (`dpl_JAvYv2ktVpFycw3Dr4nG7ZnH5phs`, #1814) at 3:00:00 PM ET, and the alias flipped at 3:00:01 PM ET, right as the first crash happened. “Try again” remounts the error boundary and would keep the already-loaded 5b86f39 chunks. A stale `SearchTextPanel` chunk after that alias flip can present as this exact `.default` TypeError.

`PDFSidebar.jsx` (and the SearchTextPanel default export) are not in the 9-commit delta from 5b86f39 to d285256, so the same lazy-mount path is still on live Nightly. A full reload of **d285256** is needed to tell a source bug from a mid-deploy chunk miss. Until that retest, this blocks the phone #1767 / #1768 path.

Not a duplicate of #1659 (Volume double-click Oops), #1658, #1790, or #1789.

Survey Nightly session **5b86f39**; live Nightly at filing is **d285256**. About 3:00–3:01 PM ET (America/New_York), Nov 27 2026.

## What it should do

The Pages hub sheet opens, with tabs for Pages, Search, Layers, and the other panels. This is the phone entry for Layers (#1767 / #1768).

## Files

- `a-pages-crash.webp`
- `a-pages-crash-details.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
