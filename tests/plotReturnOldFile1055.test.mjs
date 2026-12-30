// "Send back to Plot" with an older job file picked: only what this Project changed goes, never what the old file says (KAL-1055).
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { plotReturnFromFile } from '../src/suite/plotReturn.js';

const page = { width: 792, height: 612 };
const marker = (suiteId, tag, over = {}) => ({
  id: `m-${suiteId}`, suiteId, name: tag, libraryEntryId: 'e', pageNumber: 1, bounds: { x: 391, y: 301, width: 10, height: 10 },
  suiteOrigin: { app: 'plot', pageId: 'B01', page, position: { x: 0.5, y: 0.5 }, tag, bounds: { x: 391, y: 301, width: 10, height: 10 } }, ...over,
});
const doc = (id, jobId, markers) => ({
  documentId: id, name: `${id}.pdf`, filePath: id, markers, importedMarkups: null, sentToPlot: null, measureScales: null, marks: {}, ownPages: null,
  plotJob: { jobId, name: 'Hoboken', pages: [{ pageNumber: 1, pageId: 'B01', page }], devices: Object.fromEntries(Object.values(markers).map((m) => [m.suiteId, [m.name, 'B01']])) },
});
const oldFile = {
  format: 'kalvoe.job', version: 1, sourceApp: 'plot', job: { suiteJobId: 'job-1', name: 'Hoboken' }, annotations: [], media: [],
  pages: [{ pageId: 'B01', title: 'B01', widthPt: 792, heightPt: 612 }],
  items: [{ suiteId: 'a', tag: 'OLD-TAG', library: { categoryName: 'Camera' }, pageId: 'B01', position: { x: 0.1, y: 0.1 } }],
};

test('a device nobody touched here does not go back as the old file has it, and another job in the Project stays out', async () => {
  const documents = [doc('one', 'job-1', { a: marker('a', 'C-1'), b: marker('b', 'C-2', { name: 'CREW-2' }) }), doc('two', 'job-2', { c: marker('c', 'C-3', { name: 'CREW-3' }) })];
  const blob = await plotReturnFromFile({ zip: new JSZip(), manifest: oldFile, documents, libraryOf: () => ({ categoryName: 'Camera' }), templates: [], readPageSizes: async () => () => page });
  const pkg = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('package.json').async('string'));
  assert.equal(pkg.job.suiteJobId, 'job-1');
  assert.deepEqual(pkg.items.map((item) => [item.suiteId, item.tag]), [['b', 'CREW-2']]);
});
