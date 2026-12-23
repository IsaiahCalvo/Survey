// KAL-971: two people (or two devices) edit one template at the same time.
// The last save used to wipe out the other's work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import {
  TEMPLATE_CHANGED_MESSAGE, TEMPLATE_REFUSED_MESSAGE, configOfRow, createTemplateRowSaver, mergeTemplateConfig, saveTemplateRow,
} from '../src/services/templateMerge.js';
import { persistTemplateSnapshot } from '../src/home/templatePersistence.js';
import { loadedBases, withEditorFieldsOf } from '../src/home/templatesEditorReload.js';

const line = (id, text) => ({ id, text });
const cat = (id, name, checklist = [], more = {}) => ({ id, name, checklist, ...more });
const mod = (id, name, categories = []) => ({ id, name, categories });
const template = (modules, more = {}) => ({
  id: 'tpl-1', name: 'Security', modules, spaces: modules,
  entities: [{ id: 'e1', name: 'GC', color: '#111111' }], updatedAt: '2026-12-22T10:00:00.000Z', ...more,
});
const base = template([
  mod('m1', 'Rough-in', [cat('c1', 'Camera', [line('i1', 'Cable pulled')]), cat('c2', 'Reader')]),
  mod('m2', 'Trim', [cat('c3', 'Panel')]),
]);
const edit = (fn, from = base) => {
  const next = structuredClone(from);
  fn(next);
  next.spaces = next.modules;
  return next;
};
const names = (config) => config.modules.map((m) => [m.name, m.categories.map((c) => c.name)]);
const join = (mine, theirs, more = {}) => mergeTemplateConfig({ base, mine, theirs, ...more });

test('two people add a line to the same category: both lines stay', () => {
  const mine = edit((t) => t.modules[0].categories[0].checklist.push(line('i-mine', 'Labelled')));
  const theirs = edit((t) => t.modules[0].categories[0].checklist.push(line('i-theirs', 'Tested')));
  const out = join(mine, theirs);
  assert.deepEqual(new Set(out.modules[0].categories[0].checklist.map((i) => i.text)), new Set(['Cable pulled', 'Labelled', 'Tested']));
  assert.deepEqual(out.spaces, out.modules);
});

test('different parts: a renamed module, a new category, an entity colour and a new name all stay', () => {
  const mine = edit((t) => { t.modules[0].name = 'Rough'; t.entities[0].color = '#222222'; });
  const theirs = edit((t) => { t.name = 'Security 2'; t.modules[1].categories.push(cat('c4', 'Horn')); });
  const out = join(mine, theirs);
  assert.deepEqual(names(out), [['Rough', ['Camera', 'Reader']], ['Trim', ['Panel', 'Horn']]]);
  assert.equal(out.name, 'Security 2');
  assert.equal(out.entities[0].color, '#222222');
});

test('the very same field changed by both: the later save wins', () => {
  const out = join(edit((t) => { t.modules[0].name = 'Mine'; }), edit((t) => { t.modules[0].name = 'Theirs'; }));
  assert.equal(out.modules[0].name, 'Mine');
});

test('a delete is kept, but never of something the other person just changed', () => {
  const mine = edit((t) => { t.modules[0].categories.pop(); });
  assert.deepEqual(names(join(mine, edit((t) => { t.name = 'X'; })))[0], ['Rough-in', ['Camera']]);
  const worked = edit((t) => { t.modules[0].categories[1].checklist.push(line('i9', 'Powered')); });
  assert.deepEqual(names(join(mine, worked))[0], ['Rough-in', ['Camera', 'Reader']]);
  // The other way round: they deleted it, I changed it.
  assert.deepEqual(names(join(worked, mine))[0], ['Rough-in', ['Camera', 'Reader']]);
  // They deleted it and I did nothing to it.
  assert.deepEqual(names(join(edit((t) => { t.name = 'X'; }), mine))[0], ['Rough-in', ['Camera']]);
});

