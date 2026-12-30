import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newestTemplatesFirst, stampNewTemplates } from '../src/services/templateMadeOrder.js';

const shown = (list) => [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).map((t) => t.id);

test('templates saved together keep the order the list shows them in', () => {
  const list = [{ id: 'c' }, { id: 'a' }, { id: 'b' }, { id: 'old', supabaseId: 's', createdAt: '2026-12-01T00:00:00.000Z' }];
  assert.deepEqual(shown(stampNewTemplates(list, Date.parse('2026-12-30T09:00:00Z'))), ['c', 'a', 'b', 'old']);
});

test('a clock that runs behind still puts a new template on top', () => {
  const list = [{ id: 'new' }, { id: 'old', supabaseId: 's', createdAt: '2026-12-30T09:00:00.000Z' }];
  assert.deepEqual(shown(stampNewTemplates(list, Date.parse('2026-12-29T00:00:00Z'))), ['new', 'old']);
});

test('saved templates are left as they are', () => {
  const list = [{ id: 'a', supabaseId: 's' }, { id: 'b', createdAt: '2026-12-30T09:00:00.000Z' }];
  assert.equal(stampNewTemplates(list), list);
});

test('Home stamps them on the way to the account', () => {
  const src = readFileSync(new URL('../src/Dashboard.jsx', import.meta.url), 'utf8');
  assert.match(src, /linkTemplatesForSave\(stampNewTemplates\(nextTemplates\)/);
});

test('rows made in one save come back in the same order after the save and after a reload', () => {
  const row = (id, createdAt) => ({ id, created_at: '2026-12-30T09:00:00.114968+00:00', config: createdAt ? { createdAt } : {} });
  const rows = [row('z', '2026-12-30T09:00:03.000Z'), row('b'), row('m', '2026-12-30T09:00:02.000Z'), row('a')];
  const order = (list) => newestTemplatesFirst(list).map((r) => r.id).join('');
  assert.equal(order(rows), 'zmab');
  assert.equal(order([...rows].reverse()), 'zmab');
  const hook = readFileSync(new URL('../src/hooks/useDatabase.js', import.meta.url), 'utf8');
  assert.equal(hook.match(/ownRows = newestTemplatesFirst\(/g)?.length, 2);
});
