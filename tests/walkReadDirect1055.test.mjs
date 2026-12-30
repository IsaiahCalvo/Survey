// A walk Survey reads straight from Walkthru, with no job file in between (KAL-1055): it must say the same as the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { takeCopyNames } from '../src/suite/copyNames.js';
import { readLateFiles } from '../src/suite/suiteArrival.js';
import { nameNodeCopies, readWalk, walkClosets } from '../src/suite/walkthruHandoffRun.js';

const node = (id, more = {}) => ({ id, suite_device_id: 'x', node_type_id: 'camera', floor_id: 'f1', page_index: 0, created_at: '2026-12-01', ...more });
const names = (nodes) => nodes.map((one) => one.suite_device_id);

/** Walkthru's tables, giving back only the columns that are asked for, as the database does. */
function walkthru(tables, asked = []) {
  const from = (table) => {
    let list = tables[table] || [];
    let pick = (row) => row;
    const query = {
      select: (columns = '*') => {
        asked.push([table, columns]);
        if (columns !== '*') pick = (row) => Object.fromEntries(columns.split(',').map((key) => [key.trim(), row[key.trim()]]));
        return query;
      },
      eq: (key, value) => { if (key === 'id') list = list.filter((row) => row.id === value); return query; },
      in: (key, values) => { list = list.filter((row) => values.includes(row[key])); return query; },
      not: (key) => { list = list.filter((row) => row[key] != null); return query; },
      is: () => query, order: () => query, limit: () => query, range: () => query,
      then: (done, failed) => Promise.resolve({ data: list.map(pick), error: null }).then(done, failed),
    };
    return query;
  };
  return { schema: () => ({ from }), from };
}

test('copied devices take the names Walkthru’s job file gives them', () => {
  const nodes = [node('b', { created_at: '2026-12-02' }), node('a', { created_at: '2026-12-03' }), node('x', { created_at: '2026-12-04' }), node('other', { suite_device_id: 'other' })];
  nameNodeCopies({ nodes, floors: [{ id: 'f1' }] });
  assert.deepEqual(names(nodes), ['b', 'a', 'x', 'other']);

  // The one the id came from is gone: the copy made first has it now.
  const left = [node('a', { created_at: '2026-12-03' }), node('b', { created_at: '2026-12-02' })];
  nameNodeCopies({ nodes: left });
  assert.deepEqual(names(left), ['a', 'x']);
});

test('a copy with no Category, or on a hidden page, has no say in the names', () => {
  const nodes = [node('a', { node_type_id: null }), node('b', { page_index: 1 }), node('c')];
  nameNodeCopies({ nodes, pageOrder: [{ floorId: 'f1', pageIndex: 1, hidden: true }] });
  assert.deepEqual(names(nodes), ['x', 'x', 'x']);
});

test('a duplicated walk calls its copied devices what the first walk did', async () => {
  const tables = {
    walkthroughs: [{ id: 'second', name: 'Office', copied_from: 'first' }], floors: [{ id: 'f1', name: 'Plan' }],
    nodes: [node('n1', { copied_from: 'x' }), node('n2', { copied_from: 'a' }), node('n3', { copied_from: 'gone', suite_device_id: 'n3' })],
    node_types: [{ id: 'camera', name: 'Camera' }],
  };
  const walk = await readWalk(walkthru(tables), 'second');
  const { nodes } = walk.floors[0];
  assert.deepEqual(names(nodes), ['x', 'a', 'n3']);
  assert.deepEqual(nodes.map((one) => one.copied_from), ['x', 'a', undefined]);
});

test('a walk that is no copy asks for nothing more', async () => {
  const asked = [];
  await readWalk(walkthru({ walkthroughs: [{ id: 'first', name: 'Office' }], floors: [{ id: 'f1', name: 'Plan' }], nodes: [node('x')] }, asked), 'first');
  assert.equal(asked.filter(([table]) => table === 'nodes').length, 1);
});

test('closets with no Category are counted, to say they stay in the walk', async () => {
  const closet = (title, more) => node(title, { title, node_type_id: null, ...more });
  assert.equal(walkClosets([closet('MDF'), closet('IDF 2'), closet(' it  closet 3'), closet('Lobby'), closet('IDF 4', { node_type_id: 'closet' })]), 3);
  const read = (nodes) => readWalk(walkthru({ walkthroughs: [{ id: 'w', name: 'Office' }], floors: [{ id: 'f1', name: 'Plan' }], nodes }), 'w');
  assert.deepEqual((await read([closet('MDF')])).extras, { closets: 1 });
  assert.equal('extras' in await read([closet('Lobby')]), false);
});

test('a marker answers to the name the file has for it, by Walkthru’s own id', async () => {
  const doc = { markers: { a: { id: 'a', suiteId: 'x', suiteWalkBaseline: { from: 'x' } }, b: { id: 'b', suiteId: 'x', suiteWalkBaseline: { from: 'n-b' } } }, writes: 0 };
  const open = async () => ({ getSurveyMarkers: () => doc.markers, applySurveyMarkers: (next) => { doc.markers = next; doc.writes += 1; } });
  const files = [{ id: 'plan', markers: doc.markers }];
  const walk = { source: 'Walkthru', floors: [{ nodes: [{ id: 'x', suite_device_id: 'x' }, { id: 'n-b', suite_device_id: 'n-b' }] }] };
  await takeCopyNames(walk, files, open);
  assert.deepEqual(Object.values(doc.markers).map((marker) => marker.suiteId), ['x', 'n-b']);
  assert.deepEqual(names(walk.floors[0].nodes), ['x', 'n-b']);
  await takeCopyNames(walk, files, open);
  assert.equal(doc.writes, 1);
});

test('files that came in while the window stood open are read when Send is pressed', async () => {
  let rows = [{ id: 'one', name: 'One.pdf' }];
  const supabase = walkthru({ get documents() { return rows; } });
  const openDoc = async () => ({ getSurveyMarkers: () => ({}), getByPage: () => ({}), getMeta: () => null, destroy: () => {} });
  const here = { files: [{ id: 'one' }], linkedTemplates: new Map([['t', 'one']]), gone: new Set(['kept']) };
  const late = () => readLateFiles({ supabase, projectId: 'p', openDoc, here });
  assert.equal(await late(), here);
  rows = [...rows, { id: 'two', name: 'Two.pdf' }];
  const now = await late();
  assert.deepEqual(now.files.map((file) => file.id), ['one', 'two']);
  assert.deepEqual([now.gone, now.linkedTemplates.get('t')], [here.gone, 'one']);
  assert.equal(await readLateFiles({ supabase, projectId: null, openDoc, here }), here);
});
