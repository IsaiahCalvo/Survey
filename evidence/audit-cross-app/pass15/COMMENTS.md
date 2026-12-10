# Comments that could not be posted (GitHub write blocked)

## Pass 15 — Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`

Local e2e only. Vault testers. Throwaway P13 Audit 240566. Seed untouched. No product PRs. No passwords in this file.

---

### Walkthu #890

Pass 15 (local e2e, Olive, empty walk `a4f9269c-11ad-49c0-af8f-e83102687acc`). Add plan works on this stack.

Applied Walkthru’s KAL-360 upload-scaffold migration onto the Survey e2e Postgres (rewritten `public.floors`/`floor_assets` → `walkthru.*`, then `walkthru` RPC wrappers + PostgREST reload). Olive chose a PNG on **Add plan**. Prep + signed upload + register succeeded in **18320 ms**. The editor left the empty state and showed the red plan page. `walkthru.floor_assets` has one `source` row. Media upload of the same PNG then showed **1 / 1** in the Media rail.

This is local stack setup, not a product PR. Evidence: `qa-evidence` `evidence/audit-cross-app/pass15/report/01-walkthru-plan-page.png` `02-walkthru-media-photo.png`.

---

### Survey #2199

Pass 15: **shown in Walkthru, not in Survey or Plot.**

With a plan page on `a4f9269c-…`, Comments → **Comment on page 1** → Post stored `P15 Walkthru comment for #2199` in **6614 ms**. The Comments rail shows Open 1 / Sheet 1 / that text. Row `f3d015e7-…` is in `walkthru.annotation_comments` (Pass 14’s `P14 Walkthru comment for #2199` remains on the other walk).

Survey’s P13 Files view lists the walks (Site photos / Notes counts) and does **not** show the comment body. `public.project_item_comments` stayed **0**. Plot on this SHA has no suite client. Walkthru and Survey use separate comment tables with no sync — file text is in the new-issue block below. Evidence: `report/03-walkthru-comment-2199.png` `06-survey-files-site-photos-count.png` `07-plot-no-suite.png`.

---

### Survey #2239

Pass 15: **photos round-trip Walkthru → Survey Files embed: yes. Issues: Survey UI only. Plot: none.**

Walkthru Media rail shows the uploaded red PNG (1 / 1). Survey P13 Files → From your Kal Voe account → Walkthru lists that walk with **Site photos 1** (the other Untitled walk still Notes 1, photos 0). Survey’s own Photos tab / `project_photos` stayed empty — that is a different table than Walkthru `media_assets`.

Issues: a real click on the Issues tab (DOM `button[role=tab]`) opened the Issues panel in **251 ms**. List text included **ISS-2** and **ISS-1** `P14 ISS round-trip #2239`. Walkthru has no issues list. Plot does not show them. Evidence: `report/02-walkthru-media-photo.png` `04-survey-issues-loading.png` `05-survey-files-walkthru-photos.png` `06-survey-files-site-photos-count.png`.

**Issues tab remount:** not a hidden second tablist (one `[data-project-items-tabs]` at 1440). A real click can select Issues and mount `[data-project-items=issue]`. The tab buttons do **not** implement ArrowRight, so keyboard was not a workaround. Playwright clicking Issues then focusing Files, or clicking Photos afterward, snapped the chrome back to Files. That snap-back is a real flaky bug once the Files Walkthru embed is in play; it is not “Issues never works.”

---

### New issue (file this)

**Title:** Walkthru comments and Survey issue comments live in separate tables with no sync

**Body:**

Walkthru page comments persist in `walkthru.annotation_comments` (`add_annotation_comment`). Survey issue Discussion persists in `public.project_item_comments`. Survey’s JS never reads `annotation_comments`; Walkthru never reads `project_item_comments`. Plot on current main has no suite/Supabase client.

Pass 15 local e2e (P13 Audit 240566, Olive): posted `P15 Walkthru comment for #2199` in the Walkthru Comments rail (row `f3d015e7-…`). Survey’s project Files / Walkthru embed showed Site photos and Notes counts only — not the comment text. `project_item_comments` stayed empty. Same split as Pass 14.

If suite round-trip is the product intent (#2199 / #2239), we need an explicit sync or a shared read model. If the split is intentional, close #2199 as “comments stay in the app that created them” and keep #2239 to photos/issues/notes counts only.

Local only; no production writes. SHAs Survey `c27c2d7c6` / Plot `2671aee1f` / Walkthu `29e3048e6`.
