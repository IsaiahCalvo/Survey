// The one Kal Voe sign-in page, accounts.kalvoe.com (KAL-1057).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import {
  accountsUrl, goToAccounts, openAccountsWindow, returnAddress, safeReturnTo, suiteAppAt, usesAccountsPage,
} from '../src/utils/kalvoeAccounts.js';
import { mayGoBackByItself, readAccountsRequest, signInFailureIn, TRIP_WINDOW_MS } from '../src/accounts/accountsRequest.js';
import { onRequest } from '../functions/_middleware.js';

function browserAt(href, extra = {}) {
  const url = new URL(href);
  const went = [];
  const browser = {
    location: { href, protocol: url.protocol, hostname: url.hostname, search: url.search, assign: (to) => went.push(to) },
    navigator: { onLine: true, userAgent: 'Mozilla/5.0 Chrome/140' },
    document: { documentElement: { dataset: {}, getAttribute: () => 'light' } },
    went,
    ...extra,
  };
  browser.top ??= browser;
  return browser;
}

test('every web address of the three apps signs in on the one page', () => {
  for (const host of ['survey', 'survey-nightly', 'walkthru', 'www.walkthru', 'walkthru-nightly', 'plot']) {
    assert.equal(usesAccountsPage(browserAt(`https://${host}.kalvoe.com/`)), true, host);
  }
  assert.equal(suiteAppAt('SURVEY.kalvoe.com'), 'survey');
  assert.equal(suiteAppAt('constructor'), null);
});

test('the desktop and phone apps, Teams, no connection and other addresses keep their own form', () => {
  const survey = 'https://survey.kalvoe.com/';
  const no = [
    browserAt('http://localhost:5173/'), browserAt('https://surveytool.app/'), browserAt('https://accounts.kalvoe.com/'),
    browserAt('https://survey.kalvoe.com.evil.test/'),
    browserAt(survey, { electronAPI: {} }), browserAt(survey, { kalvoeDesktop: {} }), browserAt(survey, { ReactNativeWebView: {} }),
    browserAt(survey, { Capacitor: { isNativePlatform: () => true } }), browserAt(survey, { top: {} }),
    browserAt(survey, { navigator: { onLine: false, userAgent: '' } }),
    browserAt(survey, { navigator: { onLine: true, userAgent: 'x Electron/38.0' } }),
    browserAt(`${survey}?nativeShell=expo`), null,
  ];
  for (const [index, browser] of no.entries()) assert.equal(usesAccountsPage(browser), false, String(index));
});

test('the address to come back to keeps the page and drops one-time sign-in keys', () => {
  assert.equal(returnAddress('https://survey.kalvoe.com/?signin=1&doc=7#p2'), 'https://survey.kalvoe.com/?doc=7#p2');
  assert.equal(returnAddress('https://plot.kalvoe.com/#access_token=a&refresh_token=b'), 'https://plot.kalvoe.com/');
  assert.equal(returnAddress('https://walkthru.kalvoe.com/x?code=0f8fad5b-d9cb-469f-a165-70867728950e'), 'https://walkthru.kalvoe.com/x');
  // An app's own link code and share link are part of the page.
  assert.equal(returnAddress('https://survey.kalvoe.com/agent-link?code=ABCD-1234'), 'https://survey.kalvoe.com/agent-link?code=ABCD-1234');
  assert.equal(returnAddress('https://walkthru.kalvoe.com/s?token=abc'), 'https://walkthru.kalvoe.com/s?token=abc');
});

test('the page sends people back to the three apps and nowhere else', () => {
  assert.equal(safeReturnTo('https://plot.kalvoe.com/?nightly=1'), 'https://plot.kalvoe.com/?nightly=1');
  for (const bad of [
    'https://evil.test/', 'http://plot.kalvoe.com/', 'https://plot.kalvoe.com:8443/', 'https://a:b@plot.kalvoe.com/',
    'https://plot.kalvoe.com.evil.test/', 'https://evil.test/https://plot.kalvoe.com/', '//evil.test', 'javascript:alert(1)',
    'https://accounts.kalvoe.com/', 'https://plot.kalvoe.com\\@evil.test/', '', null, undefined,
  ]) {
    const safe = safeReturnTo(bad);
    assert.ok(safe === null || new URL(safe).hostname === 'plot.kalvoe.com', String(bad));
  }
  assert.equal(safeReturnTo('https://evil.test/'), null);
});

