-- KAL-985: Walkthru asked twice for every file link: `r2_read_status` (is the
-- copy current?) and then `r2_reserve` (does the read fit the free
-- allowance?). Together they were 1 in 8 of all live calls. This does both in
-- one call. The two old functions stay for the copies and for older servers.
--
-- Reads counted per ready file: `ceil(size / p_chunk_bytes) + p_extra_ops`,
-- or just `p_extra_ops` when p_chunk_bytes is null. `reserved` is the same on
-- every row: true when the ready files' reads were counted, false when they
-- did not fit or nothing was ready.
--
-- Walkthru's tables live in their own schema; a database without it (a fresh
-- Survey-only copy) skips this file.
do $migration$
begin
  if to_regprocedure('walkthru.r2_read_status(text[])') is null
     or to_regprocedure('walkthru.r2_reserve(bigint,bigint)') is null then
    raise notice 'KAL-985: walkthru R2 functions absent, skipping';
    return;
  end if;

  execute $sql$
    create or replace function walkthru.r2_open_reads(
      p_paths text[],
      p_chunk_bytes bigint default null,
      p_extra_ops bigint default 2
    )
    returns table (
      path text,
      storage_etag text,
      storage_size bigint,
      copy_ready boolean,
      copy_claimed boolean,
      reserved boolean
    )
    language plpgsql
    security definer
    set search_path to ''
    as $function$
    #variable_conflict use_column
    declare
      v_rows jsonb;
      v_ops bigint;
      v_reserved boolean := false;
    begin
      if coalesce(p_chunk_bytes, 1) < 1 or coalesce(p_extra_ops, -1) < 0 then
        raise exception 'r2_open_reads: bad amounts';
      end if;
      select jsonb_agg(to_jsonb(s)),
             sum(case when p_chunk_bytes is null then 0
                      else ceil(greatest(s.storage_size, 1)::numeric / p_chunk_bytes) end
                 + p_extra_ops) filter (where s.copy_ready and s.storage_size is not null)
        into v_rows, v_ops
        from walkthru.r2_read_status(p_paths) s;
      if v_ops > 0 then
        v_reserved := walkthru.r2_reserve(0, v_ops);
      end if;
      return query
        select r.path, r.storage_etag, r.storage_size, r.copy_ready, r.copy_claimed, v_reserved
          from jsonb_to_recordset(coalesce(v_rows, '[]'::jsonb))
            as r(path text, storage_etag text, storage_size bigint, copy_ready boolean, copy_claimed boolean);
    end;
    $function$
  $sql$;

  revoke all on function walkthru.r2_open_reads(text[], bigint, bigint) from public, anon, authenticated;
  grant execute on function walkthru.r2_open_reads(text[], bigint, bigint) to service_role;
  notify pgrst, 'reload schema';
end
$migration$;
