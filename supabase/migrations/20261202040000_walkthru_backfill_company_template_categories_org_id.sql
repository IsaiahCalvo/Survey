-- Walkthru #591 companion migration (schema walkthru): backfill organization_id
-- on template categories belonging to Company templates.
--
-- Companion to IsaiahCalvo/Walkthu PR #595
-- (`supabase/migrations/20261202040000_backfill_company_template_node_types_org_id.sql`).
-- Live Walkthru runs on Survey's database in schema `walkthru`, so migrations
-- in the Walkthru repo never reach live on their own.
--
-- Previously, adding a category to a Company template omitted `organization_id`
-- on the `walkthru.node_types` row, hiding it from other Company members under
-- RLS. This backfill sets `organization_id = t.organization_id` strictly on
-- template categories (`walkthrough_id is null`) whose template belongs to a
-- Company (`t.organization_id is not null`) and whose own `organization_id` is
-- null. Personal templates, already-assigned categories, library categories
-- without a template, and walkthrough-scoped categories are never modified.
--
-- Production has schema `walkthru` (KAL-579), but this repo's migrations do
-- not create it, so a database without schema `walkthru` skips this file
-- cleanly instead of failing. Idempotent: a second run matches and updates 0
-- rows. No DDL.
begin;

do $walkthru_backfill_company_template_categories_org_id$
begin
  if to_regnamespace('walkthru') is null
     or to_regclass('walkthru.node_types') is null
     or to_regclass('walkthru.templates') is null then
    raise notice 'Walkthru #591 company template categories backfill skipped: schema walkthru is not in this database';
    return;
  end if;

  execute $sql$
update walkthru.node_types as nt
set organization_id = t.organization_id
from walkthru.templates as t
where nt.template_id = t.id
  and nt.walkthrough_id is null
  and nt.organization_id is null
  and t.organization_id is not null;
  $sql$;
end
$walkthru_backfill_company_template_categories_org_id$;

commit;
