# Survey #1739: [Tester] Survey: After opening a new project, the header still says “Projects · 0 files”

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1739
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly.
2. Set the browser to iPhone 16 width (393x852).
3. On the Projects list, press + New project and create an empty project (here: Pass35 List QA).
4. Open that new project and look at the header (the title and count in the top bar).

## What went wrong

The header still said “Projects · 0 files” instead of the project name. The new project itself did open (it was not left on a previous project).

Survey Nightly `271c310` / 0.1.48. About 8:26–8:28 PM ET (America/New_York), Nov 25 2026.

## What it should do

The header shows the project name (Pass35 List QA).

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
