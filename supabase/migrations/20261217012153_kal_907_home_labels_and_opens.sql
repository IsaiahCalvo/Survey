-- Copy of Walkthru's supabase/migrations/20261216120000_kal_907_home_labels_and_opens.sql,
-- applied to this shared database as version 20261217012153 (walkthru schema).
-- Kept here under that version so `supabase db push` in the production deploy
-- finds every applied version (KAL-947: the deploy stopped on the missing one).
-- KAL-907 round 4: Home's labels and Last opened, as Survey's
-- (Survey supabase/migrations/20261110171000_home_library.sql: document_tags
-- and document_opens).
--
-- Both are PERSONAL, as Survey's are: each person labels and opens
-- walkthroughs for themselves, also ones shared with them, and nobody else
-- sees them. So they live in per-person rows, never on the walkthrough.
--
-- Additive only: two tables and one function. Nothing is removed.
--
-- The old standalone Walkthru database keeps its tables in public with its
-- access helpers in private; Survey's project (the live suite) keeps
-- Walkthru's in walkthru with helpers in walkthru_private. This runs in
-- whichever of the two this database has, the same text in each.
--
--   walkthrough_labels  (user_id, walkthrough_id, label): Home's row chips,
--                       the Labels list under Documents, search by label.
--   walkthrough_opens   (user_id, walkthrough_id, opened_at): Last opened.
--   mark_walkthrough_opened(uuid): the one way to write an open; it stamps
--                       the server's clock, so a device with a wrong clock
--                       cannot put a walkthrough at the top for good.
--
-- Every row is the caller's own (user_id = auth.uid()), and a row can only be
-- made for a walkthrough the caller can open.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

do $home$
declare
  target record;
begin
  for target in
    select * from (values ('public', 'private'), ('walkthru', 'walkthru_private')) as t(schema_name, helper_schema)
  loop
    if to_regclass(format('%I.walkthroughs', target.schema_name)) is null
       or to_regprocedure(format('%I.current_user_can_read_walkthrough(uuid)', target.helper_schema)) is null then
      continue;
    end if;

    execute format($sql$
      create table if not exists %1$I.walkthrough_labels (
        user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
        walkthrough_id uuid not null references %1$I.walkthroughs(id) on delete cascade,
        label text not null check (char_length(btrim(label)) between 1 and 40 and label = btrim(label)),
        created_at timestamptz not null default now(),
        primary key (user_id, walkthrough_id, label)
      );
      create index if not exists walkthrough_labels_walkthrough_idx on %1$I.walkthrough_labels (walkthrough_id);
      alter table %1$I.walkthrough_labels enable row level security;

      drop policy if exists walkthrough_labels_select_own on %1$I.walkthrough_labels;
      create policy walkthrough_labels_select_own on %1$I.walkthrough_labels
        for select to authenticated
        using (user_id = (select auth.uid()));

      -- Only on a walkthrough you can open; an anonymous session never labels.
      drop policy if exists walkthrough_labels_insert_own on %1$I.walkthrough_labels;
      create policy walkthrough_labels_insert_own on %1$I.walkthrough_labels
        for insert to authenticated
        with check (
          user_id = (select auth.uid())
          and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') <> 'true'
          and %2$I.current_user_can_read_walkthrough(walkthrough_id)
        );

      drop policy if exists walkthrough_labels_delete_own on %1$I.walkthrough_labels;
      create policy walkthrough_labels_delete_own on %1$I.walkthrough_labels
        for delete to authenticated
        using (user_id = (select auth.uid()));

      revoke all on %1$I.walkthrough_labels from public, anon, authenticated;
      grant select, insert, delete on %1$I.walkthrough_labels to authenticated;
      grant all on %1$I.walkthrough_labels to service_role;
    $sql$, target.schema_name, target.helper_schema);

    -- A person keeps at most 2,000 label rows: a runaway script cannot fill
    -- the table, and no real library comes near it.
    execute format($sql$
      create or replace function %1$I.walkthrough_labels_cap()
      returns trigger
      language plpgsql
      security definer
      set search_path = ''
      as $fn$
      begin
        if (select count(*) from %1$I.walkthrough_labels where user_id = new.user_id) >= 2000 then
          raise exception 'label limit reached' using errcode = 'check_violation';
        end if;
        return new;
      end;
      $fn$;
      revoke all on function %1$I.walkthrough_labels_cap() from public, anon, authenticated;

      drop trigger if exists walkthrough_labels_cap on %1$I.walkthrough_labels;
      create trigger walkthrough_labels_cap
        before insert on %1$I.walkthrough_labels
        for each row execute function %1$I.walkthrough_labels_cap();
    $sql$, target.schema_name);

    execute format($sql$
      create table if not exists %1$I.walkthrough_opens (
        user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
        walkthrough_id uuid not null references %1$I.walkthroughs(id) on delete cascade,
        opened_at timestamptz not null default now(),
        primary key (user_id, walkthrough_id)
      );
      create index if not exists walkthrough_opens_walkthrough_idx on %1$I.walkthrough_opens (walkthrough_id);
      alter table %1$I.walkthrough_opens enable row level security;

      drop policy if exists walkthrough_opens_select_own on %1$I.walkthrough_opens;
      create policy walkthrough_opens_select_own on %1$I.walkthrough_opens
        for select to authenticated
        using (user_id = (select auth.uid()));

      -- Reads only: writes go through mark_walkthrough_opened.
      revoke all on %1$I.walkthrough_opens from public, anon, authenticated;
      grant select on %1$I.walkthrough_opens to authenticated;
      grant all on %1$I.walkthrough_opens to service_role;
    $sql$, target.schema_name);

    execute format($sql$
      create or replace function %1$I.mark_walkthrough_opened(p_walkthrough_id uuid)
      returns timestamptz
      language plpgsql
      security definer
      set search_path = ''
      as $fn$
      declare
        v_user uuid := auth.uid();
        v_now timestamptz := now();
      begin
        if v_user is null
           or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true'
           or p_walkthrough_id is null then
          return null;
        end if;
        if not %2$I.current_user_can_read_walkthrough(p_walkthrough_id) then
          return null;
        end if;
        insert into %1$I.walkthrough_opens (user_id, walkthrough_id, opened_at)
        values (v_user, p_walkthrough_id, v_now)
        on conflict (user_id, walkthrough_id) do update set opened_at = excluded.opened_at;
        return v_now;
      end;
      $fn$;
      revoke all on function %1$I.mark_walkthrough_opened(uuid) from public, anon;
      grant execute on function %1$I.mark_walkthrough_opened(uuid) to authenticated;
    $sql$, target.schema_name, target.helper_schema);
  end loop;
end;
$home$;

commit;
