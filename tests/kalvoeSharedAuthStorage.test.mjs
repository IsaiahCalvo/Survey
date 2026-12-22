import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createKalvoeSharedAuthStorage, KALVOE_AUTH_KEY, LEGACY_AUTH_KEY, watchKalvoeAccount,
} from '../src/utils/kalvoeSharedAuthStorage.js';

test('migrates a legacy session and reads it from another Kal Voe app', () => {
  const cookies = new Map();
  const document = {
    get cookie() { return [...cookies].map(([key, value]) => `${key}=${value}`).join('; '); },
    set cookie(entry) {
      const [pair, age, ...attributes] = entry.split('; ');
      assert.deepEqual(attributes, ['Domain=.kalvoe.com', 'Path=/', 'SameSite=Lax', 'Secure']);
      const [key, value] = pair.split('=');
      if (age === 'Max-Age=0') cookies.delete(key);
      else cookies.set(key, value);
    },
  };
  const session = JSON.stringify({ access_token: 'a'.repeat(3500) });
  const browser = (hostname, data = new Map()) => ({
    location: { hostname }, document,
    localStorage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    },
  });
  const legacy = new Map([[LEGACY_AUTH_KEY, session]]);
  const survey = createKalvoeSharedAuthStorage(browser('survey.kalvoe.com', legacy));
  const plot = createKalvoeSharedAuthStorage(browser('plot.kalvoe.com'));
  const oldSite = createKalvoeSharedAuthStorage(browser('surveytool.app'));
  assert.equal(survey.getItem(KALVOE_AUTH_KEY), session);
  assert.equal(legacy.has(LEGACY_AUTH_KEY), false);
  assert.equal(cookies.size, 2);
  assert.equal(plot.getItem(KALVOE_AUTH_KEY), session);
  assert.equal(oldSite.getItem(KALVOE_AUTH_KEY), null);
  plot.removeItem(KALVOE_AUTH_KEY);
  assert.equal(survey.getItem(KALVOE_AUTH_KEY), null);
});

test('an open Survey tab detects cookie sign-out and account switches across origins', () => {
  for (const nextId of [null, 'new-account']) {
    const key = `${KALVOE_AUTH_KEY}.0`;
    const cookieValue = (id, token) => encodeURIComponent(JSON.stringify({
      user: { id }, access_token: token, refresh_token: 'refresh',
    }));
    let checks = 0;
    let repeat;
    let confirm;
    const document = Object.assign(new EventTarget(), {
      visibilityState: 'visible',
      cookie: `${key}=${cookieValue('first', 'original')}`,
    });
    const browser = Object.assign(new EventTarget(), {
      location: { hostname: 'survey.kalvoe.com' },
      document,
      setInterval(fn) { repeat = fn; return 1; },
      clearInterval() { repeat = undefined; },
      setTimeout(fn, delay) {
        assert.equal(delay, 120);
        assert.equal(confirm, undefined);
        confirm = () => {
          confirm = undefined;
          fn();
        };
        return 2;
      },
      clearTimeout(id) {
        assert.equal(id, 2);
        confirm = undefined;
      },
    });
    const stop = watchKalvoeAccount(browser, () => 'first', () => { checks += 1; });
    document.cookie = `${key}=${cookieValue('first', 'refreshed')}`;
    browser.dispatchEvent(new Event('focus'));
    assert.equal(checks, 0);
    // The first chunk is visible before the rest of the refreshed session.
    document.cookie = `${key}=${cookieValue('first', 'refreshed').slice(0, -8)}`;
    repeat();
    assert.equal(checks, 0);
    document.cookie = `${key}=${cookieValue('first', 'refreshed')}`;
    confirm();
    assert.equal(checks, 0);

    document.cookie = nextId ? `${key}=${cookieValue(nextId, 'changed')}` : '';
    document.visibilityState = 'hidden';
    repeat();
    assert.equal(checks, 0);
    document.visibilityState = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    browser.dispatchEvent(new Event('focus'));
    assert.equal(checks, 0);
    confirm();
    repeat();
    assert.equal(checks, 1);
    assert.equal(confirm, undefined);
    stop();
    assert.equal(repeat, undefined);
  }
});

test('KAL-966: Plot mirrors this file, so it imports nothing and takes the app\'s own old key', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/utils/kalvoeSharedAuthStorage.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\s|\bimport\(|\brequire\(/m);
  const data = new Map([['plot.suite.auth', '{"access_token":"t"}'], [LEGACY_AUTH_KEY, 'survey-old']]);
  const storage = createKalvoeSharedAuthStorage({
    location: { hostname: 'localhost' },
    localStorage: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) },
  }, { legacyKey: 'plot.suite.auth' });
  assert.equal(storage.getItem(KALVOE_AUTH_KEY), '{"access_token":"t"}');
  assert.equal(data.has('plot.suite.auth'), false);
  assert.equal(data.get(LEGACY_AUTH_KEY), 'survey-old', "Survey's own old key is not Plot's to move");
  storage.removeItem(KALVOE_AUTH_KEY);
  assert.equal(data.has(KALVOE_AUTH_KEY), false);
});