test('a category moved by one and edited by the other ends up once, moved and edited', () => {
  const moved = edit((t) => { t.modules[1].categories.unshift(t.modules[0].categories.shift()); });
  const edited = edit((t) => { t.modules[0].categories[0].checklist.push(line('i2', 'Aimed')); });
  for (const out of [join(moved, edited), join(edited, moved)]) {
    assert.deepEqual(names(out), [['Rough-in', ['Reader']], ['Trim', ['Camera', 'Panel']]]);
    assert.deepEqual(out.modules[1].categories[0].checklist.map((i) => i.text), ['Cable pulled', 'Aimed']);
  }
  const toNew = edit((t) => { t.modules.push(mod('m3', 'New', [t.modules[0].categories.shift()])); });
  for (const out of [join(toNew, edited), join(edited, toNew)]) {
    assert.deepEqual(names(out), [['Rough-in', ['Reader']], ['Trim', ['Panel']], ['New', ['Camera']]]);
    assert.equal(out.modules[2].categories[0].checklist.length, 2);
  }
});

test('order: the side that moved things decides, new things go beside what they followed', () => {
  const moved = edit((t) => { t.modules.reverse(); });
  const added = edit((t) => { t.modules.splice(1, 0, mod('m9', 'Between')); });
  assert.deepEqual(join(moved, added).modules.map((m) => m.name), ['Trim', 'Rough-in', 'Between']);
  assert.deepEqual(join(added, moved).modules.map((m) => m.name), ['Trim', 'Rough-in', 'Between']);
});

test('an Excel link is taken whole from whoever changed it, never half and half', () => {
  const linked = template(base.modules, { linkedExcelPath: '/a.xlsx', oneDriveFileId: 'A', isOneDrive: true });
  const relinked = { ...linked, linkedExcelPath: '/b.xlsx', oneDriveFileId: 'B' };
  const synced = { ...linked, lastSyncTime: '2026-12-22T11:00:00.000Z' };
  const out = mergeTemplateConfig({ base: linked, mine: synced, theirs: relinked });
  assert.deepEqual([out.linkedExcelPath, out.oneDriveFileId, out.lastSyncTime], ['/b.xlsx', 'B', synced.lastSyncTime]);
  const { linkedExcelPath: _p, oneDriveFileId: _f, isOneDrive: _o, ...unlinked } = linked;
  const off = mergeTemplateConfig({ base: linked, mine: unlinked, theirs: { ...linked, name: 'New name' } });
  assert.deepEqual([off.linkedExcelPath, off.oneDriveFileId, off.name], [undefined, undefined, 'New name']);
});

test('fields the editor does not know stay, and tidying an old row is not a change', () => {
  const stored = template([mod('m1', 'A', [cat('c1', 'Camera', [], { note: 'keep' }), cat('c2', 'Old', [], { note: 'x' })])], { visibility: 'team' });
  const tidy = template([mod('m1', 'A', [cat('c1', 'Camera'), cat('c2', 'Old')])], { visibility: 'team' });
  const mine = edit((t) => { t.modules[0].categories.pop(); t.modules[0].categories[0].name = 'Cameras'; }, tidy);
  const theirs = edit((t) => { t.name = 'Theirs'; }, stored);
  const out = mergeTemplateConfig({ base: tidy, raw: stored, mine, theirs });
  assert.deepEqual(names(out), [['A', ['Cameras']]], 'the delete is not undone by the unknown field');
  assert.equal(out.modules[0].categories[0].note, 'keep');
  assert.deepEqual([out.name, out.visibility], ['Theirs', 'team']);
});

// ---- the database, small and in memory

function fakeDb(rows) {
  let clock = 0;
  const db = { rows: new Map(rows.map((r) => [r.id, structuredClone(r)])), offline: false, refuse: false, tries: 0, beforeWrite: null };
  db.write = (id, patch) => db.rows.set(id, { ...db.rows.get(id), ...structuredClone(patch), updated_at: `t${clock += 1}` });
  db.client = {
    from: () => {
      const where = {};
      let patch = null;
      const run = () => {
        if (db.offline) return { data: null, error: new Error('offline') };
        if (patch) db.tries += 1;
        if (patch && db.refuse) return { data: null, error: null };
        if (patch) { const hook = db.beforeWrite; db.beforeWrite = null; hook?.(); }
        const row = db.rows.get(where.id);
        if (!row || (where.updated_at && where.updated_at !== row.updated_at)) return { data: null, error: null };
        if (patch) db.write(where.id, patch);
        return { data: structuredClone(db.rows.get(where.id)), error: null };
      };
      const q = {
        select: () => q, update: (p) => { patch = p; return q; }, eq: (k, v) => { where[k] = v; return q; },
        single: async () => run(), maybeSingle: async () => run(),
      };
      return q;
    },
  };
  return db;
}
const row = (config) => ({ id: 'row-1', name: config.name, config, updated_at: 't0' });

