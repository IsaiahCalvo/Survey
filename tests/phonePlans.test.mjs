// KAL-1087: the plans page in the iPhone apps: what it sells and to whom, the
// words beside the price, and each way a purchase can end.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as plans from '../src/phonePlans/planRules.js';
import { APPLE_APPS, APPLE_PRODUCTS } from '../supabase/functions/_shared/applePlans.js';
import { suiteReturnUrl } from '../supabase/functions/_shared/suitePlans.js';
import { APP_PRICES, SUITE_PRICE, TRIAL_DAYS } from '../scripts/pricing.mjs';
import { followSurveyStore, hasPhoneStore, makePhoneStore } from '../src/mobile/phoneStore.js';
import { isPlansPageHidden, setPhonePlansOpen, withUpgradeHint } from '../src/utils/accountPlatform.js';
import { proLockPrompt } from '../src/utils/proLock.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const forSale = (app, over = {}) => plans.productIds(app).map((id) => {
  const [, , , choice, cycle] = id.split('.');
  const amount = plans.SITE_PRICES[choice][cycle];
  return { id, amount, currency: 'USD', displayPrice: `$${amount}.00`, trialDays: 7, ...over };
});
const offer = (over = {}) => ({ accountId: 'a1', email: 'a@example.com', confirmed: true, siteButton: true, hadPlan: false, held: null, ...over });
const see = ({ app = 'survey', country = 'USA', list = forSale(app), covered, ...over } = {}) => (
  plans.phonePlansView({ app, country, products: plans.readProducts(app, list), offer: offer(over), covered }));

describe('what is sold', () => {
  it('names the same products and plans as the server', () => {
    for (const app of Object.keys(APPLE_APPS)) {
      assert.equal(plans.PHONE_APPS[app].bundleId, APPLE_APPS[app]);
      for (const choice of plans.CHOICES) {
        for (const cycle of plans.CYCLES) {
          assert.deepEqual(APPLE_PRODUCTS[plans.productId(app, choice, cycle)], { app, plan: plans.planOf(app, choice), cycle });
        }
      }
    }
    assert.equal(Object.keys(APPLE_PRODUCTS).length, Object.keys(APPLE_APPS).flatMap(plans.productIds).length);
  });

  it('has our site’s own prices', () => {
    for (const app of ['survey', 'walkthru']) {
      assert.deepEqual(plans.SITE_PRICES.pro, { monthly: APP_PRICES[app].monthly, yearly: APP_PRICES[app].yearly });
    }
    assert.deepEqual(plans.SITE_PRICES.suite, { ...SUITE_PRICE });
    assert.equal(plans.SITE_TRIAL_DAYS, TRIAL_DAYS);
    assert.equal(suiteReturnUrl(plans.PAID_PAGE), plans.PAID_PAGE);
  });
});

describe('who sees what', () => {
  it('puts our site beside Apple only in the United States', () => {
    assert.deepEqual([see().mode, see().siteButton], ['plans', true]);
    for (const country of ['CAN', 'GBR', '', null]) assert.deepEqual([see({ country }).mode, see({ country }).siteButton], ['plans', false]);
  });
  it('lets the server take our button away', () => assert.equal(see({ siteButton: false }).siteButton, false));
  it('sells nothing at all without every one of Apple’s products', () => {
    assert.equal(see({ list: [] }).mode, 'none');
    assert.equal(see({ list: forSale('survey').slice(1) }).mode, 'none');
    assert.equal(see({ list: forSale('walkthru') }).mode, 'none');
  });
  it('never sells to someone who has a plan', () => {
    for (const source of ['apple', 'stripe']) {
      assert.equal(see({ held: { plan: 'survey', source } }).mode, 'held');
      assert.equal(see({ held: { plan: 'suite', source } }).mode, 'held');
      assert.equal(see({ list: [], held: { plan: 'suite', source } }).mode, 'held');
    }
    assert.equal(see({ covered: true }).mode, 'none');
  });
  it('sells the other app’s owner only this app, and only with Apple', () => {
    const view = see({ held: { plan: 'walkthru', source: 'stripe' } });
    assert.deepEqual([view.mode, view.siteButton], ['app', false]);
  });
  it('waits for a confirmed email', () => assert.equal(see({ confirmed: false }).mode, 'confirm'));
});

