create or replace function public.apply_suite_plan(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  e public.suite_entitlements%rowtype;
  v_old_user uuid;
begin
  select lower(u.email) into v_email
    from auth.users u
   where u.id = p_user
     and u.email_confirmed_at is not null
     and not coalesce(u.is_anonymous, false);
  if coalesce(v_email, '') = '' then return; end if;

  select * into e
    from public.suite_entitlements s
   where s.email = v_email
     and s.plan in ('survey', 'suite')
     and s.status in ('active', 'trialing', 'past_due')
   order by s.current_period_end desc nulls last
   limit 1
   for update;
  if not found then return; end if;

  -- The entitlement row lock serializes claims for this Stripe subscription.
  -- Only move it if the target could receive the plan.
  perform 1 from public.user_subscriptions us
   where us.user_id = p_user and us.tier in ('free', 'pro')
     and (us.stripe_subscription_id is null or us.stripe_subscription_id = e.stripe_subscription_id)
   for update;
  if not found then return; end if;

  for v_old_user in
    update public.user_subscriptions us
       set tier = 'free', status = 'canceled',
           stripe_subscription_id = null, stripe_price_id = null,
           stripe_customer_id = case when us.stripe_customer_id = e.stripe_customer_id then null else us.stripe_customer_id end,
           trial_ends_at = null
     where us.stripe_subscription_id = e.stripe_subscription_id
       and us.user_id <> p_user
    returning us.user_id
  loop
    perform public.handle_downgrade_to_free(v_old_user);
  end loop;

  update public.user_subscriptions us
     set tier = 'pro',
         status = (case e.status when 'trialing' then 'trialing' when 'past_due' then 'past_due' else 'active' end)::public.subscription_status,
         tester_grant = false,
         stripe_subscription_id = e.stripe_subscription_id,
         stripe_price_id = e.stripe_price_id,
         current_period_end = e.current_period_end,
         stripe_customer_id = coalesce(
           us.stripe_customer_id,
           case when exists (select 1 from public.user_subscriptions o
                              where o.stripe_customer_id = e.stripe_customer_id)
                then null else e.stripe_customer_id end)
   where us.user_id = p_user
     and us.tier in ('free', 'pro')
     and (us.stripe_subscription_id is null or us.stripe_subscription_id = e.stripe_subscription_id);
end;
$$;
revoke all on function public.apply_suite_plan(uuid) from public, anon, authenticated;
grant execute on function public.apply_suite_plan(uuid) to service_role;
