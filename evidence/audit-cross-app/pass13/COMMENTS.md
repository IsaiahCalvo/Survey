# Comments that could not be posted (GitHub write blocked)

## Pass 13 — Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048`

Local e2e stack is up. Vault testers only. Throwaway P13 Audit 240566. Seed untouched.

---

### Walkthu #890

Pass 13 (local e2e, Olive, throwaway P13 Audit 240566). The closed “Done” state still does not match a clean Survey e2e database.

New / Import → New document on `walkthru.kalvoe.com/?project=<P13>` returned **502** in **8031 ms**: `Project walkthrough creation is unavailable on this server.` PostgREST `PGRST202` — `public.create_project_walkthrough` is missing because Survey’s e2e migrations skip Walkthru capture tables when `walkthru.walkthroughs` does not exist. That is the same class of failure as the old toast “Could not save to the project. Try again.”

After installing `walkthru.walkthroughs`, replaying KAL-595, and creating the RPC on this VM only (not a product PR), New document **did insert** `Untitled walkthrough` `4da49e64-3b70-472d-8cd5-75cbacc4f63b` into `project_walkthroughs` in **8021 ms**. The viewer then showed **Walkthrough not found** — the rest of the Walkthru schema is still absent on a Survey-only stack.

Please keep this open, or file a stack ticket: Survey `npm run e2e:stack:up` must apply Walkthru’s capture schema (or document that project walks cannot be created locally). Evidence: `qa-evidence` `evidence/audit-cross-app/pass13/shots/p13-890-picker.png` `p13-890-open.png`.

---

### Survey #2217

Pass 13: **still fixed.** Olive signed in on Walkthru. `https://walkthru.kalvoe.com/?project=0a6526ab-2f3f-4f88-b1fd-12537a127743` opened **P13 Audit 240566** in **4244 ms** (Survey PDF `clickable-link-test.pdf` listed; Walkthru documents 0). Evidence: `p13-2217.png`.

---

### Survey #2268

Pass 13: **not confirmed.** Olive’s P13 screen shows **Manage team**. Clicking it in this pass never left the Invite User dialog open long enough to copy a link or send Vera through `/invite/…`. No Pass 13 verdict that the remount is gone. Leave closed if you already verified it by hand; otherwise it needs one more signed-in pass.

---

### Survey #2239

Pass 13: still blocked for a full round-trip. P13 has the PDF on Files. Issues / Photos tabs are there. This pass did not persist an ISS row (the New issue dialog remounted). Walkthru shows the Survey PDF name and **Open in Survey**; it cannot show issues/photos until a walk exists (#890). Plot on this SHA has no cloud client.

---

### Survey #2199

Pass 13: still blocked by #890. After the local RPC stub, New document landed on `/walkthroughs/4da49e64-…` with **Walkthrough not found**, so no Comments rail and no comment to look for in Survey or Plot.
