# Survey #1743: [Tester] Survey: pressing New task adds a row behind the dialog before a title is typed

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1743
State when backfilled: open

## Steps taken

1. Sign in to Survey Nightly and open a Project (here: Pass41 Quokka Survey).
2. Open the Tasks tab and press New task.
3. Before typing a title, look at the task list behind the dialog.

## What went wrong

A draft row appeared in the list behind the dialog as soon as New task was pressed, before any title was typed. After the title “Pass42 Quokka check latch” was entered, the row became TSK-1 (Draft) and was still there after a reload (task-after-reload.png). Cancel was not tried, so it is not known whether an untitled row would remain.

Related fact, not a second issue: New issue did the same (a draft row appeared behind the dialog before a title was typed; it became ISS-1 “Pass42 Quokka loose box” after the title was entered).

Survey Nightly `ac17be6` / 0.1.48. About 9:24–9:30 PM ET (America/New_York), Nov 25 2026.

No screenshot of the untitled row behind the open dialog was kept; this is from the Pass 42 run notes. After-reload screenshots of the named TSK-1 and ISS-1 rows were described, not uploaded.

## What it should do

The list stays empty, or the new row appears only after a title is entered and the dialog is confirmed.

## Files

- `task-after-reload.png`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
