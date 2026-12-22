-- KAL-974: four gaps between one person's data and another's.
--
-- 1. documents.project_id had no check. Anyone signed in who knew a Project's
--    id could put their own document into it, a viewer or a removed member
--    included. Adding to a Project now needs the editor role, as the app's own
--    buttons already do. Taking your own document out stays free.
-- 2. documents.user_id could be changed by the document's owner role, so a
--    document could be pushed onto another account, or taken from it. Same
--    rule as projects and templates (20261022010000): nobody signed in changes
--    it.
-- 3. Walkthru decides who may read, replace or delete a stored file by the
--    rows that name it. Those rows took any path, so a person who knew the
--    path of a file (someone since removed from a walk, say) could name it in
--    a walk of their own and get it back. A row may now only name a file in
--    the writer's own folder, or one filed under the same walk. Template
--    shares had the same gap through the icon path in their payload.
-- 4. A walk could be linked to a Project by anyone who could read it, and
--    everyone in that Project could then read it too. Linking now needs edit
--    rights on the walk.
-- Also: a company's plan, billing state and seat count in Walkthru could be
-- edited by its owner. Only the server writes those now.
--
-- A database without schema walkthru (Survey's local test stack) skips the
-- Walkthru half. The file can run twice.
begin;

create or replace function public.documents_guard_owner_and_project()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  -- Runs as the caller, so the app's own SECURITY DEFINER functions and the
  -- service role pass; they carry their own checks.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'owner_cannot_change' using errcode = 'insufficient_privilege';
    end if;
    if new.project_id is not distinct from old.project_id then
      return new;
    end if;
  end if;

  if new.project_id is not null
     and not public.user_can_access_project(new.project_id, 'editor') then
    raise exception 'Only an editor or owner of this project can add documents to it.'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$function$;

revoke execute on function public.documents_guard_owner_and_project() from public, anon, authenticated;

drop trigger if exists documents_guard_owner_and_project on public.documents;
create trigger documents_guard_owner_and_project
  before insert or update of user_id, project_id on public.documents
  for each row execute function public.documents_guard_owner_and_project();

do $walkthru_data_walls$
declare
  v_table text;
  v_column text;
begin
  if to_regnamespace('walkthru') is null
     or to_regprocedure('walkthru_private.current_user_can_write_walkthrough(uuid)') is null
     or to_regprocedure('walkthru_private.is_trusted_audio_server_request()') is null then
    raise notice 'KAL-974 Walkthru data walls skipped: schema walkthru is not in this database';
    return;
  end if;

  execute $sql$
create or replace function walkthru_private.enforce_storage_path_belongs()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'walkthru', 'walkthru_private', 'pg_temp'
as $function$
declare
  v_path text := nullif(to_jsonb(new)->>tg_argv[0], '');
  v_actor uuid := (select auth.uid());
  v_folder text;
begin
  if v_path is null or new.walkthrough_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and v_path is not distinct from nullif(to_jsonb(old)->>tg_argv[0], '') then
    return new;
  end if;
  if walkthru_private.is_trusted_audio_server_request() then
    return new;
  end if;

  v_folder := split_part(v_path, '/', 1);
  if v_folder = v_actor::text
     or walkthru_private.walkthrough_id_for_storage_path(v_path) = new.walkthrough_id then
    return new;
  end if;

  if tg_table_name = 'node_types' then
    -- A Category taken from the company library keeps the icon its maker
    -- uploaded, as long as the maker still has it in that library.
    if exists (
      select 1 from walkthru.node_types library
      where library.icon_storage_path = v_path
        and library.walkthrough_id is null
        and library.deleted_at is null
        and library.organization_id is not null
        and library.owner_id::text = v_folder
        and walkthru_private.is_org_member(library.organization_id)
    ) then
      return new;
    end if;
    -- An icon is not worth losing the Category over: save it without one.
    new.icon_storage_path := null;
    return new;
  end if;

  raise exception 'stored file belongs to another walkthrough' using errcode = '42501';
end;
$function$
  $sql$;
  execute 'revoke all on function walkthru_private.enforce_storage_path_belongs() from public, anon, authenticated';

  -- Named to run after enforce_row_owner_can_write_walkthrough.
  for v_table, v_column in values
    ('floor_assets', 'storage_path'),
    ('media_assets', 'storage_path'),
    ('audio_recordings', 'storage_path'),
    ('transcripts', 'storage_path'),
    ('tts_assets', 'storage_path'),
    ('movement_paths', 'path_storage_path'),
    ('node_types', 'icon_storage_path')
  loop
    execute format('drop trigger if exists enforce_storage_path_belongs on walkthru.%I', v_table);
    execute format(
      'create trigger enforce_storage_path_belongs before insert or update on walkthru.%I
         for each row execute function walkthru_private.enforce_storage_path_belongs(%L)',
      v_table, v_column);
  end loop;

  execute $sql$
create or replace function walkthru_private.keep_template_share_terms()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- The name the other person sees is the account that sent it.
    new.sender_email := coalesce(nullif((select auth.jwt()) ->> 'email', ''), new.sender_email);
    return new;
  end if;
  if new.sender_id is distinct from old.sender_id
     or new.sender_email is distinct from old.sender_email
     or new.recipient_email is distinct from old.recipient_email
     or new.kind is distinct from old.kind
     or new.payload is distinct from old.payload then
    raise exception 'a template share cannot be changed after it is sent' using errcode = '42501';
  end if;
  return new;
end;
$function$
  $sql$;
  execute 'revoke all on function walkthru_private.keep_template_share_terms() from public, anon, authenticated';
  execute 'drop trigger if exists keep_template_share_terms on walkthru.template_share_invites';
  execute 'create trigger keep_template_share_terms before insert or update on walkthru.template_share_invites
             for each row execute function walkthru_private.keep_template_share_terms()';

  execute 'drop policy if exists walkthrough_assets_template_share_source_select on storage.objects';
  execute $sql$
create policy walkthrough_assets_template_share_source_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'walkthrough-assets'
    and exists (
      select 1 from walkthru.template_share_invites invite
      where invite.status = 'pending'
        and lower(invite.recipient_email::text) = lower((select auth.jwt() ->> 'email'))
        and (storage.foldername(objects.name))[1] = invite.sender_id::text
        and (
          invite.payload #>> '{nodeType,icon_storage_path}' = objects.name
          or exists (
            select 1
            from jsonb_array_elements(coalesce(invite.payload -> 'nodeTypes', '[]'::jsonb)) node_type(value)
            where node_type.value ->> 'icon_storage_path' = objects.name
          )
        )
    )
  )
  $sql$;

  -- Checkout makes the company as the signed-in person (pending, 3 seats);
  -- Stripe's webhook writes the rest with the service role.
  execute 'revoke insert, update on walkthru.organizations from anon, authenticated';
  execute 'grant insert (id, name, slug, plan, billing_status, seat_count, created_by) on walkthru.organizations to authenticated';
  execute 'grant update (name, updated_at) on walkthru.organizations to authenticated';
  execute 'drop policy if exists organizations_insert_creator on walkthru.organizations';
  execute $sql$
create policy organizations_insert_creator on walkthru.organizations
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and billing_status = 'pending'
    and seat_count <= 3
  )
  $sql$;

  if to_regclass('public.project_walkthroughs') is not null then
    execute 'drop policy if exists project_walkthroughs_insert on public.project_walkthroughs';
    execute $sql$
create policy project_walkthroughs_insert on public.project_walkthroughs
  for insert to authenticated
  with check (
    public.user_can_access_project(project_id, 'editor')
    and walkthru_private.current_user_can_write_walkthrough(walkthrough_id)
  )
    $sql$;
    execute 'drop policy if exists project_walkthroughs_update on public.project_walkthroughs';
    execute $sql$
create policy project_walkthroughs_update on public.project_walkthroughs
  for update to authenticated
  using (public.user_can_access_project(project_id, 'editor'))
  with check (
    public.user_can_access_project(project_id, 'editor')
    and walkthru_private.current_user_can_write_walkthrough(walkthrough_id)
  )
    $sql$;
  end if;
end
$walkthru_data_walls$;

commit;
