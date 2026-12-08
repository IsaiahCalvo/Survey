// Kept apart from driveFilesClient.js (no app imports) so node tests can load it.

/**
 * The live document already linked to this drive file, or null. Opening the
 * same OneDrive file again ("Open in Survey" in OneDrive, or Survey's own
 * OneDrive picker) opens that document instead of adding a copy: after a save
 * back the file's bytes differ from the first upload, so the upload's
 * same-bytes check no longer finds it, and each open made a new document
 * (on Free, it hit the document limit). The browser can't read a link's drive
 * and item ids, so the server's driveLinkedDocument action looks it up and
 * returns only a document the caller can open. Any failure (including a
 * server without that action yet) falls back to a normal open.
 */
export async function findLinkedDocument({ driveId, itemId, provider = 'msgraph' } = {}, { call } = {}) {
  if (typeof call !== 'function' || !driveId || !itemId) return null;
  try {
    const out = await call('driveLinkedDocument', { driveId, itemId, ...(provider === 'google' ? { provider } : {}) });
    const doc = out && !out.error ? out.document : null;
    return doc && doc.id && !doc.archived && !doc.superseded_by ? doc : null;
  } catch {
    return null;
  }
}
