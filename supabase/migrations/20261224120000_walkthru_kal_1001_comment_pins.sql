-- KAL-1001: a comment can sit on a spot on the page in Walkthru, as Survey's
-- page comments do. Adds two columns and two functions. Nothing is removed,
-- and comments already there keep no spot.
--
-- pin_x and pin_y are parts of the page (0 to 1) from the page's own top left
-- corner before any turn, the way nodes.x_pct and nodes.y_pct are.
--
-- Goes in Survey's supabase/migrations. Schema walkthru is not built by this
-- repo, so a fresh local database skips this file instead of failing.
do $kal1001pins$
begin
  if to_regclass('walkthru.annotation_comments') is null
     or to_regprocedure('walkthru.add_annotation_comment(uuid,uuid,integer,text,uuid,uuid,uuid[],uuid)') is null then
    raise notice 'KAL-1001 comment pins skipped: schema walkthru is not in this database';
    return;
  end if;
  execute $migration$
alter table walkthru.annotation_comments
  add column if not exists pin_x double precision,
  add column if not exists pin_y double precision;

do $check$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'annotation_comments_pin_root'
                   and conrelid = 'walkthru.annotation_comments'::regclass) then
    alter table walkthru.annotation_comments add constraint annotation_comments_pin_root check (
      (pin_x is null and pin_y is null)
      or (pin_x is not null and pin_y is not null
          and pin_x between 0 and 1 and pin_y between 0 and 1
          and thread_id is null and annotation_id is null and imported_mark is null)
    );
  end if;
end;
$check$;

-- A new page comment on its spot. The row lands with the spot in it, so
-- another screen never sees it without one. Sent again with the same id after
-- a dropped connection, it is the same comment.
create or replace function walkthru.add_page_comment_pin(
  p_walkthrough_id uuid,
  p_floor_id uuid,
  p_page_index integer,
  p_body text,
  p_pin_x double precision,
  p_pin_y double precision,
  p_mentions uuid[] default '{}',
  p_id uuid default null
) returns walkthru.annotation_comments
language plpgsql security definer set search_path = '' as $fn$
declare
  v_uid uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_row walkthru.annotation_comments;
begin
  if v_uid is null or not coalesce(walkthru_private.current_user_can_write_walkthrough(p_walkthrough_id), false) then
    raise exception 'Walkthrough not found' using errcode = '42501';
  end if;
  if char_length(v_body) not between 1 and 4000 then
    raise exception 'A comment needs 1 to 4000 characters' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_mentions), 0) > 20 then
    raise exception 'Too many mentions' using errcode = '22023';
  end if;
  if p_page_index is null or p_page_index < 0
     or p_pin_x is null or p_pin_y is null
     or not (p_pin_x between 0 and 1) or not (p_pin_y between 0 and 1) then
    raise exception 'That spot is not on the page' using errcode = '22023';
  end if;
  if p_id is not null then
    select * into v_row from walkthru.annotation_comments where id = p_id;
    if found then
      if v_row.walkthrough_id <> p_walkthrough_id or v_row.author_id is distinct from v_uid then
        raise exception 'Comment not found' using errcode = '42501';
      end if;
      return v_row;
    end if;
  end if;
  perform 1 from walkthru.floors f
  where f.id = p_floor_id and f.walkthrough_id = p_walkthrough_id and f.deleted_at is null;
  if not found then
    raise exception 'Page not found' using errcode = '22023';
  end if;
  insert into walkthru.annotation_comments
    (id, walkthrough_id, floor_id, page_index, author_id, body, mentions, pin_x, pin_y)
  values (coalesce(p_id, gen_random_uuid()), p_walkthrough_id, p_floor_id, p_page_index, v_uid, v_body,
    walkthru_private.annotation_comment_clean_mentions(p_walkthrough_id, p_mentions), p_pin_x, p_pin_y)
  returning * into v_row;
  return v_row;
end;
$fn$;

-- An editor drags the comment to another spot on its page, as in Survey.
create or replace function walkthru.move_page_comment_pin(
  p_comment_id uuid, p_pin_x double precision, p_pin_y double precision
) returns walkthru.annotation_comments
language plpgsql security definer set search_path = '' as $fn$
declare
  v_row walkthru.annotation_comments;
begin
  select * into v_row from walkthru.annotation_comments where id = p_comment_id for update;
  if auth.uid() is null or v_row.id is null or v_row.deleted_at is not null or v_row.pin_x is null
     or not coalesce(walkthru_private.current_user_can_write_walkthrough(v_row.walkthrough_id), false) then
    raise exception 'Comment not found' using errcode = '42501';
  end if;
  if p_pin_x is null or p_pin_y is null or not (p_pin_x between 0 and 1) or not (p_pin_y between 0 and 1) then
    raise exception 'That spot is not on the page' using errcode = '22023';
  end if;
  update walkthru.annotation_comments set pin_x = p_pin_x, pin_y = p_pin_y
  where id = v_row.id returning * into v_row;
  return v_row;
end;
$fn$;

revoke all on function walkthru.add_page_comment_pin(uuid,uuid,integer,text,double precision,double precision,uuid[],uuid) from public, anon;
grant execute on function walkthru.add_page_comment_pin(uuid,uuid,integer,text,double precision,double precision,uuid[],uuid) to authenticated;
revoke all on function walkthru.move_page_comment_pin(uuid,double precision,double precision) from public, anon;
grant execute on function walkthru.move_page_comment_pin(uuid,double precision,double precision) to authenticated;

notify pgrst, 'reload schema';
$migration$;
end;
$kal1001pins$;
