# Pass 6 probe 17 — Walkthru offline, then reconnect

2026-12-07 16:01 UTC. Official local e2e. Olive Owner. Throwaway P12. Seed walk not opened. Filename untouched. HEADs unchanged.

Walkthru ran in its own browser context so Survey and Plot stayed online.

P12 Walkthroughs: **None linked yet.** Did not open **E2E Sample Walk**. The only Walkthru write on this project is **New Walkthrough in Project**.

## Walkthru only offline

New Walkthrough **2524 ms**. Red **Failed to fetch**. Still None linked yet. No outbox, no queued name.

Survey and Plot (still online) never showed a new walk.

## Reconnect

Walkthru back online **4003 ms**. **Failed to fetch** stayed. No retry. Still None linked yet.

Survey reload **4285 ms**: P12 Files 1, original `P15-once-292665.pdf`. Plot reload **5018 ms**: no new walk. Walkthru reload: toast gone, still None linked yet.

Plot/Survey never see a Walkthru offline edit because nothing is queued. Same class as [#2208](https://github.com/IsaiahCalvo/Survey/issues/2208). No second ticket.

Olive signed in. Seed untouched.

JSON: `pass6-probe17.json`.