test('an app hands over the page, the theme and what it allows', () => {
  const browser = browserAt('https://survey.kalvoe.com/?signup=1');
  assert.equal(goToAccounts('create', { noAccount: true, company: 'acme.com' }, browser), true);
  const url = new URL(browser.went[0]);
  assert.equal(url.origin + url.pathname, 'https://accounts.kalvoe.com/create-account');
  const request = readAccountsRequest(url);
  assert.deepEqual(request, {
    page: 'create', returnTo: 'https://survey.kalvoe.com/', noAccount: true, company: 'acme.com', reason: '', popup: false,
    app: { id: 'survey', name: 'Survey', home: 'https://survey.kalvoe.com/' },
  });
  assert.equal(url.searchParams.get('theme'), 'light');
  assert.equal(goToAccounts('signIn', {}, browserAt('http://localhost:5173/')), false);
  // "No account" is an app's offer: with nowhere to go back to there is none.
  assert.equal(readAccountsRequest(new URL('https://accounts.kalvoe.com/sign-in?no_account=1&return_to=https://evil.test/')).noAccount, false);
});

test('Settings hands over the sign-in to link, and only Google or Microsoft', () => {
  const browser = browserAt('https://plot.kalvoe.com/?job=7');
  assert.equal(goToAccounts('link', { provider: 'google' }, browser), true);
  const url = new URL(browser.went[0]);
  assert.equal(url.pathname, '/link');
  const request = readAccountsRequest(url);
  assert.deepEqual(request.link, { provider: 'google', problem: '' });
  assert.equal(request.returnTo, 'https://plot.kalvoe.com/?job=7');
  for (const query of ['provider=constructor&return_to=https://plot.kalvoe.com/', 'provider=google&return_to=https://evil.test/', '']) {
    assert.equal(readAccountsRequest(new URL(`https://accounts.kalvoe.com/link?${query}`)).link, undefined, query);
  }
});

test('signing in again opens a small window, or goes there when windows are blocked', () => {
  const opened = [];
  const browser = browserAt('https://survey.kalvoe.com/', { open: (url) => { opened.push(url); return { focus() {} }; } });
  assert.equal(openAccountsWindow(browser), true);
  assert.equal(readAccountsRequest(new URL(opened[0])).popup, true);
  assert.equal(browser.went.length, 0);
  const blocked = browserAt('https://survey.kalvoe.com/', { open: () => null });
  assert.equal(openAccountsWindow(blocked), true);
  assert.match(blocked.went[0], /^https:\/\/accounts\.kalvoe\.com\/sign-in\?/);
  assert.equal(readAccountsRequest(new URL(blocked.went[0])).popup, false);
});

test('an app that keeps sending people back stops the loop', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const go = (now, to = 'https://plot.kalvoe.com/a') => mayGoBackByItself(to, { storage, now });
  assert.deepEqual([go(0), go(1000), go(2000)], [true, true, false]);
  assert.equal(go(2000, 'https://survey.kalvoe.com/'), true);
  assert.equal(go(TRIP_WINDOW_MS + 5000), true);
});

test('a Google or Microsoft sign-in that did not finish says so', () => {
  const at = (tail) => signInFailureIn(new URL(`https://accounts.kalvoe.com/sign-in${tail}`));
  assert.equal(at(''), '');
  assert.match(at('?error=access_denied&error_description=raw+words'), /closed the sign-in/);
  assert.match(at('#error=server_error&error_code=500'), /did not finish/);
  assert.doesNotMatch(at('#error=server_error&error_description=raw+words'), /raw words/);
});

