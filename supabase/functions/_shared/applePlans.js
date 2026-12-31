// Plans sold by Apple inside the iPhone apps (KAL-1087): which App Store
// product is which Kal Voe plan, and what Apple's signed facts about a purchase
// mean for it. The Stripe side is suitePlans.js. The phone apps name the same
// products in src/phonePlans/planRules.js; tests/applePlans.test.mjs holds the two
// together.
import { PLAN_NAMES } from './suitePlans.js';

export const APPLE_APPS = {
  survey: 'com.kalvoe.survey',
  walkthru: 'com.kalvoe.walkthrough',
};

/** Product id -> { app, plan, cycle }. Each app sells its own Pro and the Suite. */
export const APPLE_PRODUCTS = Object.fromEntries(
  Object.entries(APPLE_APPS).flatMap(([app, bundleId]) => [['pro', app], ['suite', 'suite']].flatMap(([name, plan]) =>
    ['monthly', 'yearly'].map((cycle) => [`${bundleId}.${name}.${cycle}`, { app, plan, cycle }]))),
);

/** How a purchase is named beside the Stripe subscriptions. */
export const applePlanId = (originalTransactionId) => `apple:${originalTransactionId}`;

const iso = (ms) => (Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString() : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What to record for one purchase, from the two things Apple signs: the
 * transaction and, when known, its renewal state. null when it isn't one of
 * our plans (another product, another app, a family member's share).
 */
export function applePlanRecord(transaction, renewal = null, now = Date.now()) {
  const product = Object.hasOwn(APPLE_PRODUCTS, transaction?.productId ?? '') ? APPLE_PRODUCTS[transaction.productId] : null;
  if (!product || transaction.bundleId !== APPLE_APPS[product.app]) return null;
  const id = String(transaction.originalTransactionId ?? '');
  if (!/^\d{1,32}$/.test(id)) return null;
  if (transaction.inAppOwnershipType && transaction.inAppOwnershipType !== 'PURCHASED') return null;
  if (!['Production', 'Sandbox'].includes(transaction.environment)) return null;
  if (!(Number(transaction.purchaseDate) > 0)) return null;
  // A renewal state about some other purchase says nothing about this one.
  const state = renewal && String(renewal.originalTransactionId ?? '') === id ? renewal : null;

  const paidUntil = Number(transaction.expiresDate) || 0;
  const graceUntil = Number(state?.gracePeriodExpiresDate) || 0;
  const end = Math.max(paidUntil, graceUntil);
  let status = 'active';
  if (transaction.revocationDate || end <= now) status = 'canceled';
  else if (paidUntil <= now) status = 'past_due';
  else if (transaction.offerDiscountType === 'FREE_TRIAL') status = 'trialing';

  const token = String(transaction.appAccountToken ?? '').toLowerCase();
  return {
    originalTransactionId: id,
    productId: transaction.productId,
    app: product.app,
    plan: product.plan,
    status,
    periodEnd: iso(end),
    cancelAt: state && Number(state.autoRenewStatus) === 0 && status !== 'canceled' ? iso(end) : null,
    // Which period this is about, and when Apple signed each fact: the database
    // keeps the latest of each by its own date, since a sender picks the pair.
    purchasedAt: iso(Number(transaction.purchaseDate)),
    signedAt: iso(Number(transaction.signedDate)),
    renewalSignedAt: state ? iso(Number(state.signedDate)) : null,
    environment: transaction.environment,
    /** The Kal Voe account it was bought for, put there by the app at purchase. */
    userId: UUID.test(token) ? token : null,
  };
}

/** The words a checkout on our site answers with when Apple already bills this person. */
export const APPLE_PLAN_MESSAGE = 'You already pay for a Kal Voe plan with Apple. Change or cancel it on your iPhone, in Settings, your name, Subscriptions.';

export const planName = (plan) => PLAN_NAMES[plan] ?? 'Pro';
