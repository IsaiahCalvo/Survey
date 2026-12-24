-- KAL-1001: Lock a walkthrough, and keep "Last edited" for real edits.
--
-- 1. walkthroughs gets locked_at, locked_by and locked_label, as Survey's
--    documents have (KAL-49). Only the owner may lock or unlock.
-- 2. While it is locked the database refuses every change a signed-in person,
--    a guest or an agent token makes to it: its name, pages, Nodes, notes,
--    marks, comments, media and recordings, and sending it to Archive. It can
--    still be read, shared, labelled, put in a project and restored. The
--    server's own jobs (service_role) are not stopped, and a recording that
--    was running when the lock came may still finish and save.
-- 3. Archive, Restore, Lock and Unlock no longer move updated_at, so
--    "Last edited" says when the walkthrough itself last changed.
--
-- Adds columns, functions and triggers; changes no row. The shared suite keeps
-- Walkthru's tables in walkthru; local Walkthru uses public. A database with
-- neither skips this. The file can run twice.
do $kal_1001$
declare
  target record;
  content_table text;
begin
  perform set_config('lock_timeout', '5s', true);

  for target in
    select * from (values
      ('walkthru', 'walkthru_private'),
      ('public', 'private')
    ) as places(app, guard)
  loop
    if to_regclass(format('%I.walkthroughs', target.app)) is null
       or to_regnamespace(target.guard) is null then
      continue;
    end if;

    execute format($sql$
      alter table %1$I.walkthroughs
        add column if not exists locked_at timestamptz,
        add column if not exists locked_by uuid references auth.users(id) on delete set null,
        add column if not exists locked_label text
    $sql$, target.app);

    -- Who is asking, from the request's token: 'authenticated' (people, guests
    -- and agents), 'anon', 'service_role', or null for the database's own work.
    execute format($sql$
      create or replace function %1$I.is_end_user_request()
      returns boolean language sql stable set search_path = '' as $function$
        select coalesce(
          nullif(current_setting('request.jwt.claim.role', true), ''),
          nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
        ) in ('authenticated', 'anon')
      $function$
    $sql$, target.guard);

    execute format($sql$
      create or replace function %1$I.guard_walkthrough_lock()
      returns trigger language plpgsql security definer set search_path = '' as $function$
      declare
        lock_changed boolean := (new.locked_at, new.locked_by, new.locked_label)
          is distinct from (old.locked_at, old.locked_by, old.locked_label);
        kept constant text[] := array['locked_at', 'locked_by', 'locked_label', 'updated_at'];
      begin
        -- A plain "is not true": no token at all is the database's own work.
        if %1$I.is_end_user_request() is not true then
          return new;
        end if;
        if lock_changed then
          if auth.uid() is null or old.owner_id is distinct from auth.uid() then
            raise exception 'Only the document owner can lock or unlock this document.' using errcode = '42501';
          end if;
          if new.locked_at is null then
            new.locked_by := null;
            new.locked_label := null;
          else
            -- Locking twice keeps the first lock's time.
            new.locked_at := coalesce(old.locked_at, now());
            new.locked_by := auth.uid();
            new.locked_label := left(nullif(btrim(new.locked_label), ''), 120);
          end if;
        end if;
        -- Restore is allowed on a locked walkthrough; Archive is not.
        if old.locked_at is not null
           and (to_jsonb(new) - kept - 'archived_at' is distinct from to_jsonb(old) - kept - 'archived_at'
             or (new.archived_at is not null and new.archived_at is distinct from old.archived_at)) then
          raise exception 'This document is locked.' using errcode = '42501';
        end if;
        return new;
      end;
      $function$
    $sql$, target.guard);

    execute format($sql$
      create or replace function %1$I.refuse_locked_walkthrough_change()
      returns trigger language plpgsql security definer set search_path = '' as $function$
      declare
        walk uuid;
      begin
        if %1$I.is_end_user_request() is not true then
          return case when tg_op = 'DELETE' then old else new end;
        end if;
        foreach walk in array case tg_op
          when 'INSERT' then array[new.walkthrough_id]
          when 'DELETE' then array[old.walkthrough_id]
          else array[old.walkthrough_id, new.walkthrough_id]
        end loop
          if walk is not null and exists (
            select 1 from %2$I.walkthroughs w where w.id = walk and w.locked_at is not null
          ) then
            raise exception 'This document is locked.' using errcode = '42501';
          end if;
        end loop;
        return case when tg_op = 'DELETE' then old else new end;
      end;
      $function$
    $sql$, target.guard, target.app);

    execute format($sql$
      create or replace function %1$I.set_walkthrough_updated_at()
      returns trigger language plpgsql set search_path = '' as $function$
      declare
        kept constant text[] := array['archived_at', 'locked_at', 'locked_by', 'locked_label', 'updated_at'];
      begin
        -- Only when one of these moved and nothing else did: an update that
        -- changes no column at all still counts as an edit, as before.
        if (new.archived_at, new.locked_at, new.locked_label)
             is distinct from (old.archived_at, old.locked_at, old.locked_label)
           and to_jsonb(new) - kept is not distinct from to_jsonb(old) - kept then
          new.updated_at := old.updated_at;
        else
          new.updated_at := now();
        end if;
        return new;
      end;
      $function$
    $sql$, target.guard);

    execute format('revoke all on function %1$I.is_end_user_request() from public, anon, authenticated', target.guard);
    execute format('revoke all on function %1$I.guard_walkthrough_lock() from public, anon, authenticated', target.guard);
    execute format('revoke all on function %1$I.refuse_locked_walkthrough_change() from public, anon, authenticated', target.guard);
    execute format('revoke all on function %1$I.set_walkthrough_updated_at() from public, anon, authenticated', target.guard);

    execute format('drop trigger if exists guard_walkthrough_lock on %I.walkthroughs', target.app);
    execute format('create trigger guard_walkthrough_lock before update on %I.walkthroughs for each row execute function %I.guard_walkthrough_lock()', target.app, target.guard);

    execute format('drop trigger if exists set_walkthroughs_updated_at on %I.walkthroughs', target.app);
    execute format('create trigger set_walkthroughs_updated_at before update on %I.walkthroughs for each row execute function %I.set_walkthrough_updated_at()', target.app, target.guard);

    foreach content_table in array array[
      'action_items', 'annotation_comments', 'annotations', 'audio_ranges', 'audio_recordings',
      'floor_assets', 'floor_drive_links', 'floors', 'imported_pdf_annotation_edits', 'media_assets',
      'movement_paths', 'node_sheet_links', 'node_types', 'nodes', 'note_links', 'notes',
      'page_locations', 'transcript_cues', 'transcript_insights', 'transcripts', 'tts_assets'
    ] loop
      if to_regclass(format('%I.%I', target.app, content_table)) is null then
        continue;
      end if;
      execute format('drop trigger if exists aa_refuse_locked_walkthrough on %I.%I', target.app, content_table);
      execute format(
        'create trigger aa_refuse_locked_walkthrough before insert or delete %s on %I.%I for each row execute function %I.refuse_locked_walkthrough_change()',
        -- A recording that was running when the lock came still finishes.
        case when content_table = 'audio_recordings' then 'or update of deleted_at' else 'or update' end,
        target.app, content_table, target.guard
      );
    end loop;
  end loop;
end
$kal_1001$;
