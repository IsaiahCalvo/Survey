// KAL-991: a phone's browser is sent to get-app.html; the phone apps, tablets,
// computers, sign-in returns and mail links are not. The switch stays off
// until the owner says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const html = read('index.html');
const script = read('public/phone-gate.js');

function open(address, { app = 'survey', on = 'yes', phone = true, win = {}, shell = null, stored = {}, framed = false } = {}) {
  const url = new URL(address, 'https://survey.kalvoe.com');
  const ticks = [];
  const result = { sentTo: null, wrote: '', stored };
  const location = {
    protocol: url.protocol, hostname: url.hostname, pathname: url.pathname, search: url.search, hash: url.hash,
    replace: (to) => { result.sentTo = to; },
  };
  const window = {
    location,
    navigator: { userAgent: 'Mozilla/5.0 (iPhone)' },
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
  vm.runInNewContext(script, { window, document });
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
  assert.ok(open('/?phoneGate=1', { on: 'no' }).sentTo);
});

test('get-app.html runs no inline script (the page rules block it) and names its app', () => {
  const page = read('public/get-app.html');
  assert.match(page, /<html lang="en" data-app="survey" data-app-store="" data-google-play="">/);
  assert.doesNotMatch(page, /<script>/);
  const saved = read('public/get-app.js');
  for (const [db, stores] of Object.entries({
    'survey-annotation-outbox-v2': "['pending', 'quarantined']",
    'survey-media-uploads': "['queued']",
    'survey-device-files-v1': "['meta']",
    'survey-agent': "['waiting']",
  })) assert.ok(saved.includes(`'${db}': ${stores}`), `${db} counts as unsaved work, as in addressMove.js`);
});
