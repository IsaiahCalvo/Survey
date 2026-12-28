// KAL-1028: display copies written before they said whether the document's own
// store holds their marks (utils/renderCopyRoom.js). A document is filled from
// its copy only while that store holds no marks at all, so a copy of a document
// with marks on the server is not needed for that. The stored document is read
// to be sure: a row there can also be a note with no marks. Oldest first, one at
// a time, and only until few such copies are left.
// The server knows nothing of a file kept on this device: its old copy stays.
import { isDeviceDocumentId } from './deviceFiles.js';
import {
  RENDER_COPIES_MAX_CHARS, listRenderCopies, markRenderCopiesSettled, trimRenderCopies,
} from '../utils/renderCopyRoom.js';

async function countStoredMarks(client, documentId) {
  const { countDocumentMarks, loadStoredAnnotationDoc } = await import('./documentVersionMarks.js');
  const doc = await loadStoredAnnotationDoc(client, documentId);
  try { return countDocumentMarks(doc).total; } finally { doc.destroy(); }
}

export async function checkOldRenderCopies({ client, storage = globalThis.localStorage, countMarks = countStoredMarks }) {
  const unknown = listRenderCopies(storage).filter((copy) => copy.unknown);
  let left = unknown.reduce((sum, { chars }) => sum + chars, 0);
  for (const { documentId, chars } of unknown) {
    if (left <= RENDER_COPIES_MAX_CHARS / 2) break;
    if (isDeviceDocumentId(documentId)) continue;
    let marks = 0;
    try { marks = await countMarks(client, documentId); } catch { /* no answer proves nothing: it stays */ }
    if (!marks) continue;
    markRenderCopiesSettled(storage, new Set([documentId]));
    left -= chars;
  }
  trimRenderCopies(storage);
}
