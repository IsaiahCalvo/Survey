// A drawing made in Survey, with no device on it, goes to Plot and comes back as that same drawing (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { jobToWalk } from '../src/suite/jobPackage.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { JOB_MARKUPS_META } from '../src/suite/jobReturn.js';
import { openJobSheets } from '../src/suite/jobSheets.js';
import { walkPagesOf } from '../src/suite/planMove.js';
import { rememberSurveyJob } from '../src/suite/sentJob.js';
import { pageSentAs } from '../src/suite/sourcePages.js';
import { SENT_PAGES_META } from '../src/utils/sentPages.js';

const pdf = async (pages = 1) => {
  const doc = await PDFDocument.create();
  for (let n = 0; n < pages; n += 1) doc.addPage([100 + n, 100]);
  return new Blob([await doc.save()]);
};
const file = (id, name, more = {}) => ({ id, name, file_path: id, markers: {}, markupJobs: [], plotJob: null, ...more });

test('Plot\u2019s job file says which drawing a plan started as: sent to Plot itself, or by way of a walk', () => {
  const page = (pageId, walk) => ({ pageId, pageIndex: 0, title: pageId, widthPt: 100, heightPt: 100, plan: { walk } });
  const { floors } = jobToWalk({
    format: 'kvjob', version: 1, sourceApp: 'plot', job: { suiteJobId: 'job', name: 'Office' }, items: [], annotations: [], media: [],
    pages: [page('B02', { page: 'survey:doc-1:1' }), page('B03', { page: 'walkthru:f1:0', fromSurvey: 'doc-2:3' }), page('B04', { page: 'walkthru:f2:0' })],
  });
  assert.deepEqual(floors.map(({ startedAs }) => startedAs || null), ['doc-1:1', 'doc-2:3', 'walkthru:f2:0']);
});

test('the page is found in the drawing, and in its newer version', () => {
  const files = [file('a', 'A.pdf'), file('b2', 'B.pdf', { earlierIds: ['b'] })];
  assert.deepEqual([pageSentAs('a:1', files)?.file.id, pageSentAs('b:1', files)?.file.id, pageSentAs('gone:1', files)], ['a', 'b2', null]);
  for (const none of [null, '', 'a', ':1']) assert.equal(pageSentAs(none, files), null);
});

async function placeOf(files, floors, pagesIn = {}) {
  const place = await openJobSheets({
    supabase: null, projectId: null, jobId: 'job-1', jobName: 'School', files, sure: true,
    readMarks: async (id) => files.find((one) => one.id === id), readFile: async (path) => pdf(pagesIn[path] || 1),
    sheets: floors.map((floor, n) => ({ name: `School - B0${n + 2} ${floor.name}.pdf`, floor })),
  });
  return Promise.all(floors.map(async (floor) => { const { document, keepName } = await place(floor, await pdf(1)); return [document?.id || null, keepName || null]; }));
}
const sheet = (name, startedAs) => ({ name, nodes: [], markups: [], ...(startedAs ? { startedAs } : {}) });

test('Plot\u2019s sheet takes the place of the drawing it started as; one page never takes the place of many', async () => {
  const files = [file('a', 'Lobby.pdf'), file('b', 'Whole set.pdf')];
  assert.deepEqual(await placeOf(files, [sheet('Plan', 'a:1'), sheet('Cover')]), [['a', null], [null, null]]);
  assert.deepEqual(await placeOf(files, [sheet('Plan', 'b:1')], { b: 3 }), [[null, null]]);
});

test('a drawing the crew renamed while Plot had it keeps their name; one they left alone takes Plot\u2019s', async () => {
  const went = (name, was) => file('a', name, { sentPages: { name: was } });
  assert.deepEqual(await placeOf([went('Crew lobby.pdf', 'Lobby.pdf')], [sheet('Plan', 'a:1')]), [['a', 'Crew lobby.pdf']]);
  assert.deepEqual(await placeOf([went('Lobby.pdf', 'Lobby.pdf')], [sheet('Plan', 'a:1')]), [['a', null]]);
});

test('a drawing with nothing on it still notes the name it went under, but not when that is noted late', async () => {
  const sent = async (late) => {
    const meta = {};
    const openDoc = async () => ({ getSurveyMarkers: () => ({}), applySurveyMarkers: () => {}, getByPage: () => ({}), getMeta: (key) => meta[key] ?? null, setMeta: (key, value) => { meta[key] = value; } });
    const packed = { manifest: { job: { suiteJobId: 'p' }, items: [], annotations: [], pages: [{ pageId: 'a:1', pageIndex: 0, title: 'Lobby.pdf', widthPt: 100, heightPt: 100, rotation: 0 }] }, markers: new Map(), objects: new Map() };
    await rememberSurveyJob({ packed, openDoc, shaOf: () => 'sha', late });
    return meta[SENT_PAGES_META]?.name;
  };
  assert.deepEqual([await sent(false), await sent(true)], ['Lobby.pdf', undefined]);
});

test('marks go with their page to the sheet it became, though no device says so', () => {
  const floors = [{ ...sheet('Plan', 'a:1'), id: 'B02' }, { ...sheet('Roof', 'a:2'), id: 'B03' }];
  const pages = walkPagesOf({ files: [file('a', 'Whole set.pdf')], floors, jobId: 'job-1' });
  const text = JSON.stringify([...(pages?.entries?.() || Object.entries(pages || {}))]);
  assert.match(text, /"documentId":"a"/);
  assert.match(text, /"pageNumber":2/);
});

const PAGE = { width: 612, height: 792, rotation: 0 };
test('a line under words that run up the page stays that when it comes back', () => {
  let byPage = {}; const meta = {}; let made = 0;
  const handle = { getByPage: () => byPage, applyByPage: (next) => { byPage = { ...byPage, ...next }; }, getMeta: (key) => meta[key] || null, setMeta: (key, value) => { meta[key] = value; } };
  const bring = (jobId, mark) => importJobMarkups({ handle, pageSize: () => PAGE, jobId, walkIds: ['walk'], newId: () => `new-${made += 1}`, floor: { markups: [{ pageNumber: 1, mark: { pageId: 'p', color: '#ff0000', ...mark } }] } });
  const quad = [[0.2, 0.5], [0.2, 0.2], [0.22, 0.2], [0.22, 0.5]].map(([x, y]) => ({ x, y }));
  bring('walk', { id: 'm1', shape: 'underline', style: { opacity: 1 }, text: 'ROOF', points: quad, quads: [quad], boxes: [{ x: 0.2, y: 0.2, width: 0.02, height: 0.3 }] });
  const [words] = byPage[1].objects;
  bring('job', { id: 'field-mark-m1', shape: 'line', style: { width: 1 }, points: [{ x: 0.218, y: 0.5 }, { x: 0.218, y: 0.2 }] });
  assert.deepEqual(byPage[1].objects.map(({ data }) => data?.type), [words.data?.type]);
  assert.equal(byPage[1].objects[0].id, words.id);
});
