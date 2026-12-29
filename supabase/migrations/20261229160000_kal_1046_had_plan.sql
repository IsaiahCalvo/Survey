-- KAL-1046: Settings offered a second 7-day trial to someone who had used
-- theirs, and checkout then charged at once. This says whether the person who
-- asks holds a Kal Voe plan or held one before. suite_entitlements itself can't
-- be read from the app: its policy looks in auth.users, which the app may not.
create or replace function public.had_suite_plan()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
      from public.suite_entitlements e
      join auth.users u on lower(u.email) = e.email
     where u.id = auth.uid()
       and u.email_confirmed_at is not null
  );
$$;

revoke all on function public.had_suite_plan() from public, anon;
grant execute on function public.had_suite_plan() to authenticated;
