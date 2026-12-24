-- KAL-1001: "Last edited" follows the work inside a walkthrough.
--
-- walkthroughs.updated_at only moved when the walkthrough's own row changed
-- (its name, say), so a walk full of new Nodes and notes still said the day it
-- was uploaded. Now a person's change to its pages, Nodes, notes, marks,
-- comments, media or recordings moves it too, at most once a minute for each
-- walkthrough. Archive, Restore, Lock, labels, listening to a note read aloud,
-- file link and Excel link upkeep, and the server's own jobs do not.
--
-- Needs 20261224120420_walkthru_kal_1001_document_lock.sql; skips a place
-- without it. Adds a function and triggers; changes no row. The file can run
-- twice.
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
       or to_regprocedure(format('%I.is_end_user_request()', target.guard)) is null then
      continue;
    end if;

    execute format($sql$
      create or replace function %1$I.touch_walkthrough_last_edited()
      returns trigger language plpgsql security definer set search_path = '' as $function$
      declare
        walk uuid;
      begin
        if %1$I.is_end_user_request() is not true then
          return null;
        end if;
        -- Saved again with nothing new in it.
        if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then
          return null;
        end if;
        walk := case when tg_op = 'DELETE' then old.walkthrough_id else new.walkthrough_id end;
        -- Skip a row another save is moving right now: that save will do.
        update %2$I.walkthroughs w set updated_at = now()
        where w.id = (
          select stale.id from %2$I.walkthroughs stale
          where stale.id = walk and stale.updated_at < now() - interval '1 minute'
          for no key update skip locked
        );
        return null;
      end;
      $function$
    $sql$, target.guard, target.app);

    execute format('revoke all on function %1$I.touch_walkthrough_last_edited() from public, anon, authenticated', target.guard);

    foreach content_table in array array[
      'action_items', 'annotation_comments', 'annotations', 'audio_ranges', 'audio_recordings',
      'floor_assets', 'floors', 'imported_pdf_annotation_edits', 'media_assets', 'movement_paths',
      'node_types', 'nodes', 'note_links', 'notes', 'page_locations', 'transcript_cues',
      'transcript_insights', 'transcripts'
    ] loop
      if to_regclass(format('%I.%I', target.app, content_table)) is null then
        continue;
      end if;
      execute format('drop trigger if exists zz_touch_walkthrough_last_edited on %I.%I', target.app, content_table);
      execute format(
        'create trigger zz_touch_walkthrough_last_edited after insert or update or delete on %I.%I for each row execute function %I.touch_walkthrough_last_edited()',
        target.app, content_table, target.guard
      );
    end loop;
  end loop;
end
$kal_1001$;
