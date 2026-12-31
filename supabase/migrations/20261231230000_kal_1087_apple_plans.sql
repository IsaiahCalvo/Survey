-- KAL-1087: a plan can be bought with Apple inside the iPhone apps, as well as
-- on our own site. It is kept in suite_entitlements beside the Stripe ones, so
-- every reader (Survey, Walkthru, Settings, limits) already knows it.
--
-- An Apple row's stripe_subscription_id is 'apple:<original transaction id>':
-- that column is the row's name everywhere, user_subscriptions included. It
-- has no Stripe customer, so no billing page is ever made for it.
--
-- Apple knows the buyer by the Kal Voe account the app was signed in to
-- (user_id), never by an email. The email on the row is that account's own.

alter table public.suite_entitlements alter column stripe_customer_id drop not null;
alter table public.suite_entitlements
  add column if not exists source text not null default 'stripe',
  add column if not exists user_id uuid references auth.users (id) on delete cascade,
  add column if not exists apple_environment text,
  -- Which period is on record, and when Apple signed each of the two facts about it.
  add column if not exists apple_purchased_at timestamptz,
  add column if not exists apple_signed_at timestamptz,
  add column if not exists apple_renewal_signed_at timestamptz;

alter table public.suite_entitlements drop constraint if exists suite_entitlements_source_shape;
alter table public.suite_entitlements add constraint suite_entitlements_source_shape check (
  case source
    when 'stripe' then stripe_customer_id is not null and stripe_subscription_id not like 'apple:%'
    when 'apple' then stripe_customer_id is null and user_id is not null and stripe_subscription_id like 'apple:%'
    else false
  end);

create index if not exists suite_entitlements_user_idx on public.suite_entitlements (user_id) where user_id is not null;

