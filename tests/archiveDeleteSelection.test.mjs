import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { archiveDeleteSummary, sameArchiveTargets } from '../src/home/archiveDeleteSelection.js';
import { normalizeDocumentItem, normalizeProjectItem, normalizeTemplateItem } from '../src/services/archiveContract.js';
import { visibleArchiveItems, resolveSelection } from '../src/home/archiveScreenModel.js';
import { pruneSelection } from '../src/home/documentSelection.js';

const doc = normalizeDocumentItem({ id: 'front', name: 'Front' });
const project = normalizeProjectItem({ id: 'hall', name: 'Hall' }, [{ id: 'first' }, { id: 'second' }]);
const template = normalizeTemplateItem({ id: 'default', name: 'Default' });
const items = [doc, project, template];

test('the permanent delete confirmation includes project files, without counting templates as files', () => {
  assert.match(archiveDeleteSummary([{ ...project, children: [] }]), /all archived files in this project/);
  assert.equal(archiveDeleteSummary([doc]), 'Delete 1 file?');
  assert.equal(archiveDeleteSummary([template]), 'Delete 1 template?');
  assert.equal(archiveDeleteSummary(items), 'Delete 1 project, 1 template and 1 file? This also deletes all archived files in this project, including files archived separately.');
});

test('sorting is safe, but replaced, re-archived, missing or changed project files require a fresh confirmation', () => {
  assert.ok(sameArchiveTargets(items, [...items].reverse()));
  assert.ok(sameArchiveTargets(items, [doc, { ...project, children: [...project.children].reverse() }, template]));
  for (const next of [
    [doc, project],
    [doc, project, { ...template, id: 'replacement' }],
    [doc, { ...project, archivedAt: '2026-02-01' }, template],
    [doc, { ...project, archiveGroupId: 'new' }, template],
    [doc, { ...project, children: [{ ...project.children[0], id: 'new' }, project.children[1]] }, template],
  ]) assert.equal(sameArchiveTargets(items, next), false);
});

test('clearing search or a type filter cannot restore previous destructive targets', () => {
  for (const filter of [{ search: 'Front' }, { filter: 'document' }]) {
    const picked = new Set(items.map((row) => row.id));
    const filtered = visibleArchiveItems(items, filter);
    const visible = pruneSelection(picked, filtered.map((row) => row.id));
    assert.deepEqual(resolveSelection(items, visible), [doc]);
  }
  const source = readFileSync(new URL('../src/home/ArchiveScreen.jsx', import.meta.url), 'utf8');
  assert.match(source, /useVisibleProjectSelection\(rows, archivePicks, setSelectedIds\)/);
  assert.match(source, /setConfirmDelete\(selectedItems\)/);
  assert.match(source, /!sameArchiveTargets\(confirmDelete, selectedItems\)/);
  assert.match(source, /archiveDeleteSummary\(confirmDelete\)/);
});
