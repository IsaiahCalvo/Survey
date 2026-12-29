// The page count Home and the agent read (documents.page_count) after a page
// is added or deleted. Page changes are records in the shared document and
// never touch the row (utils/pageRecords.js), so Home went on naming the
// count of the file as first uploaded (#2576). Best effort: a count that
// can't be saved now is sent once when the connection is back, also after the
// app was closed in between (KAL-1044: it was lost then, and Home, the
// preview and a copy of the file went on naming the old count).
import { onServerBack } from '../utils/serverReachable.js';

const KEPT_KEY = 'survey_page_counts_waiting';
const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };
function keptCounts() {
  try { return Object.entries(JSON.parse(storage()?.getItem(KEPT_KEY) || '{}') || {}).filter(([, n]) => n > 0); } catch { return []; }
}
function keep(documentId, count) {
  const kept = Object.fromEntries(keptCounts());
  if (count) kept[documentId] = count; else if (kept[documentId]) delete kept[documentId]; else return;
  try {
    if (Object.keys(kept).length) storage()?.setItem(KEPT_KEY, JSON.stringify(kept)); else storage()?.removeItem(KEPT_KEY);
  } catch { /* full or private */ }
}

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
  if (!error || error.code) { wanted.delete(documentId); keep(documentId, null); return; } // saved, or the server said no
  keep(documentId, count);
  if (waiting || typeof window === 'undefined') return;
  waiting = true;
  const again = () => {
    if (!waiting) return;
    waiting = false;
    stop();
    window.removeEventListener?.('online', again);
    for (const id of [...wanted.keys()]) send(client, id);
  };
  const stop = onServerBack(again);
  window.addEventListener('online', again);
}

export function saveDocumentPageCount(client, documentId, pageCount) {
  if (!client || !documentId || !(pageCount > 0)) return Promise.resolve();
  wanted.set(documentId, pageCount);
  lists.forEach((setRows) => setRows((rows) => (rows?.some?.((row) => row?.id === documentId && row.page_count !== pageCount)
    ? rows.map((row) => (row?.id === documentId ? { ...row, page_count: pageCount } : row))
    : rows)));
  return send(client, documentId);
}

/** Keep a list of document rows (a React setState) on the counts saved here.
 *  With a client, counts left from an earlier run are sent too. */
export function followDocumentPageCounts(setRows, client = null) {
  lists.add(setRows);
  if (client) keptCounts().forEach(([id, count]) => { if (!wanted.has(id)) saveDocumentPageCount(client, id, count); });
  return () => { lists.delete(setRows); };
}
