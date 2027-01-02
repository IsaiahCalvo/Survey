-- Settings, Notifications: Walkthru's mention emails skip the people who turned
-- them off.
--
-- The choice is on the account, in raw_user_meta_data.email_off: a list that
-- may hold 'mentions'. No list, or anything else there, means on. Survey's
-- emails ask the same in supabase/functions/_shared/emailChoices.js.
--
-- walkthru.claim_annotation_comment_mentions is made again as
-- 20261116070000 made it, with that one condition added at its end. Same
-- arguments, same result, same grants. Nothing is removed.
--
-- A database without schema walkthru skips this file cleanly. Every step can
-- run twice.
do $walkthru_mention_email_choice$
begin
  if to_regclass('walkthru.annotation_comments') is null
     or to_regclass('walkthru.walkthroughs') is null
     or to_regclass('walkthru.profiles') is null
     or to_regprocedure('walkthru_private.annotation_comment_member(uuid, uuid)') is null then
    raise notice 'Walkthru mention email choice skipped: schema walkthru is not in this database';
    return;
  end if;
  execute $sql$
create or replace function walkthru.claim_annotation_comment_mentions(p_comment_id uuid)
returns table (email text, name text, walkthrough_name text, author_name text, floor_id uuid, page_index integer, annotation_id uuid, body text)
language plpgsql
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_row walkthru.annotation_comments;
begin
  select * into v_row from walkthru.annotation_comments where id = p_comment_id for update;
  if v_uid is null or v_row.id is null or v_row.author_id is distinct from v_uid
     or v_row.deleted_at is not null or v_row.mentions_notified_at is not null
     or cardinality(v_row.mentions) = 0 or v_row.created_at < now() - interval '10 minutes' then
    return;
  end if;
  update walkthru.annotation_comments set mentions_notified_at = now() where id = v_row.id;
  return query
  select u.email::text,
         nullif(coalesce(p.display_name, u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'), '')::text,
         w.name::text,
         nullif(coalesce(ap.display_name, au.raw_user_meta_data->>'full_name', au.raw_user_meta_data->>'name', au.email), '')::text,
         v_row.floor_id, v_row.page_index, v_row.annotation_id, v_row.body
  from unnest(v_row.mentions) as m(uid)
  join auth.users u on u.id = m.uid
  left join walkthru.profiles p on p.id = u.id
  join walkthru.walkthroughs w on w.id = v_row.walkthrough_id
  left join auth.users au on au.id = v_uid
  left join walkthru.profiles ap on ap.id = v_uid
  where m.uid <> v_uid and u.email is not null
    and walkthru_private.annotation_comment_member(v_row.walkthrough_id, m.uid)
    and not coalesce((u.raw_user_meta_data->'email_off') @> '["mentions"]'::jsonb, false);
end;
$fn$;

revoke all on function walkthru.claim_annotation_comment_mentions(uuid) from public, anon;
grant execute on function walkthru.claim_annotation_comment_mentions(uuid) to authenticated;
  $sql$;
end
$walkthru_mention_email_choice$;
