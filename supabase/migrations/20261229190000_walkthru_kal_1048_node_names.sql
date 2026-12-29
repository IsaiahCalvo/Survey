-- Walkthru (schema walkthru), KAL-1048: two people who put a Node down at the
-- same moment both got the same name ("Node 3" twice). Each save read the
-- highest name before the other had finished. A new Node now waits for the one
-- before it in the same walk. An agent also counts the Nodes other people
-- placed, not only the walk owner's. Nothing saved changes.
--
-- Production has schema walkthru (KAL-579), but this repo's migrations don't
-- build it, so a fresh local database skips this file instead of failing.
do $kal1048names$
declare
  v_edit record;
  v_function regprocedure;
  v_definition text;
begin
  set local lock_timeout = '5s';
  for v_edit in
    select * from (values
      ('walkthru.create_node_with_auto_name(uuid,uuid,uuid,text,integer,numeric,numeric,uuid)',
       array[
         [$t$begin
  select w.organization_id into v_organization_id$t$,
          $t$begin
  perform pg_advisory_xact_lock(hashtextextended('walkthru.node_name:' || p_walkthrough_id::text, 0));
  select w.organization_id into v_organization_id$t$]
       ]),
      -- The lock comes before the walk's own row here too, or the two could
      -- wait for each other.
      ('walkthru.agent_create_owned_node(uuid,uuid,uuid,text,integer,numeric,numeric,uuid)',
       array[
         [$t$        select w.organization_id into company_id from walkthroughs w$t$,
          $t$        perform pg_advisory_xact_lock(hashtextextended('walkthru.node_name:' || p_walkthrough_id::text, 0));
        select w.organization_id into company_id from walkthroughs w$t$],
         [$t$        where walkthrough_id = p_walkthrough_id and owner_id = p_owner_id and deleted_at is null;$t$,
          $t$        where walkthrough_id = p_walkthrough_id and deleted_at is null;$t$]
       ])
    ) as edits(signature, swaps)
  loop
    v_function := to_regprocedure(v_edit.signature);
    if v_function is null then
      raise notice 'KAL-1048 skipped: % is not in this database', v_edit.signature;
      continue;
    end if;
    v_definition := pg_get_functiondef(v_function);
    continue when strpos(v_definition, 'walkthru.node_name:') > 0;
    for i in 1 .. array_length(v_edit.swaps, 1) loop
      if (length(v_definition) - length(replace(v_definition, v_edit.swaps[i][1], '')))
          <> length(v_edit.swaps[i][1]) then
        -- The function keeps working as it did.
        raise warning 'KAL-1048: unexpected % (part %), its names can still repeat', v_edit.signature, i;
        v_definition := null;
        exit;
      end if;
      v_definition := replace(v_definition, v_edit.swaps[i][1], v_edit.swaps[i][2]);
    end loop;
    if v_definition is not null then execute v_definition; end if;
  end loop;
end
$kal1048names$;
