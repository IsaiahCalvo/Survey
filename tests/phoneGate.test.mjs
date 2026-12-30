// KAL-991: a phone's browser is sent through get-app.html to the app's store;
// the phone apps, tablets, computers, sign-in returns and mail links are not.
// The switch stays off until the owner says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const html = read('index.html');
const script = read('public/phone-gate.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143.0 Mobile Safari/537.36';
const APP_STORE = 'https://apps.apple.com/app/id1';
const PLAY = 'https://play.google.com/store/apps/details?id=com.kalvoe.survey';
// The gate as it will be once an app is in the stores.
const inStores = (code, { appStore = APP_STORE, googlePlay = PLAY } = {}) => code
  .replaceAll("appStore: ''", `appStore: '${appStore}'`).replaceAll("googlePlay: ''", `googlePlay: '${googlePlay}'`);

function open(address, { app = 'survey', on = 'yes', phone = true, win = {}, shell = null, stored = {}, framed = false, agent = IPHONE, stores = {} } = {}) {
  const url = new URL(address, 'https://survey.kalvoe.com');
  const ticks = [];
  const result = { sentTo: null, wrote: '', stored };
  const location = {
    protocol: url.protocol, hostname: url.hostname, pathname: url.pathname, search: url.search, hash: url.hash,
    replace: (to) => { result.sentTo = to; },
  };
  const window = {
    location,
    navigator: { userAgent: agent },
    matchMedia: () => ({ matches: phone }),
    sessionStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } },
    setInterval: (fn) => ticks.push(fn),
    clearInterval: () => {},
    ...win,
  };
  window.top = framed ? {} : window;
  const document = {
    currentScript: { getAttribute: (name) => ({ 'data-app': app, 'data-on': on })[name] ?? null },
    documentElement: { getAttribute: () => shell },
    write: (text) => { result.wrote += text; },
  };
  vm.runInNewContext(stores ? inStores(script, stores) : script, { window, document });
  result.moveTo = (path) => { Object.assign(location, { pathname: path, search: '', hash: '' }); };
  result.tick = () => ticks.forEach((fn) => fn());
  return result;
}

const carried = (result) => result.sentTo && decodeURIComponent(result.sentTo.split('#')[1]);

test('the page loads the gate first, and it is switched off', () => {
  const tag = html.indexOf('<script src="/phone-gate.js" data-app="survey" data-on="no" vite-ignore></script>');
  assert.ok(tag > 0, 'index.html loads /phone-gate.js, switched off');
  assert.equal(html.indexOf('<script'), tag, 'no other script runs before it');
});

test('off, nothing changes on a phone', () => {
  assert.equal(open('/', { on: 'no' }).sentTo, null);
  assert.equal(open('/invite/abc', { on: 'no' }).sentTo, null);
});

