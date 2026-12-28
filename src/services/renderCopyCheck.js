// KAL-1028: display copies written before they said whether the document's own
// store holds their marks (utils/renderCopyRoom.js). Only a document whose store
// is empty is ever filled from its copy, so a document with saved marks on the
// server does not need it. Asked once, and only when the old copies are many.
// The server knows nothing of a file kept on this device: its old copy stays.
import { isDeviceDocumentId } from './deviceFiles.js';
import {
  RENDER_COPIES_MAX_CHARS, listRenderCopies, markRenderCopiesSettled, trimRenderCopies,
} from '../utils/renderCopyRoom.js';

const BATCH = 50;

export async function checkOldRenderCopies({ client, storage = globalThis.localStorage }) {
  const copies = listRenderCopies(storage);
  if (copies.reduce((sum, { chars }) => sum + chars, 0) < RENDER_COPIES_MAX_CHARS / 2) return;
  const ids = [...new Set(copies
    .filter((copy) => copy.documentId && !isDeviceDocumentId(copy.documentId) && !copy.settled && !copy.cleared)
    .map(({ documentId }) => documentId))];
  const saved = new Set();
  for (let at = 0; at < ids.length; at += BATCH) {
    const some = ids.slice(at, at + BATCH);
    const answers = await Promise.all(['annotation_snapshots', 'annotation_updates'].map((table) => (
      client.from(table).select('document_id').in('document_id', some).limit(1000))));
    // No answer proves nothing: those copies stay.
    for (const { data } of answers) for (const row of data || []) saved.add(row.document_id);
  }
  if (!saved.size) return;
  markRenderCopiesSettled(storage, saved);
  trimRenderCopies(storage);
}
