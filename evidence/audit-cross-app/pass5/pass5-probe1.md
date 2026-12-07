# Pass 5 probe 1 — account lifecycle

2026-12-07 11:18 UTC. Official local e2e. Olive Owner. Survey-first. Vault testers only. Names restored. No production. Same finding as [#2197](https://github.com/IsaiahCalvo/Survey/issues/2197). No second issue.

Running HEADs unchanged (Survey `ae1e379ef` / Plot `85c5d4a` / Walkthu `ea1562f`). Open list not rechecked.

## Survey last name → P1Watch

Save **2825 ms**. Hub: **OP Olive P1Watch**. Email field locked: “You can’t change your email.” No avatar picker (home has 2 file inputs; Settings has none).

Live Plot / Walkthru at 3 s, 8 s, 15 s: **never** showed P1Watch.

| App | After live wait | After reload |
| --- | --- | --- |
| Survey | Olive P1Watch | — |
| Plot | still `e2e-owner@example.com` | 4000 ms still email |
| Walkthru | still corner **E** | 2614 ms still E; Settings Display name empty |

## Walkthru Display name → Walk P1Watch

Save **2552 ms**. Survey reload **2095 ms** still **Olive Owner**. Plot reload **3560 ms** still email.

Walkthru email is read-only (“You can’t change it here yet”). Plot has no name/avatar field.

## Restored

Survey last name **Owner** (2546 ms). Walkthru Display name empty. Hub **Olive Owner**.

Screenshots: `p5p1-*.png`. JSON: `pass5-probe1-walk.json`.
