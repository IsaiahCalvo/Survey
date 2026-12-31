// The template version the seeded survey drawing keeps (PDFViewer.jsx,
// surveyTemplateBinding). A spec that changes the shared template and takes the
// new version leaves it on the drawing, and later specs are then asked "Survey
// template updated". Read it before and put it back, or take it off to start
// as the seed does.
import zlib from 'node:zlib';
import * as Y from 'yjs';
import { bytesToPgHex } from '../../supabase/functions/_shared/pgBytea.js';
import { E2E_ACCOUNTS, E2E_SURVEY } from './accounts.mjs';
import { adminClient, apiClientFor, expect } from './helpers.mjs';

const BINDING = `surveyTemplateBinding:${E2E_SURVEY.templateId}`;
const META_MAP = 'annoMeta'; // annotationDocStore.js
const hexBytes = (hex) => Buffer.from(String(hex).replace(/^\\x/, ''), 'hex');

// The whole stored doc: the snapshot, then every update after it, a page at
// a time (the API caps one read at 1,000 rows; annotationDocSync.js pages the
// same way). A failed read throws, so it never looks like "key absent".
const UPDATE_PAGE_ROWS = 500;
async function storedDoc() {
  const admin = adminClient();
  const doc = new Y.Doc();
  const { data: snap, error: snapError } = await admin.from('annotation_snapshots').select('snapshot, at_seq, encoding_version').eq('document_id', E2E_SURVEY.documentId).maybeSingle();
  if (snapError) throw snapError;
  let cursor = 0;
  if (snap?.snapshot) {
    let bytes = hexBytes(snap.snapshot);
    if (Number(snap.encoding_version) === 2) bytes = zlib.gunzipSync(bytes);
    Y.applyUpdate(doc, bytes);
    cursor = Number(snap.at_seq) || 0;
  }
  for (;;) {
    const { data: rows, error } = await admin.from('annotation_updates').select('seq, data').eq('document_id', E2E_SURVEY.documentId).gt('seq', cursor).order('seq').limit(UPDATE_PAGE_ROWS);
    if (error) throw error;
    for (const row of rows || []) Y.applyUpdate(doc, hexBytes(row.data));
    if (!rows || rows.length < UPDATE_PAGE_ROWS) break;
    cursor = Number(rows[rows.length - 1].seq);
  }
  return doc;
}

/** @returns {Promise<{had: boolean, value: any}>} the version the drawing keeps now */
export async function readKeptVersion() {
  const meta = (await storedDoc()).getMap(META_MAP);
  return { had: meta.has(BINDING), value: structuredClone(meta.get(BINDING) ?? null) };
}

/** Put a kept version back, or take it off: `{ had: false }` is how the seed leaves it. */
export async function writeKeptVersion(kept) {
  const doc = await storedDoc();
  const meta = doc.getMap(META_MAP);
  const same = kept.had
    ? JSON.stringify(meta.get(BINDING)) === JSON.stringify(kept.value)
    : !meta.has(BINDING);
  if (same) return;
  const before = Y.encodeStateVector(doc);
  doc.transact(() => { if (kept.had) meta.set(BINDING, kept.value); else meta.delete(BINDING); });
  const owner = await apiClientFor(E2E_ACCOUNTS.owner);
  const { error } = await owner.rpc('append_annotation_update', {
    p_document_id: E2E_SURVEY.documentId,
    p_client_id: `e2e-kept-version-${Date.now()}`,
    p_client_seq: 1,
    p_data: bytesToPgHex(Y.encodeStateAsUpdate(doc, before)),
  });
  if (error) throw error;
  const after = await readKeptVersion();
  expect(after.had).toBe(kept.had);
  if (kept.had) expect(after.value).toEqual(kept.value);
}
