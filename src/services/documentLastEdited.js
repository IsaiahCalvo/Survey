// "Last edited" in the lists already on screen (KAL-1018). The database moves
// documents.updated_at when a History line comes in (20261230120000); this
// moves the same date in the rows Home holds, so a drawing just marked up is
// first in the list on the way back, with no new read. Once a minute for each
// document, as in the database.
const ONCE_IN_MS = 60_000;

export function withEditedAt(rows, documentId, at) {
  const editedMs = Date.parse(at || '');
  if (!documentId || !Number.isFinite(editedMs)) return rows;
  const older = (row) => row?.id === documentId && !(editedMs - Date.parse(row.updated_at || '') < ONCE_IN_MS);
  return rows?.some?.(older) ? rows.map((row) => (older(row) ? { ...row, updated_at: at } : row)) : rows;
}

/** Keep a list of document rows (a React setState) on the edits made here. */
export function followDocumentEdits(setRows, target = globalThis.window) {
  if (!target?.addEventListener) return () => {};
  const onEdit = ({ detail }) => setRows((rows) => withEditedAt(rows, detail?.documentId, detail?.row?.occurred_at));
  target.addEventListener('document-history:event-recorded', onEdit);
  return () => target.removeEventListener('document-history:event-recorded', onEdit);
}
