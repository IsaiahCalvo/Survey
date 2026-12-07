# Probe 3 — Issues / punch vs Fieldwire tasks

Watch 2026-12-07 ~14:17 UTC. Local e2e `http://127.0.0.1:5199`. Seeded Olive Owner on throwaway **E2E Sample Project** (`project-issues` + `project-photos`). Made-up issue ISS-1 “AUDIT throwaway — hinge loose (not a real job)”. Not a live job.

## Step count and time

| Job | Survey clicks | Survey time | Fieldwire (public docs) |
| --- | --- | --- | --- |
| Open the project Issues list | 3 (Home → Projects → project → Issues) | 763 + 506 ms | Plan is already open |
| Create | 3 (New issue → title → Create) | **564 ms** | **1 tap on the plan** opens a punch card |
| Status Open | 2 | 312 ms | In the same card |
| Assign Eddie Editor | 2 | 309 ms | In the same card |
| Due date 24 Dec 2026 | 1 | 23 ms | In the same card |
| Photo | 2 (+ then Upload photo). File picker did not open from the first + | **4813 ms** wait | Camera/photo is on the punch card |
| Filter “hinge” | 2 | 529 ms | Filter chips on the plan + list |
| Export | 2 (⋯ → Export CSV) | 321 ms. File `E2E Sample Project - Issues Register - 2026-12-07 14-17.csv` | Punch list **PDF with photos** |
| **Total to a complete punch** | **17 clicks**, never on the sheet | — | **~4–5** on the sheet |

ISS-1, Open, Eddie Editor, Due Dec 24. CSV has no Drawings column filled (Linked documents 0). Photos (0). Empty state “No issues yet” was helpful.

## Gaps already filed

- Not a pin on the sheet: **#2140**
- Export is a register CSV, not a photo punch PDF: **#2240**

No new issue. Comment on #2140 with this click count.
