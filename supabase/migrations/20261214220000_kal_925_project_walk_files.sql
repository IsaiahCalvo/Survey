-- KAL-925 / #2492: people on a Survey Project can open the walk linked to it.
--
-- KAL-595 lets everyone on a Project read a linked Walkthru walk through
-- walkthru.get_project_walkthrough() (Survey's "Open walk" and the walk's
-- folders on the Project's Walkthru tab). That read hands back the walk's
-- storage paths (floor plans, photos, video, audio, transcripts), but the
-- files themselves stayed behind the walk's own sharing: storage
-- `walkthrough-assets` lets a person sign a file only when they can open the
-- walk in Walkthru (walkthru_private.current_user_can_read_walkthrough). So an
-- editor or viewer on the Project, who is not on the walk, got the walk's
-- rows but none of its files.
--
-- This adds one read-only storage rule: a file of a walk is readable by anyone
-- who can open a Project that walk is linked to (public.project_walkthroughs,
-- public.user_can_access_project(..., 'viewer'), which reads
-- project_collaborators). It covers only the kinds of file that
-- get_project_walkthrough already hands back, of walks and floors that are not
-- deleted. Nothing about writing, deleting or the walk's own sharing changes,
-- and nobody outside the Project gains anything.
--
-- Only adds things. A database without schema walkthru (a fresh local one)
-- skips this file cleanly. Every step can run twice.
begin;

do $kal925_project_walk_files$
begin
  if to_regnamespace('walkthru') is null
     or to_regnamespace('walkthru_private') is null
     or to_regclass('walkthru.walkthroughs') is null
     or to_regclass('walkthru.floors') is null
     or to_regclass('walkthru.floor_assets') is null
     or to_regclass('walkthru.media_assets') is null
     or to_regclass('walkthru.audio_recordings') is null
     or to_regclass('walkthru.transcripts') is null
     or to_regclass('public.project_walkthroughs') is null
     or to_regprocedure('public.user_can_access_project(uuid,text)') is null
     or to_regclass('storage.objects') is null then
    raise notice 'KAL-925 project walk files skipped: schema walkthru or project walks are not in this database';
    return;
  end if;

  execute $sql$
create or replace function walkthru_private.current_user_can_read_project_walk_storage_object(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select p_storage_path is not null
    and (select auth.uid()) is not null
    and exists (
      select 1
      from (
        select asset.walkthrough_id
        from walkthru.floor_assets asset
        join walkthru.floors floor
          on floor.id = asset.floor_id
         and floor.walkthrough_id = asset.walkthrough_id
         and floor.deleted_at is null
        where asset.storage_path = p_storage_path and asset.deleted_at is null
        union all
        select media.walkthrough_id
        from walkthru.media_assets media
        where media.storage_path = p_storage_path and media.deleted_at is null
        union all
        select recording.walkthrough_id
        from walkthru.audio_recordings recording
        where recording.storage_path = p_storage_path and recording.deleted_at is null
        union all
        select transcript.walkthrough_id
        from walkthru.transcripts transcript
        where transcript.storage_path = p_storage_path and transcript.deleted_at is null
      ) ref
      join walkthru.walkthroughs w on w.id = ref.walkthrough_id and w.deleted_at is null
      join public.project_walkthroughs pw on pw.walkthrough_id = ref.walkthrough_id
      where public.user_can_access_project(pw.project_id, 'viewer')
    );
$fn$;
  $sql$;

  execute $sql$
comment on function walkthru_private.current_user_can_read_project_walk_storage_object(text) is
  'KAL-925: a walk file is readable by anyone who can open a Survey Project the walk is linked to (the files get_project_walkthrough names).'
  $sql$;

  execute 'revoke all on function walkthru_private.current_user_can_read_project_walk_storage_object(text) from public, anon';
  execute 'grant execute on function walkthru_private.current_user_can_read_project_walk_storage_object(text) to authenticated';

  execute 'drop policy if exists walkthrough_assets_project_member_select on storage.objects';
  execute $sql$
create policy walkthrough_assets_project_member_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'walkthrough-assets'
    and walkthru_private.current_user_can_read_project_walk_storage_object(name)
  )
  $sql$;
end;
$kal925_project_walk_files$;

commit;