-- Take a plan off the Survey account it was turned on for.
create or replace function public.end_apple_plan_for_survey(p_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if p_id not like 'apple:%' then return; end if;
  for v_user in
    update public.user_subscriptions us
       set tier = 'free', status = 'canceled',
           stripe_subscription_id = null, stripe_price_id = null, trial_ends_at = null,
           metadata = coalesce(us.metadata, '{}'::jsonb) - 'cancel_at'
     where us.stripe_subscription_id = p_id
    returning us.user_id
  loop
    perform public.handle_downgrade_to_free(v_user);
    -- Another plan this person still pays for takes its place at once.
    perform public.apply_suite_plan(v_user);
  end loop;
end;
$$;
revoke all on function public.end_apple_plan_for_survey(text) from public, anon, authenticated;
grant execute on function public.end_apple_plan_for_survey(text) to service_role;

-- Record what Apple signed about one purchase, and turn the plan on or off.
-- Only the edge functions call it, after checking Apple's signature.
--   p_user              the account in Apple's signed purchase; null when it has none
--   p_caller            the signed-in person who sent it; null for Apple's own notices
--   p_purchased_at      when the period it is about was paid for. Every renewal and
--                       change of plan is a later one; an earlier period never
--                       changes a later one, however new Apple's signature on it
--   p_renewal_signed_at null when only the purchase was sent, not its renewal state
-- Answers: 'recorded', 'other_account' (someone else's purchase), 'no_account',
-- or 'unconfirmed' (the account's email isn't confirmed yet).
create or replace function public.record_apple_plan(
  p_original_transaction_id text,
  p_user uuid,
  p_caller uuid,
  p_plan text,
  p_product_id text,
  p_status text,
  p_period_end timestamptz,
  p_cancel_at timestamptz,
  p_purchased_at timestamptz,
  p_signed_at timestamptz,
  p_renewal_signed_at timestamptz,
  p_environment text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := 'apple:' || p_original_transaction_id;
  v_row public.suite_entitlements%rowtype;
  v_user uuid;
  v_email text;
  v_confirmed boolean;
  v_live boolean;
  v_newer boolean;
  v_cancel_known boolean;
begin
  if p_original_transaction_id !~ '^[0-9]{1,32}$' or p_purchased_at is null or p_signed_at is null then
    raise exception 'record_apple_plan: bad purchase';
  end if;
  -- One at a time for one purchase: Apple's notice and the app often land together.
  perform pg_advisory_xact_lock(hashtextextended(v_id, 0));
  select * into v_row from public.suite_entitlements where stripe_subscription_id = v_id;

  v_newer := v_row.stripe_subscription_id is null or p_purchased_at > v_row.apple_purchased_at
    or (p_purchased_at = v_row.apple_purchased_at and p_signed_at >= v_row.apple_signed_at);
  v_cancel_known := p_renewal_signed_at is not null
    and (v_row.apple_renewal_signed_at is null or p_renewal_signed_at >= v_row.apple_renewal_signed_at);

  -- Apple's signed account wins, then the account already on record, then (a
  -- purchase made outside the app, with no account in it, or for an account that
  -- was deleted since) whoever sent it. An old purchase can't move the plan.
  v_user := coalesce(
    case when v_newer then (select u.id from auth.users u where u.id = p_user) end,
    v_row.user_id, p_caller);
  if v_user is null then return 'no_account'; end if;
  if p_caller is not null and p_caller <> v_user then return 'other_account'; end if;

  select lower(u.email::text), u.email_confirmed_at is not null and not coalesce(u.is_anonymous, false)
    into v_email, v_confirmed
    from auth.users u where u.id = v_user;
  if coalesce(v_email, '') = '' then return 'no_account'; end if;

  if v_row.stripe_subscription_id is null then
    insert into public.suite_entitlements
      (stripe_subscription_id, stripe_customer_id, stripe_price_id, email, plan, status, current_period_end,
       cancel_at, source, user_id, apple_environment, apple_purchased_at, apple_signed_at, apple_renewal_signed_at)
    values
      (v_id, null, p_product_id, v_email, p_plan, p_status, p_period_end,
       p_cancel_at, 'apple', v_user, p_environment, p_purchased_at, p_signed_at, p_renewal_signed_at);
  elsif v_newer then
    update public.suite_entitlements
       set stripe_price_id = p_product_id, email = v_email, plan = p_plan, status = p_status,
           current_period_end = p_period_end,
           cancel_at = case
             when v_cancel_known then p_cancel_at
             when p_status = 'canceled' or p_period_end is distinct from v_row.current_period_end then null
             else v_row.cancel_at end,
           user_id = v_user, apple_environment = p_environment, apple_purchased_at = p_purchased_at, apple_signed_at = p_signed_at,
           apple_renewal_signed_at = case when v_cancel_known then p_renewal_signed_at else v_row.apple_renewal_signed_at end,
           updated_at = now()
     where stripe_subscription_id = v_id;
  elsif p_purchased_at = v_row.apple_purchased_at and v_cancel_known then
    -- The same period, signed earlier, with newer word on whether it renews.
    update public.suite_entitlements
       set email = v_email, apple_renewal_signed_at = p_renewal_signed_at, updated_at = now(),
           cancel_at = case when p_cancel_at is not null and v_row.status <> 'canceled' then v_row.current_period_end end
     where stripe_subscription_id = v_id;
  elsif v_row.email is distinct from v_email then
    -- Older than what is on record: only the address may be newer.
    update public.suite_entitlements set email = v_email, updated_at = now() where stripe_subscription_id = v_id;
  end if;

  select * into v_row from public.suite_entitlements where stripe_subscription_id = v_id;
  v_live := v_row.status in ('active', 'trialing', 'past_due') and v_row.plan in ('survey', 'suite');
  if not v_live or exists (
    select 1 from public.user_subscriptions us where us.stripe_subscription_id = v_id and us.user_id <> v_user
  ) then
    perform public.end_apple_plan_for_survey(v_id);
  end if;
  if v_live and v_confirmed then
    -- A plan on our site that stopped for want of payment leaves its name behind
    -- (stripe-webhook). It must not keep out the one they pay for now.
    update public.user_subscriptions us set stripe_subscription_id = null, stripe_price_id = null
     where us.user_id = v_user and us.tier = 'free' and us.status = 'canceled'
       and us.stripe_subscription_id is not null and us.stripe_subscription_id <> v_id;
    perform public.apply_suite_plan(v_user);
    -- What Settings says over the plans: when a trial turns into a charge, or
    -- the day a cancelled plan ends.
    update public.user_subscriptions us
       set trial_ends_at = case when v_row.status = 'trialing' then v_row.current_period_end end,
           metadata = case when v_row.cancel_at is null then coalesce(us.metadata, '{}'::jsonb) - 'cancel_at'
             else coalesce(us.metadata, '{}'::jsonb) || jsonb_build_object('cancel_at', v_row.cancel_at) end
     where us.user_id = v_user and us.stripe_subscription_id = v_id;
    if found then perform public.restore_after_upgrade(v_user); end if;
  end if;
  return case when v_confirmed then 'recorded' else 'unconfirmed' end;
end;
$$;
revoke all on function public.record_apple_plan(text, uuid, uuid, text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.record_apple_plan(text, uuid, uuid, text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, text)
  to service_role;

-- Apple tells us when a plan runs out. If that notice never lands (Apple tries
-- for three days), a plan would stay on unpaid: this ends it a week late.
create or replace function public.end_lapsed_apple_plans()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_ended integer := 0;
begin
  for v_id in
    update public.suite_entitlements
       set status = 'canceled', updated_at = now()
     where source = 'apple' and status in ('active', 'trialing', 'past_due')
       and current_period_end < now() - interval '7 days'
    returning stripe_subscription_id
  loop
    perform public.end_apple_plan_for_survey(v_id);
    v_ended := v_ended + 1;
  end loop;
  return v_ended;
end;
$$;
revoke all on function public.end_lapsed_apple_plans() from public, anon, authenticated;
grant execute on function public.end_lapsed_apple_plans() to service_role;

do $outer$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  if exists (select 1 from cron.job where jobname = 'kal1087-end-lapsed-apple-plans') then
    perform cron.unschedule('kal1087-end-lapsed-apple-plans');
  end if;
  perform cron.schedule('kal1087-end-lapsed-apple-plans', '20 4 * * *', $cmd$select public.end_lapsed_apple_plans()$cmd$);
end
$outer$;

-- Someone who changes their email keeps the plan they pay Apple for: the other
-- apps find plans by email.
create or replace function public.auth_user_apple_plan_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.suite_entitlements set email = lower(new.email::text), updated_at = now()
   where source = 'apple' and user_id = new.id and email is distinct from lower(new.email::text);
  return new;
exception when others then
  -- Never block an email change over a plan.
  raise warning 'auth_user_apple_plan_email: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.auth_user_apple_plan_email() from public, anon, authenticated;
drop trigger if exists on_auth_user_apple_plan_email on auth.users;
create trigger on_auth_user_apple_plan_email
  after update of email on auth.users
  for each row when (new.email is distinct from old.email and coalesce(new.email, '') <> '')
  execute function public.auth_user_apple_plan_email();
