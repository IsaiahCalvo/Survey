// KAL-1088: every page of Settings draws, with its rows where the search says
// they are. The pages run as they are; only the server's answers are made up.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';
import { settingsEntries, settingsSections } from '../src/home/settingsSections.js';

const answers = {
  user_subscriptions: { tier: 'pro', status: 'active', stripe_customer_id: 'cus_1', current_period_end: '2027-02-01' },
  document_drive_links: [{ document_id: 'd1', provider: 'msgraph', name: 'Plan.pdf', sync_minutes: 15, sync_off: false, last_pushed_at: '2027-01-01T10:00:00Z' }],
  sheet_sync_links: [{ id: 's1', provider: 'google', title: 'Cameras', file_url: 'https://docs.google.com/x', status: 'active', documents: { name: 'Plan' } }],
  list_connected_agent_links: [{ id: 'a1', agent_name: 'Claude', scopes: ['read', 'write'], allowed_apps: ['survey'] }],
  get_my_organization: { id: 'o1', name: 'Acme', my_role: 'owner', member_count: 2, seat_limit: 3, seats_used: 2, storage_used_bytes: 10, storage_limit_bytes: 100, billing_status: null },
  list_organization_members: [{ user_id: 'u1', email: 'me@acme.test', full_name: 'Me Too', role: 'owner', storage_bytes: 1 }, { user_id: 'u2', email: 'you@acme.test', role: 'owner', storage_bytes: 1 }],
};
const user = { id: 'u1', email: 'me@acme.test', user_metadata: { first_name: 'Me', last_name: 'Too', ai_assistant_consent: { at: 'x' } }, app_metadata: {}, identities: [] };
// One chain for every query: whatever is asked of it, it answers by its table or function.
const query = (name) => {
  const asked = globalThis.settingsTestServer.asked;
  asked.push(name);
  const done = () => (globalThis.settingsTestServer.fails ? { data: null, error: { message: 'PGRST_9 column "x" does not exist' } } : { data: globalThis.settingsTestServer.answers[name] ?? null, error: null, count: 0 });
  const chain = new Proxy(() => {}, { get: (_, key) => (key === 'then' ? (yes, no) => Promise.resolve(done()).then(yes, no) : () => chain) });
  return chain;
};
const security = { password: true, twoStep: false, passkeys: ['Phone'], company: false, identities: [{ provider: 'email' }, { provider: 'google', identity_data: { email: 'me@gmail.test' } }] };

let vite; let dom; let AccountSettings; let AuthContext; let MSGraphContext;
before(async () => {
  dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.matchMedia = (media) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  for (const key of ['HTMLElement', 'Node', 'Element', 'NodeFilter', 'CustomEvent', 'KeyboardEvent', 'MutationObserver', 'DocumentFragment', 'SVGElement', 'localStorage', 'sessionStorage', 'getComputedStyle', 'matchMedia']) globalThis[key] = window[key];
  Object.assign(globalThis, {
    window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    settingsTestServer: { query, answers, asked: [], fails: false, security },
  });
  const fake = {
    supabaseClient: `const q = globalThis.settingsTestServer.query;
      export const supabase = { from: q, rpc: q, functions: { invoke: async () => ({ data: null, error: null }) }, auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} };
      export const isSupabaseAvailable = () => true;
      export const getSupabaseSession = async () => ({ access_token: 't' });
      export const usesSharedKalvoeSignIn = false; export const createPkceSignInClient = () => null; export const isAuthRefreshTokenError = () => false;
      export const clearSupabaseAuthStorage = () => {}; export const recoverSupabaseAuthSession = async () => {}; export const readStartupSession = async () => null; export const getAuthSnapshot = async () => ({});
      export const isSchemaError = () => false; export const isConnectedServicesAvailable = () => true; export const setConnectedServicesAvailable = () => {};`,
  };
  vite = await createServer({
    configFile: false, appType: 'custom', envDir: false, server: { middlewareMode: true, hmr: false }, logLevel: 'error',
    plugins: [{ name: 'made-up-server', enforce: 'pre', load: (id) => (/\/src\/supabaseClient\.js$/.test(id) ? fake.supabaseClient : undefined) }],
  });
  ({ AccountSettings } = await vite.ssrLoadModule('/src/components/AccountSettings.jsx'));
  ({ AuthContext } = await vite.ssrLoadModule('/src/contexts/AuthContext.jsx'));
  ({ MSGraphContext } = await vite.ssrLoadModule('/src/contexts/MSGraphContext.jsx'));
  globalThis.fetch = async (url) => {
    const path = String(url).replace(/^.*\/auth\/v1/, '');
    const now = globalThis.settingsTestServer.security;
    return { ok: true, status: 200, json: async () => (path === '/settings' ? { passkeys_enabled: true } : path === '/passkeys' ? now.passkeys.map((friendly_name) => ({ friendly_name })) : { identities: now.identities, factors: [] }) };
  };
});
after(async () => { await vite?.close(); dom?.window.close(); });

