import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url);
const { createBrowserSignIn, readAnswer } = load('../src/electron/browserSignIn.cjs');
const { isFinishPage } = load('../src/electron/sheetSyncConsent.cjs');

function get(address, { host, method = 'GET' } = {}) {
  const url = new URL(address);
  return new Promise((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1', port: url.port, path: url.pathname + url.search, method, agent: false,
      headers: { host: host || url.host },
    }, (response) => {
      let body = '';
      response.on('data', (part) => { body += part; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    request.on('error', reject);
    request.end();
  });
}

function setUp(options = {}) {
  const seen = { opened: [], consents: [], fronts: 0 };
  const signIn = createBrowserSignIn({
    appName: 'Survey',
    isFinishPage,
    openExternal: async (url) => { seen.opened.push(url); },
    onConsent: (finish) => seen.consents.push(finish),
    onAnswer: () => { seen.fronts += 1; },
    ...options,
  });
  return { signIn, seen };
}

test('a sign-in opens in the browser and its code comes back to the app', async () => {
  const { signIn, seen } = setUp();
  const { returnTo } = await signIn.start();
  assert.match(returnTo, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{24}$/);
  const done = signIn.open('https://accounts.example/authorize');
  const answer = await get(`${returnTo}?code=abc-123`);
  assert.equal(answer.status, 200);
  assert.match(answer.body, /Go back to Survey/);
  assert.equal(answer.headers['cache-control'], 'no-store');
  assert.deepEqual(await done, { url: `${returnTo}?code=abc-123` });
  assert.deepEqual(seen, { opened: ['https://accounts.example/authorize'], consents: [], fronts: 1 });
  await assert.rejects(get(`${returnTo}?code=again`), 'the address is closed after one answer');
});

test('only the right address on this computer can answer', async () => {
  const { signIn } = setUp();
  const { returnTo } = await signIn.start();
  let settled = false;
  const done = signIn.open('https://accounts.example/').then((answer) => { settled = true; return answer; });
  const root = new URL(returnTo).origin;
  assert.equal((await get(`${root}/?code=x`)).status, 404);
  assert.equal((await get(`${root}/${'0'.repeat(24)}?code=x`)).status, 404);
  assert.equal((await get(`${returnTo}?code=x`, { host: 'evil.example' })).status, 404);
  assert.equal((await get(`${returnTo}?code=x`, { method: 'POST' })).status, 404);
  assert.equal((await get(returnTo)).status, 200, 'an answer behind # is read by the page');
  assert.equal(settled, false);
  signIn.cancel();
  assert.deepEqual(await done, { cancelled: true });
});

test('a refusal, a cancel, a second start and a long wait all end it', async () => {
  const { signIn } = setUp({ waitMs: 60 });
  let start = await signIn.start();
  let done = signIn.open('https://accounts.example/');
  const page = await get(`${start.returnTo}?error=access_denied&error_description=No`);
  assert.match(page.body, /You are not signed in/);
  assert.match((await done).url, /error=access_denied/);

  await signIn.start();
  done = signIn.open('https://accounts.example/');
  start = await signIn.start();
  assert.deepEqual(await done, { cancelled: true });
  assert.deepEqual(await signIn.open('https://accounts.example/'), { timedOut: true });
  assert.deepEqual(await signIn.open('https://accounts.example/'), { cancelled: true }, 'nothing is waiting');
});

test('a browser that will not open says so', async () => {
  const { signIn } = setUp({ openExternal: async () => { throw new Error('no browser'); } });
  await signIn.start();
  await assert.rejects(signIn.open('https://accounts.example/'), /no browser/);
});

test('a drive page hands over its code, and a refusal goes back to the page that explains it', async () => {
  const { signIn, seen } = setUp();
  const { back } = await signIn.start();
  const [, port, key] = /^(\d+)-([a-f0-9]{24})$/.exec(back);
  assert.equal(await signIn.openConsent('https://accounts.google.com/x'), true);
  const next = 'https://surveytool.app/google-connected.html?provider=msgraph&result=personal&told=1';
  const at = `http://127.0.0.1:${port}/${key}`;
  const refused = await get(`${at}?provider=msgraph&result=personal&next=${encodeURIComponent(next)}`);
  assert.equal(refused.status, 302);
  assert.equal(refused.headers.location, next);
  assert.equal((await get(`${at}?provider=google&result=finish&code=ABCD-EF12`)).status, 200);
  assert.deepEqual(seen.consents, [
    { provider: 'msgraph', result: 'personal', code: null },
    { provider: 'google', result: 'finish', code: 'ABCD-EF12' },
  ]);
  assert.equal(seen.fronts, 1);
  await assert.rejects(get(`${at}?provider=google&result=cancelled`));
});

test('no answer sends the browser to a page that is not Survey’s', () => {
  const read = (query) => readAnswer(new URLSearchParams(query), isFinishPage);
  assert.equal(read('result=cancelled&next=https://evil.example/google-connected.html').next, '');
  assert.equal(read('result=finish&code=<script>'), null);
  assert.equal(read('result=%3Cb%3E'), null);
  assert.equal(read('x=1'), null);
});

// The page on Survey's site (public/google-connected.html) that hands over.
function openFinishPage(search, hash = '') {
  const html = readFileSync(new URL('../public/google-connected.html', import.meta.url), 'utf8');
  const script = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
  const parts = {};
  const part = (id) => (parts[id] ??= { hidden: true, textContent: '', addEventListener() {} });
  const went = [];
  const location = { search, hash, pathname: '/google-connected.html', origin: 'https://surveytool.app', replace: (url) => went.push(url) };
  const window = { addEventListener() {}, close() {} };
  vm.runInNewContext(script, {
    location, window, document: { getElementById: part, title: '' }, history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    URLSearchParams, URL, Date, JSON, setTimeout() {}, setInterval() {}, clearInterval() {}, navigator: {}, encodeURIComponent,
  });
  return { went, parts };
}
const BACK = `49211-${'ab'.repeat(12)}`;

test('the finish page hands a desktop code to the app on this computer', () => {
  const { went, parts } = openFinishPage(`?result=finish&app=desktop&back=${BACK}`, '#code=ABCD-EF12');
  assert.deepEqual(went, [`http://127.0.0.1:49211/${'ab'.repeat(12)}?provider=google&result=finish&code=ABCD-EF12`]);
  assert.equal(parts.code.textContent, 'ABCD-EF12');
  assert.equal(parts.codeBox.hidden, false);
});

test('the finish page tells the app of a refusal once, then explains it', () => {
  const first = openFinishPage(`?provider=msgraph&result=cancelled&app=desktop&back=${BACK}`);
  assert.equal(first.went.length, 1);
  const next = new URL(first.went[0]).searchParams.get('next');
  const second = openFinishPage(new URL(next).search);
  assert.deepEqual(second.went, []);
  assert.equal(second.parts.title.textContent, 'Microsoft was not connected');
});

test('the finish page goes nowhere without a proper address to go back to', () => {
  for (const query of ['?result=finish&app=desktop', '?result=finish&app=desktop&back=evil.example', `?result=finish&back=${BACK}`]) {
    assert.deepEqual(openFinishPage(query, '#code=ABCD-EF12').went, []);
  }
});
