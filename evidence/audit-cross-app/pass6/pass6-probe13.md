# Pass 6 probe 13 — Conflicting renames within 5 s

2026-12-07 14:42 UTC. Official local e2e. Olive Owner. HEADs unchanged. Throwaway P12. Seed untouched. File name restored to `P15-once-292665.pdf`. Plot job left as **P13Plot** (was P11 Delete Me).

## Same item in two apps?

Plot and Walkthru have **no Rename** on the Survey project or the Survey file (right-click chrome empty). Survey Plot drawings is a name list, not a rename. Walkthru Plot drawings is Open in Plot only.

You cannot rename the same record from two apps. No last-write-wins. No silent overwrite. No data lost.

## What we did fire together (gap **2918 ms**, both under 5 s)

| App | Object | New name | Time |
| --- | --- | --- | --- |
| Survey | file `P15-once-292665.pdf` | `P13Survey.pdf` | **3774 ms** |
| Plot | job Project name `P11 Delete Me` | `P13Plot` | **856 ms** |

Live Walkthru kept both **old** names (file + job). Reload then showed **P13Survey.pdf** and **P13Plot**. Survey reload listed both new names. Plot sheet showed **P13Plot** immediately (local). Same live-tab miss as [#2213](https://github.com/IsaiahCalvo/Survey/issues/2213).

Restored filename **5296 ms**. No second ticket.

JSON: `pass6-probe13.json`.
