# Pass 34 — notifications, activity, and photos across apps

Local e2e only. Vault testers: Olive Owner, Eddie Editor, Vera Viewer. Throwaway **P34ZIG307e** (none left). No production writes. No product patches. Survey `ea0896ff0` (`main`), Walkthu `e3d5943` (`master`), Plot `2671aee1f` (`main`). Plot live branch `claude/gallant-brahmagupta-12ilw6` is not on this remote.

Cleanup: P34 projects 0, vault 5, E2E Sample Project intact, P13 Eddie still editor, P13 `project_photos` still **6**, P13 Untitled walk still **1** `media_assets` row. Did not confirm Delete.

## Retest map (#2492–#2500, Walkthu #1022 / #1034)

Pulled latest default branches first. Compared to Pass 33 (Survey `2790cd579`, Walkthu `d16d60b`). Retest only if the path that owns the bug moved.

| Ticket | Code since Pass 33 | This pass |
| --- | --- | --- |
| Survey #2492 (RLS / editor open) | `projectAccess.js` name-length only. No RLS migrations. | Skip |
| Survey #2493 (signed URLs) | No storage RLS. | Skip |
| Survey #2494 (rename lag) | Documents list chrome only. | Skip |
| Survey #2495 (two-finger undo) | Phone sort menu only. | Skip |
| Survey #2496 (HEIC) | `photoToPdf.js` unchanged. | Skip |
| Survey #2497 (words / plan chip) | Walkthu Home rewritten (Documents like Survey; All / Draft / Ready gone). | Retest Home chrome |
| Survey #2498 (activity) | Item list phone-sort only. Activity rules unchanged. Fresh ground. | Retest photos vs Activity |
| Survey #2499 (search) | Walkthu `Search documents` on Home. Survey Documents placeholder. | Retest photo-name search |
| Survey #2500 (guest PDF) | Guest join focus class only. | Skip |
| Walkthu #1022 (session / notify / delete) | Delete-button hover CSS only. Notifications are fresh ground. | Retest inbox / mail on photo |
| Walkthu #1034 (public share Add plan) | `PublicShareViewer` unchanged. | Skip |

## 1. Notifications and activity

No bell, inbox, or Notifications row in Survey hub, Walkthu Home, or Plot. `email_send_events` **0** before and after. Mailpit **0**. `organization_activity` **0**. `agent_activity` **0**.

Eddie added a project photo on **P34ZIG307e proj** in **2231 ms**. Toast **Photo added**. SQL `project_photos` **1**. Olive’s Photos tab **1 of 1**. Olive’s project Activity, live **5 s** and after reload: **Someone created the issue**, **added a teammate as viewer / editor**, **created the project**. No photo line. `project_events` actions: `project_created`, `member_added`, `member_added`, `issue_created`. `describeProjectEvent` has no `photo_*` case. Project-photo inserts do not write `project_events`.

Eddie linked a photo on **P34ZIG307e issue** in **2678 ms**. SQL `project_item_events`: `created`, `photo_added`. Olive and Eddie both see **Photos (1)** on the issue. Project Activity still has no photo line. Mailpit stayed **0**.

Walkthu Home after Olive sign-in: **e2e-owner Synced · Free**. No notice that Eddie added a Survey photo.

Plot: local start card, **New Project** / `.plt`. No Kal Voe session, no feed.

## 2. Photo / attachment across apps

Stores are separate: Survey `public.project_photos` + `project-photos` bucket. Walkthu `walkthru.media_assets` + `walkthrough-assets`. Plot has no shared photo table.

P13 already had **6** Survey photos and **1** Walkthu node photo (`kind=photo`, `node_id` set). REST `GET /rest/v1/project_photos?project_id=eq.P13` as Eddie: **200** in **81 ms** (5 ids in the first page).

| Surface | What showed |
| --- | --- |
| Survey P13 **Photos** | **6 of 6** tiles. Stayed **6** after a new Walkthu node photo. |
| Walkthu P13 project | **Untitled walkthrough** plus **Survey documents** (`clickable-link-test.pdf`, `Untitled walkthrough.pdf`) with **Open in Survey** / **Import PDF into Walkthru**. No Photos tab. No Survey tiles. |
| Walkthu walk **Media** (whole walk) | **No photos or videos for the whole walkthrough yet.** The existing photo is on a node, not global media. |
| Survey P13 **Files** → Walkthru card | **Site photos 1** on the walk with 1 node. After Olive added a second node photo (**7214 ms**, SQL 1→2): **Site photos 2**. Count only; the image is not on Photos. |
| Survey / Walkthu **Documents** search `P34ZIG307e-survey` | **0** files / **No documents match.** |
| Walkthu Home search `P34ZIG307e walk` | **1 of 2 documents** in **25 ms**. |

Eddie’s P34 Survey photo did not appear in Walkthu (Walkthu was signed out until env pointed at the local stack; after sign-in, Walkthu P13 still had no Survey Photos tiles). Plot did not list either store.

The new Walkthu node photo was deleted after the Files count shot. Keep-media row `00c00301-…` still **1**. P13 photos still **6**.

## 3. Walkthu Home chrome (#2497 / #2499)

Walkthu Home is a **Documents** ledger (File / Project / Last edited / Size), not All / Draft / Ready. **Search documents** is on Home. Tabs All / Draft / Ready: **0**. Word **Pin**: **0**. Chip **Synced · Free**. Survey hub still **Synced · Pro**.
