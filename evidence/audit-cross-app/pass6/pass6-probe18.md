# Pass 6 probe 18 — Naming consistency and icons

2026-12-07 16:20 UTC. Official local e2e. Olive Owner. Throwaway P12. Seed walk listed, not opened. HEADs unchanged.

Load: Survey P12 **11062 ms**. Plot P12 **6162 ms**. Walkthru home **1922 ms**.

## Glossary on the same project

| Concept | Survey | Plot | Walkthru | Icons |
| --- | --- | --- | --- | --- |
| Suite container | **Projects** | **Projects** (also **Local drawings**) | **Projects** | Folder in all three |
| Thing inside it | **Files** | **Documents** / **Document** (a `.plt` job) | **Walkthroughs**, **Survey documents**, **Plot drawings** | Survey: PDF thumbnail. Plot: file/page. Walkthru: no row glyph |
| Job / drawing | **Plot drawings** + button **From a job file** | **New Document**, **Local drawings**, column **Project** | **Plot drawings** | Plot landing: folder rows, file glyph on the job |
| Walk | **From Walkthru** / **Send to Walkthru** | none | **Walkthroughs** (home) / **None linked yet** | Walkthru clipboard/list |
| Issue / marker | **Issues** (`ISS-1`), **Tasks** | none | none | Survey issue list; no pin/marker on the hub |
| Node / device | none | sheet devices (not on landing) | **Nodes** column (`57` on seed walk) | Walkthru header word only |
| Photos | **Photos** tab | none | **Photos** column | — |

## Nav icons

Survey: Documents (`doc`), Projects (`folder`), Templates (`template`), Library (`library`), Archive (`clock`).

Plot: Projects (folder), Documents (file), Templates (two pages), Blocks (layers), Typicals (page). Open… is a folder.

Walkthru: Walkthroughs (clipboard/list), Projects (folder), Templates (two pages), Settings (gear).

## Mismatches that are not just empty-state copy

1. Plot calls a shared job a **Document**. Survey and Walkthru call it **Plot drawings**. Survey still says **From a job file**.
2. Survey **Files** vs Plot **Documents** vs Walkthru **Survey documents** for the same PDF.
3. **Issue** exists only in Survey. Walkthru **Nodes** are a different object (floor-plan pins), not Issues. Plot has no marker list on the hub.
4. **Projects** is the one shared word. Plot **New Project** is a local job ([#2200](https://github.com/IsaiahCalvo/Survey/issues/2200)).

Empty-state nouns (files / documents / walkthroughs) stay [#2212](https://github.com/IsaiahCalvo/Survey/issues/2212). No second naming ticket.

Olive signed in. Original PDF still on P12.

JSON: `pass6-probe18.json`.
