// Send to Plot finds the Plot job from the documents themselves, so it works from
// any computer and after the transfer expired, and says only what the field
// changed. Before, Plot was offered a second job made of its own printed Sheets
// (Plot #882).
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { jobPhotos, jobToWalk } from '../src/suite/jobPackage.js';
import { importJobMarkups } from '../src/suite/jobMarkupImport.js';
import { sendWalkToProject } from '../src/suite/walkthruHandoffRun.js';
import { PLOT_JOB_META } from '../src/suite/walkthruHandoff.js';
import { buildPlotReturn, findPlotJob, plotReturnManifest, readReturnDocuments } from '../src/suite/plotReturn.js';

const PAGE = { width: 1000, height: 500, rotation: 0 };
const plotJob = (id = 'job-1', name = 'Hoboken') => ({
  format: 'kalvoe.job', version: 1, sourceApp: 'plot',
  job: { suiteJobId: id, name, source: { app: 'plot', nativeId: id } },
  pages: [
    { pageId: 'A01', file: 'pages/A01.pdf', pageIndex: 0, widthPt: 1000, heightPt: 500, title: 'A01 Cover Page', source: { app: 'plot', nativeId: `${id}-cover` } },
    { pageId: 'B01', file: 'pages/B01.pdf', pageIndex: 1, widthPt: 1000, heightPt: 500, title: 'B01 First Floor', source: { app: 'plot', nativeId: `${id}-first` } },
    { pageId: 'B02', file: 'pages/B02.pdf', pageIndex: 2, widthPt: 1000, heightPt: 500, title: 'B02 Second Floor', source: { app: 'plot', nativeId: `${id}-second` } },
  ],
  items: [1, 2, 3].map((n) => ({
    suiteId: `${id}-cam-${n}`, tag: `C-1-0${n}`, library: { categoryEntryId: 'e-cam', categoryName: 'Camera' }, pageId: 'B01',
    position: { x: n / 10, y: 0.2 }, location: 'Lobby', notes: 'Dome.', mediaIds: [], source: { app: 'plot', nativeId: `d${n}` },
  })),
  annotations: [{ kind: 'markup', id: 'mark-1', shape: 'line', pageId: 'B01', points: [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.1 }], color: '#ff0000' }],
});
const template = { id: 't1', modules: [{ id: 'm1', categories: [{ id: 'c-cam', name: 'Camera', libraryEntryId: 'e-cam' }] }] };
const libraryOf = (marker) => (marker.categoryId === 'c-cam' ? { categoryName: 'Camera' } : null);

/** Survey's Project after it imported the job: each document's name and what its live document holds. */
async function project(...jobs) {
  const docs = new Map();
  let n = 0;
  const openDoc = async (id) => {
    const doc = docs.get(id);
    return {
      getSurveyMarkers: () => doc.markers, applySurveyMarkers: (next) => { doc.markers = next; },
      getByPage: () => doc.byPage, applyByPage: (next) => { doc.byPage = next; },
      getMeta: (key) => doc.meta[key] ?? null, setMeta: (key, value) => { doc.meta[key] = value; },
    };
  };
  for (const job of jobs) {
    await sendWalkToProject({
      supabase: null, walk: jobToWalk(job, []), template, moduleId: 'm1', categoryFor: { 'entry:e-cam': 'c-cam' },
      download: async () => ({ data: new Blob(['pdf']), error: null }),
      addPdfToProject: async (_file, name) => {
        const id = `doc-${docs.size + 1}`;
        docs.set(id, { id, name, file_path: `${id}.pdf`, markers: {}, byPage: {}, meta: {} });
        return { id };
      },
      pageSizes: async () => (page) => (page === 1 ? PAGE : null),
      openDoc, importMarkups: importJobMarkups, newId: () => `id-${++n}`,
    });
  }
  const named = (sheet, from = '') => [...docs.values()].find((doc) => doc.name.startsWith(from) && doc.name.includes(sheet));
  const client = (rpc = {}) => ({
    from: () => {
      let list = [...docs.values()];
      const query = {
        select: () => query, is: () => query,
        eq: (column, value) => { if (column === 'id') list = list.filter((doc) => doc.id === value); return query; },
        then: (done) => done({ data: list, error: null }),
      };
      return query;
    },
    rpc: (name) => {
      const answer = Promise.resolve(rpc[name] ?? { data: null, error: new Error(`${name} was asked`) });
      answer.eq = () => answer;
      return answer;
    },
  });
  const marker = (suiteId) => [...docs.values()].flatMap((doc) => Object.values(doc.markers)).find((m) => m.suiteId === suiteId);
  const back = async ({ documentId = null, rpc, pageSizesOf = async () => () => PAGE, ...media } = {}) => {
    const documents = await readReturnDocuments({ client: client(rpc), projectId: 'p1', documentId, openDoc });
    const blob = await buildPlotReturn({ client: client(rpc), projectId: 'p1', documents, libraryOf, templates: [template], pageSizesOf, ...media });
    if (!blob) return null;
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    return { files: Object.keys(zip.files), pkg: JSON.parse(await zip.file('package.json').async('string')) };
  };
  return { docs, named, marker, client, openDoc, back };
}
const added = (over = {}) => ({
  id: 'new-1', suiteId: 'new-1', name: 'C-9', categoryId: 'c-cam', libraryEntryId: 'e-cam', pageNumber: 1,
  bounds: { x: 495, y: 245, width: 10, height: 10 }, ...over,
});

