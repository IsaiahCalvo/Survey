// #2311: someone changed a template while a drawing that uses it stayed open
// (no reload), and Yes on the agent's "add this line?" card saved the open
// copy plus the line over that change. Each change made from the open copy
// now reads the stored row first and writes nothing when it moved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { templateFromStoredRow, templateRowMovedFrom } from '../src/utils/surveyTemplateBinding.js';

const open = {
  id: 'tpl-1', supabaseId: 'row-1', name: 'E2E Doors',
  modules: [{ id: 'm', name: 'Installation', categories: [{ id: 'door', name: 'Door', checklist: [{ id: 'a', text: 'Cables Pulled' }] }] }],
  entities: [],
};
const rowOf = (template, extra = {}) => ({ id: 'row-1', name: template.name, config: { ...JSON.parse(JSON.stringify(template)), ...extra } });

test('the same template as stored has not moved (no false refusals)', () => {
  const { supabaseId: _s, ...config } = open;
  assert.equal(templateRowMovedFrom(open, { id: 'row-1', name: 'E2E Doors', config }), false);
  // sharedFrom and the old ballInCourtEntities spelling don't count.
  assert.equal(templateRowMovedFrom(open, rowOf(open, { sharedFrom: { ownerName: 'A' } })), false);
  const { entities: _e, ...noEntities } = rowOf(open).config;
  assert.equal(templateRowMovedFrom(open, { id: 'row-1', name: 'E2E Doors', config: { ...noEntities, ballInCourtEntities: [] } }), false);
});

test('a line someone else added while the drawing stayed open is a move (the reported case)', () => {
  const changed = JSON.parse(JSON.stringify(open));
  changed.modules[0].categories[0].checklist.push({ id: 'b', text: 'Real change while open' });
  assert.equal(templateRowMovedFrom(open, rowOf(changed)), true);
  const latest = templateFromStoredRow(open, rowOf(changed));
  assert.equal(latest.id, 'tpl-1');
  assert.deepEqual(latest.modules[0].categories[0].checklist.map((l) => l.text), ['Cables Pulled', 'Real change while open']);
});

test('no stored row to read (offline, not shared with me) is not a move', () => {
  assert.equal(templateRowMovedFrom(open, null), false);
  assert.equal(templateRowMovedFrom(open, { id: 'row-1' }), false);
});

test('wiring: every change made from the open copy checks the stored row before it writes', () => {
  const src = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  for (const name of ['handleModifyCurrentTemplate', 'handleAddCategoryToCurrentTemplate', 'handleAddChecklistItemToCurrentTemplate']) {
    const start = src.indexOf(`const ${name} = useCallback(`);
    assert.ok(start > 0, name);
    const body = src.slice(start, src.indexOf('}, [', start));
    const guard = body.indexOf('await storedTemplateMoved(supabaseTemplateId)) return null;');
    assert.ok(guard > 0, `${name} checks the stored row`);
    assert.ok(guard < body.indexOf('setSelectedTemplate(updatedTemplate)'), `${name} checks before it changes the open copy`);
    assert.ok(guard < body.indexOf('await updateSupabaseTemplate('), `${name} checks before it writes`);
  }
});
