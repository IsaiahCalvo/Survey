// KAL-1055: a Category moved to another Module on Home takes its marks along when the document opens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { default: useWaitingDevices } = await import('../src/hooks/useWaitingDevices.js');

const templateWith = (home) => ({ id: 't1', modules: ['m1', 'm2'].map((id) => ({ id, categories: id === home ? [{ id: 'c1', name: 'Camera' }] : [] })) });
const mark = { a: { id: 'a', categoryId: 'c1', moduleId: 'm1', name: 'C-1' } };

async function open(props) {
  const root = createRoot(document.getElementById('root'));
  const seen = { writes: 0 };
  function Page({ template, canEdit }) {
    const [markers, setMarkers] = React.useState(mark);
    seen.set = setMarkers;
    seen.stored = markers;
    const write = React.useCallback((next) => { seen.writes += 1; setMarkers(next); }, []);
    seen.shown = useWaitingDevices({ ready: true, canEdit, markers, setMarkers: write, templates: [template], template, projectId: null, documentId: 'd1' });
    return null;
  }
  const draw = (next) => act(async () => { root.render(React.createElement(Page, next)); });
  await draw(props);
  return { seen, draw, close: () => act(async () => root.unmount()) };
}

test('its marks are shown and kept in the new Module', async () => {
  const { seen, close } = await open({ template: templateWith('m2'), canEdit: true });
  assert.equal(seen.shown.a.moduleId, 'm2');
  assert.equal(seen.stored.a.moduleId, 'm2');
  // Someone with an older version of the Template puts it back: shown right here, and not sent to and fro.
  const { writes } = seen;
  await act(async () => { seen.set(mark); });
  assert.equal(seen.shown.a.moduleId, 'm2');
  assert.equal(seen.writes, writes);
  await close();
});

test('someone who can only view sees them there, and nothing is written', async () => {
  const { seen, close } = await open({ template: templateWith('m2'), canEdit: false });
  assert.equal(seen.shown.a.moduleId, 'm2');
  assert.equal(seen.stored.a.moduleId, 'm1');
  assert.equal(seen.writes, 0);
  await close();
});

test('with nothing moved the marks stay the same object', async () => {
  const { seen, close } = await open({ template: templateWith('m1'), canEdit: true });
  assert.equal(seen.shown, seen.stored);
  assert.equal(seen.writes, 0);
  await close();
});