const settle = () => act(async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => { setTimeout(resolve, 5); }); });

async function withSettings({ who = user, initialTab = null, fails = false, company = answers.get_my_organization } = {}, visit) {
  const server = globalThis.settingsTestServer;
  Object.assign(server, { asked: [], fails, answers: { ...answers, get_my_organization: company } });
  localStorage.clear();
  for (const flag of ['default-units', 'guest-links', 'snap-content', 'survey-agent', 'drive-sync-back', 'offline-docs']) localStorage.setItem(`survey.flag.${flag}`, '1');
  const calls = [];
  const noop = (name) => async () => { calls.push(name); };
  const auth = { user: who, isAuthenticated: Boolean(who), tier: 'pro', updateProfile: async (patch) => { calls.push(patch); }, signOut: noop('sign-out'), deleteAccount: noop('delete'), linkGoogleAccount: noop('google'), linkMicrosoftAccount: noop('microsoft'), unlinkIdentityAccount: noop('unlink'), refreshSubscriptionTier: noop('tier') };
  const ms = { isAuthenticated: false, isLoading: false, needsReconnect: false, login: noop('ms'), logout: noop('ms-out') };
  const root = createRoot(document.getElementById('root'));
  const complained = [];
  const error = console.error; console.error = (...words) => { complained.push(words.map(String).join(' ')); };
  try {
    const tree = React.createElement(AuthContext.Provider, { value: auth }, React.createElement(MSGraphContext.Provider, { value: ms }, React.createElement(AccountSettings, { isOpen: true, initialTab, onClose: () => calls.push('close'), onSignIn: () => calls.push('sign-in') })));
    await act(async () => root.render(tree));
    await settle();
    const page = () => document.querySelector('.kvset-page');
    const open = async (id) => { await act(async () => document.querySelector(`.kvset-list [data-section="${id}"]`).click()); await settle(); return page(); };
    await visit({ page, open, calls, complained });
  } finally {
    await act(async () => root.unmount());
    console.error = error;
  }
}

const drawn = (root) => [...root.querySelectorAll('[data-setting]')].map((row) => row.dataset.setting);

test('every setting the search knows is a row on the page it names', async () => {
  const seen = new Map();
  for (const company of [answers.get_my_organization, null]) {
    await withSettings({ company }, async ({ open }) => {
      for (const { id } of settingsSections('survey', { signedIn: true })) {
        const root = await open(id);
        assert.ok(root.querySelector('.kvset-row, .kvset-form'), `${id} draws something`);
        for (const setting of drawn(root)) seen.set(setting, id);
      }
    });
  }
  const settings = settingsEntries('survey', { signedIn: true }).filter((one) => one.kind === 'setting');
  for (const { id, section, label } of settings) assert.equal(seen.get(id), section, `${label} is on its page`);
  const known = new Set(settings.map((one) => one.id));
  for (const id of seen.keys()) assert.ok(known.has(id), `the search knows ${id}`);
});

