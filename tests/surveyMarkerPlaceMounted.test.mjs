import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import { transformWithOxc } from 'vite';

const file = new URL('../src/components/SurveyMarkerPlace.jsx', import.meta.url);
const source = readFileSync(file, 'utf8')
  .replace("'react'", JSON.stringify(import.meta.resolve('react')))
  .replace("'../survey/suiteMarkerFields.js'", JSON.stringify(new URL('../survey/suiteMarkerFields.js', file)))
  .replace("import Icon from '../Icons';", 'const Icon = () => null;')
  .replace("import './surveyMarkerPlace.css';", '');
const { code } = await transformWithOxc(source, 'SurveyMarkerPlace.jsx', { lang: 'jsx' });
const jsx = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
const { default: Place } = await import('data:text/javascript;base64,' + Buffer.from(jsx).toString('base64'));

async function fixture(t, variant, canEdit = true, extra = {}) {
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
  const patches = [];
  const marker = { id: 'm', suiteId: 'shared', building: 'HQ', wing: 'East', floor: '1', ...extra };
  await act(async () => root.render(React.createElement(Place, {
    variant, canEdit, marker, onChange: patch => patches.push(patch),
  })));
  const type = async (key, value) => {
    const input = document.querySelector('[data-place-field="' + key + '"] input');
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.equal(input.value, value);
    return input;
  };
  const press = (input, key, isComposing = false) => act(async () => {
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, isComposing }));
  });
  return { patches, marker, type, press };
}

for (const variant of ['desktop', 'phone']) {
  test(variant + ' Escape restores every marker place field without committing on blur', async t => {
    const { patches, marker, type, press } = await fixture(t, variant);
    for (const key of ['building', 'wing', 'floor', 'location']) {
      const input = await type(key, 'Discard me');
      await press(input, 'Escape');
      assert.equal(input.value, marker[key] ?? '');
      assert.ok(document.activeElement !== input);
      assert.deepEqual(patches, []);
    }
    await press(await type('building', '  Annex  '), 'Enter');
    await act(async () => (await type('wing', '')).blur());
    assert.deepEqual(patches, [{ building: 'Annex' }, { wing: null }]);
  });

  test(variant + ' composition keys leave the draft intact for later blur', async t => {
    const { patches, type, press } = await fixture(t, variant);
    const input = await type('location', 'Room 2');
    await press(input, 'Enter', true);
    await press(input, 'Escape', true);
    assert.ok(document.activeElement === input);
    assert.equal(input.value, 'Room 2');
    assert.deepEqual(patches, []);
    await act(async () => input.blur());
    assert.deepEqual(patches, [{ location: 'Room 2' }]);
  });

  test(variant + ' a read-only marker cannot write a place patch', async t => {
    const { patches, type, press } = await fixture(t, variant, false);
    const input = await type('building', 'Annex');
    assert.equal(input.readOnly, true);
    await press(input, 'Enter');
    assert.deepEqual(patches, []);
  });
}

test('a device gone from the walk or the Plot job says so, and only then', async t => {
  const line = () => document.querySelector('.survey-marker-place__gone')?.textContent;
  await t.test('here', async st => { await fixture(st, 'desktop'); assert.equal(line(), undefined); });
  await t.test('walk', async st => { await fixture(st, 'phone', false, { suiteGone: 'walk' }); assert.equal(line(), 'No longer in the walk'); });
  await t.test('job', async st => { await fixture(st, 'desktop', true, { suiteGone: 'job' }); assert.equal(line(), 'No longer in the Plot job'); });
});

for (const variant of ['desktop', 'phone']) {
  test(variant + ' shows the closet, panel and port Plot gave it, as words', async t => {
    await fixture(t, variant, true, { suiteLanding: { closet: 'MDF (Room 101)', panel: 'ACP-1-01', port: '' } });
    const rows = [...document.querySelectorAll('[data-landing-field]')].map(row => row.textContent);
    assert.deepEqual(rows, ['ClosetMDF (Room 101)', 'PanelACP-1-01']);
    assert.equal(document.querySelectorAll('[data-landing-field] input').length, 0);
  });
}

test('a marker with no landing shows no empty rows', async t => {
  await fixture(t, 'desktop', true, { suiteLanding: null });
  assert.equal(document.querySelector('.survey-marker-place__landing'), null);
});
