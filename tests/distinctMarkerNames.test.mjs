// KAL-1051: two people who placed a marker at the same moment both got "Doors 4".
import test from 'node:test';
import assert from 'node:assert/strict';
import { planDistinctNames } from '../src/survey/distinctMarkerNames.js';

const next = (base, siblings) => `${base} ${Math.max(0, ...siblings.map((m) => Number(new RegExp(`^${base} (\\d+)$`, 'i').exec(m.name)?.[1] || 0))) + 1}`;
const both = () => ({
  a: { name: 'Doors 4', categoryId: 'door' },
  b: { name: 'Doors 4', categoryId: 'door' },
  c: { name: 'Doors 4', categoryId: 'window' },
});

test('one of the two gives way at once, the other only if nobody did', () => {
  const mineA = new Map([['a', { name: 'Doors 4' }]]);
  const mineB = new Map([['b', { name: 'Doors 4', itemId: 'i' }]]);
  assert.deepEqual(planDistinctNames(both(), mineB, next, 0), { renames: [{ id: 'b', itemId: 'i', from: 'Doors 4', to: 'Doors 5' }], waitMs: null });
  assert.deepEqual(planDistinctNames(both(), mineA, next, 0), { renames: [], waitMs: 8000 });
  assert.deepEqual(planDistinctNames(both(), mineA, next, 3000), { renames: [], waitMs: 5000 });
  assert.equal(planDistinctNames(both(), mineA, next, 8000).renames[0].to, 'Doors 5');
  const settled = { ...both(), b: { name: 'Doors 5', categoryId: 'door' } };
  assert.deepEqual(planDistinctNames(settled, new Map([['a', { name: 'Doors 4' }]]), next, 9000), { renames: [], waitMs: null });
});

test('a name the person typed since is left alone, and several move to free numbers', () => {
  const mine = new Map([['b', { name: 'Doors 4' }]]);
  planDistinctNames({ ...both(), b: { name: 'Lobby', categoryId: 'door' } }, mine, next, 0);
  assert.equal(mine.size, 0);
  const markers = { a1: { name: 'Doors 1' }, a2: { name: 'Doors 2' }, b1: { name: 'Doors 1' }, b2: { name: 'Doors 2' } };
  const pasted = new Map([['b1', { name: 'Doors 1' }], ['b2', { name: 'Doors 2' }]]);
  assert.deepEqual(planDistinctNames(markers, pasted, next, 0).renames.map((r) => r.to), ['Doors 3', 'Doors 4']);
});
