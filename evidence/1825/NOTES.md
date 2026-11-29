# Survey #1825: [UI] Survey: on a phone, ‹ Projects sits tight against the search box

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1825
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly.
2. Set the window to 390×844 (phone).
3. Open a project (here: Pass223 Camden console QA).
4. Look at the gap between "‹ Projects" and the "Search files…" box.

## What went wrong

On the project screen, the "‹ Projects" back button sits about 4–5px from the "Search files…" box. The two controls look cramped, and the button should also have a tap target of at least 44px.

Searched open and closed Survey issues for "Search files", Projects gap, and back button. No existing issue covers this spacing. #1801 (closed) is a narrow desktop window clipping project actions, not this phone-layout gap.

## What it should do

At least an 8px gap between the back button and the search box, and a tap target of at least 44px for the button. Spacing and size only. No new UI.

## Files

- `projects-search-390.png`
- `title-390.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
