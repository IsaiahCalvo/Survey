// #2561: the web build must never put Microsoft tokens in the database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clearBrowserTokens, readBrowserTokens, saveBrowserTokens } from '../src/services/microsoftBrowserTokens.js';
import { BROWSER_CUSTODY, buildConnectionMarkerRow } from '../src/services/microsoftConnectionMarker.js';

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
    size: () => map.size,
  };
};
const TOKENS = { access_token: 'at', refresh_token: 'rt', id_token: 'it', expires_at: 100 };

test('tokens stay on the device and come back for the same two accounts only', () => {
  const storage = memoryStorage();
  assert.equal(saveBrowserTokens('user-1', 'ms-1', TOKENS, storage), true);
  assert.deepEqual(readBrowserTokens('user-1', 'ms-1', storage), {
    access_token: 'at', refresh_token: 'rt', expires_at: 100,
  });
  assert.equal(readBrowserTokens('user-1', 'ms-2', storage), null);
  // Another Survey account on this device: gone for good.
  assert.equal(readBrowserTokens('user-2', 'ms-1', storage), null);
  assert.equal(storage.size(), 0);
});

test('clearing works, and blocked storage never throws', () => {
  const storage = memoryStorage();
  saveBrowserTokens('user-1', 'ms-1', TOKENS, storage);
  clearBrowserTokens(storage);
  assert.equal(readBrowserTokens('user-1', 'ms-1', storage), null);
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  assert.equal(saveBrowserTokens('user-1', 'ms-1', TOKENS, blocked), false);
  assert.equal(readBrowserTokens('user-1', 'ms-1', blocked), null);
  clearBrowserTokens(blocked);
});

test('the web marker row carries no token, and nothing else writes the row', () => {
  const row = buildConnectionMarkerRow({ userId: 'u', account: { tenantId: 't' }, custody: BROWSER_CUSTODY });
  assert.deepEqual(row.metadata, { tenant_id: 't', token_custody: 'browser' });
  const context = readFileSync(new URL('../src/contexts/MSGraphContext.jsx', import.meta.url), 'utf8');
  for (const [, payload] of context.matchAll(/\.upsert\(\s*([^\n]+)/g)) {
    assert.match(payload, /^buildConnectionMarkerRow\(/);
  }
  assert.doesNotMatch(context, /metadata: \{[^}]*_token:/);
});
