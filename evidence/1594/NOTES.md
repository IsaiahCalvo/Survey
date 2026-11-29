# Survey #1594: Field-added Survey Markers on a page with no Plot-origin marker are dropped as notPlaced

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1594
State when backfilled: closed

## What went wrong

`buildReturnManifest` counts the other-page add as `notPlaced` and leaves it out of `items`. The same-page add is included. `jobPagesOf` only indexes pages that already have a marker with `suiteOrigin`.

## Evidence

- `src/suite/jobReturn.js` around lines 140–145 (the `notPlaced` branch)
- `jobPagesOf` around lines 307–318

Linear KAL-779 (Done) is about the “Send back to Plot” button showing on every Project, not about this omission.

## Related closed PRs (implementation, not duplicates)

- https://github.com/IsaiahCalvo/Survey/pull/1539 (KAL-758: send field changes back to Plot)
- https://github.com/IsaiahCalvo/Survey/pull/1534 (KAL-617: open a Plot job file)
- https://github.com/IsaiahCalvo/Plot/pull/477 (KAL-619: suggestions)

## Sibling Suite QA issues

Linked after filing.

## What it should do

Both field-added Markers go back as new items (Add suggestions) on the job page they sit on, or the user is told why one cannot be placed.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
