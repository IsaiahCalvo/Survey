import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { transformWithOxc } from 'vite';

// Keep the modal, filters, row updates and real selection hook. Stub only the
// shell, theme and picker presentation. No PDFs or network are needed.
async function modal(phone) {
  const src = readFileSync(new URL('../src/components/UploadReviewModal.jsx', import.meta.url), 'utf8')
    .replace(/^import .*? from ['"](?:\.\/|\.\.\/(?:Icons|utils|theme)).*$/gm, '')
    .replace(/^import .*\.css';$/gm, '')
    .replace(/from '([^']+)'/g, (_, path) =>
      'from ' + JSON.stringify(path === 'react' ? import.meta.resolve(path) : new URL(path, new URL('../src/components/', import.meta.url)).href));
  const stubs = `
    const DialogCard = ({children,footer}) => <section>{children}{footer}</section>;
    const Spinner = () => null, AppIcon = Spinner;
    const useTooltip = () => () => ({}), Z_INDEX = {}, DIALOG_FIELD_STYLE = {}, DIALOG_LABEL_STYLE = {};
    const isPhoneLayout = () => ${phone};
    const ValueSelect = ({label, value, options, onChange}) => <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(({value,label}) => <option value={value} key={value}>{label}</option>)}
    </select>;`;
  const { code } = await transformWithOxc(stubs + '\n' + src, 'UploadReviewModal.jsx', { lang: 'jsx' });
  const built = code.replaceAll('"react/jsx-runtime"', JSON.stringify(import.meta.resolve('react/jsx-runtime')));
  return (await import('data:text/javascript;base64,' + Buffer.from(built).toString('base64'))).default;
}

for (const phone of [false, true]) {
  test(`upload review: ${phone ? 'phone' : 'desktop'} filters prune hidden picks before bulk edits and removal`, async t => {
    const dom = new JSDOM('<main></main>', { url: 'http://localhost/' });
    const before = Object.getOwnPropertyDescriptors(globalThis);
    const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
    const root = createRoot(document.querySelector('main'));
    t.after(async () => {
      await act(async () => root.unmount());
      dom.window.close();
      for (const key of Object.keys(globals)) {
        if (before[key]) Object.defineProperty(globalThis, key, before[key]);
        else delete globalThis[key];
      }
    });
    const Modal = await modal(phone);
    const valid = { key: 'a', fileIndex: 0, fileName: 'Plan.pdf', name: 'Plan', sheet: 'A-101', revision: 'B', discipline: '' };
    const problem = { ...valid, key: 'b', fileIndex: 1, fileName: 'Two.pdf', name: '', sheet: '' };
    let rows = [valid, problem];
    const update = (next) => {
      rows = next;
      root.render(React.createElement(Modal, { rows, onChange: update }));
    };
    const get = s => document.querySelector(s);
    const click = s => act(async () => get(s).click());
    const filter = key => click('[data-upload-review-show="' + key + '"]');
    await act(async () => update(rows));
    await click('[aria-label="Pick all shown"]');
    await filter('problems');
    assert.equal(get('[data-upload-review-bulk-remove]').textContent, 'Remove 1');
    const chooser = get('[aria-label="Discipline for the picked rows"]');
    await act(async () => {
      chooser.value = 'Interiors';
      chooser.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    assert.deepEqual(rows.map(r => r.discipline), ['', 'Interiors']);
    await filter('all');
    assert.equal(get('[aria-label="Pick Plan"]').checked, false);
    assert.equal(get('[data-upload-review-bulk-remove]').textContent, 'Remove 1');
    await filter('problems');
    await click('[data-upload-review-bulk-remove]');
    assert.deepEqual(rows, [valid]);
    assert.equal(get('[data-upload-review-bulk]'), null);
    assert.equal(get('[aria-label="Pick all shown"]').disabled, true);
    // A new reading can take a picked row out of the current filter as well.
    await act(async () => update([valid, problem]));
    await click('[aria-label="Pick all shown"]');
    await act(async () => update([valid, { ...problem, name: 'Two' }]));
    await filter('all');
    assert.equal(get('[data-upload-review-bulk]'), null);
  });
}
