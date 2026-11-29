# Survey #1593: Resending a Walkthru walk overwrites field Tag and place fields

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1593
State when backfilled: closed

## What went wrong

- No copy (`updated: 1`, `added: 0`) — good.
- Checklist, Entity, and spot stay — good.
- **Tag reverts** to the walk title (`C-2-01`).
- **Building, Wing, Floor, and Location also revert** to the walk's values.

## Evidence

In `src/suite/walkthruHandoff.js`, `fromWalk` includes `name`, `building`, `wing`, `floor`, and `location` (around lines 220–232) and is spread *after* `prior.marker` (around lines 235–246). Spot and checklist are then restored explicitly; Tag and place fields are not.

## Related closed PRs (implementation, not duplicates)

- https://github.com/IsaiahCalvo/Survey/pull/1496 (KAL-594: add a Walkthru walk to a Survey Project)
- https://github.com/IsaiahCalvo/Survey/pull/1530 (KAL-595, KAL-596: Walkthru tab and Category linking)

Sender repo to cross-link: [IsaiahCalvo/Walkthu](https://github.com/IsaiahCalvo/Walkthu).

## Sibling Suite QA issues

Linked after filing.

## What it should do

Same marker id (no copy). Checklist, Entity, and spot stay. Field Tag and place fields also stay.

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
