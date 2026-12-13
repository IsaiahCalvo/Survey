# Pass 68 — deleting, archiving and restoring (throwaway data only)

Local e2e only. Olive Owner / Eddie Editor / Vera Viewer as Vault testers on throwaway **P68ZIG307e**. Throwaway accounts `e2e-p68-owner@example.test` / `e2e-p68-editor@example.test` for last-owner REST. No Stripe. No account feature-flag changes. Kong `:54421` only. Did not open live Plot Sign in or the production ref. Did not open **P12Pass12Job**. Product repos unmodified. Protected: E2E Sample, P13 Eddie still editor, Olive/Eddie/Vera present, P19 pin intact. Throwaways wiped (`e2e-p68%` auth **0**, `P68ZIG307e` projects **0**, leftover storage objects **0**, Plot jobs only **P12Pass12Job**). Did not post tokens or invite links.

**How:** Vite **5173 / 3000 / 5174**. Playwright Chromium `channel: chrome`. SQL + RPC counts before/after archive, restore, purge. Olive and Eddie signed in on parallel tabs.

SHAs: Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f`.

## Confirm / undo / restore matrix

| Thing | Confirm? | Undo / restore | After delete/purge |
| --- | --- | --- | --- |
| Survey document **Delete** | None (moves to Archive) | Undo toast; Archive **Restore** (30 days) | PDF object stays (`HEAD 200`) |
| Survey project **Delete** | None (Archive group) | Undo toast; Archive **Restore** | See restore completeness |
| Survey issue **Archive** | None | Toast **Issue archived Undo** | Row `archived_at` set; not gone |
| Survey issue **Delete** | Only after archive (code) | 5 s Undo then hard delete | Not re-run this pass |
| Survey **comment** | **None** | **None** | Row gone at once |
| Survey photo | None (5 s Undo in code) | Photos tab was under the open PDF; not fully UI-timed | Seed photo restored with the project |
| Survey Archive **Delete forever** | **Yes**: *This cannot be undone…* | None | Rows **0**; storage leftovers |
| Walkthu **Archive** | **None** | Archive panel **Restore** | `archived_at` set; storage `HEAD 200` |
| Walkthu **Delete…** | **Yes**: *Its Nodes, photos, notes and recordings go too. This can't be undone.* | None (copy says so) | Confirm shown; wipe removed the row |
| Walkthu Archive **Delete permanently** | Confirm in code | None | Panel also lists **Untitled walkthrough** (P13 — not clicked) |
| Plot **Sheet** | No Delete control | — | File: Rename / Save / Add a Sheet / New / Open. Tab: Duplicate / Floor. **No Delete Sheet** |
| Plot device | Confirm *Resequence / Leave a gap* (code) | Cancel | Device trash not hit this pass (no device placed) |
| Last owner **Leave** | UI: creator is Owner; Leave is blocked in code (*You own this project, so you can’t leave it*) | — | Eddie `archive_project` **`not_owner`** |
| Last owner REST | **No**: `DELETE` of the throwaway creator’s owner collab row **200** | — | Only editor-as-owner collab left; `archive_project` still **`not_owner`** (`projects.user_id` is the creator) |

## Restore completeness (`archive_project` 43 ms → `restore_project` 37 ms)

Seed: 1 project, 1 PDF, 1 markup + pageScale **quarter-inch**, 1 issue, 2 comments, 1 photo + link, 1 walk + pin + floor asset, Eddie editor, Vera viewer.

After restore, SQL matched the seed:

| Piece | After restore |
| --- | --- |
| Comments | **keep-me** + **eddie comment** |
| Photo caption + link | **P68ZIG307e job photo**, link **1** |
| Markup | **P68ZIG307e markup** / *keep after restore* |
| Scale | `tool_preferences.pageScale` and annotation `pageScale` **quarter-inch / 18** |
| Issue | title intact, not archived |
| Walk link | **1** |
| Walk layers | `p68-stroke` scale **quarter-inch** |
| Pin | **P68ZIG307e pin** |
| Storage HEAD | PDF **200**, photo **200**, walk asset **200** |

Walkthu Archive **Restore** also brought the walk name, layers, and pin back (`archived_at` cleared).

## Storage and rows before / after purge

`purge_archived_project` **29 ms**:

```json
{"ok": true, "document_count": 1, "orphaned_paths": ["c7ef1966-…/f94858a4-….pdf"]}
```

| Check | After purge |
| --- | --- |
| `projects` / `documents` / `project_items` / comments / photos / annotations / `project_walkthroughs` | **0** |
| `walkthru.walkthroughs` | **still there**, not archived |
| Pin / floor asset rows | still there until walk wipe |
| documents object `HEAD` | **200** (orphaned PDF) |
| project-photos object | listed in `storage.objects`; Kong `HEAD` **400** after the row was gone |
| walkthrough-assets `HEAD` | **200** |

A later full reload of Survey Projects **did not** list **P68ZIG307e proj** (Olive **3** projects: P20 leftover, P13, E2E Sample). The hub that stayed open through purge still painted the purged name and PDF until that reload.

## Collaborator open tab

| Change | Eddie live (~5 s) | Eddie reload |
| --- | --- | --- |
| Olive deleted **keep-me** comment (no toast) | Discussion still **2**, keep-me still shown | Discussion **1**, only eddie comment |
| Olive **Issue archived · Undo** | ISS-1 still **Open**, no Archived badge | (undone before reload) |
| Survey **Delete forever** of the project | Open tab still named the project | Fresh session: **P68 gone** |
| Walkthu Archive of the walk | Eddie Home **0 documents** after reload | P68 walk gone from Eddie |

Pin REST delete (walkthru schema) **200**, SQL count **0**. No live Walkthu pin layer was open for Eddie this pass.

## Last owner / shared

- Manage team: **Olive Owner - creator** / Eddie Editor / Vera Viewer.
- Eddie `archive_project` **`{ok:false, reason:not_owner}`**. Vera the same.
- Throwaway: promoting the editor to collaborator **owner** then `DELETE` of the creator’s owner row **200**. `rolesAfter` was only the editor. That editor still could not `archive_project` (**`not_owner`**). Creator `user_id` still owned the row until the creator archived and purged it.

## Cross-app

Deleting the Survey project (Archive → Delete forever) **does not** remove the linked Walkthu walk. Walkthu Documents still listed **P68ZIG307e walk** with the floor-plan preview. Same hole as #2455. Plot local never listed the Survey project (no Sign in; production ref not opened).

## Plot (did not click Sign in)

Job folder **P68ZIG307eJob** / **P68ZIG307ePlot** only. **P12Pass12Job** listed on the desk and not opened. Sheet tab menu: **Duplicate…**, **Floor in the building**. File menu: **Rename**, **Save now**, **Add a Sheet**, **New Project…**, **Open another PLT…**. No Delete Sheet.

## Naming

| Thing | Survey | Walkthu | Plot |
| --- | --- | --- | --- |
| Soft remove | **Delete** → Archive, Undo | **Archive** (no confirm) | none for Sheets |
| Hard remove | Archive **Delete forever** (confirm) | Home **Delete…** / Archive **Delete permanently** (confirm, *can't be undone*) | Device dialog (resequence / gap) |
| Restore | Archive **Restore** (30 days) | Archive **Restore** | none |
| Owner | **creator** on Team | walk **owner_id** | local file |

## Attest (after wipe)

```
e2e-owner@example.com|c7ef1966-0176-4c09-bb8d-6ee05cd581ed|pro|active
e2e-editor@example.com|f2caad08-b3bf-421c-a1b6-a659d03390d1
e2e-viewer@example.com|75797577-218c-443c-84bb-757ca95a6316
e2e00000-0000-4000-8000-000000000001|E2E Sample Project
P13 Eddie role=editor
P19 Camera pin
e2e-p68% users=0  P68ZIG307e projects=0  walks=0  leftover objects=0
Plot-jobs: P12Pass12Job only
```
