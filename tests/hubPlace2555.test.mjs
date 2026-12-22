// #2555: F5 on an open project (or one of its issues) landed on the first
// project of the list. The open place is kept per browser tab and account.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readHubPlace, saveHubPlace } from '../src/home/hubPlace.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

test('the open project, list and issue come back for the same person only', () => {
  const store = memory();
  assert.equal(readHubPlace('u1', store), null);
  saveHubPlace('u1', { projectId: 'p2', list: 'issue', itemId: 'i9' }, store);
  assert.deepEqual(readHubPlace('u1', store), { projectId: 'p2', list: 'issue', itemId: 'i9' });
  assert.equal(readHubPlace('u2', store), null, 'another account starts fresh');
  assert.equal(readHubPlace(null, store), null);
  saveHubPlace('u1', { projectId: null }, store);
  assert.equal(readHubPlace('u1', store).projectId, 'p2', 'no open project never wipes the place');
});

test('bad or blocked storage never throws', () => {
  assert.equal(readHubPlace('u1', { getItem: () => '{nope' }), null);
  assert.equal(readHubPlace('u1', { getItem: () => { throw new Error('blocked'); } }), null);
  assert.doesNotThrow(() => saveHubPlace('u1', { projectId: 'p' }, { setItem: () => { throw new Error('full'); } }));
});

test('the project list starts from it, and only while that project is still listed', () => {
  const tree = read('src/home/ProjectsFolderTree.jsx');
  assert.match(tree, /place && projects\.some\(\(p\) => p\.id === place\.projectId\) \? place : null/);
  assert.match(tree, /useState\(placeOnLoad\?\.projectId \?\? projects\[0\]\?\.id \?\? null\)/);
  assert.match(read('src/projectItems/ProjectItemsPanel.jsx'), /onShownItemChange\?\.\(openId\)/);
});
