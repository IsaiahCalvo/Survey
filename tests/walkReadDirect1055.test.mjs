// A walk Survey reads straight from Walkthru, with no job file in between (KAL-1055): it must say the same as the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { isDrawing, jpegOrientation, pictureToPdf } from '../supabase/functions/_shared/suite/picturePage.js';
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
      is: (key) => { list = list.filter((row) => row[key] == null); return query; }, order: () => query, limit: () => query,
      range: (first, last) => { list = list.slice(first, Math.min(last + 1, first + 1000)); return query; },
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

  // None has it as its own id: the one made first keeps it.
  const left = [node('a', { created_at: '2026-12-03' }), node('b', { created_at: '2026-12-02' })];
  nameNodeCopies({ nodes: left });
  assert.deepEqual(names(left), ['a', 'x']);
});

test('a copy never takes the name of a device that stayed behind', () => {
  const gone = (id, more) => node(id, { deleted_at: '2026-12-05', ...more });
  const named = (nodes, more) => { nameNodeCopies({ nodes, ...more }); return names(nodes); };
  assert.deepEqual(named([node('a')], { gone: [gone('x')] }), ['a'], 'deleted');
  assert.deepEqual(named([node('a', { created_at: '2026-12-02' })], { gone: [gone('b')] }), ['a'], 'deleted, and it came with a job: no node has the id as its own');
  assert.deepEqual(named([node('a', { created_at: '2026-12-06' })], { gone: [gone('x')] }), ['x'], 'cut and pasted: the same device');
  const hidden = { pageOrder: [{ floorId: 'f1', pageIndex: 1, hidden: true }] };
  assert.deepEqual(named([node('x', { page_index: 1 }), node('a')], hidden), ['x', 'a'], 'on a hidden page');
  assert.deepEqual(named([node('x', { node_type_id: null }), node('a')]), ['x', 'a'], 'with no Category now');
});

test('a walk reads its deleted devices only when a name could be one of theirs', async () => {
  const read = async (nodes) => names((await readWalk(walkthru({
    walkthroughs: [{ id: 'w', name: 'Office' }], floors: [{ id: 'f1', name: 'Plan' }], node_types: [{ id: 'camera', name: 'Camera' }], nodes,
  }), 'w')).floors[0].nodes);
  assert.deepEqual(await read([node('a'), node('x', { deleted_at: '2026-12-05' })]), ['a']);
});

test('a walk with more than 1,000 devices comes in whole', async () => {
  const nodes = Array.from({ length: 2300 }, (_, i) => node(`n${i}`, { suite_device_id: `n${i}` }));
  const walk = await readWalk(walkthru({ walkthroughs: [{ id: 'w', name: 'Campus' }], floors: [{ id: 'f1', name: 'Plan' }], node_types: [{ id: 'camera', name: 'Camera' }], nodes }), 'w');
  assert.equal(walk.floors[0].nodes.length, 2300);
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

/** The head of a 400 by 200 JPEG, with the turn a camera writes: all a PDF reads of it. */
function jpeg(turn) {
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0];
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const size = [8, 0, 200, 0x01, 0x90, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, 0xff, 0xc0, 0, size.length + 2, ...size, 0xff, 0xd9]);
}

test('a plan that is a photo becomes a page the size and way up it is shown', async () => {
  const pageOf = async (bytes, format) => (await PDFDocument.load(await (await pictureToPdf(new Blob([bytes]), format)).arrayBuffer())).getPage(0).getSize();
  assert.equal(jpegOrientation(jpeg(6)), 6);
  assert.deepEqual(await pageOf(jpeg(1), 'jpeg'), { width: 300, height: 150 });
  assert.deepEqual(await pageOf(jpeg(6), 'jpeg'), { width: 150, height: 300 });
  assert.equal(await pictureToPdf(new Blob(['not a picture']), 'png'), null);
  assert.deepEqual(['pdf', 'png', 'jpeg', 'webp', 'heic'].map((format) => isDrawing({ storage_path: 'a', format })), [true, true, true, false, false]);
});
