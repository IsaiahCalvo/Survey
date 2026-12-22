// The page count Home and the agent read (documents.page_count) after a page
// is added or deleted. Page changes are records in the shared document and
// never touch the row (utils/pageRecords.js), so Home went on naming the
// count of the file as first uploaded (#2576). Best effort: a count that
// can't be saved now is sent once when the connection is back.

const wanted = new Map();
const lists = new Set();
let waiting = false;

async function send(client, documentId) {
  const count = wanted.get(documentId);
  let error = null;
  try {
    ({ error } = await client.from('documents').update({ page_count: count }).eq('id', documentId));
  } catch (err) {
    error = err;
  }
  if (wanted.get(documentId) !== count) return;
  if (!error || error.code) { wanted.delete(documentId); return; } // saved, or the server said no
  if (waiting || typeof window === 'undefined') return;
  waiting = true;
  window.addEventListener('online', () => {
    waiting = false;
    for (const id of [...wanted.keys()]) send(client, id);
  }, { once: true });
}

export function saveDocumentPageCount(client, documentId, pageCount) {
  if (!client || !documentId || !(pageCount > 0)) return Promise.resolve();
  wanted.set(documentId, pageCount);
  lists.forEach((setRows) => setRows((rows) => (rows?.some?.((row) => row?.id === documentId && row.page_count !== pageCount)
    ? rows.map((row) => (row?.id === documentId ? { ...row, page_count: pageCount } : row))
    : rows)));
  return send(client, documentId);
}

/** Keep a list of document rows (a React setState) on the counts saved here. */
export function followDocumentPageCounts(setRows) {
  lists.add(setRows);
  return () => { lists.delete(setRows); };
}
