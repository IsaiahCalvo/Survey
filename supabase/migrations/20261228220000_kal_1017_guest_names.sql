-- A guest who edits through a "Can edit" link was "Someone" on everything they
-- drew (KAL-1017), and so was anyone whose access was taken away: the walk's
-- people left both out. They come back with a name and no email, so what they
-- drew keeps their name, and nobody is offered them for an @mention.
do $migration$
begin
  if to_regclass('walkthru.walkthrough_guests') is null
     or to_regprocedure('walkthru.annotation_comment_people(uuid)') is null then
    raise notice 'KAL-1017: no Walkthru guests here, nothing to do';
    return;
  end if;
  execute $ddl$
create or replace function walkthru.annotation_comment_people(p_walkthrough_id uuid)
returns table(user_id uuid, name text, email text)
language plpgsql
stable
security definer
set search_path to ''
as $function$
#variable_conflict use_column
begin
  if auth.uid() is null or not walkthru_private.current_user_can_read_walkthrough(p_walkthrough_id) then
    return;
  end if;
  return query
  with w as (select id, owner_id, organization_id from walkthru.walkthroughs where id = p_walkthrough_id),
  people as (
    select w.owner_id as uid from w
    union select m.user_id from walkthru.organization_members m, w
      where w.organization_id is not null and m.organization_id = w.organization_id
        and m.status = 'active' and m.user_id is not null
    union select s.invitee_user_id from walkthru.walkthrough_shares s, w
      where s.walkthrough_id = w.id and s.revoked_at is null and s.invitee_user_id is not null
  ),
  past as (
    select distinct on (seen.uid) seen.uid, seen.typed
    from (
      select g.user_id as uid, g.display_name as typed, g.joined_at as at
        from walkthru.walkthrough_guests g, w where g.walkthrough_id = w.id
      union all
      select s.invitee_user_id, null, s.revoked_at
        from walkthru.walkthrough_shares s, w
        where s.walkthrough_id = w.id and s.revoked_at is not null and s.invitee_user_id is not null
    ) seen
    where seen.uid not in (select uid from people)
    order by seen.uid, seen.at desc
  )
  select u.id,
         nullif(coalesce(p.display_name, u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'), '')::text,
         u.email::text
  from people
  join auth.users u on u.id = people.uid
  left join walkthru.profiles p on p.id = u.id
  union all
  select past.uid,
         coalesce(nullif(coalesce(past.typed, p.display_name, u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'), ''),
                  split_part(u.email, '@', 1))::text,
         null::text
  from past
  join auth.users u on u.id = past.uid
  left join walkthru.profiles p on p.id = u.id
  order by 2 nulls last, 3;
end;
$function$
  $ddl$;
end
$migration$;
