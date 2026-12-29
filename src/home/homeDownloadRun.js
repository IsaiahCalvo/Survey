// Download from Home (KAL-1001, E43): the file is made here and the person
// stays on Home, as in Plot and Walkthru. Before, the document opened and the
// viewer's own Download with marks ran. The marks come from the same store
// the viewer reads, and the PDF from the same writer, so the file is the same.
import { DEVICE_ACTOR_ID, deviceFiles, isDeviceDocumentId } from '../services/deviceFiles.js';
import { offlineDocuments } from '../services/offlineDocuments.js';
import { loadMarkAuthorNamer } from '../utils/exportMarkAuthors.js';

const REGISTRY_PREFIX = 'annoflat:';

export const homeDownloadName = (name, marked) => {
  const base = String(name || 'document').replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*]/g, '-').trim() || 'document';
  return `${base}${marked ? '-annotated' : ''}.pdf`;
};

async function bytesOf(blob) {
  if (blob instanceof Uint8Array) return blob;
  if (blob instanceof ArrayBuffer) return new Uint8Array(blob);
  return new Uint8Array(await blob.arrayBuffer());
}

async function storedPdf(doc, download) {
  if (isDeviceDocumentId(doc.id)) {
    const kept = await deviceFiles().read(doc.id);
    if (!kept) throw new Error('This file is no longer on this device.');
    return bytesOf(kept.bytes);
  }
  // Just added: its bytes are still here, maybe not stored yet.
  if (typeof doc.file?.arrayBuffer === 'function') return bytesOf(doc.file);
  const path = doc.file_path || doc.filePath;
  if (path) return bytesOf(await download(path));
  if (doc.dataUrl) return bytesOf(await (await fetch(doc.dataUrl)).blob());
  throw new Error('This file has nothing to download.');
}

/* This screen's own copy of the marks as one update: an open tab's live
   marks, else what this device kept (work done with no signal included). */
async function marksHere(documentId, actorUserId, client) {
  const [{ openAnnotationDoc, isAnnotationDocLive }, { getOrCreateYDoc, releaseYDoc }, Y] = await Promise.all([
    import('../services/annotationDocSync.js'),
    import('../lib/collab/ydocRegistry.js'),
    import('yjs'),
  ]);
  if (isAnnotationDocLive(documentId, actorUserId)) {
    // Read only: a second handle would add a second writer to the open tab's copy.
    const key = `${REGISTRY_PREFIX}${documentId}:${actorUserId}`;
    try { return { live: true, update: Y.encodeStateAsUpdate(getOrCreateYDoc(key)) }; } finally { releaseYDoc(key); }
  }
  const handle = await openAnnotationDoc({ documentId, supabase: client, actorUserId, enableRealtime: false });
  try {
    return { live: false, update: Y.encodeStateAsUpdate(handle.doc) };
  } finally {
    await handle.destroy();
  }
}

/**
 * Whether this device can hold marks the server has not seen, or must stand in
 * for it with no internet: an open tab, a kept file, or unsent work. Asking
 * first saves a second read of every other file.
 */
export async function marksHeldHere(documentId, actorUserId) {
  if (!actorUserId) return false;
  const [{ isAnnotationDocLive }, { unsentDocuments }] = await Promise.all([
    import('../services/annotationDocSync.js'),
    import('../services/offlineMarksSender.js'),
  ]);
  return isAnnotationDocLive(documentId, actorUserId)
    || offlineDocuments().isPinned(actorUserId, documentId)
    || Boolean(unsentDocuments(actorUserId)[documentId]);
}

/** A document's marks: the server's, joined with this device's own. The caller destroys it. */
export async function readMarks(documentId, actorUserId, client) {
  const [{ createDetachedYDoc }, { loadStoredAnnotationDoc }, Y] = await Promise.all([
    import('../lib/collab/ydocRegistry.js'),
    import('../services/documentVersionMarks.js'),
    import('yjs'),
  ]);
  const onDevice = isDeviceDocumentId(documentId);
  const here = await marksHere(documentId, onDevice ? DEVICE_ACTOR_ID : actorUserId, onDevice ? null : client);
  let doc = null;
  if (!onDevice) {
    try {
      doc = await loadStoredAnnotationDoc(client, documentId, { complete: true });
    } catch (error) {
      // No answer: this device's copy will do only when it is known to hold
      // the marks (an open tab, or a file kept for offline use). Otherwise the
      // file would come out without marks and nobody would know.
      if (!here.live && !offlineDocuments().isPinned(actorUserId, documentId)) throw error;
    }
  }
  doc = doc || createDetachedYDoc(`home-download:${documentId}`);
  Y.applyUpdate(doc, here.update);
  return doc;
}

/** Makes the PDF and hands it over. -> { canceled, fileName } */
export async function downloadHomeDocument({ client, user, document: doc, download, deliver = null, marks = readMarks }) {
  const bytes = await storedPdf(doc, download);
  const { withMarksFrom } = await import('./projectExportRun.js');
  let out = bytes;
  const store = await marks(doc.id, user?.id, client);
  try {
    out = await withMarksFrom(store, doc.id, bytes, { authorNameFor: await loadMarkAuthorNamer(client, doc.id, user) });
  } finally {
    try { store.destroy(); } catch { /* */ }
  }
  const fileName = homeDownloadName(doc.name, out !== bytes);
  const send = deliver || (await import('../utils/xfdfExport/deliverFile.js')).deliverGeneratedFile;
  const result = await send({ data: out, fileName, mimeType: 'application/pdf', title: 'Download PDF', filterName: 'PDF files', extensions: ['pdf'] });
  return { canceled: Boolean(result?.canceled), fileName };
}
