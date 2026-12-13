# Pass 93 measurements vs local DB

Known seed (after wipe+insert, before UI edits):

| fact | DB |
| --- | --- |
| members (owner ∪ collabs) | 3 |
| live documents | 2 |
| user-archived documents | 1 |
| live issues unstarted/started/done | 2 / 4 / 2 |
| archived issues | 1 |
| assigned to owner (live issues) | 4 |
| created by owner (live issues) | 7 |
| overdue / due soon | 1 / 1 |
| live tasks | 2 |
| comments on overdue issue | 2 |
| walks linked | 2 |
| W1 floors / live nodes / all nodes | 2 / 3 / 4 |
| W1 live photos / all photos | 2 / 3 |
| plot.jobs sheets / devices | 2 / 6 |
| .plt sheets / cameras / doors | 2 / 5 / 1 |
| door-tags.pdf pages / documents.page_count | 2 / 6 |

UI vs that table is in `result.json` `mismatches`. JWT grant `expires_in=3600`.
