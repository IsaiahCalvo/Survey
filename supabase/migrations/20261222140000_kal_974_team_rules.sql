-- KAL-974: three rules about a Project's people, held by the database.
--
-- 1. #2592: Project Activity kept a teammate's email in subject_name, and
--    everyone in the Project can read those rows. New rows keep the person's
--    name. Old rows get the name too, or nothing when the account has none;
--    subject_id still says who it was.
-- 2. #2538, #2530: inviting people to a Project is part of the paid plans. The
--    app says so, but a Free account could still make the invite row itself.
--    A paid company seat counts as paid (get_user_tier). Invites already made
--    stay as they are.
-- 3. #2462: in a Project open to the whole company, taking back a member's own
--    invite also took away the access everyone else in the company has. They
--    now drop to the company's role. Someone who leaves by themselves stays
--    out, and a Private Project gives nothing back.
--
-- The file can run twice.
begin;

create or replace function public.project_event_person_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select nullif(n.name, '')
    from (select btrim(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name')) as name
            from auth.users u where u.id = p_user) n
   where n.name not like '%@%';
$function$;
revoke all on function public.project_event_person_name(uuid) from public, anon, authenticated;

create or replace function public.project_events_from_members()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row public.project_collaborators := case when tg_op = 'DELETE' then old else new end;
  v_name text;
begin
  if v_row.role = 'owner' or exists (
    select 1 from public.projects p where p.id = v_row.project_id and p.user_id = v_row.user_id
  ) then
    return v_row;
  end if;
  if v_row.access_source = 'company' and coalesce(current_setting('survey.project_access', true), '') = 'on' then
    return v_row;
  end if;
  v_name := public.project_event_person_name(v_row.user_id);
  if tg_op = 'INSERT' then
    if new.status = 'active' then
      perform public.project_event_add(new.project_id, 'member_added', new.user_id, v_name, null, new.role);
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.status = 'active' then
      perform public.project_event_add(old.project_id, 'member_removed', old.user_id, v_name, old.role, null);
    end if;
    return old;
  end if;
  if new.status = 'active' and old.status is distinct from 'active' then
    perform public.project_event_add(new.project_id, 'member_added', new.user_id, v_name, null, new.role);
  elsif old.status = 'active' and new.status is distinct from 'active' then
    perform public.project_event_add(new.project_id, 'member_removed', new.user_id, v_name, old.role, null);
  elsif new.status = 'active' and new.role is distinct from old.role then
    perform public.project_event_add(new.project_id, 'member_role', new.user_id, v_name, old.role, new.role);
  end if;
  return new;
end;
$function$;
revoke all on function public.project_events_from_members() from public;

update public.project_events
   set subject_name = public.project_event_person_name(subject_id)
 where action like 'member\_%' and subject_name like '%@%';

drop policy if exists project_invites_need_paid_plan on public.project_invites;
create policy project_invites_need_paid_plan on public.project_invites
  as restrictive for insert to authenticated
  with check (public.get_user_tier((select auth.uid()))::text <> 'free');

create or replace function public.project_collaborators_company_fallback()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_before text := coalesce(current_setting('survey.project_access', true), '');
begin
  if auth.uid() is distinct from old.user_id then
    perform public._project_company_sync(old.project_id);
    perform set_config('survey.project_access', v_before, true);
  end if;
  return null;
end;
$function$;
revoke all on function public.project_collaborators_company_fallback() from public, anon, authenticated;
drop trigger if exists project_collaborators_company_fallback on public.project_collaborators;
create trigger project_collaborators_company_fallback
  after delete on public.project_collaborators
  for each row
  when (old.access_source = 'invite' and old.role <> 'owner')
  execute function public.project_collaborators_company_fallback();

commit;
