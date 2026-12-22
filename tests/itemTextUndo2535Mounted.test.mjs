import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import * as React from 'react';
import { act, createElement as h, useEffect, useRef, useState } from 'react';
import { transformWithOxc } from 'vite';
import { withoutTextFlips } from '../src/utils/searchText.js';

// #2535: the browser's Undo in a saved issue title brought back older text,
// and Enter saved it over a teammate's newer title.
const source = readFileSync(new URL('../src/projectItems/ProjectItemsPanel.jsx', import.meta.url), 'utf8');
const body = source.match(/function CommitText\([\s\S]*?\n\}\n/)[0];
const { code } = await transformWithOxc(`export ${body}`, 'CommitText.jsx', { lang: 'jsx', jsx: { runtime: 'classic' } });
const CommitText = new Function('React', 'useState', 'useRef', 'useEffect', 'useLeaveWarning', 'withoutTextFlips', `${code.replace(/^export \{[^}]*\};?$/m, '').replace(/^export /m, '')}; return CommitText;`)(React, useState, useRef, useEffect, () => {}, withoutTextFlips);

// react-dom reads the page's features as it loads, so the page comes first.
const dom = new JSDOM('<main></main>');
for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
const { createRoot } = await import('react-dom/client');

async function mount(t) {
  const root = createRoot(document.querySelector('main'));
  t.after(() => act(async () => root.unmount()));
  const fx = { saves: [], box: () => document.querySelector('input') };
  fx.show = (value) => act(async () => root.render(h(CommitText, { value, label: 'Summary', onCommit: (v) => fx.saves.push(v) })));
  fx.type = (text) => act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(fx.box(), text);
    fx.box().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  fx.focus = () => act(async () => fx.box().focus());
  fx.blur = () => act(async () => fx.box().blur());
  return fx;
}

test('a saved title gets a fresh box, so the browser has no older text to undo to', async (t) => {
  const fx = await mount(t);
  await fx.show('first');
  const first = fx.box();
  await fx.show('first');
  assert.equal(fx.box(), first, 'the same title keeps its box');
  await fx.focus(); await fx.type('mine'); await fx.blur();
  assert.deepEqual(fx.saves, ['mine']);
  await fx.show('mine');
  assert.notEqual(fx.box(), first);
  const second = fx.box();
  await fx.show('theirs');
  assert.notEqual(fx.box(), second);
  assert.equal(fx.box().value, 'theirs');
});

test('a title clicked into and left alone never saves over a teammate', async (t) => {
  const fx = await mount(t);
  await fx.show('old');
  await fx.focus();
  const typing = fx.box();
  await fx.show('theirs');
  assert.equal(fx.box(), typing, 'the box you are in stays put');
  await fx.blur();
  assert.deepEqual(fx.saves, []);
  assert.equal(fx.box().value, 'theirs');
});