test('a row save that another save slips in front of is read again and joined', async () => {
  const db = fakeDb([row(base)]);
  const theirs = edit((t) => { t.name = 'Theirs'; });
  db.beforeWrite = () => db.write('row-1', { name: 'Theirs', config: theirs });
  const mine = edit((t) => { t.modules[0].name = 'Mine'; });
  const saved = await saveTemplateRow({ client: db.client, id: 'row-1', updates: { name: mine.name, config: mine }, base });
  assert.deepEqual([saved.name, saved.config.name, saved.config.modules[0].name], ['Theirs', 'Theirs', 'Mine']);
});

test('a save the database refuses (Free plan, or may only look) stops at once and is not called a change', async () => {
  const db = fakeDb([row(base)]);
  db.refuse = true;
  const mine = edit((t) => { t.modules[0].name = 'Mine'; });
  await assert.rejects(saveTemplateRow({ client: db.client, id: 'row-1', updates: { config: mine }, base }), (err) => err.message === TEMPLATE_REFUSED_MESSAGE);
  assert.equal(db.tries, 1);
});

test('an edit made after a failed save also sends the failed one, and nothing of theirs is lost', async () => {
  const db = fakeDb([row(base)]);
  const save = createTemplateRowSaver();
  const first = edit((t) => { t.modules[0].name = 'First'; });
  const second = edit((t) => { t.modules[1].name = 'Second'; }, first);
  db.offline = true;
  await assert.rejects(save({ client: db.client, id: 'row-1', updates: { config: first }, base }), /offline/);
  db.offline = false;
  db.write('row-1', { config: edit((t) => { t.modules[1].categories.push(cat('c8', 'Theirs')); }) });
  const saved = await save({ client: db.client, id: 'row-1', updates: { config: second }, base: first });
  assert.deepEqual(names(saved.config), [['First', ['Camera', 'Reader']], ['Second', ['Panel', 'Theirs']]]);
});

test('a second edit in the open copy does not undo what the first save joined in', async () => {
  const db = fakeDb([row(edit((t) => { t.modules[0].categories.push(cat('c8', 'Theirs')); }))]);
  const save = createTemplateRowSaver();
  const first = edit((t) => { t.modules[0].name = 'First'; });
  await save({ client: db.client, id: 'row-1', updates: { config: first }, base });
  const second = edit((t) => { t.modules[0].categories[0].name = 'Cam'; }, first); // still without "Theirs"
  const saved = await save({ client: db.client, id: 'row-1', updates: { config: second }, base: first });
  assert.deepEqual(names(saved.config)[0], ['First', ['Cam', 'Reader', 'Theirs']]);
});

// ---- the Templates page: one save for the whole list

const ROW = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ROW_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OWNER = '11111111-1111-4111-8111-111111111111';
const snapshot = async ({ mine, base: from, stored, persist }) => {
  const sent = [];
  const merged = [];
  const rows = await persistTemplateSnapshot({
    ownerId: OWNER,
    templates: mine,
    bases: Object.fromEntries(from.map((t) => [t.id, { base: t }])),
    readRows: async (ids) => ids.map((id) => stored.get(id)).filter(Boolean),
    persist: persist || (async (payload) => { sent.push(...payload); return []; }),
    onMerged: (list) => merged.push(...list),
  });
  return { sent, merged, rows };
};