describe('the words under the buttons', () => {
  const words = (over, choice = 'pro', cycle = 'monthly') => plans.termsWords(see(over), choice, cycle);
  it('says one price for both ways', () => {
    assert.equal(words(), '7 days free, then $12 a month. The same price both ways. It renews until you cancel.');
    assert.equal(words({}, 'suite', 'yearly'), '7 days free, then $240 a year. The same price both ways. It renews until you cancel.');
  });
  it('says each way’s own when they differ', () => {
    assert.equal(words({ hadPlan: true }), 'On our website: $12 a month. With Apple: 7 days free, then $12 a month. It renews until you cancel.');
    assert.equal(words({ list: forSale('survey', { displayPrice: '$12.99', amount: 12.99 }) }), 'On our website: 7 days free, then $12 a month. With Apple: 7 days free, then $12.99 a month. It renews until you cancel.');
  });
  it('gives Apple’s own price elsewhere', () => {
    assert.equal(words({ country: 'GBR', list: forSale('survey', { displayPrice: '£11.99', currency: 'GBP', trialDays: 0 }) }), '£11.99 a month. It renews until you cancel.');
  });
  it('says what a plan someone has costs next, and who bills it', () => {
    const formatDate = () => 'Jan 31';
    const say = (held) => plans.heldWords({ status: 'active', currentPeriodEnd: 'x', cancelAt: null, source: 'stripe', ...held }, { formatDate });
    assert.equal(say({}), 'Renews Jan 31.');
    assert.equal(say({ source: 'apple' }), 'Renews Jan 31. Billed by Apple.');
    assert.equal(say({ status: 'trialing' }), 'Free until Jan 31, then it renews.');
    assert.equal(say({ cancelAt: 'x', status: 'trialing' }), 'Ends Jan 31.');
    assert.equal(say({ status: 'past_due' }), 'The last payment didn’t go through.');
  });
});

/** A phone and a server that write down what they are asked. */
function pretend({ store: answers = {}, outcomes = ['recorded'], held = null } = {}) {
  const asked = [];
  return {
    asked,
    store: { call: async (method, args) => { asked.push([method, args]); const a = answers[method]; if (a instanceof Error) throw a; return a ?? {}; }, onChange: () => () => {} },
    api: { invoke: async (name, body) => { asked.push([name, body]); if (body.action === 'offer') return { held }; if (outcomes instanceof Error) throw outcomes; return name === 'suite-checkout' ? { url: 'https://checkout.stripe.com/x' } : { outcomes }; }, portal: async () => 'https://billing.stripe.com/x' },
  };
}
const purchase = { id: '77', transaction: 'signed', renewal: 'signedToo' };

