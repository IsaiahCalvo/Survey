// KAL-1001 (E43): Download on Home makes the marked PDF there and stays on Home.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as Y from 'yjs';
import { PDFDocument } from 'pdf-lib';
import { docToByPage, getMetaValue, setMetaValue, syncByPageToDoc } from '../src/services/annotationDocStore.js';
import { computeContentSha256 } from '../src/services/contentHash.js';
import { downloadHomeDocument, homeDownloadName } from '../src/home/homeDownloadRun.js';
import { shownForExport, withMarksFrom } from '../src/home/projectExportRun.js';
import { LAYERS_META_KEY } from '../src/utils/layers.js';
import { PAGE_RECORDS_META_KEY, pageRecordsValue } from '../src/utils/pageRecords.js';
import { createHomeDownloadGate } from '../src/utils/homeDownload.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const pdf = async (...widths) => {
  const doc = await PDFDocument.create();
  for (const width of widths) doc.addPage([width, 400]);
  return doc.save();
};
const rect = (id, extra = {}) => ({
  type: 'rect', left: 40, top: 40, width: 80, height: 50, fill: 'transparent', stroke: '#ff0000', strokeWidth: 2,
  data: { id, type: 'rect' }, ...extra,
});
const marksDoc = (byPage) => { const doc = new Y.Doc(); syncByPageToDoc(doc, byPage, {}); return doc; };
const annots = async (bytes, page = 0) => (await PDFDocument.load(bytes)).getPage(page).node.Annots()?.size() || 0;
const run = async (doc, marks) => {
  let sent = null;
  const result = await downloadHomeDocument({
    client: null, user: { id: 'u' }, document: doc, download: async () => new Blob([await pdf(600)]),
    marks: async () => marks, deliver: async (file) => { sent = file; return {}; },
  });
  return { result, sent };
};

test('the file has its marks in it and says so in its name; one with none is the PDF as it is', async () => {
  const marked = await run({ id: 'd', name: 'Floor plan.pdf', file_path: 'p' }, marksDoc({ 1: { objects: [rect('a')] } }));
  assert.equal(marked.sent.fileName, 'Floor plan-annotated.pdf');
  assert.equal(await annots(marked.sent.data), 1);
  const plain = await run({ id: 'd', name: 'Floor plan.pdf', file_path: 'p' }, new Y.Doc());
  assert.equal(plain.sent.fileName, 'Floor plan.pdf');
  assert.equal(await annots(plain.sent.data), 0);
  assert.equal(homeDownloadName('A/B: C.PDF', false), 'A-B- C.pdf');
});

test('page changes and hidden layers come out as the viewer shows them', async () => {
  const base = await pdf(600, 700);
  // Page 2 moved to the front; the mark is on what is now page 1.
  const doc = marksDoc({ 1: { objects: [rect('shown'), rect('hidden', { layerId: 'l2' })] } });
  setMetaValue(doc, PAGE_RECORDS_META_KEY, pageRecordsValue({ writer: 'w', sha: await computeContentSha256(base), pages: [{ src: 2, rot: 0 }, { src: 1, rot: 0 }] }), 'local');
  setMetaValue(doc, LAYERS_META_KEY, { layers: [{ id: 'l2', name: 'Two', visible: false }] }, 'local');
  const out = await withMarksFrom(doc, 'd', base);
  assert.deepEqual((await PDFDocument.load(out)).getPages().map((page) => page.getWidth()), [700, 600]);
  assert.equal(await annots(out, 0), 1);
  // The job file (Send to Walkthru or Plot, .kvjob) reads the same pages and marks.
  const job = await shownForExport({ getMeta: (key) => getMetaValue(doc, key), getByPage: () => docToByPage(doc) }, new Blob([base]));
  assert.deepEqual((await PDFDocument.load(await job.pdf.arrayBuffer())).getPages().map((page) => page.getWidth()), [700, 600]);
  assert.deepEqual(job.annotationsByPage[1].objects.map((obj) => obj.data.id), ['shown']);
  // A list made for other bytes is not used.
  const other = new Y.Doc();
  setMetaValue(other, PAGE_RECORDS_META_KEY, pageRecordsValue({ writer: 'w', sha: 'f'.repeat(64), pages: [{ src: 2, rot: 0 }] }), 'local');
  assert.equal(await withMarksFrom(other, 'd', base), base);
});

test('only the row handed over in the same click is a download; a later open opens', () => {
  const queued = [];
  const gate = createHomeDownloadGate({ later: (fn) => queued.push(fn) });
  gate.ask('a');
  assert.equal(gate.takes({ id: 'b' }), false);
  assert.equal(gate.takes({ id: 'a' }), true);
  assert.equal(gate.takes({ id: 'a' }), false);
  gate.ask('a');
  queued.forEach((fn) => fn());
  assert.equal(gate.takes({ id: 'a' }), false);
});

test('Home says Making, then Downloaded, and the viewer is not asked', () => {
  const dashboard = read('src/Dashboard.jsx');
  assert.match(dashboard, /`Making \$\{[^`]*\}’s PDF…`, 'info', \{ id, duration: 0 \}/);
  assert.match(dashboard, /dismissToast\(id\);\s*if \(!result\.canceled\) showToast\('Downloaded the PDF', 'success'\)/);
  assert.match(dashboard, /homeDownloadGateRef\.current\.takes\(doc\)\) \{ void downloadFromHome\(doc\); return; \}/);
  assert.doesNotMatch(read('src/AppShell.jsx'), /HOME_DOWNLOAD_EVENT/);
});

test('every export names whoever made each mark, never the exporter for someone else', async () => {
  const { loadMarkAuthorNamer } = await import('../src/utils/exportMarkAuthors.js');
  const document = '6f1c2f0e-7d1c-4a55-9b57-0d3f5f0c1a11';
  const client = { rpc: async () => ({ data: [
    { user_id: 'u', name: 'Ann Lee', email: 'a@b.c' }, { user_id: 'v', name: 'Bo Ek', email: 'bo@b.c' }, { user_id: 'w', name: null, email: 'cy@b.c' },
  ], error: null }) };
  const nameOf = await loadMarkAuthorNamer(client, document, { id: 'u', email: 'a@b.c', user_metadata: { full_name: 'Ann Lee' } });
  assert.equal(nameOf({ data: { authorId: 'u' } }), 'Ann Lee');
  assert.equal(nameOf({ meta: { authorId: 'v' } }), 'Bo Ek');
  assert.equal(nameOf({ data: { authorId: 'w' } }), 'cy');
  assert.equal(nameOf({ data: { authorId: 'gone' } }), null);
  assert.equal(nameOf({}), null);
  // Offline only the person's own name is known. Home's list knows them as { id, name, email }.
  const offline = await loadMarkAuthorNamer({ rpc: async () => { throw new Error('offline'); } }, document, { id: 'u', name: 'Ann Lee', email: 'a@b.c' });
  assert.equal(offline({ data: { authorId: 'u' } }), 'Ann Lee');
  assert.equal(offline({ data: { authorId: 'v' } }), null);
  for (const file of ['homeDownloadRun', 'homeBulkDownload', 'projectExportRun']) {
    assert.match(read(`src/home/${file}.js`), /authorNameFor: (memberMarkAuthor\(lookupMember, )?await loadMarkAuthorNamer\(client, /);
  }
  assert.equal(read('src/PDFViewer.jsx').split('authorNameFor: await loadExportAuthorNameFor()').length - 1, 4);
  assert.match(read('src/home/projectExportRun.js'), /withMarksFrom\(doc, documentId, bytes, options\)/);
});
