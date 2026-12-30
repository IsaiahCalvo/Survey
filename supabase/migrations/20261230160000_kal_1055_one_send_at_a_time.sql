-- KAL-1055: one send into a Project at a time.
--
-- Two people who send the same walk or Plot job into one Project at the same
-- moment each read the Project before the other one's drawings are there, so
-- every drawing and device came in twice. A send now takes the Project's turn
-- first and gives it back when it ends. A turn nobody renews ends by itself
-- after 150 seconds, so a closed window never blocks a Project.
--
-- Adds one table and two functions; changes no row. The file can run twice.
begin;
set local lock_timeout = '5s';

create table if not exists public.project_sends (
  project_id uuid primary key references public.projects (id) on delete cascade,
  token uuid not null,
  ends_at timestamptz not null
);
comment on table public.project_sends is 'Which send (a walk or a Plot job) is writing into a Project now (KAL-1055). Only the two functions below touch it.';

alter table public.project_sends enable row level security;
revoke all on table public.project_sends from public, anon, authenticated;

create or replace function public.take_project_send(p_project_id uuid, p_token uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or not public.user_can_access_project(p_project_id, 'editor') then
    raise exception 'You cannot add to this project.' using errcode = '42501';
  end if;
  insert into public.project_sends as held (project_id, token, ends_at)
  values (p_project_id, p_token, now() + interval '150 seconds')
  on conflict (project_id) do update
    set token = excluded.token, ends_at = excluded.ends_at
    where held.token = excluded.token or held.ends_at < now();
  return found;
end;
$$;

create or replace function public.end_project_send(p_project_id uuid, p_token uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.project_sends where project_id = p_project_id and token = p_token;
$$;

revoke all on function public.take_project_send(uuid, uuid) from public, anon;
revoke all on function public.end_project_send(uuid, uuid) from public, anon;
grant execute on function public.take_project_send(uuid, uuid) to authenticated;
grant execute on function public.end_project_send(uuid, uuid) to authenticated;

commit;
