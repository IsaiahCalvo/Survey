import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pruneSelection } from '../src/home/documentSelection.js';

const editor = readFileSync(new URL('../src/home/TemplatesEditor.jsx', import.meta.url), 'utf8');
const dialog = editor.slice(editor.indexOf('/* Edit modules modal */'), editor.indexOf('/* Edit modules modal */') + 7200);

test('Edit modules: select all and deselect all operate on the visible module IDs only', () => {
  assert.match(editor, /useVisibleSelection\(visibleMods, modulePicks, setSelMods\)/);
  assert.match(dialog, /allSelected=\{selCount === visibleMods.length && visibleMods.length > 0\}/);
  assert.match(dialog, /onToggleAll=.*new Set\(visibleMods.map\(\(m\) => m.id\)\)/);
  for (const action of ['deleteModules', 'duplicateModules']) {
    assert.ok(dialog.includes(action + '(selMods)'));
  }
  assert.match(editor, /moveModal.kind === 'module' \? selMods : selEntities/);
});

test('clearing a module query cannot reselect targets pruned from a destructive batch', () => {
  const modules = [{ id: 1, name: 'Lobby' }, { id: 2, name: 'Office' }];
  const filtered = modules.filter(m => m.name.toLowerCase().includes('off'));
  const selection = pruneSelection(new Set([1, 2]), filtered.map(m => m.id));
  assert.deepEqual([...selection], [2]);
  assert.deepEqual([...pruneSelection(selection, modules.map(m => m.id))], [2]);
  assert.equal(pruneSelection(selection, []).size, 0);
});
