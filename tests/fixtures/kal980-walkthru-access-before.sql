-- Walkthru's access checks and Home list as they were before KAL-980
-- (20261222130000), for the test that both versions give the same answers.
CREATE OR REPLACE FUNCTION walkthru_private.user_can_access_pending_walkthrough(p_user_id uuid, p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'walkthru_private'
    AS $$
  select p_user_id is not null
    and p_walkthrough_id is not null
    and not exists (
      select 1
      from walkthru_private.walkthrough_upload_scaffolds scaffold
      where scaffold.walkthrough_id = p_walkthrough_id
        and scaffold.status = 'pending'
        and scaffold.actor_id is distinct from p_user_id
    );
$$;

CREATE OR REPLACE FUNCTION walkthru_private.user_has_live_guest_grant(p_user_id uuid, p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'walkthru', 'public'
    AS $$
  select p_user_id is not null
    and p_walkthrough_id is not null
    and exists (
      select 1
      from walkthru.walkthrough_guests g
      join walkthru.walkthrough_guest_links l on l.id = g.link_id
      where g.user_id = p_user_id
        and g.walkthrough_id = p_walkthrough_id
        and l.walkthrough_id = p_walkthrough_id
        and l.revoked_at is null
        and l.expires_at > now()
    );
$$;

CREATE OR REPLACE FUNCTION walkthru_private.user_has_walkthrough_edit_invite(p_user_id uuid, p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'walkthru'
    AS $$
  select p_user_id is not null
    and p_walkthrough_id is not null
    and exists (
      select 1
      from walkthru.walkthrough_shares s
      where s.walkthrough_id = p_walkthrough_id
        and s.invitee_user_id = p_user_id
        and s.role = 'editor'
        and s.revoked_at is null
    );
$$;

CREATE OR REPLACE FUNCTION walkthru_private.current_user_has_active_walkthrough_share(p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
          select (select auth.uid()) is not null and exists (
            select 1 from walkthru.walkthrough_shares s
            join walkthru.walkthroughs w on w.id = s.walkthrough_id
            where s.walkthrough_id = p_walkthrough_id
              and w.deleted_at is null and s.revoked_at is null
              and (
                s.invitee_user_id = (select auth.uid())
                or (
                  s.invitee_user_id is null and s.expires_at > now()
                  and exists (
                    select 1 from auth.users u
                    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
                      and lower(u.email::text) = lower((select auth.jwt() ->> 'email'))
                      and lower(u.email::text) = lower(s.invitee_email::text)
                  )
                )
              )
          );
        $$;

CREATE OR REPLACE FUNCTION walkthru_private.user_can_read_walkthrough(p_user_id uuid, p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'walkthru', 'public'
    AS $$
  select p_user_id is not null
    and p_walkthrough_id is not null
    and exists (
      select 1
      from walkthru.walkthroughs w
      where w.id = p_walkthrough_id
        and w.deleted_at is null
        and (
          (w.organization_id is null and w.owner_id = p_user_id)
          or (w.organization_id is not null and exists (
            select 1
            from walkthru.organization_members m
            where m.organization_id = w.organization_id
              and m.user_id = p_user_id
              and m.status = 'active'
          ))
          or (
            p_user_id = (select auth.uid())
            and walkthru_private.current_user_has_active_walkthrough_share(w.id)
          )
          or walkthru_private.user_has_live_guest_grant(p_user_id, w.id)
        )
        and walkthru_private.user_can_access_pending_walkthrough(p_user_id, w.id)
    );
$$;

CREATE OR REPLACE FUNCTION walkthru_private.user_can_write_walkthrough(p_user_id uuid, p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'walkthru'
    AS $$
  select p_user_id is not null
    and p_walkthrough_id is not null
    and exists (
      select 1
      from walkthru.walkthroughs w
      where w.id = p_walkthrough_id
        and w.deleted_at is null
        and (
          (w.organization_id is null and w.owner_id = p_user_id)
          or (w.organization_id is not null and exists (
            select 1
            from walkthru.organization_members m
            where m.organization_id = w.organization_id
              and m.user_id = p_user_id
              and m.status = 'active'
          ))
          or walkthru_private.user_has_live_guest_grant(p_user_id, w.id)
          or walkthru_private.user_has_walkthrough_edit_invite(p_user_id, w.id)
        )
    );
$$;

CREATE OR REPLACE FUNCTION walkthru_private.current_user_can_read_walkthrough(p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'walkthru', 'public'
    AS $$
  select walkthru_private.user_can_read_walkthrough(
    (select auth.uid()), p_walkthrough_id
  );
$$;

CREATE OR REPLACE FUNCTION walkthru_private.current_user_can_write_walkthrough(p_walkthrough_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'walkthru', 'public', 'walkthru_private'
    AS $$
  select walkthru_private.user_can_write_walkthrough(
      (select auth.uid()), p_walkthrough_id
    )
    and walkthru_private.user_can_access_pending_walkthrough(
      (select auth.uid()), p_walkthrough_id
    );
$$;

CREATE OR REPLACE FUNCTION walkthru.get_walkthrough_home_summary(p_limit integer DEFAULT 51, p_before_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, name text, address text, status text, updated_at timestamp with time zone, owner_id uuid, floors_count integer, nodes_count integer, notes_count integer, photos_count integer, audio_ms bigint, file_format text, thumbnail_asset_id uuid, thumbnail_asset_kind text, thumbnail_asset_format text, thumbnail_asset_storage_path text, thumbnail_asset_original_filename text, thumbnail_asset_width integer, thumbnail_asset_height integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'walkthru', 'pg_temp'
AS $function$
  with page_bounds as (
    select least(greatest(coalesce(p_limit, 51), 1), 101) as row_limit
  ),
  visible_walkthroughs as (
    select w.id, w.name, w.address, w.status, w.updated_at, w.owner_id
    from walkthru.walkthroughs w
    where w.deleted_at is null
      and w.archived_at is null
      and (
        (p_before_updated_at is null and p_before_id is null)
        or (
          p_before_updated_at is not null
          and p_before_id is not null
          and (
            w.updated_at < p_before_updated_at
            or (
              w.updated_at = p_before_updated_at
              and w.id < p_before_id
            )
          )
        )
      )
    order by w.updated_at desc, w.id desc
    limit (select row_limit from page_bounds)
  ),
  floor_counts as (
    select f.walkthrough_id, count(*)::integer as floors_count
    from walkthru.floors f
    join visible_walkthroughs vw on vw.id = f.walkthrough_id
    where f.deleted_at is null
    group by f.walkthrough_id
  ),
  node_counts as (
    select n.walkthrough_id, count(*)::integer as nodes_count
    from walkthru.nodes n
    join visible_walkthroughs vw on vw.id = n.walkthrough_id
    where n.deleted_at is null
      -- hidden_page_nodes: a Node on a page the walk deleted is not counted (#690).
      and not exists (
        select 1
        from walkthru.walkthroughs hw
        join walkthru.floors hf on hf.id = n.floor_id
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(hw.page_order) = 'array' then hw.page_order else '[]'::jsonb end
        ) hp(page)
        where hw.id = n.walkthrough_id
          and hp.page->>'hidden' = 'true'
          and lower(hp.page->>'floorId') = n.floor_id::text
          and hp.page->>'pageIndex' = n.page_index::text
          and lower(hp.page->>'assetId') = hf.active_asset_id::text
      )
    group by n.walkthrough_id
  ),
  note_counts as (
    select n.walkthrough_id, count(*)::integer as notes_count
    from walkthru.notes n
    join visible_walkthroughs vw on vw.id = n.walkthrough_id
    where n.deleted_at is null
    group by n.walkthrough_id
  ),
  photo_counts as (
    select m.walkthrough_id, count(*)::integer as photos_count
    from walkthru.media_assets m
    join visible_walkthroughs vw on vw.id = m.walkthrough_id
    where m.deleted_at is null
      and m.kind = 'photo'
    group by m.walkthrough_id
  ),
  audio_parts as (
    select a.walkthrough_id, a.duration_ms::bigint as ms
    from walkthru.audio_recordings a
    join visible_walkthroughs vw on vw.id = a.walkthrough_id
    where a.deleted_at is null
      and a.ended_at is not null
    union all
    select m.walkthrough_id, m.duration_ms::bigint as ms
    from walkthru.media_assets m
    join visible_walkthroughs vw on vw.id = m.walkthrough_id
    where m.deleted_at is null
      and m.kind = 'audio'
  ),
  audio_totals as (
    select ap.walkthrough_id, coalesce(sum(ap.ms), 0)::bigint as audio_ms
    from audio_parts ap
    group by ap.walkthrough_id
  ),
  thumbnail_candidates as (
    select
      f.walkthrough_id,
      fa.id,
      fa.kind,
      fa.format,
      fa.storage_path,
      fa.original_filename,
      fa.width,
      fa.height,
      row_number() over (
        partition by f.walkthrough_id
        order by
          f.level_index asc,
          f.created_at asc,
          f.id asc,
          case when fa.id = f.active_asset_id then 0 else 1 end,
          fa.created_at asc,
          fa.id asc
      ) as asset_rank
    from walkthru.floors f
    join visible_walkthroughs vw on vw.id = f.walkthrough_id
    join walkthru.floor_assets fa on fa.floor_id = f.id
    where f.deleted_at is null
      and fa.deleted_at is null
  )
  select
    vw.id,
    vw.name,
    vw.address,
    vw.status,
    vw.updated_at,
    vw.owner_id,
    coalesce(fc.floors_count, 0) as floors_count,
    coalesce(nc.nodes_count, 0) as nodes_count,
    coalesce(ntc.notes_count, 0) as notes_count,
    coalesce(pc.photos_count, 0) as photos_count,
    coalesce(aud.audio_ms, 0) as audio_ms,
    tc.format as file_format,
    tc.id as thumbnail_asset_id,
    tc.kind as thumbnail_asset_kind,
    tc.format as thumbnail_asset_format,
    tc.storage_path as thumbnail_asset_storage_path,
    tc.original_filename as thumbnail_asset_original_filename,
    tc.width as thumbnail_asset_width,
    tc.height as thumbnail_asset_height
  from visible_walkthroughs vw
  left join floor_counts fc on fc.walkthrough_id = vw.id
  left join node_counts nc on nc.walkthrough_id = vw.id
  left join note_counts ntc on ntc.walkthrough_id = vw.id
  left join photo_counts pc on pc.walkthrough_id = vw.id
  left join audio_totals aud on aud.walkthrough_id = vw.id
  left join thumbnail_candidates tc
    on tc.walkthrough_id = vw.id
   and tc.asset_rank = 1
  order by vw.updated_at desc, vw.id desc;
$function$
;
