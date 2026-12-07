# Pass 6 probe 12 — Viewer permissions vs #2233

2026-12-07 14:20 UTC. Official local e2e. **Vera Viewer** on seeded **E2E Sample Project**. Did not duplicate, rename, or delete seed files. HEADs unchanged. Olive restored Survey-first after.

Compare: [#2233](https://github.com/IsaiahCalvo/Survey/issues/2233) (Pass 5 probe 6). No SHA move, so this is a re-check of that ticket plus Plot/Walkthru on the same project.

## Survey (Vera is Viewer) — sign-in **3793 ms**

Toolbar still right: no Add files, Upload, Send to Plot, Send to Walkthru. **Manage team** is there. Vera does not see throwaway P12 (invite still pending).

File ⋮ on `E2E Survey Agent Drawing.pdf` (did not click Duplicate):

| Item | Disabled |
| --- | --- |
| Rename | yes (`aria-disabled`) |
| Duplicate | **no** |
| Move to project | **no** |
| Copy to project | **no** |
| Copy | **no** |
| Paste | yes (empty clipboard) |
| PDF tools… | **no** |
| Share | yes |
| Lock document | yes |
| Make available offline | **no** |
| Delete | yes |

Same as #2233. PDF tools is extra unguarded chrome (not clicked). Send to Plot/Walkthru still hidden.

## Plot — home **4309 ms**

**New Project** still there ([#2201](https://github.com/IsaiahCalvo/Survey/issues/2201)). Seed **0 documents**. Local drawings **3** is this VM's `PLOT_JOBS_ROOT` (P11 from probe 11), not a product share. No P12.

Inside seed: **You can view this project. Ask an editor to add documents.** No New Document. After **~16 s**, Survey documents list including archived `P18-live-….pdf` ([#2222](https://github.com/IsaiahCalvo/Survey/issues/2222)).

## Walkthru — **5340 ms**

**Walkthru Nightly is for testers.** Local `WALKTHROUGH_NIGHTLY_TESTER_EMAILS` is Olive only. Not filed.

Olive restored (Survey + Plot `e2e-owner` + Walkthru home). Seed untouched.

JSON: `pass6-probe12.json`.
