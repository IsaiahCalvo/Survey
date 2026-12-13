# Pass 36 — comment text for Grok to post

GitHub comments from this agent are read-only. Post these as-is. No product PRs. No production writes. No new issue (duplicates Survey #2490 / #2494 and Walkthu #1026).

Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Local e2e only. Olive Owner, Eddie Editor, Vera Viewer. Vault testers and E2E Sample Project left intact. P13 Eddie still editor. Throwaway **P36ZIG307e** / **P36bZIG307e** none left.

Skip comments that would only say “not retested.” Same Survey/Walkthu SHAs as Pass 35.

---

## Comment — Survey #2490 (last-write still silent; Live sync still one-sided)

**Body:**

Pass 36, local e2e. Olive Owner and Eddie Editor, isolated browsers. Survey `ea0896ff0`. Did not use production. Throwaway **P36bZIG307e** / **P36ZIG307e**, not P13.

Olive saved ISS-1 to `P36bZIG307e olive live` in **25 ms**. Eddie’s open Issues list and drawer still showed `P36bZIG307e issue` for **8,000 ms**. Reload **4,265 ms** then showed `olive live`. No toast on either side.

Then both edited title and description and pressed Enter together. SQL `P36bZIG307e EDDIE-WIN|EDDIE DESC`. Eddie’s drawer matched. Olive’s drawer stayed `OLIVE-WIN` / `OLIVE DESC`. Clash toasts empty. Eddie reload: list `EDDIE-WIN`. Olive’s description is gone.

Same PDF, both typed text. Eddie got **Live sync is offline** at once. Olive had no banner. `document_annotations` and `doc_yjs_updates` / `doc_yjs_state` stayed **0**. Eddie did not see Olive’s `P36ZIG307e mark` for **8 s**. Reload **3,604 ms**: both marks, banner still up. Olive’s still-open tab later showed Eddie’s `eddie-mark` without a reload.

Last write still wins. The loser is not told. Markup still does not join a shared live channel on this stack.

![Eddie Issues still old at 8 s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/72-eddie-issue-live-8s.png?raw=true)

![Eddie after reload: olive live](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/73-eddie-issue-reload.png?raw=true)

![Olive stale after last-write](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/74-olive-clash.png?raw=true)

![Eddie won the same issue](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/75-eddie-clash.png?raw=true)

![Eddie PDF: Live sync is offline, only his text](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/33-eddie-after-mark.png?raw=true)

![Eddie reload: both marks, banner stays](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/34-eddie-pdf-reload.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass36 (`MEASUREMENTS.md`)

---

## Comment — Survey #2494 (document rename still until reload; open PDF tab keeps the old name)

**Body:**

Pass 36, local e2e. Olive Owner and Eddie Editor. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`. Did not use production. Throwaway **P36ZIG307e**. Did not open Plot Sign in (production ref).

Eddie had the Survey project open in Walkthu (**Survey documents** listed `P36ZIG307e sheet.pdf`) and the same PDF open in Survey. Plot local home was up with no Kal Voe session. Olive `PATCH`ed `documents.name` to `P36ZIG307e renamed.pdf` (**200**, **47 ms**). SQL matched.

Walkthu still showed `sheet.pdf` for **8,000 ms**. Reload **4,633 ms** then `renamed.pdf`. Olive’s open Survey tab stayed `sheet.pdf`. Survey Files after Home + reload showed `renamed.pdf`. No toast. Plot local home never listed the Survey file (expected on this VM; production Sign in was not used).

Same class as this ticket: names are not live across the open surfaces.

![Walkthu still sheet.pdf at 8 s](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/53-eddie-walk-live-after-rename.png?raw=true)

![Walkthu reload: renamed.pdf](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/56-eddie-walk-reload-after-rename.png?raw=true)

![Open Survey tab still sheet.pdf](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/55-olive-pdf-tab-after-rename.png?raw=true)

![Survey Files after reload](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/58-olive-files-reload.png?raw=true)

![Plot local home, no Survey file](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/10-eddie-plot.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass36 (`MEASUREMENTS.md`)

---

## Comment — Walkthu #1026 (shared Survey walk: Olive’s title saved, Eddie’s popup stayed old, no conflict)

**Body:**

Pass 36, local e2e. Olive Owner and Eddie Editor. Walkthu `e3d5943`. Did not use production. Throwaway **P36bZIG307e walk**, claimed editor share, not the P13 pin.

Both had the same pin open. Olive saved the popup to `P36bZIG307e OLIVE PIN` (SQL `v=1`). Eddie’s popup stayed `P36bZIG307e pin`. SQL after Eddie still Olive `v=1`. `walkthru.sync_conflicts` stayed **0**. The only toast was **Loading annotations…**. Olive did not see an Eddie title for **6 s**. Reload still Olive.

Last write is whoever actually flushed. The other popup is not told. No conflict row.

![Olive after her title save](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/82-olive-pin-after-eddie.png?raw=true)

![Eddie popup still the old name](https://github.com/IsaiahCalvo/Survey/blob/qa-evidence/evidence/audit-cross-app/pass36/shots/83-eddie-pin-after-eddie.png?raw=true)

Evidence: https://github.com/IsaiahCalvo/Survey/tree/qa-evidence/evidence/audit-cross-app/pass36 (`p36b-result.json`)
