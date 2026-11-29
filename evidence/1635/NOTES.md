# Survey #1635: [Tester] Survey: the tab briefly shows an unsaved-changes dot after a reload

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1635
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly with the tester account.
2. Open the project "Pass5 Draw QA" and the page first-floor.pdf.
3. Reload the tab and watch the tab title or tab dot.

## What went wrong

After the reload, the tab briefly showed an unsaved-changes dot, even though I had not made a new change.

Tested Nov 25 2026, about 3:25 AM ET.

## What it should do

After a reload of an already-saved page, the tab does not show an unsaved-changes state.

## Files

- `first-floor.pdf`
- `first-floor-2.pdf`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
