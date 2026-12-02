-- Keep transcript speaker labels (Walkthru #538, KAL-861).
--
-- The transcription worker labels each cue with who spoke, and the transcript
-- editor sends those labels back on save, but transcript_cues had no column
-- for them, so every label was lost on the first reload.
--
-- This adds transcript_cues.speaker and teaches the two functions that write
-- cues to store it: publish_transcription_job_outputs (new transcripts) and
-- commit_transcript_cue_edit (saved edits; the *_with_cleanup wrappers call
-- these two, so they need no change). A label is trimmed, a blank one is
-- stored as null, and it is cut to 100 characters, so a strange label can
-- never make a save fail.
--
-- Like 20261127220000_conflicts_without_postgrest_retry.sql, the functions are
-- rewritten from their live text (CREATE OR REPLACE keeps signature, settings,
-- owner and grants), in every schema they live in on the database this file
-- runs against: `public` locally, `walkthru` on the shared Survey database.
-- A schema without the table is skipped. Safe to run twice.
do $migration$
declare
  cues regclass;
  fn record;
  def text;
  patched text;
begin
  for cues in
    select c.oid::regclass
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where c.relname = 'transcript_cues'
      and c.relkind = 'r'
      and n.nspname in ('public', 'walkthru')
  loop
    execute format('alter table %s add column if not exists speaker text', cues);
    if not exists (
      select 1 from pg_constraint
      where conname = 'transcript_cues_speaker_valid' and conrelid = cues
    ) then
      execute format(
        'alter table %s add constraint transcript_cues_speaker_valid
           check (speaker is null or char_length(speaker) between 1 and 100)',
        cues
      );
    end if;
  end loop;

  for fn in
    select p.oid, n.nspname, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where p.prokind = 'f'
      and n.nspname in ('public', 'walkthru')
      and p.proname in (
        'publish_transcription_job_outputs', 'commit_transcript_cue_edit'
      )
      and to_regclass(quote_ident(n.nspname) || '.transcript_cues') is not null
  loop
    def := pg_get_functiondef(fn.oid);
    continue when position('cue.speaker' in def) > 0;

    -- The insert's column list, its values, and the cue record shape.
    patched := regexp_replace(
      def,
      $re$(cue_index,\s*start_ms,\s*end_ms,\s*text),(\s*deleted_at,\s*updated_at)$re$,
      $re$\1, speaker,\2$re$,
      'g'
    );
    patched := regexp_replace(
      patched,
      $re$cue\.text,(\s*)null,(\s*)v_now$re$,
      $re$cue.text, left(nullif(btrim(cue.speaker), ''), 100),\1null,\2v_now$re$,
      'g'
    );
    patched := regexp_replace(
      patched,
      $re$("endMs" integer,\s*text text)$re$,
      E'\\1,\n    speaker text',
      'g'
    );

    if position(', speaker,' in patched) = 0
       or position('cue.speaker' in patched) = 0
       or position('speaker text' in patched) = 0 then
      raise exception 'could not add cue speakers to %.%', fn.nspname, fn.proname;
    end if;
    execute patched;
  end loop;
end
$migration$;
