// Manage team -> a person's "View activity": the files of one project that
// person edited, latest first. Read from document_history_events, which the
// app writes for every markup change; the database only returns rows for
// documents the viewer can open.
import { supabase } from '../supabaseClient.js';
import { readLibraryRows } from '../home/homeLibrary.js';

// The server hands back at most 1,000 rows a read, and the ids travel in the
// address, so a big project is asked about a part at a time.
const DOCS_A_READ = 100;
const EVENTS_A_READ = 1000;

// rows: [{ document_id, occurred_at }], names: Map(document id -> file name).
// One entry per file: its newest edit and how many edits were seen.
export function groupEditsByFile(rows, names) {
  const byDoc = new Map();
  for (const row of rows || []) {
    const at = Date.parse(row?.occurred_at);
    if (!row?.document_id || Number.isNaN(at)) continue;
    const cur = byDoc.get(row.document_id);
    if (cur) {
      cur.count += 1;
      if (at > cur.at) cur.at = at;
    } else {
      byDoc.set(row.document_id, { documentId: row.document_id, file: names.get(row.document_id) || 'Untitled', at, count: 1 });
    }
  }
  return [...byDoc.values()].sort((a, b) => b.at - a.at);
}

export async function listMemberProjectEdits(projectId, userId) {
  if (!supabase || !projectId || !userId) return [];
  const { data: docs, error: docError } = await readLibraryRows(() => supabase
    .from('documents').select('id, name').eq('project_id', projectId).order('id'));
  if (docError) throw docError;
  if (!docs?.length) return [];
  const names = new Map(docs.map((d) => [d.id, d.name]));
  const parts = [];
  for (let at = 0; at < docs.length; at += DOCS_A_READ) parts.push(docs.slice(at, at + DOCS_A_READ).map((d) => d.id));
  const reads = await Promise.all(parts.map((ids) => supabase
    .from('document_history_events')
    .select('document_id, occurred_at')
    .eq('user_id', userId)
    .in('document_id', ids)
    .order('occurred_at', { ascending: false })
    .limit(EVENTS_A_READ)));
  const failed = reads.find((read) => read.error);
  if (failed) throw failed.error;
  return groupEditsByFile(reads.flatMap((read) => read.data || []), names);
}
