// KAL-1055: page comments are rows on the server. They go where their page and
// their plan went when Plot sends a job again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bringComments, commentsStayWords } from '../src/suite/commentsFollow.js';
import { PAGE_FROM_META, PLAN_MOVES_META, movePlan, openWalkPages } from '../src/suite/planMove.js';
import { openOnSourcePages } from '../src/suite/sourcePages.js';
import { WALK_DEVICES_META } from '../src/suite/walkthruHandoff.js';
import { pageRecordsValue } from '../src/utils/pageRecords.js';

const PAGE = { width: 1000, height: 800, rotation: 0 };
// Half as big, from 100 across and 200 down: a spot goes to 100 + x / 2, 200 + y / 2.
const SHEET = [{ pageNumber: 1, pageId: 'B02', walk: { box: { x: 0.1, y: 0.25, width: 0.5, height: 0.5 }, widthPt: 1000, heightPt: 800 } }];

function drawing({ byPage = {}, meta = {} } = {}) {
  const doc = { byPage, markers: {}, meta: structuredClone(meta), closed: 0 };
  const handle = {
    getByPage: () => doc.byPage, applyByPage: (next) => { doc.byPage = next; },
    getSurveyMarkers: () => doc.markers, applySurveyMarkers: (next) => { doc.markers = next; },
    getMeta: (key) => doc.meta[key] ?? null, setMeta: (key, value) => { doc.meta[key] = value; }, destroy: () => { doc.closed += 1; },
  };
  return { doc, handle };
}
const pin = (id, document_id, page_number, x, y, more = {}) => ({ id, document_id, thread_id: null, page_number, pin_kind: 'comment', pin_x: x, pin_y: y, ...more });

/** The two lists the server gives, and what it was asked to do. */
function server({ documents = [], comments = [], missing = false }) {
  const calls = [];
  const read = [];
  const from = (table) => {
    read.push(table);
    let rows = table === 'documents' ? documents : comments;
    const query = {
      select: () => query, order: () => query, range: () => query,
      in: (key, ids) => { rows = rows.filter((row) => ids.includes(row[key])); return query; },
      is: (key, value) => { rows = rows.filter((row) => (row[key] ?? null) === value); return query; },
      then: (done) => done({ data: rows, error: null }),
    };
    return query;
  };
  const rpc = async (name, args) => {
    calls.push([name, args.p_from_document_id, args.p_to_document_id, args.p_spots]);
    return missing && name === 'bring_page_comments' ? { data: null, error: { code: 'PGRST202' } } : { data: Object.keys(args.p_spots || {}).length, error: null };
  };
  return { client: { from, rpc }, calls, read };
}
const openIn = (drawings) => async (id) => drawings[id].handle;

test('a comment stays on its spot of the plan when the walk’s drawing becomes a Plot sheet', async () => {
  const old = drawing({ meta: { [WALK_DEVICES_META]: { 'walk-1': { cam: ['C-1', ''] } } } });
  const next = drawing({ meta: old.doc.meta });
  movePlan({ handle: next.handle, plotPages: SHEET, pageSize: () => PAGE, jobId: 'job-1' });
  const { client, calls } = server({
    documents: [{ id: 'old', superseded_by: 'next' }],
    comments: [
      pin('door', 'old', 1, 400, 200), pin('gone', 'old', 1, 1, 1, { sheet_gone: true }),
      { id: 'on-mark', document_id: 'old', thread_id: null, page_number: 1, mark_id: 'm1' },
      { id: 'reply', document_id: 'old', thread_id: 'door', page_number: 1 },
    ],
  });
  assert.equal(await bringComments({ client, openDoc: openIn({ old, next }), documentIds: ['next'] }), 2);
  assert.deepEqual(calls, [['bring_page_comments', 'old', 'next', { door: { page: 1, x: 300, y: 300 }, 'on-mark': { page: 1 } }]]);
  assert.deepEqual([old.doc.closed, next.doc.closed], [1, 1]);
});

test('a sheet whose plan stayed keeps its comments where they are', async () => {
  const meta = { [PLAN_MOVES_META]: [{ pageNumber: 1, from: { left: 0, top: 0, width: 1000, height: 800, page: PAGE }, to: { left: 100, top: 200, width: 500, height: 400, page: PAGE } }] };
  const { client, calls } = server({ documents: [{ id: 'old', superseded_by: 'next' }], comments: [pin('door', 'old', 1, 400, 200)] });
  await bringComments({ client, openDoc: openIn({ old: drawing({ meta }), next: drawing({ meta }) }), documentIds: ['next'] });
  assert.deepEqual(calls[0][3], { door: { page: 1, x: 400, y: 200 } });
});

test('nothing is opened when nobody wrote a comment', async () => {
  const { client, calls, read } = server({ documents: [{ id: 'old', superseded_by: 'next' }] });
  assert.equal(await bringComments({ client, openDoc: () => assert.fail('opened'), documentIds: ['next', 'new'] }), 0);
  assert.deepEqual([calls, read], [[], ['documents', 'mark_comments']]);
});

