import test from 'node:test';
import assert from 'node:assert/strict';
import { KeepPlace, engineKeepsPlace, sameOrder } from '../src/home/keepPlace.js';

const items = (...ids) => ids.map((id) => ({ id }));

test('only Safari needs help to keep the line you read in place', () => {
  assert.equal(engineKeepsPlace('Apple Computer, Inc.'), false);
  assert.equal(engineKeepsPlace('Google Inc.'), true);
  assert.equal(engineKeepsPlace(''), true); // Firefox
});

test('rows that come and go keep the order; a new sort does not', () => {
  assert.equal(sameOrder(items(1, 2, 3), items(9, 1, 2, 3)), true);
  assert.equal(sameOrder(items(1, 2, 3), items(1, 3)), true);
  assert.equal(sameOrder(items(1, 2, 3), items(3, 2, 1)), false);
});

test('a file that arrives above moves the scroll by its row; a list at its top stays there', (t) => {
  Object.defineProperty(globalThis, 'navigator', { value: { vendor: 'Apple Computer, Inc.' }, configurable: true });
  t.after(() => { delete globalThis.navigator; });
  let shown = items(1, 2, 3, 4);
  const box = {
    scrollTop: 40, clientHeight: 80,
    getBoundingClientRect: () => ({ top: 0 }),
    querySelectorAll: () => shown.map(({ id }, at) => ({ dataset: { documentId: String(id) }, getBoundingClientRect: () => ({ top: at * 40 - box.scrollTop }) })),
  };
  const before = { items: shown, box: { current: box } };
  const arrive = () => {
    const place = new KeepPlace({ items: items(9, 1, 2, 3, 4), box: { current: box } });
    const spot = place.getSnapshotBeforeUpdate(before);
    shown = place.props.items;
    place.componentDidUpdate(before, null, spot);
    shown = before.items;
  };
  arrive();
  assert.equal(box.scrollTop, 80);
  box.scrollTop = 0;
  arrive();
  assert.equal(box.scrollTop, 0);
});
