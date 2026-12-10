# Pass 27 measurements

Survey `2790cd579`, Walkthu `d16d60b2`, Plot `2671aee1f`. Local e2e only.

## Timings over 3 s (product path)

None. Search, reconnect badge, and rename waits were all under 2.1 s.

## Search (ms until UI settled, ~700 ms wait included)

| query | Survey Documents | Survey Projects | Walkthu Documents | Walkthu Projects |
| --- | --- | --- | --- | --- |
| `P27ZIG307e` (project/issue/walk token) | 777 miss | 770 miss (project already deleted) | — | — |
| `P27ZIG307e issue` | 817 miss | — | — | — |
| `P27ZIG307e walk` | 810 miss | — | — | — |
| `P13` | — | 744 hit | 713 miss | 720 hit |
| `ISS-1` | — | 735 miss | 723 miss | 710 miss |
| `Untitled` | — | — | 716 hit | — |

Plot landing: **0** search boxes.

## Offline / reconnect

| key | ms | notes |
| --- | --- | --- |
| survey-offline-badge-wait | 809 | Hub foot **Offline · Pro** |
| survey-reconnect-ui | 405 | Badge **Synced**; create still lost |
| survey-reconnect-synced | 37 | Badge already Synced; New issue dialog still open |
| walk-reconnect-wait | 2006 | Rename dialog still **Saving...**; SQL unchanged |

## Flaky PATCH

First `PATCH` of `project_items` aborted. SQL stayed `P27ZIG307e before`. Toast **Failed to fetch**. No duplicate row.
