# Pass 4b probe 19 — offline mid-edit

Local e2e, 2026-12-07 09:16 UTC. Olive. Throwaway **P12 Survey 292665**. Seed untouched.

## Survey rename while offline

Right-click project → Rename → `P19 Off 292665` → `setOffline(true)` → Save. **1567 ms**.

- Optimistic list shows **P19 Off 292665**. Footer **Offline · Pro**.
- Toast: **Failed to rename project: TypeError: Failed to fetch**.
- Reconnect **2504 ms**: name reverts to **P12 Survey 292665**. Toast still up. No second project.
- Reload: P12 only. Plot (3689 ms) and Walkthru (3512 ms) still **P12 Survey 292665**. Nothing lost, nothing duplicated. Rename does not retry.

## Plot

Opened **P12 Plot 292665**, went offline in Title block mode. One folder `/tmp/plot-jobs/P12 Plot 292665`. No second job. Site field fill did not land in this run (title-block inputs not `label[for]`). Product copy elsewhere: “You are offline. Changes still save to the job file on this computer.”

## Walkthru

**New Walkthrough in Project** while offline: **2276 ms**, red **Failed to fetch**. Walkthroughs still **None linked yet**. Reconnect: toast stays, no walk created, no duplicate.

Screenshots: `p19b-*.png`.
