import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createKalvoeSharedAuthStorage, KALVOE_AUTH_KEY, LEGACY_AUTH_KEY,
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