test('on, a phone browser goes to get-app.html with its address after the #', () => {
  for (const address of ['/', '/mobile?mobileNav=tabs', '/invite/abc', '/?docId=d&comment=c']) {
    const result = open(address);
    assert.match(result.sentTo, /^\/get-app\.html#/);
    assert.equal(carried(result), address);
    assert.match(result.wrote, /<plaintext/, 'the app never starts');
  }
});

test('a phone keeps the web until its own store has the app; Plot has no phone app', () => {
  assert.equal(open('/', { stores: null }).sentTo, null, 'no store links yet');
  assert.equal(open('/', { app: 'walkthru', stores: null }).sentTo, null);
  assert.equal(open('/', { stores: { googlePlay: '' }, agent: ANDROID }).sentTo, null, 'only on the App Store');
  assert.ok(open('/', { stores: { googlePlay: '' } }).sentTo);
  assert.equal(open('/', { stores: { appStore: '' } }).sentTo, null, 'only on Google Play');
  assert.ok(open('/', { stores: { appStore: '' }, agent: ANDROID }).sentTo);
  assert.equal(open('/', { agent: 'Mozilla/5.0 (Mobile; KAIOS)' }).sentTo, null, 'a phone with neither store');
  assert.ok(open('/', { app: 'plot', stores: null }).sentTo);
});

test('a guest link keeps its secret out of the address the server sees', () => {
  const result = open('/guest#token=SECRET', { app: 'walkthru' });
  assert.equal(carried(result), '/guest#token=SECRET');
  assert.doesNotMatch(result.sentTo.split('#')[0], /SECRET/);
});

test('computers, tablets, embedded pages, local builds and files always open', () => {
  assert.equal(open('/', { phone: false }).sentTo, null);
  assert.equal(open('/', { framed: true }).sentTo, null);
  assert.equal(open('http://localhost:5173/').sentTo, null);
  assert.equal(open('file:///app/index.html').sentTo, null);
});

test('the phone and desktop apps always open', () => {
  assert.equal(open('/', { win: { ReactNativeWebView: {} } }).sentTo, null);
  assert.equal(open('/', { win: { Capacitor: { isNativePlatform: () => true } } }).sentTo, null);
  assert.equal(open('/', { win: { electronAPI: {} } }).sentTo, null);
  assert.equal(open('/', { win: { __walkthruNativeShell: {} }, app: 'walkthru' }).sentTo, null);
  assert.equal(open('/', { shell: 'expo' }).sentTo, null);
  const first = open('/mobile?mobileNav=tabs&nativeShell=expo');
  assert.equal(first.sentTo, null);
  assert.equal(open('/', { stored: first.stored }).sentTo, null, 'and stay open on the next page');
});

test('sign-in returns, mail links and pages made for a phone open', () => {
  for (const address of ['/?code=a&state=b', '/#access_token=a&type=signup', '/#error=access_denied&error_code=otp_expired',
    '/reset-password', '/sign/token', '/agent-link', '/oauth/consent?authorization_id=x', '/teams']) {
    assert.equal(open(address).sentTo, null, address);
  }
  for (const address of ['/auth/callback?code=a', '/auth/confirm', '/auth/update-password', '/auth?error=Expired', '/privacy']) {
    assert.equal(open(address, { app: 'walkthru' }).sentTo, null, address);
  }
  assert.ok(open('/auth', { app: 'walkthru' }).sentTo, 'signing in to the browser version is over');
  assert.ok(open('/walkthroughs/w?error=x', { app: 'walkthru' }).sentTo);
});

test('a reset that ends by moving into the app is sent on, after two looks', () => {
  const result = open('/reset-password');
  result.tick();
  result.moveTo('/');
  result.tick();
  assert.equal(result.sentTo, null);
  result.tick();
  assert.equal(carried(result), '/');
});

test('a phone with unsaved work can go back in, and ?phoneGate=1 shows the page while it is off', () => {
  assert.equal(open('/', { stored: { 'kalvoe.phoneGate.open': '1' } }).sentTo, null);
  assert.ok(open('/?phoneGate=1', { on: 'no', stores: null }).sentTo);
});

test('get-app.html runs no inline script (the page rules block it) and names its app', () => {
  const page = read('public/get-app.html');
  assert.match(page, /<html lang="en" data-app="survey">/);
  assert.doesNotMatch(page, /<script>/);
  const saved = read('public/get-app.js');
  for (const [db, stores] of Object.entries({
    'survey-annotation-outbox-v2': "['pending', 'quarantined']",
    'survey-media-uploads': "['queued']",
    'survey-device-files-v1': "['meta']",
    'survey-agent': "['waiting']",
  })) assert.ok(saved.includes(`'${db}': ${stores}`), `${db} counts as unsaved work, as in addressMove.js`);
});

// What get-app.html does once it is open.
async function land(target, { app = 'survey', agent = IPHONE, stores = {}, savedKey = null, savedValue = '{"a":1}', touch = 0 } = {}) {
  const result = { sentTo: null };
  const byId = new Map();
  const el = (id) => {
    if (!byId.has(id)) byId.set(id, { id, hidden: id !== 'said', textContent: '', href: '', listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } });
    return byId.get(id);
  };
  const stored = {};
  const location = { protocol: 'https:', hostname: 'survey.kalvoe.com', pathname: '/get-app', search: '', origin: 'https://survey.kalvoe.com',
    hash: `#${encodeURIComponent(target)}`, replace: (to) => { result.sentTo = to; } };
  const timers = [];
  const window = {
    location,
    navigator: { userAgent: agent, maxTouchPoints: touch },
    matchMedia: () => ({ matches: true }),
    localStorage: { length: savedKey ? 1 : 0, key: () => savedKey, getItem: (k) => (k === savedKey ? savedValue : null) },
    sessionStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } },
    indexedDB: { databases: async () => [] },
    addEventListener: () => {},
  };
  window.top = window;
  let ready;
  const document = {
    currentScript: { getAttribute: () => null },
    documentElement: { getAttribute: (name) => (name === 'data-app' ? app : null), setAttribute: () => {} },
    getElementById: el,
    addEventListener: (type, fn) => { ready = fn; },
  };
  const context = { window, document, URL, setTimeout: (fn, ms) => { timers.push({ fn, ms }); } };
  vm.runInNewContext(stores ? inStores(script, stores) : script, context);
  vm.runInNewContext(read('public/get-app.js'), context);
  ready();
  await new Promise((resolve) => { setImmediate(resolve); });
  return Object.assign(result, { el, stored, location, wait: () => timers.filter((t) => t.ms < 3000).forEach((t) => t.fn()) });
}

