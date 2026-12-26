// A whole Project sent from Walkthru is one job file whose pages say which
// document they came from (KAL-1001). Each comes in as its own job, so it
// lands on the files a send of that document alone made.
import test from 'node:test';
import assert from 'node:assert/strict';
import { jobToWalk, joinJobResults, splitJob } from '../src/suite/jobPackage.js';

const page = (pageId, job) => ({ pageId, file: `pages/${pageId}.pdf`, pageIndex: 0, title: pageId, ...(job ? { job } : {}) });
const item = (suiteId, pageId, mediaIds = []) => ({ suiteId, tag: suiteId, pageId, position: { x: 0.5, y: 0.5 }, library: { categoryName: 'Camera' }, mediaIds });
const east = { suiteJobId: 'walk-east', name: 'East wing' };
const west = { suiteJobId: 'walk-west', name: 'West wing' };
const manifest = {
  format: 'kalvoe.job', version: 1, sourceApp: 'walkthru', job: { suiteJobId: 'project', name: 'Harbor Tower' },
  pages: [page('P01', east), page('P02', east), page('P03', west)],
  items: [item('C-1', 'P02', ['m1']), item('C-2', 'P03', ['m2'])],
  annotations: [{ kind: 'markup', pageId: 'P03' }],
  media: [{ mediaId: 'm1', kind: 'photo' }, { mediaId: 'm2', kind: 'photo' }],
};

test('each document of the Project is its own job, with its own pages, devices, marks and photos', () => {
  const parts = splitJob(manifest);
  assert.deepEqual(parts.map((part) => jobToWalk(part).walk), [{ id: 'walk-east', name: 'East wing' }, { id: 'walk-west', name: 'West wing' }]);
  assert.deepEqual(parts.map((part) => part.pages.map((p) => p.pageId)), [['P01', 'P02'], ['P03']]);
  assert.deepEqual(parts.map((part) => part.items.map((i) => i.suiteId)), [['C-1'], ['C-2']]);
  assert.deepEqual(parts.map((part) => part.annotations.length), [0, 1]);
  assert.deepEqual(parts.map((part) => part.media.map((m) => m.mediaId)), [['m1'], ['m2']]);
});

test('any other job file stays one job', () => {
  const plain = { ...manifest, pages: [page('P01'), page('P02')] };
  assert.deepEqual(splitJob(plain), [plain]);
  const single = { ...manifest, pages: [page('P01', east), page('P02', east)] };
  assert.deepEqual(splitJob(single), [single]);
});

test('the results are counted together', () => {
  const one = { documents: [{ documentId: 'a' }], skippedFloors: [], notInModule: [{ nodeTypeId: 'n', name: 'Door', count: 1 }], added: 2, updated: 0, defaultNodes: 0, unplaced: 1, source: 'Walkthru', photos: { added: 1, failed: 0 } };
  const two = { ...one, documents: [{ documentId: 'b' }], skippedFloors: [{ name: 'x' }], added: 3 };
  const all = joinJobResults([one, two]);
  assert.deepEqual(all.documents.map((d) => d.documentId), ['a', 'b']);
  assert.deepEqual([all.added, all.unplaced, all.skippedFloors.length, all.photos.added, all.source], [5, 2, 1, 2, 'Walkthru']);
  assert.deepEqual(all.notInModule, [{ nodeTypeId: 'n', name: 'Door', count: 2 }]);
});

test('what waits, what is gone and an unlinked Template are said once for all the documents', () => {
  const one = { documents: [{ documentId: 'a' }], added: 1, waiting: 2, gone: ['C-9'], isWalk: true };
  const two = { documents: [{ documentId: 'b' }], added: 1, waiting: 1, gone: ['C-9', 'C-10'], templateNotLinked: true };
  const all = joinJobResults([one, two]);
  assert.deepEqual([all.waiting, all.gone, all.templateNotLinked, all.isWalk], [3, ['C-9', 'C-10'], true, true]);
});
