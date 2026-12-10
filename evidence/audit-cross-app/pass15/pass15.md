# Pass 15 — Add plan + #2199 / #2239 UI on local e2e

Local only. Vault testers (Olive). Throwaway P13 `0a6526ab-2f3f-4f88-b1fd-12537a127743`. Seed untouched. No product PRs. Temporary Vite `allowedHosts` patches reverted.

## What changed on the local stack (not product)

- Applied rewritten `20260715045624_kal_360_persisted_pdf_first_page_previews.sql` onto `supabase_db_survey-e2e` (`public.floors`/`floor_assets` → `walkthru.*`).
- Wrapped `create_existing_floor_upload_scaffold` (and pdf/finalize/rollback siblings) into schema `walkthru`; `NOTIFY pgrst`; restarted `supabase_rest_survey-e2e`.
- `private.pdf_first_page_preview_enforced()` is false, so PNG Add plan does not need a JPEG preview.
- Probe RPC returned `true` in 40 ms; probe floor deleted so the empty-state Add plan UI remained.

## Results

1. **Add plan:** Olive on `https://walkthru.kalvoe.com/walkthroughs/a4f9269c-…` uploaded `p15-plan.png`. Empty state gone; red plan page on screen. `walkthru.floors` 1, `floor_assets` 1.
2. **#2199:** Comments → Comment on page 1 → Post. Rail shows `P15 Walkthru comment for #2199`. DB `walkthru.annotation_comments` now 2 rows. Survey does not display that text. Plot does not.
3. **#2239 photos:** Walkthru Media 1/1. Survey Files Walkthru embed **Site photos 1**. Survey `project_photos` 0.
4. **#2239 issues:** Survey Issues tab lists ISS-1 and ISS-2. Walkthru has no issues UI.
5. **Issues tab:** one tablist. Real click works. Arrow keys not implemented. Later Files/Photos interaction can snap back to Files — real flaky remount, not a hidden-tab Playwright-only miss.
6. **Comment tables:** no sync. File-text in `COMMENTS.md`.

## Evidence

`report/01-walkthru-plan-page.png` through `07-plot-no-suite.png`, plus `shots/` and `ui.json` / `ui2.json`.
