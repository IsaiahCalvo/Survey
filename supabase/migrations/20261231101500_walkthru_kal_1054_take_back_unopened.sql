-- A company's plain member may take back a document they made that nobody has
-- opened (KAL-1054). A company's document belongs to the company, so only its
-- owner or an admin deletes it. But when a member closed the window while a
-- job file came in, the half made, "Tower (importing)", could not be taken
-- away by the app either, and stayed for everyone. One that was opened may
-- hold a colleague's work, and stays the company's.
--
-- This function is asked by walkthru.schedule_walkthrough_deletions alone.
do $migration$
begin
  if to_regprocedure('walkthru_private.audio_actor_can_manage_walkthrough(uuid,uuid)') is null
     or to_regclass('walkthru.walkthrough_opens') is null then
    raise notice 'KAL-1054: no Walkthru tables here, nothing to do';
    return;
  end if;
  execute $ddl$
create or replace function walkthru_private.audio_actor_can_manage_walkthrough(p_user_id uuid, p_walkthrough_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'walkthru', 'public', 'walkthru_private'
as $function$
  select (
      walkthru_private.user_can_manage_walkthrough(p_user_id, p_walkthrough_id)
      or exists (
        select 1
        from walkthru.walkthroughs w
        join walkthru.organization_members m
          on m.organization_id = w.organization_id
         and m.user_id = p_user_id
         and m.status = 'active'
        where w.id = p_walkthrough_id
          and w.owner_id = p_user_id
          and w.deleted_at is null
          and w.locked_at is null
          and not exists (
            select 1 from walkthru.walkthrough_opens o where o.walkthrough_id = w.id
          )
      )
    )
    and not exists (
      select 1
      from walkthru_private.walkthrough_upload_scaffolds scaffold
      where scaffold.walkthrough_id = p_walkthrough_id
        and scaffold.status = 'pending'
    );
$function$
  $ddl$;
end
$migration$;