test('an iPhone without the app goes straight to the App Store; the page shows only if that fails', async () => {
  const page = await land('/invite/abc');
  assert.equal(page.sentTo, APP_STORE);
  assert.equal(page.el('page').hidden, true, 'nothing is shown on the way');
  page.wait();
  assert.equal(page.el('page').hidden, false);
  assert.equal(page.el('store').textContent, 'Open the App Store');
  assert.match(page.el('text').textContent, /tap your link again/);
  assert.equal(page.el('copy').hidden, true);
  const mac = await land('/', { agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', touch: 5 });
  assert.equal(mac.sentTo, APP_STORE, 'an iPhone asking for the desktop site');
});

test('an Android phone opens the app on that link, or Google Play without it', async () => {
  const page = await land('/?docId=d', { agent: ANDROID });
  assert.equal(page.sentTo, `intent://survey.kalvoe.com/?docId=d#Intent;scheme=https;package=com.kalvoe.survey;S.browser_fallback_url=${encodeURIComponent(PLAY)};end`);
  const inside = await land('/', { agent: ANDROID.replace('Pixel 9', 'Pixel 9; wv') });
  assert.equal(inside.sentTo, PLAY, 'a page inside another app');
});

test('work that is only in this browser stops the trip to the store', async () => {
  const page = await land('/', { savedKey: 'survey.templatesDraft.1' });
  assert.equal(page.sentTo, null);
  assert.equal(page.el('page').hidden, false);
  assert.equal(page.el('saved').hidden, false);
  page.el('openSaved').listeners.click();
  assert.equal(page.stored['kalvoe.phoneGate.open'], '1');
  assert.equal(page.location.href, 'https://survey.kalvoe.com/');
});

test('an Issue still waiting to go counts; its kept list alone does not (KAL-1018)', async () => {
  const savedKey = 'survey.projectItems.outbox.v1:me:p1';
  assert.equal((await land('/', { savedKey, savedValue: '{"ops":[{"type":"comment"}],"rows":[]}' })).sentTo, null);
  assert.equal((await land('/', { savedKey, savedValue: '{"ops":[],"rows":[{"id":"a"}]}' })).sentTo, APP_STORE);
});

test('Plot says to use a computer; a preview before the stores says so', async () => {
  const plot = await land('/', { app: 'plot', stores: null });
  assert.equal(plot.sentTo, null);
  assert.equal(plot.el('title').textContent, 'Open Plot on a computer');
  const early = await land('/', { stores: null });
  assert.equal(early.sentTo, null);
  assert.match(early.el('text').textContent, /isn\u2019t in the App Store yet/);
  assert.equal(early.el('copy').hidden, true);
});