/** A walk's file of two pages; Plot makes a sheet of each. */
async function split({ replaces = false } = {}) {
  const mark = (id) => ({ id, type: 'Rect', left: 200, top: 100, width: 100, height: 60, scaleX: 1, scaleY: 1, data: { id } });
  const entry = (id, pageNumber) => ({ key: `k-${id}`, id, jobId: 'walk-1', pageNumber, page: PAGE, sourceId: `w-${id}` });
  const meta = { 'suite.jobMarkups': [entry('one', 1), entry('two', 2)] };
  const { JOB_MARKUPS_META } = await import('../src/suite/jobReturn.js');
  const plans = drawing({ byPage: { 1: { objects: [mark('one')] }, 2: { objects: [mark('two')] } }, meta: { [JOB_MARKUPS_META]: Object.values(meta)[0] } });
  const floors = ['one', 'two'].map((id) => ({ nodes: [], markups: [{ mark: { id: `field-mark-w-${id}:outline:1` } }] }));
  const files = [{ id: 'plans', markPages: { 'w-one': 1, 'w-two': 2 }, markers: {}, plotJob: null }];
  const drawings = { plans, first: drawing(), second: drawing() };
  const takePage = openWalkPages({ floors, files, openDoc: openIn(drawings), jobId: 'job-1', newestOf: (id) => (replaces && id === 'plans' ? 'first' : id) });
  for (const [floor, documentId] of [[floors[0], 'first'], [floors[1], 'second']]) {
    await (await takePage({ floor, handle: drawings[documentId].handle, documentId, plotPages: SHEET, pageSize: () => PAGE }))?.();
  }
  return { drawings, takePage };
}

test('the comments on a page go with it to its own drawing', async () => {
  const { drawings, takePage } = await split();
  assert.deepEqual(takePage.left(), ['plans']);
  const { client, calls } = server({ comments: [pin('a', 'plans', 1, 400, 200), pin('b', 'plans', 2, 600, 400), pin('c', 'plans', 3, 5, 5)] });
  await bringComments({ client, openDoc: openIn(drawings), documentIds: ['first', 'second'], leftIds: takePage.left() });
  assert.deepEqual(calls, [
    ['bring_page_comments', 'plans', 'first', { a: { page: 1, x: 300, y: 300 } }],
    ['bring_page_comments', 'plans', 'second', { b: { page: 1, x: 400, y: 400 } }],
  ]);
});

test('and when one of the sheets took the place of the whole file', async () => {
  const { drawings, takePage } = await split({ replaces: true });
  assert.equal(drawings.first.doc.meta[PAGE_FROM_META].fromPage, 1);
  const { client, calls } = server({ documents: [{ id: 'plans', superseded_by: 'first' }], comments: [pin('a', 'plans', 1, 400, 200), pin('b', 'plans', 2, 600, 400)] });
  await bringComments({ client, openDoc: openIn(drawings), documentIds: ['first', 'second'], leftIds: takePage.left() });
  assert.deepEqual(calls, [
    ['bring_page_comments', 'plans', 'first', { a: { page: 1, x: 300, y: 300 } }],
    ['bring_page_comments', 'plans', 'second', { b: { page: 1, x: 400, y: 400 } }],
  ]);
});

test('a page the crew turned and one they put before it', async () => {
  // Shown: the crew's own page, then the sheet turned a quarter to the right.
  const pages = [{ src: null, rot: 0, blank: { width: 600, height: 400 }, sheetId: 'mine' }, { src: 1, rot: 90, blank: null }];
  const records = { pageRecords: pageRecordsValue({ writer: 'crew', sha: 'sha-1', pages, rev: 'r1' }) };
  const moves = { [PLAN_MOVES_META]: [{ pageNumber: 1, from: { left: 0, top: 0, width: 1000, height: 800, page: PAGE }, to: { left: 100, top: 200, width: 500, height: 400, page: PAGE } }] };
  const row = { select: () => row, eq: () => row, maybeSingle: async () => ({ data: { id: 'd', file_path: 'd.pdf', content_sha256: 'sha-1' }, error: null }) };
  const raw = { old: drawing({ meta: records }), next: drawing({ meta: { ...records, ...moves } }) };
  const openDoc = openOnSourcePages(async (id) => raw[id].handle, { supabase: { from: () => row }, pageSizesOf: async () => () => PAGE });
  // On the stored page 400, 200 is at 800 - 200, 400 once it is turned.
  const { client, calls } = server({ documents: [{ id: 'old', superseded_by: 'next' }], comments: [pin('door', 'old', 2, 600, 400), pin('mine', 'old', 1, 30, 40)] });
  await bringComments({ client, openDoc, documentIds: ['next'] });
  const { door, mine } = calls[0][3];
  // 300, 300 there, turned: 800 - 300, 300.
  assert.deepEqual([door.page, Math.round(door.x), Math.round(door.y)], [2, 500, 300]);
  assert.deepEqual(mine, { page: 1, x: 30, y: 40 });
});

test('a server without the new function still gives a new version its comments', async () => {
  const drawings = { old: drawing(), next: drawing() };
  const { client, calls } = server({ missing: true, documents: [{ id: 'old', superseded_by: 'next' }], comments: [pin('door', 'old', 1, 400, 200)] });
  await bringComments({ client, openDoc: openIn(drawings), documentIds: ['next'] });
  assert.deepEqual(calls.map(([name]) => name), ['bring_page_comments', 'carry_mark_comments']);
});

test('a send says how many comments stay in Survey', async () => {
  const comments = [pin('a', 'one', 1, 1, 1), pin('b', 'one', 1, 1, 1, { deleted_at: 'then' }), { id: 'r', document_id: 'one', thread_id: 'a', page_number: 1 }, pin('c', 'two', 1, 1, 1)];
  const { client } = server({ comments });
  assert.equal(await commentsStayWords(client, ['one', 'two']), '2 comments stay in Survey.');
  assert.equal(await commentsStayWords(client, ['one']), '1 comment stays in Survey.');
  assert.equal(await commentsStayWords(client, ['three']), '');
  assert.equal(await commentsStayWords({ from: () => { throw new Error('offline'); } }, ['one']), '');
});
