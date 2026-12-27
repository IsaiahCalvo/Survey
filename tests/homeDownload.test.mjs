// KAL-1001 (E43): Download on Home makes the marked PDF there and stays on Home.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as Y from 'yjs';
import { PDFDocument } from 'pdf-lib';
import { setMetaValue, syncByPageToDoc } from '../src/services/annotationDocStore.js';
import { computeContentSha256 } from '../src/services/contentHash.js';
import { downloadHomeDocument, homeDownloadName } from '../src/home/homeDownloadRun.js';
import { withMarksFrom } from '../src/home/projectExportRun.js';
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

test('a zip of several names the person on their marks, as one download does', async () => {
  const { ownMarkAuthor } = await import('../src/home/homeDownloadRun.js');
  const mine = ownMarkAuthor({ id: 'u', email: 'a@b.c', user_metadata: { full_name: 'Ann Lee' } });
  assert.equal(mine({ data: { authorId: 'u' } }), 'Ann Lee');
  assert.equal(mine({ data: { authorId: 'other' } }), null);
  // Home's list knows the person as { id, name, email }.
  assert.equal(ownMarkAuthor({ id: 'u', name: 'Ann Lee', email: 'a@b.c' })({ data: { authorId: 'u' } }), 'Ann Lee');
  assert.match(read('src/home/homeBulkDownload.js'), /withStoredMarks\(client, doc\.id, bytes, \{ authorNameFor: ownMarkAuthor\(user\) \}\)/);
  assert.match(read('src/home/projectExportRun.js'), /withMarksFrom\(doc, documentId, bytes, options\)/);
});
