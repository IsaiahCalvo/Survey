// KAL-918: an outside agent builds a Survey template without guessing.
// Lines keep their answer type (kind, or answer_kind as the read tools call
// it), the template takes its own answer set, and dry_run saves nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WORKSPACE_AGENT_TOOLS } from '../supabase/functions/_shared/workspaceAgentSpec.js';
import { templatePatch, validateWorkspaceInput } from '../supabase/functions/_shared/workspaceAgentInputs.js';
import { createWorkspaceTemplate, updateWorkspaceTemplate } from '../supabase/functions/_shared/workspaceAgentData.js';
import { itemAnswerFields } from '../supabase/functions/_shared/kitShape.js';

const userId = '00000000-0000-4000-8000-000000000005';
const templateId = '00000000-0000-4000-8000-000000000007';
const stamp = '2026-12-08T15:00:00.000Z';
const schema = (name) => WORKSPACE_AGENT_TOOLS.find((tool) => tool.name === name).inputSchema;
const tree = (checklist) => ({ name: 'Doors', modules: [{ name: 'Security', categories: [{ name: 'Door', checklist }] }] });
const linesOf = (patch) => patch.modules[0].categories[0].checklist;
const counter = () => { let n = 0; return () => ++n; };

function fakeDb({ canSave = true } = {}) {
  const templates = [{
    id: templateId, name: 'Doors', user_id: userId, updated_at: stamp, user_archived_at: null,
    config: { modules: [{ id: 'mod-1', name: 'Security', categories: [] }], entities: [], linkedExcelPath: '/x.xlsx' },
  }];
  const writes = [];
  return {
    templates, writes,
    async rpc(name) {
      if (name === 'has_feature_access') return { data: canSave };
      throw new Error(`Unexpected RPC ${name}`);
    },
    from() {
      const filters = [];
      let write;
      const rows = () => {
        let matching = templates.filter((row) => filters.every((f) => f(row)));
        if (write?.kind === 'insert') {
          const row = { id: crypto.randomUUID(), updated_at: stamp, user_archived_at: null, ...write.row };
          templates.push(row);
          matching = [row];
        } else if (write?.kind === 'update') {
          matching = matching.map((row) => Object.assign(row, write.row));
        }
        return matching.map((row) => ({ ...row }));
      };
      const q = {
        select() { return q; },
        eq(key, value) { filters.push((row) => row[key] === value); return q; },
        is(key, value) { filters.push((row) => (row[key] ?? null) === value); return q; },
        insert(row) { write = { kind: 'insert', row }; writes.push(write); return q; },
        update(row) { write = { kind: 'update', row }; writes.push(write); return q; },
        async single() { return q.maybeSingle(); },
        async maybeSingle() { return { data: rows()[0] ?? null, error: null }; },
      };
      return q;
    },
  };
}

test('a line copied from get_survey_context keeps its answer type: answer_kind is saved as kind', () => {
  const input = tree([
    { text: 'Frame gap', answer_kind: 'number', unit: 'in', min: 0, max: 2 },
    { text: 'Hardware condition', kind: 'score', scale: 10, issueAt: 4 },
    'Closer works',
  ]);
  validateWorkspaceInput(schema('create_template'), input);
  const lines = linesOf(templatePatch(input, counter()));
  assert.deepEqual(lines[0], { id: 'item-3', text: 'Frame gap', kind: 'number', unit: 'in', min: 0, max: 2 });
  assert.equal('answer_kind' in lines[0], false);
  assert.deepEqual(lines[1], { id: 'item-4', text: 'Hardware condition', kind: 'score', scale: 10, issueAt: 4 });
  assert.deepEqual(lines[2], { id: 'item-5', text: 'Closer works' });
  // Each saved line is exactly what the template editor would save.
  for (const line of lines) {
    const { id: _id, text: _text, ...answer } = line;
    assert.deepEqual(answer, itemAnswerFields(line));
  }
});

test('an unknown kind, two different kinds or bad options are refused with words the agent can act on', () => {
  assert.throws(() => validateWorkspaceInput(schema('create_template'), tree([{ text: 'Gap', kind: 'yesno' }])),
    /must be one of: choice, text, number/);
  // Legacy keys skip the schema's detail, so templatePatch checks the line too.
  assert.throws(() => templatePatch({ name: 'x', spaces: [{ name: 'S', cats: [{ name: 'C', items: [{ text: 'Gap', kind: 'yesno' }] }] }] }),
    /"Gap" has kind "yesno"\. Use one of: choice, text/);
  assert.throws(() => templatePatch(tree([{ text: 'Gap', kind: 'text', answer_kind: 'number' }])), /Give one/);
  assert.throws(() => templatePatch(tree([{ text: 'Damage', kind: 'many', options: [{ value: 'Rust' }] }])),
    /"Damage" options: .*tone must be good, bad or neutral/);
  assert.throws(() => templatePatch({ name: 'x', spaces: [{ cats: [] }] }), /Every module needs a name/);
});

