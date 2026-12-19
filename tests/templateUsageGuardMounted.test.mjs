import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { transformWithOxc } from 'vite';

// Exercise the real bounded query, hook and dialogs against deferred replies.
// No database connection or sign-in required.
const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const database = read('hooks/useDatabase.js');
const query = database.slice(database.indexOf('export async function getOtherSurveysUsingTemplate')).split('\n}')[0] + '\n}';
const hook = read('hooks/useTemplateUsage.js').replace(/^import .*$/gm, '');
async function build(name) {
  const component = read('components/' + name + '.jsx').replace(/^import .*$/gm, '');
  const { code } = await transformWithOxc([
    'import { useEffect, useState, useMemo } from ' + JSON.stringify(import.meta.resolve('react')) + ';',
    'import { keyboardControlProps } from ' + JSON.stringify(new URL('../src/utils/keyboardActivation.js', import.meta.url)) + ';',
    'import { COLORS, TYPOGRAPHY, BORDERS } from ' + JSON.stringify(new URL('../src/theme.js', import.meta.url)) + ';',
    'const DialogCard = ({children, footer}) => <section>{children}{footer}</section>;',
    'const showToast = () => {}, isSupabaseAvailable = () => window.available;',
    'const supabase = {from: () => window.query()};',
    query, hook, component,
  ].join('\n'), name + '.jsx', { lang: 'jsx' });
  const js = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  return (await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))).default;
}

const shared = '11111111-1111-4111-a111-111111111111';
const doc = '22222222-2222-4222-a222-222222222222';
const other = '33333333-3333-4333-a333-333333333333';

async function fixture(t, Component) {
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
  const writes = [], reads = [];
  window.available = true;
  window.query = () => {
    const pending = Promise.withResolvers();
    reads.push(pending);
    return {
      select() { return this; },
      eq(key, id) { pending.template = id; return this; },
      limit(n) { assert.equal(n, 100); return this; },
      neq(key, id) { pending.excluded = id; return this; },
      then: pending.promise.then.bind(pending.promise),
    };
  };
  const reply = (index, data, error = null) => act(async () => reads[index].resolve({ data, error }));
  const show = async (props = {}) => {
    await act(async () => root.render(React.createElement(Component, {
      isOpen: true, templateId: shared, templateName: 'Plan', currentSurveyId: doc,
      onConfirm: option => writes.push(option), ...props,
    })));
    const input = document.querySelector('[placeholder="Enter category name..."]');
    if (input) await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, 'Lobby');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  };
  const options = () => [...document.querySelectorAll('[role=radio]')];
  const modify = () => options().find(el => el.textContent.includes('Modify'));
  const copy = () => options().find(el => el !== modify());
  const submit = () => document.querySelector('button.hub-btn--primary');
  const click = el => act(async () => el().click());
  return { show, reply, writes, reads, modify, copy, submit, click };
}

for (const name of ['CreateCategoryModal', 'NewColumnsModal']) {
  const Component = await build(name);
  test(name + ' disallows Modify while loading and after a shared result', async t => {
    const { show, reply, writes, modify, copy, submit, click } = await fixture(t, Component);
    await show();
    await click(modify);
    await click(submit);
    await reply(0, [{ id: other, name: 'Another plan' }]);
    await click(modify);
    await click(submit);
    assert.deepEqual(writes, []);
    assert.equal(modify().getAttribute('aria-disabled'), 'true');
    await click(copy);
    await click(submit);
    assert.deepEqual(writes, ['newTemplate']);
  });

  test(name + ' ignores a late empty result after changing the active survey', async t => {
    const { show, reply, reads, modify, submit, click, writes } = await fixture(t, Component);
    await show();
    await show({ currentSurveyId: other });
    assert.deepEqual(reads.map(r => [r.template, r.excluded]), [[shared, doc], [shared, other]]);
    await reply(1, [{ id: doc, name: 'First plan' }]);
    await reply(0, []);
    await click(modify);
    await click(submit);
    assert.deepEqual(writes, []);
    assert.ok(document.body.textContent.includes('First plan'));
  });

  test(name + ' keeps Save as new available when the cloud check fails', async t => {
    const { show, reply, writes, modify, copy, submit, click } = await fixture(t, Component);
    await show();
    await reply(0, null, new Error('Offline'));
    assert.match(document.body.textContent, /could not check/i);
    await click(modify);
    await click(submit);
    await click(copy);
    await click(submit);
    assert.deepEqual(writes, ['newTemplate']);
  });

  test(name + ' permits verified unshared and local templates and rechecks after reopening', async t => {
    const { show, reply, writes, reads, modify, submit, click } = await fixture(t, Component);
    await show();
    await reply(0, []);
    await click(modify);
    await click(submit);
    await show({ isOpen: false });
    await show();
    await click(modify);
    await click(submit);
    await reply(1, []);
    window.available = false;
    await show({ templateId: other });
    await click(modify);
    await click(submit);
    await show({ templateId: 'tpl-local' });
    await click(modify);
    await click(submit);
    assert.equal(reads.length, 2);
    assert.deepEqual(writes, ['modifyTemplate', 'modifyTemplate']);
  });
}
