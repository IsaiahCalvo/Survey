import test from 'node:test';
import assert from 'node:assert/strict';

import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import useLoadAgainWhenBack, { SECOND_TRY_MS } from '../src/hooks/useLoadAgainWhenBack.js';

test('a box that failed asks again when the connection returns, and once more if that was too early', async (t) => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked = [];
  function Box({ failed, name }) {
    useLoadAgainWhenBack(failed, () => asked.push(name));
    return null;
  }
  const root = createRoot(document.getElementById('root'));
  const show = (failed, name) => act(async () => root.render(React.createElement(Box, { failed, name })));
  const online = () => dom.window.dispatchEvent(new dom.window.Event('online'));

  await show(false, 'a');
  online();
  t.mock.timers.tick(SECOND_TRY_MS);
  assert.deepEqual(asked, [], 'nothing failed, nothing to ask');

  await show(true, 'b');
  online();
  assert.deepEqual(asked, ['b']);
  t.mock.timers.tick(SECOND_TRY_MS);
  assert.deepEqual(asked, ['b', 'b'], 'still failed: once more');
  t.mock.timers.tick(SECOND_TRY_MS * 5);
  assert.equal(asked.length, 2, 'and then it waits for the button');

  online();
  await show(false, 'c');
  t.mock.timers.tick(SECOND_TRY_MS);
  assert.equal(asked.length, 3, 'loaded: no second try');

  await show(true, 'd');
  online();
  await act(async () => root.unmount());
  t.mock.timers.tick(SECOND_TRY_MS);
  assert.equal(asked.length, 4, 'closed: no second try');
});
