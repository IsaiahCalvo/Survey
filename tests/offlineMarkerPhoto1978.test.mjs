// #1978: a Survey Marker photo picked with no signal was lost until it was
// picked again. It now waits on the device and uploads on reconnect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  _resetSurveyMediaQueueForTests,
  flushSurveyMediaUploads,
  isWaitForSignalError,
  listQueuedSurveyMedia,
  onSurveyMediaQueueChange,
  queueSurveyMediaUpload,
} from '../src/services/surveyMediaUploadQueue.js';

const DOC = '11111111-1111-4111-8111-111111111111';
const photo = (name) => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });

test('only a lost signal keeps the file; a refusal does not', () => {
  assert.equal(isWaitForSignalError({ code: 'network' }, { online: true }), true);
  assert.equal(isWaitForSignalError({ code: 'upload-failed' }, { online: false }), true);
  assert.equal(isWaitForSignalError({ code: 'forbidden' }, { online: false }), false);
  assert.equal(isWaitForSignalError({ code: 'too-large' }, { online: false }), false);
  assert.equal(isWaitForSignalError({ code: 'upload-failed' }, { online: true }), false);
});

test('a queued photo uploads on reconnect, once, with the same media id, and lands on its marker', async () => {
  _resetSurveyMediaQueueForTests();
  const seen = [];
  const off = onSurveyMediaQueueChange((docId) => seen.push(docId));
  const queued = await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm1', file: Object.assign(photo(), { name: 'door.jpg' }), kind: 'photo' });
  assert.ok(queued.mediaId);
  assert.equal((await listQueuedSurveyMedia(DOC, 'm1')).length, 1);
  assert.equal((await listQueuedSurveyMedia(DOC, 'other')).length, 0);

  // Still no signal: the file stays.
  let calls = 0;
  const offline = async () => { calls += 1; throw Object.assign(new Error('Failed to fetch'), { code: 'network' }); };
  await flushSurveyMediaUploads(DOC, { upload: offline, addRef: () => assert.fail('no ref while offline') });
  assert.equal(calls, 1);
  assert.equal((await listQueuedSurveyMedia(DOC)).length, 1);

  // Back online: one upload, same id, allowed to find its own earlier copy.
  const uploads = [];
  const added = [];
  const online = async (args) => { uploads.push(args); return { id: args.mediaId, kind: args.kind, path: `p/${args.mediaId}` }; };
  const addRef = (markerId, ref) => {
    added.push([markerId, ref]);
    return true;
  };
  const [a, b] = await Promise.all([
    flushSurveyMediaUploads(DOC, { upload: online, addRef }),
    flushSurveyMediaUploads(DOC, { upload: online, addRef }),
  ]);
  assert.equal(a, b, 'a second flush joins the running one');
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].mediaId, queued.mediaId);
  assert.equal(uploads[0]._allowExisting, true);
  assert.equal(uploads[0].markerId, 'm1');
  assert.deepEqual(added.map(([m, r]) => [m, r.id]), [['m1', queued.mediaId]]);
  assert.equal((await listQueuedSurveyMedia(DOC)).length, 0);
  assert.ok(seen.every((d) => d === DOC) && seen.length >= 2);
  off();
});

test('a file storage refuses for good is dropped and reported, the next one still goes', async () => {
  _resetSurveyMediaQueueForTests();
  await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm1', file: photo(), kind: 'photo' });
  await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm2', file: photo(), kind: 'photo' });
  const dropped = [];
  const added = [];
  let n = 0;
  const upload = async (args) => {
    n += 1;
    if (n === 1) throw Object.assign(new Error('no'), { code: 'forbidden' });
    return { id: args.mediaId };
  };
  const addRef = (markerId) => {
    added.push(markerId);
    return true;
  };
  await flushSurveyMediaUploads(DOC, { upload, addRef, onDropped: (item) => dropped.push(item.markerId) });
  assert.deepEqual(dropped, ['m1']);
  assert.deepEqual(added, ['m2']);
  assert.equal((await listQueuedSurveyMedia(DOC)).length, 0);
});

