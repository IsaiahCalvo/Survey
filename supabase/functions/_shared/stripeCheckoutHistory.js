const liveStatuses = new Set(['active', 'trialing', 'past_due']);

export async function stripeCheckoutHistory(stripe, email, customerId) {
  const customers = new Set(customerId ? [customerId] : []);
  if (email) {
    for await (const customer of stripe.customers.list({ email })) customers.add(customer.id);
  }
  let hadSubscription = false;
  for (const id of customers) {
    for await (const subscription of stripe.subscriptions.list({ customer: id, status: 'all' })) {
      hadSubscription = true;
      if (liveStatuses.has(subscription.status)) return { hadSubscription, liveCustomerId: id };
    }
  }
  return { hadSubscription, liveCustomerId: null };
}

export async function suiteCheckoutHistory(db, email) {
  if (!email) return { hadSubscription: false, liveCustomerId: null };
  const { data, error } = await db.from('suite_entitlements')
    .select('status, stripe_customer_id').eq('email', email);
  if (error) throw error;
  return {
    hadSubscription: data.length > 0,
    liveCustomerId: data.find(({ status }) => liveStatuses.has(status))?.stripe_customer_id ?? null,
  };
}
