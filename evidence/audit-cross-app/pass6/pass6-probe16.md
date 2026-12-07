# Pass 6 probe 16 — Notifications and activity across apps

2026-12-07 15:41 UTC. Official local e2e. Olive Owner. Throwaway P12. Seed untouched. Filename restored. HEADs unchanged.

## Chrome

| App | Activity / history | Bell |
| --- | --- | --- |
| Survey | **Activity** tab (Files / Issues / Tasks / Activity / Photos) | none |
| Plot | none on the project list. History is sheet undo when a drawing is open. | none |
| Walkthru | none | none |

## Survey rename → others

Rename `P15-once-292665.pdf` → `P16Act.pdf` **5341 ms**.

Survey Activity: **You renamed 'P15-once-292665.pdf' to 'P16Act.pdf' Just now.** Survey-only events (renames, archive, ISS-1). No Plot job line. No Walkthru line.

Live Plot: still **P15-once-292665.pdf**. Toast **Plot couldn't reach its online file store** (local). No notification.

Live Walkthru: still **P15-once-292665.pdf**. No notification.

Walkthru reload: list shows **P16Act.pdf**. Name update only. No activity feed.

Plot reload (~4 s): Survey documents block gone. Local file-store miss; not filed.

## Plot → Survey Activity

Plot project-name field was not on the landing (no second rename). Reload Survey Activity: still Survey events only. Hub chrome lists Plot drawings **P14LiveWrite**; that name is not an Activity line.

## Restore

Filename restored **5292 ms**. Olive signed in. Seed untouched.

Live name lag is [#2213](https://github.com/IsaiahCalvo/Survey/issues/2213). Issues/labels/photos as data is [#2239](https://github.com/IsaiahCalvo/Survey/issues/2239). Activity/notification gap: [#2256](https://github.com/IsaiahCalvo/Survey/issues/2256).

JSON: `pass6-probe16.json`.