test('every Sheet keeps its Plot job, the ones with nothing on them too', async () => {
  const p = await project(plotJob());
  assert.equal(p.docs.size, 3);
  assert.deepEqual(p.named('A01').meta[PLOT_JOB_META], {
    jobId: 'job-1', name: 'Hoboken', pages: [{ pageNumber: 1, pageId: 'A01', nativeId: 'job-1-cover', page: PAGE }],
  });
});

test('a send with nothing changed names the job and no Device, and carries no PDF', async () => {
  const { files, pkg } = await (await project(plotJob())).back();
  assert.deepEqual(files, ['package.json']);
  assert.equal(pkg.sourceApp, 'survey');
  assert.deepEqual(pkg.job, { suiteJobId: 'job-1', name: 'Hoboken', source: { app: 'plot', nativeId: 'job-1' } });
  assert.deepEqual(pkg.items, []);
  assert.deepEqual(pkg.pages.map((page) => [page.pageId, page.source.nativeId]), [['A01', 'job-1-cover'], ['B01', 'job-1-first'], ['B02', 'job-1-second']]);
  assert.deepEqual(pkg.inspectedMarkups, [{ pageId: 'B01', id: 'mark-1' }]);
});

test('only what the field changed goes back', async () => {
  const p = await project(plotJob());
  p.marker('job-1-cam-1').bounds.x += 100;
  p.marker('job-1-cam-2').name = 'C-1-02A';
  p.named('B02').markers['new-1'] = added();
  p.named('B01').byPage = {};
  const { pkg } = await p.back();
  assert.deepEqual(pkg.items.map((item) => item.suiteId), ['job-1-cam-1', 'job-1-cam-2', 'new-1']);
  const [moved, retagged, made] = pkg.items;
  assert.ok(Math.abs(moved.position.x - 0.2) < 1e-6);
  assert.ok(!('tag' in moved) && !('location' in moved) && !('notes' in moved));
  assert.equal(retagged.tag, 'C-1-02A');
  assert.ok(!('position' in retagged), 'a Device Plot moved since is not put back');
  assert.deepEqual([made.pageId, made.position, made.library.categoryName], ['B02', { x: 0.5, y: 0.5 }, 'Camera']);
  assert.deepEqual(pkg.annotations, [], 'the red line is gone');
  assert.deepEqual(pkg.inspectedMarkups, [{ pageId: 'B01', id: 'mark-1' }], 'and Plot is told it was looked for');
});

test('a changed note goes with the words Plot sent, so its Description is not lost', async () => {
  const p = await project(plotJob());
  p.marker('job-1-cam-3').checklistResponses = { cl1: { selection: 'Yes' } };
  const { pkg } = await p.back();
  assert.equal(pkg.items.length, 1);
  assert.equal(pkg.items[0].notes, 'Dome.');
  assert.deepEqual(pkg.items[0].checklistAnswers, [{ id: 'cl1', label: 'cl1', selection: 'Yes' }]);
});

test('one document sends its own Sheet only', async () => {
  const p = await project(plotJob());
  p.marker('job-1-cam-1').name = 'X';
  p.named('B02').markers['new-1'] = added();
  const { pkg } = await p.back({ documentId: p.named('B02').id });
  assert.deepEqual(pkg.pages.map((page) => page.pageId), ['B02']);
  assert.deepEqual(pkg.items.map((item) => item.suiteId), ['new-1']);
});

test('two Plot jobs in one Project: neither takes the other\'s Devices', async () => {
  const p = await project(plotJob(), plotJob('job-2', 'Newark'));
  await assert.rejects(p.back(), /holds 2 Plot jobs. Use Send to Plot on one of their documents/);
  p.marker('job-2-cam-1').name = 'N-1';
  const { pkg } = await p.back({ documentId: p.named('B01', 'Newark').id });
  assert.equal(pkg.job.suiteJobId, 'job-2');
  assert.deepEqual(pkg.items.map((item) => item.suiteId), ['job-2-cam-1']);
  const documents = await readReturnDocuments({ client: p.client(), projectId: 'p1', openDoc: p.openDoc });
  const first = plotReturnManifest({ job: { id: 'job-1', name: 'Hoboken' }, documents, libraryOf });
  assert.deepEqual(first.items, []);
});

