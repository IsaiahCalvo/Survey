# Pass 4 probe 13 — restore an archived project

Local e2e 2026-12-07 08:44 UTC. Olive Owner. No production.

**Probe5 Delete Me** (`85346bce-b321-4b60-8546-6835251210b3`) was in Archive. Survey Select → Restore. Toast **Restored 1 item.** Archive 2 → 1.

| App | No reload | After reload |
| --- | --- | --- |
| Survey | Restored, in Projects | **Probe5 Delete Me** live, 0 files |
| Plot | Still only E2E Sample Project | **Probe5 Delete Me · 0 documents** |
| Walkthru Projects | Still only E2E Sample Project | **Probe5 Delete Me** listed |

`?project=<id>` after restore opens **Probe5 Delete Me**, not E2E Sample. Inverse of #2194 works once the row is live again.

Same live-tab gap as #2183 (restore, not only rename/delete). No new issue.
