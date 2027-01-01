// Buying a plan inside the iPhone apps (KAL-1087): what is sold, at what price,
// and the steps of a purchase. PhonePlans.jsx draws it. Survey holds the source;
// Walkthru carries this folder byte for byte.
//
// Two ways to pay, one price (owner 2026-12-31). In the United States Apple lets an app send people to its
// own website to pay, so our site comes first there and Apple's purchase second.
// Everywhere else only Apple's shows. Apple's own must always be there: the apps
// open for plans bought on the web, and guideline 3.1.3(b) allows that only when
// the same plans are sold in the app.
//
// `store` is the app's way to the phone's App Store (KalvoeStore.swift):
//   store.call(method, args) -> a promise of the answer
//   store.onChange(listener) -> a function that stops listening
// `api` is the app's way to our server:
//   api.invoke(name, body)   -> a promise of the function's answer, throws Error
//   api.portal()             -> a promise of the billing page's address
// (plansApi, at the end, makes one.)

/** Each app's id in the App Store, and what it sells. */
export const PHONE_APPS = {
  survey: { bundleId: 'com.kalvoe.survey', name: 'Survey' },
  walkthru: { bundleId: 'com.kalvoe.walkthrough', name: 'Walkthru' },
};

/** Our own prices in dollars, the same as scripts/pricing.mjs (a test holds them together). */
export const SITE_PRICES = {
  pro: { monthly: 12, yearly: 120 },
  suite: { monthly: 24, yearly: 240 },
};
export const SITE_TRIAL_DAYS = 7;
export const US_STOREFRONT = 'USA';
export const TERMS_URL = 'https://kalvoe.com/terms';
export const PRIVACY_URL = 'https://kalvoe.com/privacy';
/** Where a checkout on our site ends: a page that says so and opens the app again. */
export const PAID_PAGE = 'https://kalvoe.com/buy/thanks';

export const CHOICES = ['pro', 'suite'];
export const CYCLES = ['monthly', 'yearly'];

/** The plan's name for our server: an app's own Pro goes by the app. */
export const planOf = (app, choice) => (choice === 'suite' ? 'suite' : app);
export const choiceName = (app, choice) => (choice === 'suite' ? 'Kal Voe Suite' : `${PHONE_APPS[app].name} Pro`);
export const productId = (app, choice, cycle) => `${PHONE_APPS[app].bundleId}.${choice}.${cycle}`;
export const productIds = (app) => CHOICES.flatMap((choice) => CYCLES.map((cycle) => productId(app, choice, cycle)));

const PLAN_NAMES = { survey: 'Survey Pro', walkthru: 'Walkthru Pro', plot: 'Plot', suite: 'Kal Voe Suite' };
export const heldName = (held) => PLAN_NAMES[held?.plan] ?? 'Your plan';

