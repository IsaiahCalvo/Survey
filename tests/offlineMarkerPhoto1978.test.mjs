// #1978: a Survey Marker photo picked with no signal was lost until it was
// picked again. It now waits on the device and uploads on reconnect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { createElement, useCallback, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { normalizeNoteMedia } from '../src/services/surveyMediaService.js';
import { lineAnswerOf, noteWithRef } from '../src/services/waitingMarkerMedia.js';
import {
  _resetSurveyMediaQueueForTests,
  flushSurveyMediaUploads,
  isWaitForSignalError,
  listQueuedSurveyMedia,
  onSurveyMediaQueueChange,
  queueSurveyMediaUpload,
  waitingFileWords,
} from '../src/services/surveyMediaUploadQueue.js';

const DOC = '11111111-1111-4111-8111-111111111111';
const photo = (name) => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });

test('only a lost signal keeps the file; a refusal does not', () => {
  assert.equal(isWaitForSignalError({ code: 'network' }, { online: true }), true);
  assert.equal(isWaitForSignalError({ code: 'upload-failed' }, { online: false }), true);
  assert.equal(isWaitForSignalError({ code: 'forbidden' }, { online: false }), false);
  assert.equal(isWaitForSignalError({ code: 'too-large' }, { online: false }), false);
  assert.equal(isWaitForSignalError({ code: 'upload-failed' }, { online: true }), false);
  assert.equal(isWaitForSignalError({ code: 'server' }, { online: true }), true, 'our server is down: the file waits (KAL-1018)');
  assert.match(waitingFileWords('The photo', true, { code: 'server' }), /^Waiting for the server\. The photo is saved on this device/);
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

test('the rail reports attachment from marker state while the marker ref is stale', (t) => {
  const rail = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  const noteUpdater = rail.match(/^  const updateSurveyMarkerNote = useCallback\([\s\S]*?^  \}, \[[^\n]*\]\);/m)?.[0];
  const addRefCallback = rail.match(/^        addRef: (\(markerId, ref\) => \{[\s\S]*?^        \}),/m)?.[1];
  assert.ok(noteUpdater && addRefCallback, 'load the rail note updater and queue callback');

  const ref = { id: 'photo-1', kind: 'photo', path: 'p/photo-1.jpg' };
  const initialMarkers = { m1: { note: { text: 'Door' } } };
  // Hold the ref at a prior snapshot while React commits the new state.
  const surveyMarkersRef = { current: { ...initialMarkers, removed: { note: { media: [ref] } } } };
  const makeAddRef = new Function(
    'setSurveyMarkers', 'useCallback', 'markerNoteObject', 'flushSync',
    'noteWithRef', 'lineAnswerOf', 'surveyMarkersRef',
    `const pdfFile = null, user = null, cancelled = false;
     let triedToAttach = false;
     ${noteUpdater}
     return ${addRefCallback};`,
  );
  const dom = new JSDOM('<div id="root"></div>');
  const previousWindow = globalThis.window;
  globalThis.window = dom.window;
  const container = dom.window.document.getElementById('root');
  const root = createRoot(container);
  t.after(async () => {
    root.unmount();
    await new Promise(setImmediate);
    dom.window.close();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });

  let addRef;
  function MarkerState() {
    const [markers, setSurveyMarkers] = useState(initialMarkers);
    addRef = makeAddRef(
      setSurveyMarkers, useCallback, (note) => note ?? {}, flushSync,
      noteWithRef, lineAnswerOf, surveyMarkersRef,
    );
    return createElement('output', null, JSON.stringify(markers));
  }
  flushSync(() => root.render(createElement(MarkerState)));

  const attached = addRef('m1', ref);
  const committed = JSON.parse(container.textContent);
  assert.deepEqual(normalizeNoteMedia(committed.m1.note).map((item) => item.id), [ref.id]);
  assert.equal(committed.m1.note.text, 'Door');
  assert.deepEqual(normalizeNoteMedia(surveyMarkersRef.current.m1.note), []);
  assert.equal(attached, true);
  assert.equal(addRef('m1', ref), true, 'an already attached photo is accepted');
  assert.equal(addRef('removed', ref), 'gone', 'a stale ref cannot confirm a deleted marker');
  assert.deepEqual(JSON.parse(container.textContent), committed);
});

test('the marker notes keep an offline pick, and the rail uploads it when the signal returns', () => {
  const notes = readFileSync(new URL('../src/components/SurveyMarkerNotes.jsx', import.meta.url), 'utf8');
  // Kept from the moment it is picked (tests/photoWhileSending1053.test.mjs runs it); the notes say that it waits.
  assert.match(notes, /sendMarkerMedia\(\{\s*documentId,\s*markerId,\s*file,\s*kind,\s*durationMs,/);
  assert.match(notes, /\.then\(\(\{ waiting: waits, onDevice, error \}\) => \{\s*finish\(\);\s*if \(waits\) \{/);
  const sending = readFileSync(new URL('../src/services/waitingMarkerMedia.js', import.meta.url), 'utf8');
  assert.match(sending, /const copy = holdSurveyMediaWhileSending\([\s\S]*?if \(!isWaitForSignalError\(error\)\) \{ void copy\.sent\(\); throw error; \}\s*const \{ onDevice \} = await copy\.wait\(\);/);
  assert.match(notes, /useWaitingMedia\(documentId, markerId\)/);
  const rail = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(rail, /flushSurveyMediaUploads\(documentId, \{[\s\S]*?upload: sendWaitingMedia,/);
  assert.match(rail, /window\.addEventListener\('online', flush\)/);
  const held = noteWithRef({ text: 'Door' }, { id: 'photo-1', kind: 'photo', path: 'p/1.jpg' });
  assert.equal(noteWithRef(held, { id: 'photo-1', kind: 'photo', path: 'p/1.jpg' }), held, 'a file lands once');
});

test('the rail waits for the annotation store to hydrate the open drawing', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /initialHydration: normalAnnotationHydration/);
  assert.match(viewer, /const annotationHydratedForDocument = Boolean\(\s*normalAnnotationHydration\?\.ready === true && normalAnnotationHydration\?\.documentId === pdfFile\?\.id,/);
  assert.match(viewer, /surveyMediaHydrationReady: annotationHydratedForDocument/);
  const rail = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
  assert.match(rail, /if \(!documentId \|\| !surveyMediaHydrationReady\) return undefined;[\s\S]*?flushSurveyMediaUploads\(documentId,/);
  assert.match(rail, /\}, \[pdfFile\?\.id, surveyMediaHydrationReady, updateSurveyMarkerNote, user\?\.id\]\);/);
});

test('KAL-1052: a photo this device had no room for says so, and is still sent', async () => {
  _resetSurveyMediaQueueForTests();
  // Node has no IndexedDB: nothing here can be written down.
  const kept = await queueSurveyMediaUpload({ documentId: 'doc-full', markerId: 'm', file: { name: 'a.png' }, kind: 'photo' });
  assert.equal(kept.onDevice, false);
  assert.match(waitingFileWords('The photo', kept.onDevice), /not saved on it\. Keep Survey open/);
  assert.match(waitingFileWords('The photo', true), /is saved on this device/);
  const uploads = [];
  await flushSurveyMediaUploads('doc-full', {
    upload: async (item) => { uploads.push(item.mediaId); return { id: item.mediaId }; },
    addRef: async () => true,
  });
  assert.deepEqual(uploads, [kept.mediaId]);
});

test('a server fault on one waiting file does not hold up the next, and drops neither (KAL-1018)', async () => {
  _resetSurveyMediaQueueForTests();
  const documentId = 'doc-server-fault';
  for (const name of ['a.jpg', 'b.jpg']) await queueSurveyMediaUpload({ documentId, markerId: 'm1', kind: 'photo', file: new File(['x'], name, { type: 'image/jpeg' }) });
  const dropped = [];
  let down = true;
  const upload = async ({ file, mediaId }) => {
    if (down && file.name === 'a.jpg') throw Object.assign(new Error('down'), { code: 'server' });
    return { id: mediaId, name: file.name };
  };
  const added = [];
  const run = () => flushSurveyMediaUploads(documentId, { upload, addRef: (_id, ref) => { added.push(ref.name); return true; }, onDropped: (item) => dropped.push(item) });
  await run();
  assert.deepEqual(added, ['b.jpg']);
  assert.equal((await listQueuedSurveyMedia(documentId)).length, 1);
  down = false;
  await run();
  assert.deepEqual(added, ['b.jpg', 'a.jpg']);
  assert.deepEqual(dropped, []);
});
