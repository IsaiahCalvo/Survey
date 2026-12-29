// KAL-1051: two people (or two tabs) with no internet each add to the same
// list. Nobody's layer, scale, page turn or space may be lost when they meet.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { META_MAP, getMetaValue, metaKeyChanged, setMetaValue } from '../src/services/annotationDocStore.js';
import { addLayer, normalizeLayerState } from '../src/utils/layers.js';

const copy = (doc) => { const next = new Y.Doc(); Y.applyUpdate(next, Y.encodeStateAsUpdate(doc)); return next; };
const meet = (a, b) => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)); };
// Two copies of a document whose list was saved as one value, by a build before this one.
function apart(key, saved) {
  const doc = new Y.Doc();
  if (saved !== undefined) doc.getMap(META_MAP).set(key, saved);
  return [copy(doc), copy(doc)];
}
function met(key, saved, changeA, changeB) {
  const [a, b] = apart(key, saved);
  setMetaValue(a, key, changeA(getMetaValue(a, key)));
  setMetaValue(b, key, changeB(getMetaValue(b, key)));
  meet(a, b);
  assert.deepEqual(getMetaValue(a, key), getMetaValue(b, key), 'both screens agree');
  return getMetaValue(a, key);
}
const LAYERS = { layers: [{ id: 'default', name: 'Default layer', visible: true }, { id: 'x', name: 'X', visible: true }], pdfOpacity: 1 };

test('two layers added apart both stay, in the same order on both screens', () => {
  const add = (id) => (state) => addLayer(state, { id }).state;
  for (const saved of [undefined, LAYERS]) {
    const layers = met('annotationLayers', saved, add('a'), add('b')).layers;
    assert.deepEqual(layers.map((l) => l.id), saved ? ['default', 'x', 'a', 'b'] : ['default', 'a', 'b']);
    // Both were called "Layer 1": the list still tells them apart.
    const names = normalizeLayerState({ layers }).layers.map((l) => l.name);
    assert.equal(new Set(names).size, names.length);
  }
});

test('a delete on one side holds, and a rename on the other side of another layer holds', () => {
  const layers = met('annotationLayers', { ...LAYERS, layers: [...LAYERS.layers, { id: 'y', name: 'Y', visible: true }] },
    (s) => ({ ...s, layers: s.layers.filter((l) => l.id !== 'x') }),
    (s) => ({ ...s, pdfOpacity: 0.5, layers: s.layers.map((l) => (l.id === 'y' ? { ...l, name: 'Why' } : l)) }));
  assert.deepEqual(layers, { layers: [LAYERS.layers[0], { id: 'y', name: 'Why', visible: true }], pdfOpacity: 0.5 });
});

test('page scales, page turns and spaces changed apart all stay', () => {
  assert.deepEqual(met('measureScales', { all: { r: 1 }, pages: { 1: { r: 2 } } },
    (s) => ({ ...s, pages: { ...s.pages, 2: { r: 3 } } }), (s) => ({ all: { r: 9 }, pages: { ...s.pages, 5: { r: 4 } } })),
  { all: { r: 9 }, pages: { 1: { r: 2 }, 2: { r: 3 }, 5: { r: 4 } } });
  assert.deepEqual(met('pagePresentation', undefined, () => ({ 1: { rotation: 90 } }), () => ({ 3: { rotation: 180 } })),
    { 1: { rotation: 90 }, 3: { rotation: 180 } });
  assert.deepEqual(met('spaces', [{ id: 's', name: 'S' }], (s) => [...s, { id: 'a' }], (s) => [{ ...s[0], name: 'T' }, { id: 'b' }]),
    [{ id: 's', name: 'T' }, { id: 'a' }, { id: 'b' }]);
});

test('two people who each added "Space 2" see two names, the same on both sides', () => {
  const space = (id, name) => ({ id, name });
  assert.deepEqual(met('spaces', [space('s', 'Space 1')], (s) => [...s, space('a', 'Space 2')], (s) => [...s, space('b', 'Space 2'), space('c', 'Space 3')]).map((s) => s.name),
    ['Space 1', 'Space 2', 'Space 4', 'Space 3']);
  assert.deepEqual(met('spaces', undefined, () => [space('a', 'Lobby')], () => [space('b', 'lobby')]).map((s) => s.name), ['Lobby', 'lobby 2']);
});

test('a list keeps the order it was given, whatever moves', () => {
  const doc = new Y.Doc();
  const ids = (list) => list.map((id) => ({ id }));
  for (const order of ['abcd', 'dabc', 'dbc', 'dxbyc', 'cybxd', '', 'zc', 'azbc']) {
    setMetaValue(doc, 'spaces', ids([...order]));
    assert.equal((getMetaValue(doc, 'spaces') || []).map((s) => s.id).join(''), order);
  }
  const before = Y.encodeStateVector(doc);
  assert.equal(setMetaValue(doc, 'spaces', ids([...'azbc'])), false);
  assert.deepEqual(Y.encodeStateVector(doc), before, 'the same list writes nothing');
});

test('nothing is written into a list saved whole until it changes, and only the changed item then', () => {
  const [doc] = apart('annotationLayers', LAYERS);
  assert.deepEqual(getMetaValue(doc, 'annotationLayers'), LAYERS);
  assert.equal(setMetaValue(doc, 'annotationLayers', LAYERS), false);
  const changed = [];
  doc.getMap(META_MAP).observe((event) => changed.push(event.keysChanged));
  setMetaValue(doc, 'annotationLayers', { ...LAYERS, pdfOpacity: 0.2 });
  assert.deepEqual(changed.map((keys) => [...keys]), [['annotationLayers/pdfOpacity']]);
  assert.equal(metaKeyChanged(changed[0], 'annotationLayers'), true);
  assert.equal(metaKeyChanged(changed[0], 'spaces'), false);
});

test('other document values are stored as they were', () => {
  const doc = new Y.Doc();
  setMetaValue(doc, 'callouts', [{ id: 'c' }]);
  assert.deepEqual([...doc.getMap(META_MAP).keys()], ['callouts']);
});
