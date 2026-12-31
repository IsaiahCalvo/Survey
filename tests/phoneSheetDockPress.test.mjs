import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

// KAL-1064: the bar under a phone drawer stays lit. A press on it opened Pages
// over the drawer and left both up.
const source = readFileSync(new URL('../src/mobile/PhoneSheet.jsx', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '');
const rule = readFileSync(new URL('../src/mobile/useDockPress.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace('export ', '');
const { code } = await transformWithOxc(`
  import {createContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from '${import.meta.resolve('react')}';
  import {createPortal} from '${import.meta.resolve('react-dom')}';
  const PhoneSheetSlot = createContext(null);
  const useMoreBelow = () => {}, useBackLayer = () => {}, slideAway = () => {}, drawerRoom = () => {};
  const useSheetFocus = () => () => {};
  const useMobileSheetMotion = (onClose) => ({ sheetProps: {}, requestClose: onClose });
  ${rule}
  ${source}`, 'PhoneSheet.jsx', { lang: 'jsx' });
const built = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { default: PhoneSheet } = await import('data:text/javascript;base64,' + Buffer.from(built).toString('base64'));

async function press(t, locked) {
  const dom = new JSDOM('<main></main>');
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const before = Object.getOwnPropertyDescriptors(globalThis);
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true });
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    for (const name of Object.keys(globals)) {
      if (before[name]) Object.defineProperty(globalThis, name, before[name]);
      else delete globalThis[name];
    }
  });
  const done = [];
  await act(async () => root.render(createElement('div', null,
    createElement('nav', { className: 'mobile-pdf-dock' }, createElement('button', { onClick: () => done.push('Pages') })),
    createElement(PhoneSheet, { open: true, title: 'Page scale', onClose: () => done.push('closed'), locked: locked?.(done) }, 'body'))));
  await act(async () => document.querySelector('.mobile-pdf-dock button').click());
  return done;
}

test('a press on the bar under a drawer closes the drawer and opens its own panel', async (t) => {
  assert.deepEqual(await press(t), ['closed', 'Pages']);
});

test('a recording stops and stays in its drawer, with nothing opened over it', async (t) => {
  assert.deepEqual(await press(t, (done) => () => done.push('stopped')), ['stopped']);
});

test('a drawer that is working keeps its place, alone', async (t) => {
  assert.deepEqual(await press(t, () => true), []);
});