const page = (body) => new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
async function visit(href, method = 'GET') {
  const asked = [];
  const env = { ASSETS: { fetch: async (request) => {
    const { pathname } = new URL(request.url);
    asked.push(pathname);
    if (pathname === '/accounts/') return page('ACCOUNTS');
    if (pathname === '/') return page('SURVEY');
    return new Response('', { status: 404 });
  } } };
  const response = await onRequest({
    request: new Request(href, { method }), env, params: {}, waitUntil() {},
    next: async () => (/\.\w+$/.test(new URL(href).pathname) ? page('FILE') : new Response('', { status: 404 })),
  });
  return { response, asked, body: await response.text() };
}

test('accounts.kalvoe.com serves its page on its own paths and never the Survey app', async () => {
  for (const path of ['/', '/sign-in', '/sign-in/', '/create-account', '/forgot-password', '/reset-password', '/password', '/link', '/security', '/passkey', '/auth/callback']) {
    const { response, body } = await visit(`https://accounts.kalvoe.com${path}?return_to=x`);
    assert.equal(response.status, 200, path);
    assert.equal(body, 'ACCOUNTS', path);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.equal(response.headers.get('referrer-policy'), 'origin');
    assert.ok(response.headers.get('content-security-policy'), path);
  }
  const other = await visit('https://accounts.kalvoe.com/teams');
  assert.equal(other.response.status, 302);
  assert.equal(other.response.headers.get('location'), 'https://accounts.kalvoe.com/');
  assert.equal((await visit('https://accounts.kalvoe.com/accounts-boot.js')).body, 'FILE');
});

test('the page has one address: the copy on an app\'s address goes there', async () => {
  const { response } = await visit('https://survey.kalvoe.com/accounts/?a=1');
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'https://accounts.kalvoe.com/?a=1');
  assert.equal((await visit('https://survey.kalvoe.com/')).body, 'SURVEY');
});

test('a reason is a code with words of the page\'s own, never words from the address', () => {
  const browser = browserAt('https://walkthru.kalvoe.com/walkthrough/1');
  const url = new URL(accountsUrl('signIn', { reason: 'expired' }, browser));
  assert.equal(url.searchParams.get('reason'), 'expired');
  assert.match(readAccountsRequest(url).reason, /sign-in expired\. Sign in again to keep saving/);
  assert.equal(new URL(accountsUrl('signIn', { reason: 'Call this number' }, browser)).searchParams.has('reason'), false);
  assert.equal(readAccountsRequest(new URL('https://accounts.kalvoe.com/sign-in?reason=Call+this+number')).reason, '');
  assert.equal(readAccountsRequest(new URL('https://accounts.kalvoe.com/sign-in?reason=toString')).reason, '');
});

test('a file lost on the way loads the page again twice, then says so', async () => {
  const code = await readFile(new URL('../public/accounts-boot.js', import.meta.url), 'utf8');
  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  let reloads = 0;
  const lose = (sessionStorage, lost = { tagName: 'SCRIPT', type: 'module' }) => {
    const shown = [];
    let onError;
    const element = () => ({ style: {}, setAttribute() {}, addEventListener() {}, children: [], appendChild(child) { this.children.push(child); } });
    vm.runInNewContext(code, {
      window: { localStorage: storage, addEventListener: (type, run) => { onError = run; } },
      document: { documentElement: element(), createElement: element, body: { appendChild: (box) => shown.push(box) } },
      location: { search: '', reload: () => { reloads += 1; } },
      sessionStorage, setTimeout: (run) => run(), URLSearchParams, Date, JSON,
    });
    onError({ target: lost });
    return shown.map((box) => box.children[0].textContent).join();
  };
  assert.equal(lose(storage, { tagName: 'IMG' }), '');
  assert.equal(reloads, 0, 'a lost picture is no reason to load again');
  assert.equal(lose(storage), '');
  assert.equal(lose(storage), '');
  assert.equal(reloads, 2);
  assert.match(lose(storage), /didn’t load\. Check your connection and try again/);
  assert.equal(reloads, 2, 'never a loop');
  assert.match(lose({ getItem() { throw new Error('blocked'); } }), /didn’t load/, 'storage blocked: no loop either');
  assert.equal(reloads, 2);
});
