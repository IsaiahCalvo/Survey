import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { signInTabAnswer, signInTabState } from '../src/home/signInTab.js';
import { microsoftComesBackHere } from '../src/utils/microsoftOAuthRouting.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};
/** What the tab does when Microsoft sends it back to the app's address with `search`. */
const comeBack = (search) => {
  let to = null;
  vm.runInNewContext(read('public/sign-in-answer.js'), {
    URLSearchParams, localStorage: globalThis.localStorage, location: { search, replace: (url) => { to = url; } },
  });
  return to;
};

test('Microsoft in its own tab hands its answer to the window that waits, once', async (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: memory(), configurable: true });
  t.after(() => (before ? Object.defineProperty(globalThis, 'localStorage', before) : delete globalThis.localStorage));

  const state = signInTabState();
  const waiting = signInTabAnswer(state, { everyMs: 5 });
  assert.equal(comeBack(`?code=other&state=${signInTabState()}`), '/google-connected.html?provider=msgraph&result=expired', 'nobody waits for this one');
  assert.equal(localStorage.getItem('kalvoe.sign-in-tab'), null);
  assert.equal(comeBack(`?code=abc&state=${state}`), '/google-connected.html?provider=msgraph&result=connected');
  assert.deepEqual(await waiting, { code: 'abc' });
  assert.equal(localStorage.getItem('kalvoe.sign-in-tab'), null, 'the code is not left behind');

  assert.match(comeBack(`?code=abc&state=${state}`), /result=expired$/, 'the wait is over');
  const no = signInTabState();
  const refused = signInTabAnswer(no, { everyMs: 5 });
  assert.match(comeBack(`?error=access_denied&state=${no}`), /result=cancelled$/);
  assert.deepEqual(await refused, { error: 'access_denied' });

  // Every other way back is left to the app: Survey's own sign-in, a page that left for Microsoft, a plain visit.
  for (const search of ['', '?code=abc', '?code=abc&state=5b1f', '?error=access_denied&state=x', `?state=${state}`]) assert.equal(comeBack(search), null);
});

test('giving up in the window ends the wait', async () => {
  const stop = new AbortController();
  const waiting = signInTabAnswer(signInTabState(), { signal: stop.signal, everyMs: 5 });
  stop.abort();
  assert.equal(await waiting, null);
  assert.equal(await signInTabAnswer(signInTabState(), { signal: stop.signal }), null);
});

test('only a browser tab at an address Microsoft knows signs in this way', () => {
  const at = (href, more = {}) => { const win = { location: new URL(href), ...more }; win.self = win; win.top = win; return win; };
  assert.equal(microsoftComesBackHere(at('https://survey.kalvoe.com/')), true);
  assert.equal(microsoftComesBackHere(at('https://somewhere.example/')), false);
  assert.equal(microsoftComesBackHere(at('https://survey.kalvoe.com/', { electronAPI: {} })), false);
  assert.equal(microsoftComesBackHere({ ...at('https://survey.kalvoe.com/'), top: {} }), false);
});

test('the page hands the answer over before anything of the app runs', () => {
  const html = read('index.html');
  const at = html.indexOf('<script src="/sign-in-answer.js" vite-ignore></script>');
  assert.ok(at > html.indexOf('/phone-gate.js'));
  assert.ok(at < html.indexOf('/rail-paint.js') && at < html.indexOf('type="module"'));
});
