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
  if (!email) return { hadSubscription: false, liveCustomerId: null, liveApple: false };
  const { data, error } = await db.from('suite_entitlements')
    .select('status, stripe_customer_id, source').eq('email', email);
  if (error) throw error;
  return {
    hadSubscription: data.length > 0,
    liveCustomerId: data.find(({ status, stripe_customer_id: id }) => id && liveStatuses.has(status))?.stripe_customer_id ?? null,
    // Bought in an iPhone app (KAL-1087): Apple bills it, so there is no Stripe
    // customer to find, and a second plan here would bill the person twice.
    liveApple: data.some(({ status, source }) => source === 'apple' && liveStatuses.has(status)),
  };
}
