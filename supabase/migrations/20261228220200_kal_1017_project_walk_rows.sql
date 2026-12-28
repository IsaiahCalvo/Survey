-- KAL-1017: a project's file list says who made a teammate's walk, when it was
-- last edited, and shows its first page.
--
-- Everyone on a Project can open the walks in it (KAL-595, KAL-925), but the
-- walk's own row is only readable by the people on the walk. So for everyone
-- else on the Project the list had a name and nothing more: a dash for the
-- owner, a dash for the date and a made-up plan drawing for the picture.
-- `preview` names the first page's picture, a file those same people can
-- already read (storage rule walkthrough_assets_project_member_select).
-- It also leaves out a walk its owner put in Archive, as it does a document.
--
-- Same name, same arguments, same people: only the answer grows. Grants stay
-- as 20261207000000_suite_transfers.sql set them. The file can run twice.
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
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', w.id, 'name', w.name,
        'owner_id', w.owner_id,
        'owner_name', public.project_event_person_name(w.owner_id),
        'updated_at', w.updated_at,
        'preview', (
          select jsonb_build_object('path', page.storage_path, 'format', page.format, 'width', page.width, 'height', page.height,
            -- The turn someone gave the page in the walk.
            'rotation', (
              select e.entry -> 'rotation'
              from jsonb_array_elements(case when jsonb_typeof(w.page_order) = 'array' then w.page_order else '[]'::jsonb end) e(entry)
              where e.entry ->> 'pageIndex' = '0' and e.entry ->> 'assetId' = plan.active_asset_id::text
              limit 1))
          from (
            select f.active_asset_id
            from walkthru.floors f
            where f.walkthrough_id = w.id and f.deleted_at is null
            order by f.level_index, f.created_at, f.id limit 1
          ) plan
          join walkthru.floor_assets page
            on page.deleted_at is null
           and page.walkthrough_id = w.id
           and (
             (page.kind = 'raster' and page.format = 'jpeg'
               and page.original_filename = 'first-page.jpg'
               and page.source_asset_id = plan.active_asset_id)
             -- A photo or a picture plan is its own first page.
             or (page.id = plan.active_asset_id and page.format in ('jpeg', 'png', 'webp'))
           )
          order by (page.kind = 'raster') desc, page.created_at desc limit 1
        )
      ) order by w.name, w.id), '[]'::jsonb)
      from public.project_walkthroughs pw join walkthru.walkthroughs w on w.id = pw.walkthrough_id
      where pw.project_id = $1 and w.deleted_at is null and w.archived_at is null
    $walks$ into v_walkthroughs using p_project_id;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'sheets', sheets) order by name, id), '[]'::jsonb)
  into v_plot_jobs from plot.jobs where project_id = p_project_id and removed_at is null;
  return jsonb_build_object('project_id', p_project_id, 'documents', v_documents,
    'walkthroughs', v_walkthroughs, 'plot_jobs', v_plot_jobs);
end;
$$;