test('documents imported before this: the job is found by name, a field Device on an empty Sheet too', async () => {
  const p = await project(plotJob());
  for (const doc of p.docs.values()) delete doc.meta[PLOT_JOB_META];
  p.marker('job-1-cam-1').name = 'C-7';
  p.named('B02').markers['new-1'] = added();
  const jobs = { data: [{ id: 'job-1', name: 'Hoboken' }, { id: 'job-3', name: 'Hobo' }], error: null };
  const sends = { data: [{ source_app: 'plot', target_app: 'survey', title: 'Hoboken.kvjob', metadata: { sourceId: 'job-1' } }], error: null };
  const rpc = { plot_list_jobs: jobs, suite_list_project_transfers: { data: [], error: null } };
  const { pkg } = await p.back({ rpc });
  assert.equal(pkg.job.suiteJobId, 'job-1');
  assert.deepEqual(pkg.items.map((item) => [item.suiteId, item.pageId]), [['job-1-cam-1', 'B01'], ['new-1', 'B02']]);
  const viaTransfer = await p.back({ rpc: { plot_list_jobs: { data: [], error: null }, suite_list_project_transfers: sends } });
  assert.equal(viaTransfer.pkg.job.suiteJobId, 'job-1');
  await assert.rejects(p.back(), /was asked/, 'a lookup that failed never turns into a second job');
});

test('a Project with no Plot Sheets goes the ordinary way, with no lookup', async () => {
  const documents = [{ documentId: 'd', name: 'Plan.pdf', markers: { a: added() }, importedMarkups: null, plotJob: null, marks: {} }];
  const client = { rpc: () => { throw new Error('asked'); } };
  assert.equal(await findPlotJob({ client, projectId: 'p1', documents }), null);
  assert.equal(await buildPlotReturn({ client, projectId: 'p1', documents, libraryOf, templates: [], pageSizesOf: null }), null);
});

test('a photo taken in the field goes back on its device, once, and Plot\'s own do not (KAL-1005)', async () => {
  const p = await project(plotJob());
  const photo = (id, over = {}) => ({ id, kind: 'photo', path: `d/${id}.jpg`, mime: 'image/jpeg', size: 3, createdAt: '2026-12-24T10:00:00.000Z', ...over });
  p.marker('job-1-cam-1').note = { text: 'Dome.', media: [
    photo('field-1'), photo('from-plot', { sourceId: 'plot-photo', source: 'handoff' }), photo('from-walk', { sourceId: 'w', source: 'walkthru' }),
    photo('clip', { kind: 'video', path: 'd/clip.mp4' }), photo('sign', { lineId: 'l', name: 'Signature' }),
  ] };
  p.named('B02').markers['new-1'] = added({ note: { media: [photo('field-2')] } });
  const read = [];
  const { files, pkg } = await p.back({ readMedia: async (ref) => { read.push(ref.id); return new Blob(['jpg']); } });
  assert.deepEqual(read, ['field-1', 'field-2']);
  assert.deepEqual(files.filter((name) => name !== 'media/'), ['media/field-1.jpg', 'media/field-2.jpg', 'package.json']);
  assert.deepEqual(pkg.media.map(({ mediaId, kind, file, suiteId, capturedAt }) => ({ mediaId, kind, file, suiteId, capturedAt })), [
    { mediaId: 'field-1', kind: 'photo', file: 'media/field-1.jpg', suiteId: 'job-1-cam-1', capturedAt: '2026-12-24T10:00:00.000Z' },
    { mediaId: 'field-2', kind: 'photo', file: 'media/field-2.jpg', suiteId: 'new-1', capturedAt: '2026-12-24T10:00:00.000Z' },
  ]);
  assert.deepEqual(jobPhotos(pkg).map((entry) => entry.suiteId), ['job-1-cam-1', 'new-1']);
  const [device] = pkg.items;
  assert.deepEqual([device.suiteId, device.mediaIds], ['job-1-cam-1', ['field-1']]);
  assert.ok(!('tag' in device) && !('position' in device) && !('notes' in device), 'only the photo is new');
});

test('photos that do not fit are left out in words, and the rest go (KAL-1005)', async () => {
  const p = await project(plotJob());
  const mb = 1024 * 1024;
  p.marker('job-1-cam-1').note = { media: ['a', 'b', 'c'].map((id) => ({ id, kind: 'photo', path: `d/${id}.jpg`, size: id === 'b' ? 141 * mb : 3 })) };
  const said = [];
  const { pkg } = await p.back({ readMedia: async (ref) => (ref.id === 'c' ? null : new Blob(['jpg'])), onMediaLeftOut: (words) => said.push(words) });
  assert.deepEqual(pkg.media.map((entry) => entry.mediaId), ['a']);
  assert.deepEqual(said, ['1 photo did not fit in one send, so it was left out. 1 photo could not be read, so it was left out.']);
});
