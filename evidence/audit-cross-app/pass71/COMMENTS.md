# Pass 71 GitHub return (copy bodies; do not post tokens)

## New issue — Survey (Back)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Back from New issue or an open sheet leaves Survey (blank page)`

## New issue — Survey (address bar)

**Repo:** IsaiahCalvo/Survey
**Title:** `[Audit-CrossApp] Copied Survey address is always /; a teammate cannot reopen the project, sheet, or issue`

## New issue — Plot

**Repo:** IsaiahCalvo/Plot
**Title:** `[Audit-CrossApp] Job and sheet never enter the address bar; Back leaves Plot`

## Comment — Survey #2194

Pass 71, local e2e. Throwaway **P71ZIG307e**. Did not use production.

[#2194](https://github.com/IsaiahCalvo/Survey/issues/2194) is archived → Sample. Same fall-through on three more shapes, none of which show an error:

- **Deleted** (SQL-removed, not Archive) `?project=<goneId>` opened the other live throwaway **P71ZIG307e proj**.
- **Malformed** `?project=not-a-uuid` stays in the bar and still shows a live project.
- **Vera**, not a member, on `?project=<throwaway>&doc=` opened **P13 Audit 240566** (a project she can access). No “you don’t have access.”

Walkthu signed-in `/walkthroughs/not-a-uuid` and a missing UUID both say **Walkthrough not found** / Go to Home. That is the control.

Shots `60-deleted-project.png`, `61-malformed-project.png`, `63-vera-no-access.png`, `75-walk-malformed-signedin.png`. Evidence pass71.
