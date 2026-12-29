import assert from 'node:assert/strict';
import test from 'node:test';
import { keptListStands } from '../src/home/keptListStands.js';
import { writeLibraryListCache } from '../src/hooks/libraryListCache.js';

const online = { onLine: true };
const box = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

test('a list last seen empty stays open with no internet, so a first template can be made', () => {
  const storage = box();
  writeLibraryListCache('me', 'templates', [], { storage });
  assert.equal(keptListStands('me', 'templates', 'TypeError: Failed to fetch', { storage, navigatorRef: online }), true);
  assert.equal(keptListStands('me', 'templates', 'anything', { storage, navigatorRef: { onLine: false } }), true);
});

test('a list never read here, or refused by the server, still says it could not load', () => {
  const storage = box();
  assert.equal(keptListStands('me', 'templates', 'Failed to fetch', { storage, navigatorRef: online }), false);
  writeLibraryListCache('me', 'templates', [], { storage });
  assert.equal(keptListStands('me', 'templates', 'permission denied for table templates', { storage, navigatorRef: online }), false);
  assert.equal(keptListStands('you', 'templates', 'Failed to fetch', { storage, navigatorRef: online }), false);
});
