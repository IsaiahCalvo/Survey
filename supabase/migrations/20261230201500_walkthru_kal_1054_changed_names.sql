-- A name changed in Settings stayed the old one on the person's Walkthru
-- comments, in the @mention list and in "mentioned you" mails (KAL-1054):
-- walkthru.profiles took the name once, when the account was made. It now
-- follows the account's name and email, in the order the apps read them
-- (Walkthru's account-name.ts: first and last name, full name, name, then
-- Walkthru's own display_name).
do $migration$
begin
  if to_regclass('walkthru.profiles') is null
     or to_regnamespace('walkthru_app_private') is null then
    raise notice 'KAL-1054: no Walkthru profiles here, nothing to do';
    return;
  end if;
  execute $ddl$
create or replace function walkthru_app_private.shared_account_name(p_meta jsonb)
returns text
language sql
immutable
set search_path to ''
as $function$
  select v.name
  from (values
    (1, btrim(coalesce(p_meta ->> 'first_name', '')) || ' ' || btrim(coalesce(p_meta ->> 'last_name', ''))),
    (2, p_meta ->> 'full_name'),
    (3, p_meta ->> 'name'),
    (4, p_meta ->> 'display_name')
  ) as said(place, words)
  cross join lateral (select btrim(regexp_replace(said.words, '\s+', ' ', 'g')) as name) v
  where v.name <> '' and position('@' in v.name) = 0
  order by said.place
  limit 1
$function$
  $ddl$;
  execute 'revoke all on function walkthru_app_private.shared_account_name(jsonb) from public';

  execute $ddl$
create or replace function walkthru_app_private.keep_profile_name()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_name text := walkthru_app_private.shared_account_name(new.raw_user_meta_data);
begin
  -- Only a change of name counts: a guest's profile holds the name they typed.
  if v_name is not distinct from walkthru_app_private.shared_account_name(old.raw_user_meta_data) then
    v_name := null;
  end if;
  update walkthru.profiles p
     set display_name = coalesce(v_name, p.display_name),
         email = coalesce(new.email, p.email)
   where p.id = new.id
     and (p.display_name is distinct from coalesce(v_name, p.display_name)
       or p.email is distinct from coalesce(new.email, p.email));
  return null;
exception when others then
  -- A profile's copy must never stop a sign-in or a change of name.
  raise warning 'walkthru profile name not kept for %: %', new.id, sqlerrm;
  return null;
end;
$function$
  $ddl$;
  execute 'revoke all on function walkthru_app_private.keep_profile_name() from public';

  execute 'drop trigger if exists keep_walkthru_profile_name on auth.users';
  execute $ddl$
create trigger keep_walkthru_profile_name
  after update of raw_user_meta_data, email on auth.users
  for each row
  when (old.raw_user_meta_data is distinct from new.raw_user_meta_data or old.email is distinct from new.email)
  execute function walkthru_app_private.keep_profile_name()
  $ddl$;

  -- Names changed before today.
  execute $ddl$
update walkthru.profiles p
   set display_name = walkthru_app_private.shared_account_name(u.raw_user_meta_data)
  from auth.users u
 where u.id = p.id
   and u.is_anonymous is not true
   and walkthru_app_private.shared_account_name(u.raw_user_meta_data) is not null
   and p.display_name is distinct from walkthru_app_private.shared_account_name(u.raw_user_meta_data)
  $ddl$;
end
$migration$;
