import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { transformWithOxc } from 'vite';

// Mount the actual dialog and transfer controls without starting the viewer,
// drag library, agent or network. The fixtures supply only their outer shells.
const read = path => readFileSync(new URL('../src/' + path + '.jsx', import.meta.url), 'utf8');
const spaces = read('sidebar/SpacesPanel');
const learned = read('components/AgentLearnedDialog');
const { code } = await transformWithOxc([
  'import React, {useEffect, useState} from ' + JSON.stringify(import.meta.resolve('react')) + ';',
  'const useTooltip = () => () => ({}), Icon = () => null, AnnotationDropdown = () => null, C = {};',
  'const DialogCard = ({ children }) => <section>{children}</section>;',
  learned.slice(learned.indexOf('export default function AgentLearnedDialog')),
  spaces.slice(spaces.indexOf('const TRANSFER_SPACE_MENU_CLASS'), spaces.indexOf('const SpacesPanel =')),
  'export { SpacesTransferPanel };',
].join('\n'), 'ScopeFixtures.jsx', { lang: 'jsx' });
const jsx = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { default: Learned, SpacesTransferPanel } = await import('data:text/javascript;base64,' + Buffer.from(jsx).toString('base64'));

async function fixture(t) {
  const { window } = new JSDOM('<main></main>');
  const globals = { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const before = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    window.close();
    for (const key in globals) {
      if (before[key]) Object.defineProperty(globalThis, key, before[key]);
      else delete globalThis[key];
    }
  });
  const render = (component, props) => act(async () => root.render(React.createElement(component, props)));
  const click = selector => act(async () => document.querySelector(selector).click());
  return { render, click };
}

for (const phone of [true, false]) {
  test((phone ? 'phone' : 'desktop') + ' region transfer never merges pasted page numbers into a new destination', async t => {
    const { render, click } = await fixture(t);
    const actions = [];
    function Host({ numPages }) {
      const [transfer, update] = React.useState({
        sourceSpaceId: 'a', targetSpaceId: 'a', sourcePageId: 2, targetPageId: '2',
      });
      return React.createElement(SpacesTransferPanel, {
        spaces: [{ id: 'a', name: 'Office' }], transfer, numPages,
        onChange: patch => update({ ...transfer, ...patch }),
        onClose: phone ? () => {} : null,
        onMove: () => actions.push(['move', transfer.targetPageId]),
        onCopy: () => actions.push(['copy', transfer.targetPageId]),
      });
    }
    await render(Host, { numPages: 25 });
    const input = document.querySelector('input');
    const type = value => act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const enter = () => act(async () => {
      input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    for (const raw of ['1-3', '1,3', '1.3', '1 3', '1e1', '+3', '0', '2', '26', '']) {
      await type(raw);
      assert.equal(input.value, raw);
      assert.ok(document.querySelector('[aria-label="Move region"]').disabled);
      assert.ok(document.querySelector('[aria-label="Copy region"]').disabled);
      await enter();
    }
    await type('13');
    await render(Host, { numPages: 0 });
    await enter();
    assert.deepEqual(actions, []);
    await render(Host, { numPages: 25 });
    await enter();
    await click('[aria-label="Copy region"]');
    assert.deepEqual(actions, [['move', '13'], ['copy', '13']]);
  });
}

const row = { id: '1', kind: 'name', heard: 'Lobby', means: 'North lobby' };
async function learnedFixture(t, overrides = {}) {
  const { render, click } = await fixture(t);
  const writes = [];
  const store = {
    cached: id => id === 'a' ? [row] : [],
    subscribe: () => () => {},
    list: async id => store.cached(id),
    remove: async (id, key) => writes.push([id, key]),
    restore: async (id, item) => writes.push([id, item]),
    ...overrides,
  };
  const show = (projectId, canEdit = true) => render(Learned, { store, projectId, canEdit });
  await show('a');
  return { show, writes, remove: () => click('.agent-learned__remove'), undo: () => click('.agent-learned__undo-btn') };
}

test('Learned keeps Undo with its original project and row', async t => {
  const { writes, remove, undo } = await learnedFixture(t);
  await remove();
  await undo();
  assert.deepEqual(writes, [['a', '1'], ['a', row]]);
});

test('Learned clears the old row and Undo while another project loads', async t => {
  const { show, remove } = await learnedFixture(t, { list: id => id === 'a' ? Promise.resolve([row]) : new Promise(() => {}) });
  await remove();
  await show('b');
  assert.ok(!document.querySelector('.agent-learned__undo-btn'));
  assert.ok(!document.body.textContent.includes('Lobby'));
});

test('a late removal cannot introduce Undo into a different project', async t => {
  const pending = Promise.withResolvers();
  const { show, remove } = await learnedFixture(t, { remove: () => pending.promise });
  await remove();
  await show('b');
  await act(async () => pending.resolve());
  assert.ok(!document.querySelector('.agent-learned__undo-btn'));
  assert.ok(!document.body.textContent.includes('Lobby'));
});

test('losing edit rights clears Undo and the removal control', async t => {
  const { show, remove } = await learnedFixture(t);
  await remove();
  await show('a', false);
  assert.ok(!document.querySelector('.agent-learned__undo-btn, .agent-learned__remove'));
});
