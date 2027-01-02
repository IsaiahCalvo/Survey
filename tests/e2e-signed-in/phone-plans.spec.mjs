// Plans in Survey's iPhone app (KAL-1087): Settings > Plan and billing, as the
// store app shows it. The phone's App Store is pretended here, at the same door
// the app's plugin answers; the offer comes from the real function, and what
// "Apple" signs is recorded in the local database by the server's own code, with
// a reader that skips the signature (tests/applePlans.test.mjs checks that).
import { E2E_ACCOUNTS } from './accounts.mjs';
import { adminClient, apiClientFor, expect, functionUrl, profileChip, signIn, test } from './helpers.mjs';
import { recordApplePurchase } from '../../supabase/functions/_shared/applePlanStore.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
const PRICES = { 'pro.monthly': 12, 'pro.yearly': 120, 'suite.monthly': 24, 'suite.yearly': 240 };
const SHOTS = process.env.PHONE_PLANS_SHOTS;

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' });

/** Runs in the page before the app: Capacitor's own bridge with our plugin behind it. */
function pretendPhone({ country, prices, sign }) {
  const encode = (value) => btoa(JSON.stringify(value));
  const state = { calls: [], held: [], next: 'bought' };
  window.phoneStore = state;
  const buy = ({ id, account }) => {
    if (state.next !== 'bought') return { state: state.next };
    const now = Date.now();
    const transaction = {
      transactionId: `${now}`, originalTransactionId: `${now}`, bundleId: 'com.kalvoe.survey', productId: id, inAppOwnershipType: 'PURCHASED',
      purchaseDate: now, expiresDate: now + 7 * 86_400_000, signedDate: now, appAccountToken: account, environment: 'Sandbox', offerDiscountType: 'FREE_TRIAL',
    };
    const purchase = { id: transaction.originalTransactionId, transaction: sign + encode(transaction), renewal: sign + encode({ originalTransactionId: transaction.originalTransactionId, autoRenewStatus: 1, signedDate: now }) };
    state.held = [purchase];
    return { state: 'bought', purchase };
  };
  const answers = {
    info: ({ ids }) => ({ country, products: ids.map((id) => {
      const amount = prices[id.split('.').slice(3).join('.')];
      const us = country === 'USA';
      return { id, amount: us ? amount : amount - 0.01, currency: us ? 'USD' : 'GBP', displayPrice: us ? `$${amount}.00` : `£${amount - 0.01}`, trialDays: 7 };
    }) }),
    buy,
    current: () => ({ purchases: state.held }),
    restore: () => ({ purchases: state.held }),
    finish: () => ({}), manage: () => ({}), open: () => ({}),
  };
  window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios', PluginHeaders: [{ name: 'KalvoeStore', methods: [{ name: 'run', rtype: 'promise' }, { name: 'addListener' }, { name: 'removeListener' }] }],
    nativePromise: async (_, method, options) => {
      if (method !== 'run') return {};
      state.calls.push([options.method, options.args]);
      return answers[options.method](options.args);
    },
    nativeCallback: () => 'listener',
  };
}

const plans = (page) => page.locator('.phone-plans');
const calls = (page, name) => page.evaluate((method) => window.phoneStore.calls.filter(([m]) => m === method).map(([, args]) => args), name);

// Home listens for this a moment after it first shows, so ask until Settings is there.
const showPlans = (page) => expect(async () => {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('survey:open-settings', { detail: { tab: 'subscription' } })));
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible({ timeout: 1000 });
}).toPass();

async function openPlans(page, account, { country = 'USA', light = false } = {}) {
  const admin = adminClient();
  await page.addInitScript(pretendPhone, { country, prices: PRICES, sign: 'signed.' });
  await page.addInitScript(() => localStorage.setItem('survey.flag.one-look', '1'));
  if (light) await page.addInitScript(() => localStorage.setItem('kalvoe.appearance', 'light'));
  await page.route('**/functions/v1/apple-plan', async (route) => {
    const body = route.request().postDataJSON?.() ?? {};
    if (body.action !== 'record') return route.fallback({ url: functionUrl('apple-plan') });
    const token = route.request().headers().authorization.replace(/^Bearer /, '');
    const caller = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub;
    const outcomes = [];
    for (const purchase of body.purchases) {
      const { outcome } = await recordApplePurchase(admin, { ...purchase, caller }, async (jws) => JSON.parse(Buffer.from(jws.slice('signed.'.length), 'base64')));
      outcomes.push(outcome);
    }
    return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ outcomes }) });
  });
  await signIn(page, account);
  await showPlans(page);
}

