# Pass 3 probe 1 — two Survey tabs / windows, same user

2026-12-07 ~07:22 UTC. Official local e2e. Olive Owner. No production. No new accounts. No product code.

## Stack

Survey / Plot / Walkthru HTTPS 200. Kong auth 200. Realtime container healthy. Editor did not show “Live sync is offline.” Do not reopen #2167.

## Drawing (`E2E Sample Drawing.pdf`)

- Same browser, two tabs: each new rectangle appeared on the other tab in ~2 ms.
- Simultaneous draw: both rectangles kept (14/14). No lost write.
- Isolated second context (copied cookies): new rectangle `2174a131-…` appeared live on the first window (15→16) and survived reload.

## Project name

Tab A renamed `E2E Sample Project` → `TwoTab Project 07:22`. Tab B showed the new name without reload. REST restored the seed name after.

## Not filed

Same-user concurrent edit on this stack merges. Last-writer does not wipe the other tab’s new marks.
