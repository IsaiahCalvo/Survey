/**
 * Photos, videos, recordings and signatures put on a Survey Marker with no
 * signal: how they wait on this device, and how they are sent.
 *
 * surveyMediaUploadQueue.js holds the files. The open document's rail sends
 * its own (SurveySpacesRail). sendClosedDocumentMedia sends the rest from
 * anywhere in the app, so work done offline does not wait for someone to open
 * that same document again (KAL-1037).
 */
import {
  buildNoteWithMedia, buildSurveyMediaPath, getSurveyMediaUserId, normalizeMediaMime, normalizeNoteMedia,
  preparePhotoForUpload, uploadSurveyMedia,
} from './surveyMediaService.js';
import { flushSurveyMediaUploads, listQueuedDocuments, listQueuedSurveyMedia, queueSurveyMediaUpload } from './surveyMediaUploadQueue.js';
import { deleteSurveyMediaOrQueue } from './surveyMediaDeleteQueue.js';
import { lineMediaAnswer, lineMediaOf } from './lineMedia.js';
import { heldOfflineCopy } from './offlineDocuments.js';
import { isDocumentWaiting } from './offlineLibrary.js';
import { serverRow, unsentDocuments } from './offlineMarksSender.js';

/**
 * Keeps a file for later. `line`: { id, kind, name } when it answers a Photo
 * or Signature line of the checklist.
 */
export async function keepMarkerMedia({ line = null, ...file }) {
  const actorId = await getSurveyMediaUserId();
  return queueSurveyMediaUpload({ ...file, meta: { actorId, ...(line ? { line } : {}) } });
}

/** The patch that puts a sent file on its marker's note, once. */
export const noteWithRef = (note, ref) => {
  const media = normalizeNoteMedia(note);
  return media.some((m) => m.id === ref.id) ? note : buildNoteWithMedia(note, [...media, ref]);
};

/** A line's answer follows its media, as in LineMediaAnswer; null for other files. */
export const lineAnswerOf = (ref) => (ref?.line ? {
  lineId: ref.line.id,
  answerOf: (note) => lineMediaAnswer({ kind: ref.line.kind }, lineMediaOf(note, ref.line.id)),
} : null);

/**
 * Sends one waiting file. It keeps the time it was made (a signature made on
 * Monday is not "Signed Wednesday").
 *
 * The queue drops a file the server refuses. Two refusals are not about the
 * file: its document was made offline too and is not on the server yet, or the
 * sign-in had run out and is still being renewed. Then the server shows this
 * person no such document, and the file goes on waiting.
 */
export async function sendWaitingMedia({ meta, createdAt, ...args }, { client, upload = uploadSurveyMedia } = {}) {
  let ref;
  try {
    ref = await upload(args);
  } catch (error) {
    if (error?.code !== 'forbidden') throw error;
    const sees = !isDocumentWaiting(meta?.actorId, args.documentId)
      && Boolean((await serverRow(client || (await import('../supabaseClient.js')).supabase, args.documentId))?.row);
    if (sees) throw error;
    throw Object.assign(new Error('The document is not reachable yet.'), { code: 'network' });
  }
  return {
    ...ref,
    ...(createdAt ? { createdAt: new Date(createdAt).toISOString() } : {}),
    ...(meta?.line ? { lineId: meta.line.id, line: meta.line, ...(meta.line.name ? { name: meta.line.name } : {}) } : {}),
  };
}

async function openClosedDocument({ supabase, actorId, documentId }) {
  const [{ openAnnotationDoc, isAnnotationDocLive }, { createDetachedYDoc }] = await Promise.all([
    import('./annotationDocSync.js'),
    import('../lib/collab/ydocRegistry.js'),
  ]);
  if (isAnnotationDocLive(documentId, actorId)) return null; // the viewer sends it
  return openAnnotationDoc({
    documentId, supabase, actorUserId: actorId, enableRealtime: false,
    doc: createDetachedYDoc(`offline-media:${documentId}`),
  });
}

const DOCUMENT_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
let running = null;

/** One pass over the documents with waiting files that nobody has open. Never throws; returns how many files went. */
export function sendClosedDocumentMedia({ supabase, actorId, open = openClosedDocument, upload = uploadSurveyMedia }) {
  if (!supabase?.from || !actorId || globalThis.navigator?.onLine === false) return Promise.resolve(0);
  running ||= (async () => {
    let sent = 0;
    for (const [documentId, owners] of await listQueuedDocuments()) {
      // Only this person's files, and marks go first (offlineMarksSender.js
      // decides whether they may): the marker itself can be one of them.
      if (!DOCUMENT_ID.test(documentId) || !owners.has(actorId) || heldOfflineCopy(documentId) || unsentDocuments(actorId)[documentId]) continue;
      const answer = await serverRow(supabase, documentId);
      if (!answer) break; // no server: the next pass tries again
      if (!answer.row || answer.row.locked_at) continue;
      let handle = null;
      try {
        handle = await open({ supabase, actorId, documentId });
        if (!handle) continue;
        const { uploaded } = await flushSurveyMediaUploads(documentId, {
          only: (item) => item.meta?.actorId === actorId && Boolean(handle.getSurveyMarkers()?.[item.markerId]),
          onRemoved: deleteSurveyMediaOrQueue,
          upload: (args) => sendWaitingMedia(args, { client: supabase, upload }),
          addRef: async (markerId, ref) => {
            const markers = handle.getSurveyMarkers();
            const marker = markers?.[markerId];
            if (!marker) return 'gone';
            const note = noteWithRef(marker.note, ref);
            const line = lineAnswerOf(ref);
            const responses = marker.checklistResponses;
            handle.applySurveyMarkers({
              ...markers,
              [markerId]: {
                ...marker,
                note,
                ...(line ? { checklistResponses: { ...responses, [line.lineId]: { ...responses?.[line.lineId], selection: line.answerOf(note) } } } : {}),
              },
            });
            await handle.drain();
            const status = handle.getSyncStatus();
            return status.healthy !== false && status.queueSize === 0;
          },
        });
        sent += uploaded;
      } catch (error) {
        console.warn('[surveyMedia] waiting files not sent yet:', error?.message || error);
      } finally {
        await handle?.destroy?.();
      }
    }
    return sent;
  })().catch(() => 0).finally(() => { running = null; });
  return running;
}

/**
 * For a job file made before the files are sent: the markers with their
 * waiting files on them, exactly as they will be once sent, and `blobs`
 * (path -> file) to read them from.
 */
export async function markersWithWaitingMedia(documentId, markers, actorId) {
  const next = { ...markers };
  const blobs = new Map();
  for (const row of await listQueuedSurveyMedia(documentId)) {
    const marker = next[row.markerId];
    if (!marker || !row.blob || (row.meta?.actorId && row.meta.actorId !== actorId)) continue;
    const type = normalizeMediaMime(row.type, row.name);
    const { blob, mime } = row.kind === 'photo' ? await preparePhotoForUpload(row.blob, type) : { blob: row.blob, mime: type };
    const path = buildSurveyMediaPath({ documentId, markerId: row.markerId, mediaId: row.mediaId, mime });
    blobs.set(path, blob);
    next[row.markerId] = {
      ...marker,
      note: noteWithRef(marker.note, {
        id: row.mediaId, kind: row.kind, mime, path, name: row.meta?.line?.name || row.name, size: blob.size,
        createdAt: new Date(row.createdAt).toISOString(),
        ...(row.durationMs ? { durationMs: row.durationMs } : {}),
        ...(row.meta?.line ? { lineId: row.meta.line.id } : {}),
      }),
    };
  }
  return { markers: next, blobs };
}