test('settings that do not fit a line are left out and reported as warnings, never kept silently', () => {
  const warnings = [];
  const lines = linesOf(templatePatch(tree([
    { text: 'Notes', kind: 'text', unit: 'ft' },
    { text: 'Rating', kind: 'score', issueAt: 5 },
    { text: 'Doors counted', kind: 'count', min: 3, max: 1 },
  ]), counter(), warnings));
  assert.deepEqual(lines[0], { id: 'item-3', text: 'Notes', kind: 'text' });
  assert.deepEqual(lines[1], { id: 'item-4', text: 'Rating', kind: 'score', scale: 5 });
  assert.deepEqual(lines[2], { id: 'item-5', text: 'Doors counted', kind: 'count', min: 3 });
  assert.deepEqual(warnings, [
    'Left out unit on "Notes": it does not fit a text line or is out of range.',
    'Left out issueAt on "Rating": it does not fit a score line or is out of range.',
    'Left out max on "Doors counted": it does not fit a count line or is out of range.',
  ]);
});

test('the template takes its own answer set, checked the way the app checks one', () => {
  const answerSet = [{ value: 'Pass', tone: 'good' }, { value: 'Fail', tone: 'bad', means: ' Needs a fix ' }, { value: 'N/A', tone: 'neutral' }];
  validateWorkspaceInput(schema('create_template'), { name: 'x', answer_set: answerSet });
  assert.deepEqual(templatePatch({ name: 'x', answer_set: answerSet }).answerSet, [
    { value: 'Pass', tone: 'good' }, { value: 'Fail', tone: 'bad', means: 'Needs a fix' }, { value: 'N/A', tone: 'neutral' },
  ]);
  assert.throws(() => validateWorkspaceInput(schema('create_template'), { name: 'x', answer_set: [{ value: 'Pass', tone: 'great' }] }),
    /must be one of: good, bad, neutral/);
  assert.throws(() => templatePatch({ name: 'x', answer_set: [{ value: 'Pass', tone: 'good' }, { value: 'Pass', tone: 'bad' }] }),
    /answer_set: .*repeated/);
  assert.throws(() => templatePatch({ name: 'x', answer_set: [] }), /answer_set: answer set needs at least 1 answer/);
});

test('create_template with dry_run returns the template as it would be saved and saves nothing', async () => {
  const db = fakeDb();
  const preview = await createWorkspaceTemplate(db, userId, {
    ...tree([{ text: 'Notes', kind: 'text', unit: 'ft' }]), answer_set: [{ value: 'OK', tone: 'good' }], dry_run: true,
  });
  assert.equal(preview.dry_run, true);
  assert.equal(preview.saved, false);
  assert.equal(preview.id, null);
  assert.equal(preview.config.modules[0].categories[0].checklist[0].kind, 'text');
  assert.deepEqual(preview.config.answerSet, [{ value: 'OK', tone: 'good' }]);
  assert.equal(preview.config.dry_run, undefined);
  assert.equal(preview.warnings.length, 1);
  assert.equal(db.writes.length, 0);
  assert.equal(db.templates.length, 1);

  const saved = await createWorkspaceTemplate(db, userId, { ...tree(['Closer works']), answer_set: [{ value: 'OK', tone: 'good' }] });
  assert.equal(saved.dry_run, undefined);
  assert.equal(saved.warnings, undefined);
  assert.deepEqual(saved.config.answerSet, [{ value: 'OK', tone: 'good' }]);
  assert.equal(db.templates.length, 2);
  // The plan check still runs on a dry run, so the agent learns it needs Pro.
  await assert.rejects(createWorkspaceTemplate(fakeDb({ canSave: false }), userId, { name: 'x', dry_run: true }), /Pro plan/);
});

test('update_template with dry_run checks the version and saves nothing; a real update keeps other settings', async () => {
  const db = fakeDb();
  const preview = await updateWorkspaceTemplate(db, userId, {
    template_id: templateId, expected_updated_at: stamp, answer_set: [{ value: 'Done', tone: 'good' }], dry_run: true,
  });
  assert.equal(preview.saved, false);
  assert.deepEqual(preview.config.answerSet, [{ value: 'Done', tone: 'good' }]);
  assert.equal(preview.config.modules[0].id, 'mod-1');
  assert.equal(preview.config.linkedExcelPath, undefined);
  assert.equal(db.writes.length, 0);
  assert.equal(db.templates[0].config.answerSet, undefined);
  await assert.rejects(updateWorkspaceTemplate(db, userId, {
    template_id: templateId, expected_updated_at: '2026-01-01T00:00:00.000Z', name: 'Stale', dry_run: true,
  }), /changed/);

  const saved = await updateWorkspaceTemplate(db, userId, { template_id: templateId, expected_updated_at: stamp, answer_set: [{ value: 'Done', tone: 'good' }] });
  assert.deepEqual(saved.config.answerSet, [{ value: 'Done', tone: 'good' }]);
  assert.equal(db.templates[0].config.linkedExcelPath, '/x.xlsx');
  await assert.rejects(updateWorkspaceTemplate(db, userId, { template_id: templateId, expected_updated_at: stamp }), /answer_set/);
});

test('the create_template schema stays small: the line format is written out once, legacy keys point at it', () => {
  const create = JSON.stringify(schema('create_template'));
  assert.ok(create.length < 6000, `create_template schema is ${create.length} characters`);
  assert.equal(create.split('"issueIfPast"').length - 1, 1);
  validateWorkspaceInput(schema('update_template'), { template_id: templateId, expected_updated_at: stamp, dry_run: true, name: 'x' });
  assert.throws(() => validateWorkspaceInput(schema('create_template'), { name: 'x', dry_run: 'yes' }), /dry_run/);
});
