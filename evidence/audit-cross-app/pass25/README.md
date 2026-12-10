# Pass 25 — permissions, large shared projects, media across apps

Local e2e only. Survey `c27c2d7c6`, Walkthu `29e3048`, Plot `2671aee1f`. Vault testers Olive Owner, Eddie Editor, Vera Viewer. Throwaway P25 / P25b projects, walks, issues, and documents were created and removed. Pin `P19 Camera pin` left as `P19 Camera pin`. E2E Sample Project left untouched. Two leftover `storage.objects` rows from throwaway pin photos were removed after the walk `DELETE` (the product path left them). No production writes. No real Stripe. Harness scripts stayed in `/tmp` and were not committed.

## What was probed

1. Survey viewer, editor, and a removed editor: open / edit / delete the linked Walkthru walk and its pins/media in the UI and with JWT REST/RPC. Compare that to the role shown in Survey.
2. A throwaway project with 50 issues, 20 documents, and 5 linked walks. Time Survey project open, Walkthru Projects, and the linked-walk list. Count requests.
3. A Walkthru pin photo on a walk linked to a Survey issue: does it show in Survey, at what size and signed-URL lifetime, and what is left after the walk is deleted.

## Outcome in one page

- Survey **Editor** and **Viewer** can `list_project_walkthroughs` for a project they belong to. They cannot read `walkthru.nodes` or `walkthru.media_assets` (empty `200 []`). `PATCH` of the pin and `DELETE` of the walk also return `200 []`; the pin title and the walk row stay. Walkthru RLS is owner / org / walk share, not `project_collaborators`. After Eddie is removed from the throwaway project, `list_project_walkthroughs` returns `[]` (not a 403).
- Direct Walkthru `/walkthroughs/:id` is **Walkthrough not found** for Eddie and Vera. `/survey-projects/:pid/walks/:wid` is **This page isn't here.** Survey Files still shows **Open walk**. That button uses `walkthruAppUrl()` from `suiteApps.js` (the hosted Walkthru origin), so local Vite blocked the host.
- `walkthru.get_project_walkthrough` returns `400 column edit.style does not exist` for Olive, Eddie, and Vera. Survey Files Site photos then says **The walk could not load. Try again when you are online.** even though the list RPC counted 1 site photo. The function selects `edit.style` on `walkthru.imported_pdf_annotation_edits`; that column is not in the local Walkthu schema (only `rotation_deg`).
- A Walkthru pin photo cannot be linked onto a Survey issue (`project_photo_links`: **photo and item are not in the same project**). Issue detail **Photos (0)**. Survey Photos tab shows the project's own photos, not the walk pin. Owner-signed URL TTL **3600 s** (Survey `getWalkthruMediaSignedUrl` default). Walkthu read-model TTL is **900 s**. Eddie/Vera `createSignedUrl` on the same path: **400 NoSuchKey**. After `DELETE` of the throwaway walk: `media_assets` 0, `project_walkthroughs` 0, `storage.objects` still 1. Owner re-sign after delete: **400 NoSuchKey**. Storage API delete: **403**.
- Large project: Survey Issues listed ISS-50…ISS-1 in **5686 ms** (6 storage requests captured). Walkthru Projects listed the project in **1058 ms** (7 `/api/` requests). The project detail already showed **Documents 5** (the walks) and **Survey documents 20** in **2534 ms** with 0 extra requests.

Ready-to-post text: `COMMENTS.md`. Timings: `MEASUREMENTS.md`.
