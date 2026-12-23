// A template edited with no connection was lost on quit: the save on leaving
// failed and the edits lived only in the editor (desktop offline check,
// 2026-12-23). They now stay on the device until a save lands.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clearTemplatesDraft, readTemplatesDraft, writeTemplatesDraft } from '../src/home/templatesDraft.js';

const stored = new Map();
globalThis.localStorage = {
  getItem: (k) => (stored.has(k) ? stored.get(k) : null),
  setItem: (k, v) => stored.set(k, String(v)),
  removeItem: (k) => stored.delete(k),
};
beforeEach(() => stored.clear());

const draft = () => ({
  rich: [{ id: 't1', name: 'Doors' }], roleColors: {}, borderColors: {}, matchFill: {},
  baseline: { t1: 'old' }, bases: new Map([['t1', { rich: { id: 't1', name: 'Door' }, raw: null }]]),
});

test('unsaved edits come back for the same person, with what they started from', () => {
  writeTemplatesDraft('u1', draft());
  const back = readTemplatesDraft('u1');
  assert.equal(back.rich[0].name, 'Doors');
  assert.equal(back.bases.get('t1').rich.name, 'Door');
  assert.equal(readTemplatesDraft('u2'), null);
  assert.equal(readTemplatesDraft(undefined), null);
});

test('an older save that lands never drops a newer save’s copy', () => {
  const first = writeTemplatesDraft('u1', draft());
  const second = writeTemplatesDraft('u1', draft());
  clearTemplatesDraft('u1', first);
  assert.ok(readTemplatesDraft('u1'));
  clearTemplatesDraft('u1', second);
  assert.equal(readTemplatesDraft('u1'), null);
});

test('the editor keeps the copy before each save and opens from it', () => {
  const editor = readFileSync(new URL('../src/home/TemplatesEditor.jsx', import.meta.url), 'utf8');
  const save = editor.slice(editor.indexOf('const handleSaveTemplates ='), editor.indexOf('const handleCancelEdits ='));
  assert.ok(save.indexOf('writeTemplatesDraft(') > 0);
  assert.ok(save.indexOf('writeTemplatesDraft(') < save.indexOf('dispatchTemplatesSave('));
  assert.match(save, /clearTemplatesDraft\(user\?\.id, draftId\)/);
  assert.match(editor, /keptDraft\?\.rich \|\| buildRich/);
});
