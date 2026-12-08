// Kept apart from driveFilesClient.js (no app imports) so node tests can load it.

/**
 * The live document already linked to this drive file, or null. Opening the
 * same OneDrive file again ("Open in Survey" in OneDrive, or Survey's own
 * OneDrive picker) opens that document instead of adding a copy: after a save
 * back the file's bytes differ from the first upload, so the upload's
 * same-bytes check no longer finds it, and each open made a new document
 * (on Free, it hit the document limit). Archived or replaced documents don't
 * count; the newest link wins. Any failure falls back to a normal open.
 */
export async function findLinkedDocument({ driveId, itemId, provider = 'msgraph' } = {}, { client } = {}) {
  if (!client || !driveId || !itemId) return null;
  try {
    const { data: links, error } = await client
      .from('document_drive_links')
      .select('document_id, updated_at')
      .eq('provider', provider || 'msgraph')
      .eq('drive_id', driveId)
      .eq('item_id', itemId)
      .order('updated_at', { ascending: false })
      .limit(10);
    if (error || !links?.length) return null;
    const ids = links.map((link) => link.document_id).filter(Boolean);
    if (!ids.length) return null;
    const { data: docs, error: docError } = await client
      .from('documents')
      .select('id, name, file_path, content_sha256, archived, project_id, user_id, created_at, superseded_by')
      .in('id', ids)
      .eq('archived', false)
      .is('superseded_by', null);
    if (docError || !docs?.length) return null;
    for (const id of ids) {
      const doc = docs.find((row) => row.id === id);
      if (doc) return doc;
    }
    return null;
  } catch {
    return null;
  }
}