test('the Templates page sends only templates that changed, on top of what is stored now', async () => {
  const one = { ...base, supabaseId: ROW };
  const two = { ...base, id: 'tpl-2', name: 'Fire', supabaseId: ROW_2 };
  const theirs = edit((t) => { t.modules[0].name = 'Theirs'; });
  const stored = new Map([[ROW, { id: ROW, name: 'Security', config: theirs, updated_at: 't5' }],
    [ROW_2, { id: ROW_2, name: 'Fire', config: { ...two, name: 'Fire, changed elsewhere' }, updated_at: 't6' }]]);
  const mine = edit((t) => { t.modules[1].name = 'Mine'; }, one);
  const { sent, merged } = await snapshot({ mine: [mine, { ...two, updatedAt: 'later' }], base: [one, two], stored });
  assert.deepEqual(sent.map((e) => e.supabase_id), [ROW]);
  assert.deepEqual(sent[0].config.modules.map((m) => m.name), ['Theirs', 'Mine']);
  assert.equal(sent[0].expected_updated_at, 't5');
  assert.deepEqual(merged, ['Security']);
});

test('nothing changed: nothing is written; a new template goes as it is', async () => {
  const one = { ...base, supabaseId: ROW };
  const none = await snapshot({ mine: [{ ...one, updatedAt: 'later' }], base: [one], stored: new Map() });
  assert.deepEqual([none.sent, none.rows], [[], null]);
  const { sent, merged } = await snapshot({ mine: [one, { ...base, id: 'new' }], base: [one], stored: new Map() });
  assert.equal(sent.length, 1);
  assert.equal('expected_updated_at' in sent[0], false);
  assert.deepEqual(merged, []);
});

test('the server turns down a save built on an older copy: read, join and send again', async () => {
  const one = { ...base, supabaseId: ROW };
  const stored = new Map([[ROW, { id: ROW, name: 'Security', config: base, updated_at: 't1' }]]);
  const tries = [];
  await snapshot({
    mine: [edit((t) => { t.modules[1].name = 'Mine'; }, one)], base: [one], stored,
    persist: async (payload) => {
      tries.push(payload[0]);
      if (tries.length > 1) return [];
      stored.set(ROW, { id: ROW, name: 'Security', config: edit((t) => { t.modules[0].name = 'Theirs'; }), updated_at: 't2' });
      throw new Error(TEMPLATE_CHANGED_MESSAGE);
    },
  });
  assert.deepEqual(tries.map((e) => e.expected_updated_at), ['t1', 't2']);
  assert.deepEqual(tries[1].config.modules.map((m) => m.name), ['Theirs', 'Mine']);
});

test('the editor counts only its own fields as edits', () => {
  const now = { ...base, linkedExcelPath: '/new.xlsx', autoComplete: false };
  const from = withEditorFieldsOf(now, base);
  assert.equal(from.linkedExcelPath, '/new.xlsx');
  assert.equal('autoComplete' in from, false);
  assert.equal(loadedBases([{ id: 'tpl-1' }], [base]).get('tpl-1').raw, base);
});

test('older rows read in the app shape', () => {
  assert.deepEqual(configOfRow({ name: 'Row', config: { ballInCourtEntities: [{ id: 'e' }], sharedFrom: {} } }), { name: 'Row', entities: [{ id: 'e' }] });
});

test('the newest save function turns down a save built on an older copy', () => {
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const newest = readdirSync(dir).sort().map((name) => readFileSync(new URL(name, dir), 'utf8'))
    .filter((sql) => /CREATE OR REPLACE FUNCTION public\.replace_my_templates/i.test(sql)).at(-1);
  assert.match(newest, /AND \(expected_at IS NULL OR updated_at = expected_at\)/);
  const changed = newest.indexOf(`RAISE EXCEPTION '${TEMPLATE_CHANGED_MESSAGE}' USING ERRCODE = 'PT409'`);
  const plan = newest.indexOf("RAISE EXCEPTION 'Saving templates needs the Pro plan.'");
  assert.ok(plan > 0 && changed > plan, 'a Free account hears about the plan, not about a change nobody made');
});

test('wiring: every template save says what it started from', () => {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const viewer = read('../src/PDFViewer.jsx');
  const calls = viewer.match(/updateSupabaseTemplateRow\((?:id|next\.supabaseId),[^\n]*/g);
  assert.equal(calls.length, 3);
  calls.forEach((call) => assert.match(call, /\{ base: /));
  assert.match(read('../src/Dashboard.jsx'), /\}, \{ base \}\);/);
  assert.match(read('../src/home/TemplatesEditor.jsx'), /onSaveTemplates\(payload, bases\)/);
});