describe('buying', () => {
  const buy = (p) => plans.buyWithApple({ app: 'survey', choice: 'pro', cycle: 'monthly', accountId: 'a1', ...p });

  it('buys for the signed-in account, records it, then tells Apple it is done', async () => {
    const p = pretend({ store: { buy: { state: 'bought', purchase } } });
    assert.deepEqual(await buy(p), { done: true });
    assert.deepEqual(p.asked, [
      ['apple-plan', { action: 'offer', app: 'survey' }],
      ['buy', { id: 'com.kalvoe.survey.pro.monthly', account: 'a1' }],
      ['apple-plan', { action: 'record', purchases: [{ transaction: 'signed', renewal: 'signedToo' }] }],
      ['finish', { ids: ['77'] }],
    ]);
  });
  it('says nothing when the person closes Apple’s sheet', async () => {
    const p = pretend({ store: { buy: { state: 'cancelled' } } });
    assert.deepEqual(await buy(p), { cancelled: true });
    assert.equal(p.asked.length, 2);
  });
  it('asks Apple for nothing when they have just paid on our site', async () => {
    for (const plan of ['survey', 'suite']) {
      const p = pretend({ held: { plan, source: 'stripe' } });
      assert.deepEqual(await buy(p), { done: true });
      assert.ok(!p.asked.some(([name]) => name === 'buy'));
    }
    const other = pretend({ store: { buy: { state: 'bought', purchase } }, held: { plan: 'walkthru', source: 'stripe' } });
    assert.deepEqual(await buy(other), { done: true });
    assert.ok(other.asked.some(([name]) => name === 'buy'));
  });
  it('waits for a parent’s yes', async () => assert.deepEqual(await buy(pretend({ store: { buy: { state: 'pending' } } })), { words: plans.BUY_WORDS.pending }));
  it('keeps the purchase with Apple when our server can’t be reached', async () => {
    const p = pretend({ store: { buy: { state: 'bought', purchase } }, outcomes: new Error('Failed to fetch') });
    assert.deepEqual(await buy(p), { words: plans.BUY_WORDS.unsent });
    assert.ok(!p.asked.some(([name]) => name === 'finish'));
  });
  it('has words for every answer the server can give', async () => {
    const answers = [...read('supabase/migrations/20261231230000_kal_1087_apple_plans.sql').matchAll(/(?:return|then|else) '(recorded|unconfirmed|[a-z]+_[a-z]+)'/g)].map((m) => m[1]);
    for (const outcome of new Set([...answers, 'not_ours', 'refused'])) {
      if (outcome === 'recorded') continue;
      const p = pretend({ store: { buy: { state: 'bought', purchase } }, outcomes: [outcome] });
      assert.equal((await buy(p)).words, plans.BUY_WORDS[outcome], outcome);
      assert.equal(p.asked.some(([name]) => name === 'finish'), ['other_account', 'not_ours'].includes(outcome), outcome);
    }
  });
  it('restores, or says there is nothing to', async () => {
    assert.deepEqual(await plans.restorePurchases(pretend({ store: { restore: { purchases: [purchase] } } })), { done: true });
    assert.deepEqual(await plans.restorePurchases(pretend({ store: { restore: { purchases: [] } } })), { words: plans.BUY_WORDS.nothing });
    assert.deepEqual(await plans.restorePurchases(pretend({ store: { restore: { state: 'cancelled' } } })), { cancelled: true });
  });
  it('opens our checkout in the phone’s browser, for the account’s own email', async () => {
    const p = pretend();
    await plans.buyOnSite({ app: 'walkthru', choice: 'pro', cycle: 'yearly', email: 'a@example.com', ...p });
    assert.deepEqual(p.asked, [
      ['suite-checkout', { plan: 'walkthru', cycle: 'yearly', email: 'a@example.com', returnUrl: plans.PAID_PAGE }],
      ['open', { url: 'https://checkout.stripe.com/x' }],
    ]);
  });
  it('manages each plan where it is billed', async () => {
    const p = pretend();
    await plans.managePlan({ held: { source: 'apple' }, ...p });
    await plans.managePlan({ held: { source: 'stripe' }, ...p });
    assert.deepEqual(p.asked, [['manage', undefined], ['open', { url: 'https://billing.stripe.com/x' }]]);
  });
});