test('each page has its name once, and no row’s button says its row’s whole name again', async () => {
  await withSettings({}, async ({ open, complained }) => {
    for (const { id, label } of settingsSections('survey', { signedIn: true })) {
      const root = await open(id);
      assert.equal(document.querySelector('.kvset-title').textContent, label);
      for (const heading of root.querySelectorAll('.kvset-heading')) assert.notEqual(heading.textContent, label, label);
      for (const row of root.querySelectorAll('.kvset-row')) {
        const name = row.querySelector('.kvset-name')?.textContent;
        // Sign out is one act with one name.
        for (const button of row.querySelectorAll('.kvset-btn')) if (name !== 'Sign out') assert.notEqual(button.textContent, name, `${id}: ${name}`);
      }
      // A control always has a name.
      for (const control of root.querySelectorAll('button, select, input, a')) {
        const named = control.textContent.trim() || control.getAttribute('aria-label') || control.getAttribute('aria-labelledby') || control.closest('label') || root.querySelector(`label[for="${control.id || '-'}"]`) || control.hidden;
        assert.ok(named, `${id}: ${control.outerHTML.slice(0, 120)}`);
      }
      assert.doesNotMatch(root.textContent, /undefined|null|NaN|\[object/, id);
    }
    assert.deepEqual(complained, [], 'React has nothing to say');
  });
});

test('with no account: Account is a Sign in card, and no page asks the server for a person’s things', async () => {
  await withSettings({ who: null }, async ({ open, page, calls }) => {
    assert.deepEqual([...document.querySelectorAll('.kvset-list [data-section]')].map((one) => one.dataset.section), ['account', 'general', 'annotations', 'connected-services', 'privacy', 'help']);
    assert.match(page().textContent, /^Not signed in/);
    for (const id of ['general', 'annotations', 'connected-services', 'privacy', 'help']) assert.ok((await open(id)).children.length, id);
    assert.deepEqual(globalThis.settingsTestServer.asked, []);
    await act(async () => (await open('account')).querySelector('.kvset-btn').click());
    assert.deepEqual(calls, ['close', 'sign-in']);
  });
});

test('a server that fails says so in plain words with Try again, on every page that reads it', async () => {
  await withSettings({ fails: true }, async ({ open }) => {
    for (const [id, cards] of [['plan', 1], ['connected-services', 3], ['company', 1]]) {
      const root = await open(id);
      assert.doesNotMatch(root.textContent, /PGRST|column "x"/, id);
      const again = [...root.querySelectorAll('.kvset-btn')].filter((button) => button.textContent === 'Try again');
      assert.ok(again.length >= cards, `${id}: ${again.length} Try again`);
      // Never "none yet" or "start a company" over a failed read.
      assert.doesNotMatch(root.textContent, /None yet|Start a company/, id);
    }
  });
});

test('an email switch saves on the account at once', async () => {
  await withSettings({ initialTab: 'notifications' }, async ({ page, calls }) => {
    const sw = page().querySelector('[data-setting="email-mentions"] [role="switch"]');
    assert.equal(sw.getAttribute('aria-checked'), 'true');
    await act(async () => sw.click());
    assert.equal(sw.getAttribute('aria-checked'), 'false');
    assert.deepEqual(calls, [{ email_off: ['mentions'] }]);
  });
});

test('Delete account asks twice before it does anything', async () => {
  await withSettings({}, async ({ page, calls }) => {
    await act(async () => page().querySelector('[data-setting="delete-account"] .kvset-btn').click());
    const box = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].find((one) => one.getAttribute('aria-label') !== 'Settings');
    assert.match(box().textContent, /Type DELETE to continue/);
    assert.deepEqual(calls, []);
  });
});

test('See plans, from inside Settings, goes to Plan and billing', async () => {
  await withSettings({ initialTab: 'connected-services' }, async () => {
    await act(async () => window.dispatchEvent(new window.CustomEvent('survey:open-settings', { detail: { tab: 'subscription' } })));
    await settle();
    assert.equal(document.querySelector('.kvset-title').textContent, 'Plan and billing');
  });
});
