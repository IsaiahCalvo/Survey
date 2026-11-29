# Survey #1801: [Tester] Survey: in a narrow desktop window, project actions are clipped and unreachable

Original issue: https://github.com/IsaiahCalvo/Survey/issues/1801
State when backfilled: closed

## Steps taken

1. Sign in to Survey Nightly and open Projects. Open a Project that has the Nightly suite buttons (here: Pass222 Camden job file QA, which shows Add files, From Walkthru, From a job file, and Send back to Plot).
2. In a desktop Chrome window (not device mode), narrow the window to about 505×775.

## What went wrong

The desktop three-pane layout stayed (sidebar, project list, open-project pane). The open pane was squeezed so the project name was cut to “P…”, and Add files, From Walkthru, From a job file, and Send back to Plot were clipped off the right edge and could not be used. The search box was clipped too.

This is not a Known non-issue (the guide only treats Plot as a desktop app). It is not #1789 (phone drawing-viewer hit targets in device mode) and not #1777 (signed-out control sizes).

On live Nightly `378e9e6`, phone layout is supported, but only when the screen’s short side is under 600 CSS px (`src/utils/layoutMode.js`, PHONE_LAYOUT_MEDIA). The owner rule (w42) is that a desktop window dragged narrow stays desktop — layout follows the screen, not the window width. So this window correctly kept the desktop layout. The functional gap is in that desktop layout: the sidebar and project list do not give the open pane enough width, so the suite actions are clipped. (`.projects-open-actions` is already set to wrap when the open pane itself is narrow, but here the pane was squeezed almost to nothing.)

A true 390×844 DevTools device-mode check of the phone layout was not done in this pass (Chrome would not resize below about 500 px, and device-width stayed the desktop screen).

Tested Nov 27 2026, about 8:35–8:38 AM ET (America/New_York). Screenshot described, not uploaded: `b-survey-phone.webp`.

## What it should do

The project actions stay reachable. If the open-project pane is tight, the action buttons wrap or move, as the Projects header CSS already tries to do.

## Files

- `b-survey-phone.webp`

These files were stored only on the shared tester/Lens machine and are now on the `qa-evidence` branch so any agent or machine with repo access can see them.
