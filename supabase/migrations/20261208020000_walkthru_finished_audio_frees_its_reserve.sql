-- Walkthru #922: a finished audio upload kept holding its 100 MiB reserve.
-- release_audio_upload_reservation_claim(..., 'finalized') keeps the row's
-- reserved_bytes, and reserve_audio_upload_quota counted every row that was
-- not 'expired' for 28 hours. So a finished take counted twice (in used_bytes
-- and in its reserve), and after about 19 takes in a day a Free account's
-- uploads stopped with quota_exceeded. The same rows also counted toward the
-- 32 outstanding uploads limit.
--
-- A finished upload is in used_bytes already, so the reserve check and the
-- outstanding count now leave 'finalized' rows out. Only those two
-- predicates change; the rest of the function is kept as it is. No row is
-- changed or deleted. Safe to run again; skips when schema walkthru is absent.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $migration$
declare
  fn regprocedure := to_regprocedure(
    'walkthru.reserve_audio_upload_quota(uuid,uuid,uuid,uuid,text,text,bigint,bigint,text,bigint)'
  );
  old_def text;
  new_def text;
begin
  if fn is null then
    return;
  end if;
  old_def := pg_get_functiondef(fn);
  new_def := replace(
    old_def,
    E'    and r.expires_at > now()\n    and r.status <> ''expired'';',
    E'    and r.expires_at > now()\n    and r.status not in (''expired'', ''finalized'');'
  );
  new_def := replace(
    new_def,
    E'  where r.status <> ''expired''\n    and r.expires_at > now()\n    and r.recording_id <> p_recording_id',
    E'  where r.status not in (''expired'', ''finalized'')\n    and r.expires_at > now()\n    and r.recording_id <> p_recording_id'
  );
  if new_def = old_def then
    if position('not in (''expired'', ''finalized'')' in old_def) = 0 then
      raise warning 'walkthru #922: reserve_audio_upload_quota text differs; left unchanged';
    end if;
    return;
  end if;
  -- CREATE OR REPLACE keeps the function's owner, grants and identity.
  execute new_def;
end;
$migration$;
