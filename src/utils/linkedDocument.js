// Where the document a link names is now. A link keeps the id it was made with, and a drawing gets a new one with
// each new version, so an old link goes on to the version in use (KAL-1055).

const LONGEST_CHAIN = 50;

/**
 * { state: 'here', row }     the version in use, at the end of the chain
 * { state: 'archive', row }  that version, in Archive
 * { state: 'gone' }          deleted, over the plan's limit, or not shared with this account
 * Throws when the server doesn't say: a list that failed to load must not call a real document missing.
 */
export async function whereDocumentIs(client, documentId) {
  let id = documentId;
  for (let step = 0; step < LONGEST_CHAIN; step += 1) {
    const { data: row, error } = await client.from('documents').select('*').eq('id', id).maybeSingle();
    // 22P02: the address holds something that is not a document id at all.
    if (error && error.code !== '22P02') throw error;
    if (!row || row.archived) return { state: 'gone' };
    if (!row.superseded_by) return { state: row.user_archived_at ? 'archive' : 'here', row };
    id = row.superseded_by;
  }
  return { state: 'gone' };
}

/** What a person is told about a link whose document is in Archive, and whether they can restore it from there. */
export function archivedLinkWords(row, userId) {
  const name = `“${row.name || 'This document'}”`;
  if (row.user_id !== userId) return { words: `${name} is in Archive. Ask its owner to restore it. Then open this link again.`, canRestore: false };
  if (row.archive_group_id) return { words: `${name} is in Archive with its project. Restore the project. Then open this link again.`, canRestore: false };
  return { words: `${name} is in Archive.`, canRestore: true };
}
