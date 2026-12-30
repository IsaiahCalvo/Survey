import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { transformWithOxc } from 'vite';

// Exercise the actual panel, including its async callbacks. The client and
// popover shell are local fakes. No provider, database or account is used.
const source = readFileSync(new URL('../src/components/SheetSyncButton.jsx', import.meta.url), 'utf8');
const client = readFileSync(new URL('../src/services/sheetSyncClient.js', import.meta.url), 'utf8');
const { code } = await transformWithOxc([
  'import { useCallback, useEffect, useId, useMemo, useRef, useState } from ' + JSON.stringify(import.meta.resolve('react')) + ';',
  'const Icon = () => null, Spinner = () => null, AnchoredPopover = ({children}) => children;',
  'const useTooltip = () => () => ({}), useBackLayer = () => {}, watchLightPopover = () => () => {}, sheetLayoutInput = () => ({}), readClaim = () => null;',
  'const sheetSyncCall = (...args) => window.call(...args);',
  'const failureWords = (what) => what + ".";',
  'const onSheetPanelRequest = () => () => {}, takeSheetPanelRequest = () => false;',
  client.match(/export const sheetTemplateId = .*;/)[0],
  source.replace(/^import .*$/gm, ''),
].join('\n'), 'SheetSyncButton.jsx', { lang: 'jsx' });
const js = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { default: SheetSyncButton } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));

const status = (title, state = 'paused') => ({
  role: 'owner',
  link: { title, status: state, provider: 'msgraph', conflicts: [], problems: [], removedInSheet: [] },
});

async function fixture(t, phone, reply) {
  const { window } = new JSDOM('<main></main>', { url: 'http://localhost/' });
  const globals = { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const before = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    window.close();
    for (const key in globals) {
      if (before[key]) Object.defineProperty(globalThis, key, before[key]);
      else delete globalThis[key];
    }
  });
  const calls = [];
  window.call = async (action, args) => {
    calls.push([action, args.documentId, args.templateId]);
    return reply(action, args);
  };
  const show = (documentId, supabaseId) => act(async () => root.render(React.createElement(SheetSyncButton, {
    phone, documentId, template: { id: 'local-id', supabaseId },
  })));
  const button = label => [...document.querySelectorAll('button')].find(el =>
    el.textContent.trim() === label || el.getAttribute('aria-label') === label);
  const click = label => act(async () => button(label).click());
  const open = () => act(async () => document.querySelector('[data-sheet-sync-state]').click());
  return { show, calls, button, click, open };
}

for (const phone of [false, true]) {
  test((phone ? 'phone' : 'web') + ' switching templates dismisses the prior workbook confirmation before the next status returns', async t => {
    const gate = Promise.withResolvers();
    const { show, calls, button, click, open } = await fixture(t, phone, (_, args) =>
      args.templateId === 'a' ? status('First') : gate.promise);
    await show('d', 'a');
    await open();
    await click('More');
    await click('Stop syncing…');
    assert.match(document.body.textContent, /First.xlsx/);
    await show('d', 'b');
    assert.ok(!button('Stop syncing'));
    assert.doesNotMatch(document.body.textContent, /First/);
    await act(async () => gate.resolve(status('Second')));
    await open();
    assert.match(document.body.textContent, /Second.xlsx/);
    await click('More');
    await click('Stop syncing…');
    await click('Stop syncing');
    assert.deepEqual(calls.filter(([action]) => action === 'unlink'), [['unlink', 'd', 'b']]);
  });
}

test('a late link response cannot start syncing a different document', async t => {
  const gate = Promise.withResolvers();
  const { show, calls, open } = await fixture(t, false, (_, args) =>
    args.documentId === 'first' ? gate.promise : status('Second'));
  await show('first', 'same');
  await show('second', 'same');
  await act(async () => gate.resolve(status('First', 'active')));
  await open();
  assert.deepEqual(calls.map(([action]) => action), ['status', 'status']);
  assert.match(document.body.textContent, /Second.xlsx/);
  assert.doesNotMatch(document.body.textContent, /First/);
});

test('same document and template keep the confirmation open through a rerender', async t => {
  const { show, calls, click, open, button } = await fixture(t, false, () => status('First'));
  await show('d', 'a');
  await open();
  await click('More');
  await click('Stop syncing…');
  await show('d', 'a');
  assert.ok(button('Keep syncing'));
  await click('Keep syncing');
  assert.deepEqual(calls, [['status', 'd', 'a']]);
});

test('switching documents does not sync the new document based on the previous active link', async t => {
  const gate = Promise.withResolvers();
  const { show, calls } = await fixture(t, true, (_, args) =>
    args.documentId === 'first' ? status('First', 'active') : gate.promise);
  await show('first', 'same');
  await show('second', 'same');
  await act(async () => gate.resolve(status('Second')));
  assert.deepEqual(calls.filter(([action]) => action === 'sync'), [['sync', 'first', 'same']]);
});

test('a first read that failed can be tried again from the card', async t => {
  let answers = 0;
  const { show, calls, click, open, button } = await fixture(t, true, () => {
    answers += 1;
    return answers === 1 ? { error: 'boom' } : status('First');
  });
  await show('d', 'a');
  await open();
  assert.ok(button('Try again'));
  await click('Try again');
  assert.match(document.body.textContent, /First.xlsx/);
  assert.ok(!button('Try again'));
  assert.deepEqual(calls, [['status', 'd', 'a'], ['status', 'd', 'a']]);
});