describe('Survey’s iPhone app', () => {
  const phone = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios', PluginHeaders: [{ name: 'KalvoeStore' }] } };

  it('has a store only where the app brings one', () => {
    assert.equal(hasPhoneStore(phone), true);
    assert.equal(hasPhoneStore({ Capacitor: { ...phone.Capacitor, PluginHeaders: [] } }), false);
    assert.equal(hasPhoneStore({ Capacitor: { isNativePlatform: () => false, PluginHeaders: phone.Capacitor.PluginHeaders } }), false);
    assert.equal(hasPhoneStore({}), false);
  });

  it('shows See plans and Upgrade only once the App Store has our plans', async () => {
    assert.equal(isPlansPageHidden({}), false);
    assert.equal(isPlansPageHidden(phone), true);
    assert.equal(withUpgradeHint('Full.', 'Upgrade.', phone), 'Full.');
    for (const [products, open] of [[forSale('survey'), true], [[], false]]) {
      const p = pretend({ store: { info: { products }, current: { purchases: [] } } });
      const stop = followSurveyStore({ ...p });
      await new Promise((done) => { setImmediate(done); });
      assert.equal(isPlansPageHidden(phone), !open);
      assert.equal(withUpgradeHint('Full.', 'Upgrade.', phone), open ? 'Full. Upgrade.' : 'Full.');
      stop();
      assert.equal(isPlansPageHidden(phone), true);
    }
    setPhonePlansOpen(false);
    assert.equal(proLockPrompt('excel', { native: true }).showUpgrade, false);
  });

  it('sends what Apple holds at the start and at each change, and reads the plan again', async () => {
    let changed;
    let read = 0;
    const p = pretend({ store: { info: { products: [] }, current: { purchases: [purchase] } } });
    p.store.onChange = (listener) => { changed = listener; return () => { changed = null; }; };
    const stop = followSurveyStore({ ...p, onPlan: () => { read += 1; } });
    await new Promise((done) => { setImmediate(done); });
    await changed();
    assert.equal(p.asked.filter(([name]) => name === 'apple-plan').length, 2);
    assert.equal(read, 2);
    stop();
    assert.equal(changed, null);
  });

  it('asks the plugin in one way, and lets go of it', async () => {
    const asked = [];
    let listener;
    let removed = 0;
    const store = makePhoneStore(async () => ({ plugin: {
      run: async (request) => { asked.push(request); return { ok: 1 }; },
      addListener: async (_, told) => { listener = told; return { remove: () => { removed += 1; } }; },
    } }));
    assert.deepEqual(await store.call('info', { ids: [] }), { ok: 1 });
    assert.deepEqual(asked, [{ method: 'info', args: { ids: [] } }]);
    let heard = 0;
    const stop = store.onChange(() => { heard += 1; });
    await new Promise((done) => { setImmediate(done); });
    listener();
    stop();
    listener();
    await new Promise((done) => { setImmediate(done); });
    assert.deepEqual([heard, removed], [1, 1]);
  });

  it('passes on the server’s own words', async () => {
    const api = plans.plansApi({ functions: { invoke: async () => ({ data: null, error: { message: 'non-2xx', context: { status: 409, json: async () => ({ error: 'You already pay.', code: 'apple_plan' }) } } }) } });
    await assert.rejects(api.invoke('suite-checkout', {}), { message: 'You already pay.', status: 409, code: 'apple_plan' });
  });
});

describe('the native side', () => {
  const swift = read('ios/App/App/KalvoeStore.swift');
  it('answers every question the page asks', () => {
    const js = read('src/phonePlans/planRules.js') + read('src/phonePlans/PhonePlans.jsx') + read('src/mobile/phoneStore.js');
    const asked = new Set([...js.matchAll(/store\.call\('(\w+)'/g)].map((m) => m[1]));
    assert.deepEqual([...asked].sort(), [...swift.matchAll(/case "(\w+)": return/g)].map((m) => m[1]).sort());
  });
  it('is in the app and in its build', () => {
    assert.equal(read('ios/App/App.xcodeproj/project.pbxproj').split('KalvoeStore.swift').length - 1, 6);
    assert.match(read('ios/App/App/AppDelegate.swift'), /registerPluginInstance\(KalvoeStorePlugin\(\)\)/);
    assert.match(read('ios/App/App/AppDelegate.swift'), /let jsName = "KalvoeStore"/);
  });
});

describe('Apple’s rule for the two buttons', () => {
  const css = read('src/phonePlans/PhonePlans.css');
  const page = read('src/phonePlans/PhonePlans.jsx');
  it('gives both the one class and no style of their own', () => {
    assert.equal(page.split('className="phone-plans__buy"').length - 1, 2);
    assert.ok(page.indexOf('Subscribe on our website</') < page.indexOf('Subscribe with Apple</'));
    for (const [selector] of css.matchAll(/[^{}\n]*phone-plans__buy[^{]*(?=\{)/g)) assert.doesNotMatch(selector, /nth|first|last|\+|~|data-/, selector);
    assert.doesNotMatch(css, /phone-plans__pay\s*>/);
  });
});