const shot = async (page, name) => {
  if (!SHOTS) return;
  await plans(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
  await plans(page).screenshot({ path: `${SHOTS}/${name}-plans.png` });
};

async function forget() {
  const admin = adminClient();
  const { data } = await admin.from('suite_entitlements').select('stripe_subscription_id').eq('email', E2E_ACCOUNTS.free.email);
  for (const { stripe_subscription_id: id } of data ?? []) {
    await admin.from('suite_entitlements').delete().eq('stripe_subscription_id', id);
    await admin.rpc('end_apple_plan_for_survey', { p_id: id });
  }
}

test.beforeEach(forget);
test.afterAll(forget);

for (const light of [false, true]) {
  test(`in the US our site comes first and Apple second, alike (${light ? 'light' : 'dark'})`, async ({ page }) => {
    await openPlans(page, E2E_ACCOUNTS.free, { light });
    const site = plans(page).getByRole('button', { name: 'Subscribe on our website' });
    const apple = plans(page).getByRole('button', { name: 'Subscribe with Apple' });
    await expect(site).toBeVisible();
    await expect(plans(page).getByText('7 days free, then $12 a month. The same price both ways. It renews until you cancel.')).toBeVisible();
    // Apple's rule: neither bigger, bolder nor louder than the other.
    const looks = (button) => button.evaluate((el) => {
      const { font, color, backgroundColor, borderRadius, opacity, boxShadow, textTransform } = getComputedStyle(el);
      // Not getBoundingClientRect: Settings may still be growing into place.
      const { offsetWidth, offsetHeight, offsetLeft } = el;
      return { font, color, backgroundColor, borderRadius, opacity, boxShadow, textTransform, offsetWidth, offsetHeight, offsetLeft };
    });
    expect(await looks(site)).toEqual(await looks(apple));
    expect((await site.boundingBox()).y).toBeLessThan((await apple.boundingBox()).y);
    expect((await looks(site)).offsetHeight).toBeGreaterThanOrEqual(44);
    // Both are on the first screen, so neither is in a better place.
    await expect(apple).toBeInViewport({ ratio: 1 });
    await shot(page, light ? 'us-light' : 'us-dark');

    await plans(page).getByRole('radio', { name: 'Annual' }).click();
    await plans(page).getByRole('radio', { name: /Kal Voe Suite/ }).click();
    await expect(plans(page).getByText(/then \$240 a year/)).toBeVisible();
    // Nothing runs off the side.
    expect(await plans(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  });
}

test('our site opens in the phone’s browser, for the account’s own email', async ({ page }) => {
  let asked;
  await page.route('**/functions/v1/suite-checkout', (route) => {
    asked = route.request().postDataJSON?.() ?? asked;
    return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/x' }) });
  });
  await openPlans(page, E2E_ACCOUNTS.free);
  await plans(page).getByRole('button', { name: 'Subscribe on our website' }).click();
  await expect(plans(page).getByText('Pay in your browser, then come back here.', { exact: false })).toBeVisible();
  expect(asked).toEqual({ plan: 'survey', cycle: 'monthly', email: E2E_ACCOUNTS.free.email, returnUrl: 'https://kalvoe.com/buy/thanks' });
  expect(await calls(page, 'open')).toEqual([{ url: 'https://checkout.stripe.com/c/pay/x' }]);
});

test('outside the US only Apple’s button shows, with its own price', async ({ page }) => {
  await openPlans(page, E2E_ACCOUNTS.free, { country: 'GBR' });
  await expect(plans(page).getByRole('button', { name: 'Subscribe with Apple' })).toBeVisible();
  await expect(plans(page).getByRole('button', { name: 'Subscribe on our website' })).toHaveCount(0);
  await expect(plans(page).getByText('7 days free, then £11.99 a month. It renews until you cancel.')).toBeVisible();
  await expect(plans(page).getByText(/website/i)).toHaveCount(0);
  await shot(page, 'uk-dark');
});

test('a purchase with Apple turns Pro on at once, and stays after a restart', async ({ page }) => {
  await openPlans(page, E2E_ACCOUNTS.free);
  await page.evaluate(() => { window.phoneStore.next = 'cancelled'; });
  await plans(page).getByRole('button', { name: 'Subscribe with Apple' }).click();
  await expect(plans(page).getByRole('button', { name: 'Subscribe with Apple' })).toBeEnabled();
  await page.evaluate(() => { window.phoneStore.next = 'bought'; });
  await plans(page).getByRole('button', { name: 'Subscribe with Apple' }).click();
  await expect(plans(page).getByText(/Free until .* Billed by Apple\./)).toBeVisible();
  await expect(plans(page).getByText('Pro plan')).toBeVisible();
  await expect(plans(page).getByRole('button', { name: /Subscribe/ })).toHaveCount(0);
  expect((await calls(page, 'finish')).length).toBe(1);
  await shot(page, 'held-apple');
  await plans(page).getByRole('button', { name: 'Manage with Apple' }).click();
  await expect.poll(async () => (await calls(page, 'manage')).length).toBe(1);

  const { data } = await (await apiClientFor(E2E_ACCOUNTS.free)).from('user_subscriptions').select('tier, status').single();
  expect(data).toEqual({ tier: 'pro', status: 'trialing' });

  await page.reload();
  await expect(profileChip(page, E2E_ACCOUNTS.free)).toBeVisible();
  await showPlans(page);
  await expect(plans(page).getByText(/Billed by Apple\./)).toBeVisible();
});

test('someone who already has Pro is never offered it again', async ({ page }) => {
  await openPlans(page, E2E_ACCOUNTS.pro);
  await expect(page.locator('[data-setting="plan-current"]')).toContainText('Pro');
  await expect(page.getByRole('button', { name: /Subscribe/ })).toHaveCount(0);
});
