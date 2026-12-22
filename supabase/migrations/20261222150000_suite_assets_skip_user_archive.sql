-- KAL-978: a project's file list, as Walkthru and Plot show it, leaves out
-- documents the user put in Survey's Archive. It only skipped the older
-- `archived` mark (a plan downgrade), not `user_archived_at` (KAL-426).
-- Grants stay as 20261207000000_suite_transfers.sql set them.
create or replace function public.suite_list_project_assets(p_project_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_documents jsonb;
  v_walkthroughs jsonb := '[]'::jsonb;
  v_plot_jobs jsonb;
begin
  if auth.uid() is null or not coalesce(public.user_can_access_project(p_project_id, 'viewer'), false) then
    raise insufficient_privilege;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'name', d.name,
    'project_item_ids', coalesce((
      select jsonb_agg(i.id order by i.id)
      from public.project_items i
      where i.project_id = p_project_id and i.archived_at is null
        and i.links @> jsonb_build_array(jsonb_build_object('document_id', d.id))
    ), '[]'::jsonb)
  ) order by d.name, d.id), '[]'::jsonb)
  into v_documents from public.documents d where d.project_id = p_project_id
    and d.archived is not true and d.user_archived_at is null;
  if to_regclass('public.project_walkthroughs') is not null and to_regclass('walkthru.walkthroughs') is not null then
    execute $walks$
      select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by w.name, w.id), '[]'::jsonb)
      from public.project_walkthroughs pw join walkthru.walkthroughs w on w.id = pw.walkthrough_id
      where pw.project_id = $1 and w.deleted_at is null
    $walks$ into v_walkthroughs using p_project_id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'sheets', sheets) order by name, id), '[]'::jsonb)
  into v_plot_jobs from plot.jobs where project_id = p_project_id and removed_at is null;
  return jsonb_build_object('project_id', p_project_id, 'documents', v_documents,
    'walkthroughs', v_walkthroughs, 'plot_jobs', v_plot_jobs);
end;
$$;