const dollars = (amount) => `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
const perWords = (cycle) => (cycle === 'yearly' ? 'a year' : 'a month');

/** All four products, or null: with one missing neither way to pay may show. */
export function readProducts(app, list) {
  const byId = new Map((Array.isArray(list) ? list : []).map((product) => [product?.id, product]));
  const found = {};
  for (const choice of CHOICES) {
    found[choice] = {};
    for (const cycle of CYCLES) {
      const product = byId.get(productId(app, choice, cycle));
      if (!product || typeof product.displayPrice !== 'string' || !product.displayPrice) return null;
      found[choice][cycle] = {
        id: product.id,
        displayPrice: product.displayPrice,
        amount: Number(product.amount),
        currency: product.currency ?? null,
        trialDays: Number(product.trialDays) || 0,
      };
    }
  }
  return found;
}

/**
 * What the page shows.
 *   mode 'plans'   both plans can be bought
 *        'app'     only this app's own Pro: they already pay for another app's
 *        'held'    they have a plan that covers this app
 *        'confirm' their email isn't confirmed, and a plan goes by the email
 *        'none'    nothing to sell here: no products, or `covered`, the app's own
 *                  word that this person has a paid plan
 */
export function phonePlansView({ app, country, products, offer, covered = false }) {
  const inUs = country === US_STOREFRONT;
  const held = offer?.held ?? null;
  const base = { app, inUs, products, held, siteButton: false, siteTrial: false };
  if (covers(held, app)) return { ...base, mode: 'held' };
  // Paid for in a way our server's list doesn't hold: never offer it twice.
  if (!products || covered) return { ...base, mode: 'none' };
  if (!offer?.confirmed) return { ...base, mode: 'confirm' };
  // Our site takes one subscription a person, so a second app's goes through Apple.
  if (held) return { ...base, mode: 'app' };
  return { ...base, mode: 'plans', siteButton: inUs && offer.siteButton === true, siteTrial: !offer.hadPlan };
}

/** The price over a plan. Apple's own words for it: the money and form of their store. */
export const priceOf = (view, choice, cycle) => ({
  price: view.products[choice][cycle].displayPrice.replace(/^(\$\d+)\.00$/, '$1'),
  per: cycle === 'yearly' ? '/year' : '/month',
});

/** The line under the buttons: the free days, the price, that it renews. */
export function termsWords(view, choice, cycle) {
  const product = view.products[choice][cycle];
  const per = perWords(cycle);
  const apple = `${priceOf(view, choice, cycle).price} ${per}`;
  const appleDays = product.trialDays;
  const renews = 'It renews until you cancel.';
  const start = (days, price) => (days > 0 ? `${days} days free, then ${price}.` : `${price}.`);
  if (!view.siteButton) return `${start(appleDays, apple)} ${renews}`;
  const site = `${dollars(SITE_PRICES[choice][cycle])} ${per}`;
  const siteDays = view.siteTrial ? SITE_TRIAL_DAYS : 0;
  // The two are set to match. Should they ever differ, each says its own.
  const samePrice = product.currency === 'USD' && product.amount === SITE_PRICES[choice][cycle];
  if (samePrice && siteDays === appleDays) return `${start(siteDays, site)} The same price both ways. ${renews}`;
  return `On our website: ${start(siteDays, site)} With Apple: ${start(appleDays, apple)} ${renews}`;
}

/** What a held plan says about its money, and who bills it. */
export function heldWords(held, { formatDate = (date) => new Date(date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) } = {}) {
  const by = held.source === 'apple' ? 'Billed by Apple.' : '';
  const until = held.cancelAt ?? held.currentPeriodEnd;
  let state = '';
  if (held.status === 'past_due') state = 'The last payment didn’t go through.';
  else if (until && held.cancelAt) state = `Ends ${formatDate(until)}.`;
  else if (until) state = held.status === 'trialing' ? `Free until ${formatDate(until)}, then it renews.` : `Renews ${formatDate(until)}.`;
  return [state, by].filter(Boolean).join(' ');
}

/** Reads the phone's store and our server together. */
export async function loadPhonePlans({ app, store, api, covered = false }) {
  const [info, offer] = await Promise.all([
    store.call('info', { ids: productIds(app) }),
    api.invoke('apple-plan', { action: 'offer', app }),
  ]);
  return {
    accountId: offer.accountId,
    email: offer.email,
    view: phonePlansView({ app, country: info?.country ?? null, products: readProducts(app, info?.products), offer, covered }),
  };
}

// Apple keeps handing a purchase back until it is finished. Finish the ones our
// server has dealt with; keep the rest, so the next start sends them again.
const SETTLED = new Set(['recorded', 'other_account', 'not_ours']);

async function record({ store, api }, purchases) {
  const list = (purchases ?? []).filter((purchase) => purchase?.transaction).slice(0, 10);
  if (!list.length) return [];
  const { outcomes } = await api.invoke('apple-plan', {
    action: 'record',
    purchases: list.map(({ transaction, renewal }) => ({ transaction, ...(renewal ? { renewal } : {}) })),
  });
  const done = list.filter((_, i) => SETTLED.has(outcomes?.[i])).map((purchase) => purchase.id).filter(Boolean);
  if (done.length) await store.call('finish', { ids: done }).catch(() => {});
  return outcomes ?? [];
}

/** Sends what the phone holds: a renewal, a purchase cut off half way. true when a plan was recorded. */
export async function sendHeldPurchases({ store, api }) {
  const { purchases } = await store.call('current');
  return (await record({ store, api }, purchases)).includes('recorded');
}

export const BUY_WORDS = {
  other_account: 'This Apple purchase belongs to another Kal Voe account. Sign in with that one to use it.',
  no_account: 'This Apple purchase isn’t tied to a Kal Voe account. Email us and we’ll sort it out.',
  unconfirmed: 'Confirm your email first. Your plan turns on after that.',
  refused: 'We couldn’t check this purchase with Apple. Try Restore purchase in a few minutes.',
  not_ours: 'We couldn’t check this purchase with Apple. Try Restore purchase in a few minutes.',
  unsent: 'Apple took the payment, but we couldn’t turn your plan on yet. It turns on by itself once you’re online.',
  pending: 'Waiting for approval. Your plan turns on once the purchase is approved.',
  nothing: 'There’s no plan to restore for this Apple account.',
};

const outcomeOf = (outcomes) => (outcomes.includes('recorded') ? 'recorded' : outcomes[0] ?? 'refused');

const covers = (held, app) => Boolean(held) && [app, 'suite'].includes(held.plan);

/** Apple's own purchase sheet, then our server. -> { done } | { cancelled } | { words } */
export async function buyWithApple({ app, choice, cycle, accountId, store, api }) {
  // They may have just paid on our site, in the browser or on a computer.
  if (covers((await api.invoke('apple-plan', { action: 'offer', app }))?.held, app)) return { done: true };
  const answer = await store.call('buy', { id: productId(app, choice, cycle), account: accountId });
  if (answer?.state === 'cancelled') return { cancelled: true };
  if (answer?.state === 'pending') return { words: BUY_WORDS.pending };
  let outcome;
  try {
    outcome = outcomeOf(await record({ store, api }, [answer?.purchase]));
  } catch {
    return { words: BUY_WORDS.unsent };
  }
  return outcome === 'recorded' ? { done: true } : { words: BUY_WORDS[outcome] ?? BUY_WORDS.refused };
}

/** Restore purchase, which Apple asks every app to have. */
export async function restorePurchases({ store, api }) {
  const answer = await store.call('restore');
  if (answer?.state === 'cancelled') return { cancelled: true };
  if (!answer?.purchases?.length) return { words: BUY_WORDS.nothing };
  const outcome = outcomeOf(await record({ store, api }, answer.purchases));
  return outcome === 'recorded' ? { done: true } : { words: BUY_WORDS[outcome] ?? BUY_WORDS.refused };
}

/** Our own checkout, in the phone's browser. */
export async function buyOnSite({ app, choice, cycle, email, store, api }) {
  const { url } = await api.invoke('suite-checkout', { plan: planOf(app, choice), cycle, email, returnUrl: PAID_PAGE });
  if (!/^https:\/\//.test(url ?? '')) throw new Error('No checkout address.');
  await store.call('open', { url });
}

/** Change or cancel: Apple's own sheet for its plans, our billing page for ours. */
export async function managePlan({ held, store, api }) {
  if (held.source === 'apple') { await store.call('manage'); return; }
  await store.call('open', { url: await api.portal() });
}

/** Our server over an app's own Supabase client. A function's own words come through as the error. */
export function plansApi(supabase, portal) {
  return {
    portal,
    invoke: async (name, body) => {
      const { data, error } = await supabase.functions.invoke(name, { body });
      if (!error) return data;
      const said = await error.context?.json?.().catch(() => null);
      throw Object.assign(new Error(said?.error || error.message), { status: error.context?.status, code: said?.code });
    },
  };
}

/**
 * While someone is signed in on an iPhone: `onOpen(true)` once the App Store has
 * our plans, so "See plans" may show; and our server hears what Apple says this
 * phone holds, at the start and whenever Apple reports a change. `onPlan` runs
 * when a plan was recorded. Returns a function that stops it all.
 */
export function followPhoneStore({ app, store, api, onPlan, onOpen }) {
  let left = false;
  const send = async () => {
    try {
      if (await sendHeldPurchases({ store, api }) && !left) onPlan?.();
    } catch (error) {
      // Apple keeps an unfinished purchase, so the next start sends it again.
      console.warn('[phonePlans] could not send purchases:', error?.message);
    }
  };
  store.call('info', { ids: productIds(app) })
    .then((info) => { if (!left) onOpen(Boolean(readProducts(app, info?.products))); })
    .catch((error) => console.warn('[phonePlans] no plans:', error?.message));
  void send();
  const stop = store.onChange(send);
  return () => { left = true; stop(); onOpen(false); };
}
