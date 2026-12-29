// KAL-1037: photos, signatures and recordings made with no internet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeNoteMedia } from '../src/services/surveyMediaService.js';
import { _resetSurveyMediaQueueForTests, flushSurveyMediaUploads, listQueuedDocuments, listQueuedSurveyMedia, queueSurveyMediaUpload, removeQueuedSurveyMedia } from '../src/services/surveyMediaUploadQueue.js';
import { markersWithWaitingMedia, sendClosedDocumentMedia, sendWaitingMedia } from '../src/services/waitingMarkerMedia.js';

const DOC = '11111111-1111-4111-8111-111111111111';
const ME = 'user-1';
const file = (name = 'a.jpg') => Object.assign(new Blob([new Uint8Array([1])], { type: 'image/jpeg' }), { name });
const keep = (markerId, meta = {}) => queueSurveyMediaUpload({ documentId: DOC, markerId, file: file(), kind: 'photo', meta: { actorId: ME, ...meta } });
const server = (reply) => ({ from: () => ({ select: () => ({ eq: () => ({ limit: async () => reply }) }) }) });
const online = server({ data: [{ id: DOC }] });
const upload = async ({ mediaId }) => ({ id: mediaId, kind: 'photo', path: `${DOC}/m/${mediaId}.jpg`, createdAt: '2030-01-01T00:00:00.000Z' });
const openWith = (markers, log = []) => async () => ({
  getSurveyMarkers: () => markers.now,
  applySurveyMarkers: (next) => { markers.now = next; },
  drain: async () => log.push('drain'),
  destroy: async () => log.push('destroy'),
  getSyncStatus: () => ({ healthy: true, queueSize: 0 }),
});

test('files of a closed document are sent from Home, once, with their line answered', async () => {
  _resetSurveyMediaQueueForTests();
  const note = await keep('m1');
  const signature = await keep('m1', { line: { id: 'l1', kind: 'signature', name: 'Sign signature' } });
  const markers = { now: { m1: { name: 'Door', note: { text: 'Front' }, checklistResponses: { l0: { selection: 'Yes' } } } } };
  const log = [];
  assert.equal(await sendClosedDocumentMedia({ supabase: online, actorId: ME, open: openWith(markers, log), upload }), 2);
  const media = normalizeNoteMedia(markers.now.m1.note);
  assert.deepEqual(media.map((m) => [m.id, m.lineId || null]), [[note.mediaId, null], [signature.mediaId, 'l1']]);
  assert.equal(markers.now.m1.note.text, 'Front');
  assert.equal(markers.now.m1.checklistResponses.l0.selection, 'Yes');
  assert.match(markers.now.m1.checklistResponses.l1.selection, /^Signed (?!2030)\d{4}-\d\d-\d\d$/, 'the day it was signed, not the day it was sent');
  assert.equal(log.at(-1), 'destroy');
  assert.equal((await listQueuedDocuments()).size, 0);
  assert.equal(await sendClosedDocumentMedia({ supabase: online, actorId: ME, open: () => assert.fail('nothing waits'), upload }), 0);
});

test('a document the viewer has open, another person\'s files, a locked or unseen document are left alone', async () => {
  _resetSurveyMediaQueueForTests();
  await keep('m1');
  const never = () => assert.fail('must not open');
  assert.equal(await sendClosedDocumentMedia({ supabase: online, actorId: ME, open: async () => null, upload }), 0);
  assert.equal(await sendClosedDocumentMedia({ supabase: online, actorId: 'user-2', open: never, upload }), 0);
  assert.equal(await sendClosedDocumentMedia({ supabase: server({ data: [{ id: DOC, locked_at: 'now' }] }), actorId: ME, open: never, upload }), 0);
  assert.equal(await sendClosedDocumentMedia({ supabase: server({ data: [] }), actorId: ME, open: never, upload }), 0);
  assert.equal((await listQueuedSurveyMedia(DOC)).length, 1);
});

test('a deleted marker\'s file waits and is not uploaded again and again; the next one goes', async () => {
  _resetSurveyMediaQueueForTests();
  await keep('gone');
  await keep('m1');
  let uploads = 0;
  const markers = { now: { m1: { note: {} } } };
  const count = (args) => { uploads += 1; return upload(args); };
  assert.equal(await sendClosedDocumentMedia({ supabase: online, actorId: ME, open: openWith(markers), upload: count }), 1);
  await sendClosedDocumentMedia({ supabase: online, actorId: ME, open: openWith(markers), upload: count });
  assert.equal(uploads, 1);
  assert.deepEqual((await listQueuedSurveyMedia(DOC)).map((i) => i.markerId), ['gone']);
});

test('a refusal drops a file only when the server shows this person the document', async () => {
  const refuse = async () => { throw Object.assign(new Error('no'), { code: 'forbidden' }); };
  const send = (client) => sendWaitingMedia({ documentId: DOC, markerId: 'm1', meta: { actorId: ME } }, { client, upload: refuse });
  await assert.rejects(send(online), { code: 'forbidden' });
  await assert.rejects(send(server({ data: [] })), { code: 'network' });
  await assert.rejects(send(server({ error: { status: 401 } })), { code: 'network' });
});

test('a file removed while it is being sent does not come back', async () => {
  _resetSurveyMediaQueueForTests();
  const item = await keep('m1');
  const removed = [];
  await flushSurveyMediaUploads(DOC, {
    upload: async (args) => { await removeQueuedSurveyMedia(item); return upload(args); },
    addRef: () => assert.fail('it was removed'),
    onRemoved: (ref) => removed.push(ref.id),
  });
  assert.deepEqual(removed, [item.mediaId]);
});

test('a job file made before the files are sent has them, named as they will be', async () => {
  _resetSurveyMediaQueueForTests();
  const sound = await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm1', file: Object.assign(new Blob([new Uint8Array(4)], { type: 'audio/webm' }), { name: 'a.webm' }), kind: 'audio', durationMs: 900, meta: { actorId: ME } });
  await queueSurveyMediaUpload({ documentId: DOC, markerId: 'm1', file: file(), kind: 'audio', meta: { actorId: 'user-2' } });
  const before = { m1: { note: { text: 'Hi' } }, m2: { name: 'x' } };
  const { markers, blobs } = await markersWithWaitingMedia(DOC, before, ME);
  const path = `${DOC}/m1/${sound.mediaId}.webm`;
  assert.deepEqual(normalizeNoteMedia(markers.m1.note).map((m) => [m.id, m.path, m.durationMs]), [[sound.mediaId, path, 900]]);
  assert.equal(markers.m1.note.text, 'Hi');
  assert.equal(blobs.get(path).size, 4);
  assert.deepEqual(before, { m1: { note: { text: 'Hi' } }, m2: { name: 'x' } }, 'the open document is not changed');
});

test('printing a hidden frame gives the keyboard back', async () => {
  const { JSDOM } = await import('jsdom');
  const { printFrame } = await import('../src/utils/printFrame.js');
  const dom = new JSDOM('<button id="b">x</button><iframe></iframe>');
  const saved = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  try {
    const button = dom.window.document.getElementById('b');
    const frame = dom.window.document.querySelector('iframe');
    dom.window.focus = () => {};
    let printed = 0;
    Object.defineProperty(frame, 'contentWindow', { value: { focus: () => { button.blur(); }, print: () => { printed += 1; } } });
    button.focus();
    printFrame(frame);
    assert.equal(printed, 1);
    assert.equal(dom.window.document.activeElement, button);
  } finally {
    Object.assign(globalThis, saved);
    dom.window.close();
  }
});
