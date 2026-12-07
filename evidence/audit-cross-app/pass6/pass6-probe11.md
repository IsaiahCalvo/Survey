# Pass 6 probe 11 — Delete propagation

2026-12-07 14:06–14:11 UTC. Official local e2e. Olive Owner. Running HEADs unchanged: Survey `ae1e379ef`, Plot `85c5d4a`, Walkthu `ea1562f`. Throwaway **P12 Survey 292665** only. Seed project and **E2E Sample Walk** untouched. Original `P15-once-292665.pdf` left live.

## Survey file

Duplicated `P15-once-292665.pdf` → Copy (**6308 ms**). File **Delete** is Archive (30 days). Toast **Moved to Archive** with **Undo**. Archive row shows **30 days**.

Live Plot and Walkthru still listed the Copy after archive (same as [#2222](https://github.com/IsaiahCalvo/Survey/issues/2222)). Archive **2028 ms**.

**Delete forever** **5477 ms** (“Deleted 1 item.”). No Undo. Live Plot/Walkthru still listed Copy. Fresh reload then **drops Copy** (Plot hydrate ~22 s in this run; Walkthru drops on reload). P12 Files 1 original only. Nothing orphaned from the Copy.

## Plot job

**New Document** inside P12 created **P11 Delete Me** (**6254 ms**). Survey **Plot drawings (1)** and Walkthru **Plot drawings / Open in Plot** show it.

Plot home `data-delete-plot` count **0** for the suite job (trash is local `.plt` only). Documents list for P12 is the job row with no Delete/Remove. Opening the sheet offers **Delete this set** (tool set) and selection **Delete**, not job unshare. Survey Plot drawings header has no delete. Walkthru has Open in Plot only.

RPC `plot_remove_job` exists in Plot `suite-account.ts` but no chrome calls it from this UI. Leftover **P11 Delete Me** stays on throwaway P12. Filed separately.

## Walkthru walk

**New Walkthrough in Project** on P12 (**4029 ms**) → alert **Could not save to the project. Try again.** No id. Home still **1 walkthrough** (seed only). Local-stack (new-walk insert/link 502); not filed. Seed not deleted.

## Undo / trash

| App | Soft delete | Undo | Hard delete |
| --- | --- | --- | --- |
| Survey file | Archive 30 days | toast Undo | Archive → Delete forever, no undo |
| Plot shared job | none in UI | — | none in UI |
| Walkthru | confirm “can’t be undone” (Select) | no | not run (no throwaway walk) |

JSON: `pass6-probe11.json`, `pass6-probe11-walk.json`.
