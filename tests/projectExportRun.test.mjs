import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import * as Y from 'yjs';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { bytesToPgHex } from '../src/services/annotationCheckpointCore.js';
import { syncByPageToDoc } from '../src/services/annotationDocStore.js';
import { buildProjectExport } from '../src/home/projectExportRun.js';

const current = { id: 'new', name: 'Plan.pdf', file_path: 'plan' };
const documents = [current];

async function original() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const ref = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30],
    NM: PDFString.of('removed'), Contents: PDFString.of('Removed comment'),
  }));
  page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
  return doc.save();
}

function deletion(id = 'removed', pageNumber = 1) {
  const doc = new Y.Doc();
  doc.getMap('deletedPdfAnnotations').set(pageNumber + '\u0000' + id, { pageNumber, pdfAnnotationId: id, pdfAnnotationType: 'Text' });
  const snapshot = bytesToPgHex(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return { snapshot, encoding_version: 1, at_seq: 1 };
}

function fixture({ snapshot = null, updates = [], failures = [], older = [], comments = [], cap = 500 } = {}) {
  const chunks = [];
  const reply = (table, data) => failures.includes(table)
    ? { error: { message: 'Read failed' }, data: null }
    : { data, error: null };
  return {
    chunks,
    rpc(name) {
      if (name === 'document_versions') return reply(name, [
        ...older.map((doc, i) => ({ ...doc, version_number: i + 1, is_current: false })),
        { ...current, version_number: older.length + 1, is_current: true },
      ]);
      assert.equal(name, 'mark_comment_people');
      return reply(name, [{ user_id: 'u', name: 'Test' }]);
    },
    from(table) {
      let limit = 500, cursor = '', ids = [];
      return {
        select() { return this; }, eq() { return this; }, order() { return this; },
        gt(_, value) { cursor = value; return this; },
        limit(n) { limit = n; return this; },
        in(_, requested) { ids = requested; chunks.push(ids); return this; },
        maybeSingle() { assert.equal(table, 'annotation_snapshots'); return reply(table, snapshot); },
        range(start, end) {
          assert.equal(table, 'documents');
          return reply(table, older.filter(row => ids.includes(row.id)).slice(start, Math.min(end + 1, start + cap)));
        },
        then(resolve) {
          if (table === 'annotation_updates') {
            resolve(reply(table, updates.filter(row => row.seq > cursor).slice(0, Math.min(limit, cap))));
            return;
          }
          const rows = table === 'mark_comments' ? comments : table === 'documents' ? older.filter(r => ids.includes(r.id)) : [];
          resolve(reply(table, rows.filter(row => row.id > cursor).slice(0, limit)));
        },
      };
    },
  };
}

async function build(client, options = {}, data = new Uint8Array([1])) {
  const result = await buildProjectExport({
    client, documents, project: { id: 'p', name: 'Project' }, download: async () => data,
    options: { issues: false, comments: false, withMarks: false, ...options },
  });
  const zip = await JSZip.loadAsync(result.bytes);
  return { zip, ...result };
}

test('With marks removes the only native comment when a deletion is the only saved edit', async () => {
  const pdf = await original();
  const client = fixture({ snapshot: deletion() });
  const { zip, failed } = await build(client, { withMarks: true }, pdf);
  assert.deepEqual(failed, []);
  const saved = await PDFDocument.load(await zip.file('Documents/Plan.pdf').async('uint8array'));
  assert.equal(saved.getPage(0).node.Annots()?.size() ?? 0, 0);
  const untouched = await build(client, { withMarks: false }, pdf);
  assert.deepEqual(await untouched.zip.file('Documents/Plan.pdf').async('uint8array'), pdf);
});

test('a comment deleted before pages were added or moved stays deleted', async () => {
  const { zip, failed } = await build(fixture({ snapshot: deletion('removed', 3) }), { withMarks: true }, await original());
  assert.deepEqual(failed, []);
  const saved = await PDFDocument.load(await zip.file('Documents/Plan.pdf').async('uint8array'));
  assert.equal(saved.getPage(0).node.Annots()?.size() ?? 0, 0);
});

test('a deletion whose page is gone from the file does not hold the file back', async () => {
  const { failed, count } = await build(fixture({ snapshot: deletion('9999R', 2) }), { withMarks: true }, await original());
  assert.deepEqual(failed, []);
  assert.equal(count, 1);
});

test('a mark that only moved with its page is not taken for a deleted one', async () => {
  const { savePDFWithAnnotationsPdfLib } = await import('../src/utils/pdfAnnotationsPdfLib.js');
  const bytes = await savePDFWithAnnotationsPdfLib(new Blob([await original()]), {
    1: { objects: [{ id: 'removed', type: 'Textbox', pdfAnnotationId: 'removed', pdfAnnotationType: 'Text', isPdfImported: true }] },
  }, { 1: { width: 612, height: 792 } }, null, {
    returnBytes: true, actionType: 'pdf-export',
    deletedPdfAnnotations: [{ pageNumber: 2, pdfAnnotationId: 'removed', pdfAnnotationType: 'Text' }],
  });
  assert.equal((await PDFDocument.load(bytes)).getPage(0).node.Annots()?.size() ?? 0, 1);
});

for (const [why, config] of [
  ['missing snapshot response', { failures: ['annotation_snapshots'] }],
  ['unreadable update history', { failures: ['annotation_updates'] }],
  ['unmatched deletion', { snapshot: deletion('missing') }],
]) {
  test('With marks omits the source file on ' + why, async () => {
    const { zip, failed, count } = await build(fixture(config), { withMarks: true }, await original());
    assert.equal(count, 0);
    assert.equal(zip.file('Documents/Plan.pdf'), null);
    assert.match(failed.join(' '), /Plan.pdf.*marks/i);
  });
}

test('revision and comment failures leave an explicit warning for both missing lists', async () => {
  const client = fixture({ failures: ['document_versions', 'mark_comments'] });
  const result = await build(client, { allRevisions: true, comments: true });
  assert.equal(result.count, 1);
  assert.match(result.failed.join(' '), /revisions/i);
  assert.match(result.failed.join(' '), /comments/i);
});

test('All revisions caps ID lists, reads through short pages and packs every older version', async () => {
  const older = Array.from({ length: 203 }, (_, n) => ({ id: 'v' + n, name: 'Plan.pdf', file_path: 'old-' + n }));
  const client = fixture({ older, cap: 17 });
  const { zip, count, failed, skipped } = await build(client, { allRevisions: true });
  assert.deepEqual(failed, []);
  assert.deepEqual(skipped, []);
  assert.ok(client.chunks.every(ids => ids.length <= 100));
  assert.equal(count, 204);
  assert.equal(zip.file(/\.pdf$/).length, 204);
});

test('comments past the first page reach the CSV and missing authors are reported', async () => {
  const comments = Array.from({ length: 501 }, (_, i) => ({
    id: String(1000 + i), page_number: 1, author_id: 'u', body: 'Comment ' + i,
  }));
  const result = await build(fixture({ comments, failures: ['mark_comment_people'] }), { comments: true });
  const csv = await result.zip.file('Comments/Plan comments.csv').async('string');
  assert.match(csv, /Comment 500/);
  assert.match(result.failed.join(' '), /authors/i);
});

test('a deletion on the last short page of saved updates is applied before zipping', async () => {
  const updates = [
    { seq: 1, data: bytesToPgHex(Y.encodeStateAsUpdate(new Y.Doc())) },
    { seq: 2, data: deletion().snapshot },
  ];
  const result = await build(fixture({ updates, cap: 1 }), { withMarks: true }, await original());
  assert.deepEqual(result.failed, []);
  const saved = await PDFDocument.load(await result.zip.file('Documents/Plan.pdf').async('uint8array'));
  assert.equal(saved.getPage(0).node.Annots()?.size() ?? 0, 0);
});

test('a failed page of old file metadata reports each missing revision', async () => {
  const older = [{ id: 'v1', name: 'Plan.pdf', file_path: 'older' }];
  const result = await build(fixture({ older, failures: ['documents'] }), { allRevisions: true });
  assert.equal(result.count, 1);
  assert.match(result.failed[0], /Plan.pdf.*revision 1 unavailable/);
});

test('a valid new shape survives the same export that removes the old comment', async () => {
  const doc = new Y.Doc();
  syncByPageToDoc(doc, { 1: { objects: [{
    type: 'rect', id: 'newShape', left: 100, top: 200, width: 40, height: 20, stroke: '#e53935', strokeWidth: 2,
  }] } });
  const updates = [{ seq: 2, data: bytesToPgHex(Y.encodeStateAsUpdate(doc)) }];
  doc.destroy();
  const result = await build(fixture({ snapshot: deletion(), updates }), { withMarks: true }, await original());
  assert.deepEqual(result.failed, []);
  const saved = await PDFDocument.load(await result.zip.file('Documents/Plan.pdf').async('uint8array'));
  const annots = saved.getPage(0).node.Annots();
  assert.equal(annots.size(), 1);
  assert.equal(annots.lookup(0).get(PDFName.of('Subtype')).toString(), '/Square');
});

test('only PDFs successfully added to a partial ZIP grant an edit password', async () => {
  const data = await original();
  const options = { restrict: true, withMarks: true, comments: true };
  const result = await build(fixture({ failures: ['mark_comments'], snapshot: deletion() }), options, data);
  assert.equal(result.count, 1);
  assert.match(result.failed.join(' '), /comments/i);
  assert.ok(result.password);
  const bytes = await result.zip.file('Documents/Plan.pdf').async('uint8array');
  const saved = await PDFDocument.load(bytes, { ignoreEncryption: true });
  assert.equal(saved.isEncrypted, true);
  const empty = await build(fixture({ failures: ['annotation_updates'] }), options, data);
  assert.equal(empty.count, 0);
  assert.equal(empty.password, null);
  assert.equal(empty.zip.file(/\.pdf$/).length, 0);
});

test("a mark in a project's export carries the name of the member who made it", async () => {
  const doc = new Y.Doc();
  const rect = (id, userId) => ({ type: 'Rect', id, left: 10, top: 10, width: 40, height: 40, stroke: '#ff0000', strokeWidth: 2, data: { id, createdBy: userId, authorId: userId, userId } });
  syncByPageToDoc(doc, { 1: { objects: [rect('a', 'ed'), rect('b', 'gone')] } });
  const client = fixture({ snapshot: { snapshot: bytesToPgHex(Y.encodeStateAsUpdate(doc)), encoding_version: 1, at_seq: 1 } });
  const result = await buildProjectExport({
    client, documents, project: { id: 'p', name: 'Project' }, download: async () => original(),
    options: { issues: false, comments: false, withMarks: true },
    lookupMember: (id) => (id === 'ed' ? { name: 'Eddie Editor' } : null),
  });
  const zip = await JSZip.loadAsync(result.bytes);
  const saved = await PDFDocument.load(await zip.file('Documents/Plan.pdf').async('uint8array'));
  const names = saved.getPage(0).node.Annots().asArray().map((ref) => saved.context.lookup(ref).get(PDFName.of('T'))?.decodeText?.());
  assert.ok(names.includes('Eddie Editor'), JSON.stringify(names));
  assert.equal(names.filter((n) => n === 'Eddie Editor').length, 1);
});

test('with no internet a project comes out with the marks this device holds, and says what is missing (KAL-1037)', async () => {
  const { getOrCreateYDoc, releaseYDoc } = await import('../src/lib/collab/ydocRegistry.js');
  const key = 'annoflat:new:u'; // the open tab's own copy
  syncByPageToDoc(getOrCreateYDoc(key), { 1: { objects: [{
    type: 'rect', left: 40, top: 40, width: 80, height: 50, fill: 'transparent', stroke: '#ff0000', strokeWidth: 2, data: { id: 'unsent', type: 'rect' },
  }] } }, {});
  const page = await PDFDocument.create();
  page.addPage([612, 792]);
  const stored = await page.save();
  const offline = fixture({ failures: ['annotation_snapshots', 'annotation_updates', 'mark_comments', 'project_items', 'mark_comment_people'] });
  const run = (actorUserId) => buildProjectExport({
    client: offline, documents, project: { id: 'p', name: 'Project' }, download: async () => stored, actorUserId, options: {},
  });
  try {
    const result = await run('u');
    const zip = await JSZip.loadAsync(result.bytes);
    const [path] = Object.keys(zip.files).filter((name) => name.endsWith('.pdf'));
    const out = await PDFDocument.load(await zip.file(path).async('uint8array'));
    assert.equal(out.getPage(0).node.Annots()?.size(), 1);
    assert.deepEqual(result.failed, ['Plan.pdf (comments unavailable)', 'Issues and Tasks registers (unavailable)']);
    // Someone else's copy on this device never stands in.
    assert.equal((await run('other')).count, 0);
  } finally {
    releaseYDoc(key);
  }
});
