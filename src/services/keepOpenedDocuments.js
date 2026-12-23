/**
 * The desktop app keeps every cloud document you open on that computer, so it
 * opens again with no internet (Isaiah, 2026-12-23, KAL-993). It is the same
 * store as "Make available offline" (offlineDocuments.js), with the same
 * rules: a refusal drops the copy and signing out empties the store.
 *
 * Copies kept this way are marked `auto`. When they pass the budget the ones
 * opened longest ago go first. A document the user switched on, one with marks
 * the server does not have, and one held on an older file never go.
 */
import { offlineDocuments, heldOfflineCopy } from './offlineDocuments.js';
import { unsentDocuments } from './offlineMarksSender.js';

export const AUTO_KEEP_BUDGET_BYTES = 2 * 1024 * 1024 * 1024;
export const AUTO_KEEP_MAX_FILE_BYTES = 400 * 1024 * 1024;

export const isDesktopApp = () => Boolean(globalThis.window?.electronAPI);

/**
 * After a cloud document's bytes arrived from the server.
 *   fetchRow(): the document's row, asked only when nothing is kept yet
 *   fetchStamp(): the stored file's version
 * Resolves true when the document is kept. Never rejects.
 */
export async function keepOpenedDocument({
  actorId, path, blob, fetchRow, fetchStamp,
  store = offlineDocuments(),
  isHeld = heldOfflineCopy,
  unsent = unsentDocuments,
  budgetBytes = AUTO_KEEP_BUDGET_BYTES,
  maxFileBytes = AUTO_KEEP_MAX_FILE_BYTES,
}) {
  try {
    if (!actorId || !path || !blob?.size || blob.size > maxFileBytes) return false;
    await store.load(actorId);
    const kept = store.pinnedPathEntry(actorId, path);
    if (kept) {
      await store.touch(actorId, kept.documentId);
      return true;
    }
    const [row, stamp] = await Promise.all([fetchRow(), fetchStamp()]);
    // The path moved on while this file was read: the next open keeps the new one.
    if (!row?.id || row.file_path !== path || isHeld(row.id)) return false;
    const stays = (meta) => isHeld(meta.documentId) || Boolean(unsent(actorId)[meta.documentId]);
    // A copy of an earlier file of this document that still carries unsent marks.
    if (store.isPinned(actorId, row.id) && stays({ documentId: row.id })) return false;
    await store.makeRoom(actorId, blob.size, { budgetBytes, stays });
    return await store.pin({ actorId, row, bytes: blob, stamp, auto: true });
  } catch (error) {
    console.warn('[offline-docs] opened document not kept:', error?.message || error);
    return false;
  }
}
