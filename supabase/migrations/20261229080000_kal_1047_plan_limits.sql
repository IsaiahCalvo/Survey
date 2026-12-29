-- KAL-1047 (owner 2026-12-29): the plan limits that go with the new prices.
--
--   Enterprise   100 GB for each seat, shared by the company (was a flat 1 TB,
--                which for 3 people can cost more than they pay)
--   Kal Voe Suite  100 GB in Survey, as kalvoe.com says (was Pro's 10 GB)
--   Walkthru's own plan table says the prices and hours the app now uses
--
-- Free, Pro and the test tier keep their limits. Nobody pays for Enterprise
-- yet, and nobody stores anywhere near a limit made smaller here.

-- 1. A person's own limit.
create or replace function public.get_storage_limit(p_user_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
    user_tier_text text;
begin
    user_tier_text := get_user_tier(p_user_id)::text;

    -- The Suite turns on Survey Pro (apply_suite_plan) and also brings 100 GB.
    if user_tier_text = 'pro' and exists (
        select 1
          from auth.users u
          join public.suite_entitlements e on e.email = lower(u.email)
         where u.id = coalesce(auth.uid(), p_user_id)
           and u.email_confirmed_at is not null
           and e.plan = 'suite'
           and e.status in ('active', 'trialing', 'past_due')
    ) then
        return 107374182400;
    end if;

    return case
        when user_tier_text = 'free' then 104857600
        when user_tier_text = 'pro' then 10737418240
        when user_tier_text = 'enterprise' then 107374182400
        when user_tier_text = 'developer' then 107374182400
        else 104857600
    end;
end;
$function$;

-- 2. A company's shared storage follows its seats: 100 GB each, 3 at least.
alter table public.organizations
  alter column storage_limit_bytes set default 322122547200;

create or replace function public._org_storage_follows_seats()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A limit set by hand in the same write wins, for a company sold more.
  if new.seat_limit is distinct from old.seat_limit
     and new.storage_limit_bytes is not distinct from old.storage_limit_bytes then
    new.storage_limit_bytes := greatest(3, new.seat_limit)::bigint * 107374182400;
  end if;
  return new;
end;
$$;
revoke all on function public._org_storage_follows_seats() from public, anon, authenticated;

drop trigger if exists org_storage_follows_seats on public.organizations;
create trigger org_storage_follows_seats
  before update of seat_limit on public.organizations
  for each row execute function public._org_storage_follows_seats();

update public.organizations
   set storage_limit_bytes = greatest(3, seat_limit)::bigint * 107374182400
 where storage_limit_bytes = 1099511627776;

-- 3. Walkthru's plan table. Its schema is not in every copy of this database.
do $$
begin
  if to_regclass('walkthru.billing_plan_requirements') is null then return; end if;
  update walkthru.billing_plan_requirements
     set display_name = 'Pro', monthly_price_cents = 1200,
         cloud_transcription_minutes = 1200, updated_at = now()
   where plan in ('pro', 'pro_50');
  update walkthru.billing_plan_requirements
     set monthly_price_cents = 3000, cloud_transcription_minutes = 1200,
         max_transcription_minutes = 180, dynamic_ai_usage_billing = false,
         dynamic_ai_usage_unit = null, dynamic_ai_usage_price_cents = null,
         updated_at = now()
   where plan = 'enterprise';
end;
$$;