test('a stored photo stays queued until its marker accepts the reference', async () => {
  _resetSurveyMediaQueueForTests();
  const first = await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm1', file: photo(), kind: 'photo' });
  const second = await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm2', file: photo(), kind: 'photo' });
  const uploads = [];
  const upload = async ({ mediaId }) => {
    uploads.push(mediaId);
    return { id: mediaId };
  };
  const dropped = [];
  const onDropped = (item) => dropped.push(item.mediaId);

  // Storage is reachable, but hydration has yet to supply the marker.
  const pending = await flushSurveyMediaUploads(DOC, { upload, addRef: () => false, onDropped });
  assert.deepEqual((await listQueuedSurveyMedia(DOC)).map((item) => item.mediaId), [first.mediaId, second.mediaId]);
  assert.deepEqual(pending, { uploaded: 0, attachmentPending: true });
  assert.deepEqual(uploads, [first.mediaId]);

  const notes = new Map([['m1', []], ['m2', []]]);
  const complete = await flushSurveyMediaUploads(DOC, {
    upload,
    addRef: async (markerId, ref) => {
      notes.get(markerId).push(ref.id);
      return true;
    },
    onDropped,
  });
  assert.equal(complete.uploaded, 2);
  assert.deepEqual(uploads, [first.mediaId, first.mediaId, second.mediaId]);
  assert.deepEqual([...notes], [['m1', [first.mediaId]], ['m2', [second.mediaId]]]);
  assert.deepEqual(await listQueuedSurveyMedia(DOC), []);
  assert.deepEqual(dropped, []);
});

test('an error attaching an uploaded reference leaves the file queued', async () => {
  _resetSurveyMediaQueueForTests();
  const queued = await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm1', file: photo(), kind: 'photo' });
  await assert.rejects(flushSurveyMediaUploads(DOC, {
    upload: async ({ mediaId }) => ({ id: mediaId }),
    addRef: async () => { throw new Error('note write failed'); },
    onDropped: () => assert.fail('storage accepted the file'),
  }), /note write failed/);
  assert.deepEqual((await listQueuedSurveyMedia(DOC)).map((item) => item.mediaId), [queued.mediaId]);
});

test('the marker notes keep an offline pick, and the rail uploads it when the signal returns', () => {
  const notes = readFileSync(new URL('../src/components/SurveyMarkerNotes.jsx', import.meta.url), 'utf8');
  assert.match(notes, /if \(isWaitForSignalError\(error\)\) \{\s*\/\/[^\n]*\n[^\n]*\n\s*await queueSurveyMediaUpload\(\{ documentId, markerId, file, kind, durationMs \}\);/);
  assert.match(notes, /listQueuedSurveyMedia\(documentId, markerId\)/);
  const rail = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(rail, /flushSurveyMediaUploads\(documentId, \{\s*upload: uploadSurveyMedia,/);
  assert.match(rail, /window\.addEventListener\('online', flush\)/);
  assert.match(rail, /some\(\(m\) => m\.id === ref\.id\) \? prev/);
});

test('the rail waits for the annotation store to hydrate the open drawing', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /initialHydration: normalAnnotationHydration/);
  assert.match(viewer, /const annotationHydratedForDocument = Boolean\(\s*normalAnnotationHydration\?\.ready === true && normalAnnotationHydration\?\.documentId === pdfFile\?\.id,/);
  assert.match(viewer, /surveyMediaHydrationReady: annotationHydratedForDocument/);
  const rail = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(rail, /if \(!documentId \|\| !surveyMediaHydrationReady\) return undefined;[\s\S]*?flushSurveyMediaUploads\(documentId,/);
  assert.match(rail, /\}, \[pdfFile\?\.id, surveyMediaHydrationReady, surveyMarkersRef, updateSurveyMarkerNote\]\);/);
});
