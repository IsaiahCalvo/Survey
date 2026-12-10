# Comments that could not be posted (GitHub write blocked)

## Pass 14 — Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`

Local e2e only. Vault testers. Throwaway P13 Audit 240566. Seed untouched. No product PRs.

Pass 13 writes (P13 project, RPC stub, walk row) were local VM Postgres only, not live `sb.kalvoe.com` production and not `cvamwtpsuvxvjdnotbeg.supabase.co`.

---

### Walkthu #890

Pass 14 (local e2e, Olive, P13 Audit 240566). After applying Walkthru’s own migrations onto the Survey e2e database (schema `walkthru`, not a product PR), New / Import → New document **opened the editor**.

`https://walkthru.kalvoe.com/?project=<P13>` → New document landed on `/walkthroughs/a4f9269c-11ad-49c0-af8f-e83102687acc` in **8039 ms** with “This walkthrough is empty” / Add plan — not 502, not “Walkthrough not found”. A REST `create_project_walkthrough` on the same stack returned **200 in 18 ms** (`83cea0b9-…`) and that walk also opened in the editor in **5233 ms**.

Create is fixed on this local stack. Add plan of a PDF then failed with “Could not prepare this upload” (upload scaffold still incomplete on the suite DB). That is a follow-on, not the original 502. Evidence: `qa-evidence` `evidence/audit-cross-app/pass14/shots/p14-890-ui-create.png` `p14-890-open.png` `p14d-plan.png`.

---

### Survey #2217

Pass 14: **still fixed.** Olive on Walkthru. `https://walkthru.kalvoe.com/?project=0a6526ab-2f3f-4f88-b1fd-12537a127743` opened **P13 Audit 240566** in **3171 ms** (Survey PDF `clickable-link-test.pdf`; two Untitled walkthroughs after create). Evidence: `p14-2217.png`.

---

### Survey #2268

Pass 14: **confirmed.** Olive → Manage team → Invite → Copy link in **20 ms** (`survey.kalvoe.com/invite/…`). Vera signed in, opened the link, and is an active **viewer** on P13. Vera’s Documents list shows `clickable-link-test.pdf` under P13; her project screen lists Olive as Owner and Vera as Viewer, plus the Walkthru walks. Evidence: `p14b-vera.png` `p14d-vera-home.png` `p14d-vera-projects.png`.

---

### Survey #2239

Pass 14: **partial.** REST inserted issue `P14 ISS round-trip #2239` (two ISS rows on P13). Survey’s project Files view lists the Walkthru walks and shows **Notes 1** on the walk that has a typed note. Playwright clicks on the Issues / Photos tabs stayed on Files (same remount class as earlier passes). Plot on this SHA still has no cloud/suite client, so issues/notes/photos do not appear there. Walkthru Add plan PDF failed, so site photos stayed 0. Evidence: `p14b-copied.png` `p14d-vera-projects.png` `p14b-plot.png`.

---

### Survey #2199

Pass 14: **partial.** `add_annotation_comment` persisted `P14 Walkthru comment for #2199` in `walkthru.annotation_comments` in **8 ms**. Survey `project_item_comments` stayed empty (different table). The Walkthru Comments rail did not appear until a plan page exists; Add plan PDF failed, so this pass could not show the comment in the Comments UI or in Survey/Plot. Evidence: `pass14/api.json` (comment id `968be5bb-…`) `p14d-plan.png`.
