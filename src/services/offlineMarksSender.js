/**
 * Sends marks made with no connection when their document is not open again.
 *
 * The annotation store sends what this device holds when a document is OPENED
 * (annotationDocSync.js, reconcile on open). Marks made offline, then quit,
 * sat on the device until someone opened that same document, while Home said
 * "Synced". The viewer notes each document that has unsent marks here; once
 * the server answers, each noted document that nobody has open is opened in
 * the background, sent and closed.
 *
 * Marks drawn on a kept copy ("Make available offline") go only onto the file
 * they were drawn on: same rule as the viewer's reconnect (#1997). Anything
 * else is left for the viewer, which says why.
 */
import { offlineDocuments, heldOfflineCopy, bytesSha256 } from './offlineDocuments.js';
import { WENT_ON_META } from '../../supabase/functions/_shared/suite/wentOnMeta.js';
import { forgetLateVersionWork, isLateWorkResting, lateVersionWork, noteLateVersionWork, restLateWork } from './lateVersionNotes.js';

const KEY = 'survey.offlineUnsentMarks.v1';
const SERVER_ANSWER_MS = 8_000;
export const UNSENT_CHECK_MS = 30_000;
const SAME_TIME_MS = 2 * 60_000; // two devices' clocks, and the way through the server

function readAll() {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function writeAll(all) {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(all)); } catch { /* blocked storage */ }
}

/** actorId's noted documents: { [documentId]: { copy: bool, sha: string, since: number } }. */
export function unsentDocuments(actorId) {
  return (actorId && readAll()[actorId]) || {};
}

function setEntry(actorId, documentId, entry) {
  const all = readAll();
  const mine = { ...all[actorId] };
  if (entry) mine[documentId] = { since: mine[documentId]?.since ?? Date.now(), ...entry }; else delete mine[documentId];
  if (Object.keys(mine).length > 0) all[actorId] = mine; else delete all[actorId];
  writeAll(all);
}

/** Edits of a document opened from the server that it does not have yet. */
export function noteUnsentMarks(actorId, documentId) {
  if (!actorId || !documentId || unsentDocuments(actorId)[documentId]) return;
  setEntry(actorId, documentId, { copy: false, sha: '' });
}

/** The document opened from its kept copy: its marks belong to that file.
 *  `knownSha`: the file's fingerprint, for one only this device has yet. */
export async function noteOfflineCopyOpen(actorId, documentId, store = offlineDocuments(), knownSha = '') {
  if (!actorId || !documentId) return;
  const before = unsentDocuments(actorId)[documentId];
  if (before?.copy && before.sha) return;
  setEntry(actorId, documentId, { copy: true, sha: knownSha || '' }); // at once: a quit can follow
  if (knownSha) return;
  try {
    const sha = await keptCopySha(actorId, documentId, store);
    if (sha && unsentDocuments(actorId)[documentId]) setEntry(actorId, documentId, { copy: true, sha });
  } catch { /* worked out again before sending */ }
}

const sentHere = new Map(); // documents this window sent marks to -> { since, until }: when they were made

export function forgetUnsentMarks(actorId, documentId) {
  const entry = actorId && documentId && unsentDocuments(actorId)[documentId];
  if (!entry) return;
  const before = sentHere.get(documentId);
  const since = entry.since || 0;
  sentHere.set(documentId, { since: before && since - before.until < SAME_TIME_MS ? before.since : since, until: Date.now() });
  setEntry(actorId, documentId, null);
}

/** This document has a newer version now: what was done on it here may have come too late for that one. */
export function noteWorkOnOlderVersion(actorId, documentId) {
  if (!actorId || !documentId || !(sentHere.delete(documentId) || unsentDocuments(actorId)[documentId])) return;
  noteLateVersionWork(actorId, documentId);
}

const wentOnAt = (handle) => Date.parse(handle.getMeta?.(WENT_ON_META)?.at) || 0;

/** Devices or pages of this document went on to other drawings: what was done on them here at that time goes after them. */
export function noteWorkGoneOn(actorId, documentId, handle) {
  const work = actorId && sentHere.get(documentId);
  const at = work && wentOnAt(handle);
  if (!at || work.since > at + SAME_TIME_MS || work.until < at - SAME_TIME_MS) return;
  sentHere.delete(documentId);
  noteLateVersionWork(actorId, documentId);
}

async function keptCopySha(actorId, documentId, store) {
  const row = (await store.list(actorId)).find((kept) => kept.id === documentId);
  const copy = row?.file_path ? await store.readByPath(actorId, row.file_path) : null;
  return copy?.bytes ? bytesSha256(copy.bytes) : null;
}

/* The document as the server has it now, or null when it can't be asked. */
export async function serverRow(supabase, documentId, timeoutMs = SERVER_ANSWER_MS) {
  let timer;
  try {
    const reply = await Promise.race([
      supabase.from('documents').select('id, file_path, content_sha256, locked_at, superseded_by').eq('id', documentId).limit(1),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    if (!reply || reply.error) return null;
    return { row: (Array.isArray(reply.data) ? reply.data[0] : reply.data) || null };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/* Does the server still have the very file these marks were drawn on? Some
   documents have no hash there (older ones, and a page save clears it); then
   the file's own version in Storage has to be the kept copy's. */
async function sameFile({ entry, row, actorId, store, fileStamp }) {
  const kept = await keptCopySha(actorId, row.id, store).catch(() => null);
  const mine = String(entry.sha || kept || '').toLowerCase();
  if (!mine) return false;
  if (row.content_sha256) return String(row.content_sha256).toLowerCase() === mine;
  const copy = store.pinnedPathEntry(actorId, row.file_path);
  if (!copy?.stamp || copy.documentId !== row.id || kept !== mine || typeof fileStamp !== 'function') return false;
  return (await fileStamp(row.file_path).catch(() => null)) === copy.stamp;
}

async function sendOne({ supabase, actorId, documentId, since = 0 }) {
  const [{ openAnnotationDoc, isAnnotationDocLive }, { createDetachedYDoc }] = await Promise.all([
    import('./annotationDocSync.js'),
    import('../lib/collab/ydocRegistry.js'),
  ]);
  if (isAnnotationDocLive(documentId, actorId)) return false; // the viewer sends it
  // Its own Y.Doc, like a second window: a viewer opened meanwhile shares nothing with it.
  const handle = await openAnnotationDoc({
    documentId, supabase, actorUserId: actorId, enableRealtime: false,
    doc: createDetachedYDoc(`offline-send:${documentId}`),
  });
  let sent = false;
  try {
    await handle.drain();
    const status = handle.getSyncStatus();
    sent = status.healthy !== false && status.queueSize === 0;
    if (sent && wentOnAt(handle) + SAME_TIME_MS > since) noteLateVersionWork(actorId, documentId);
  } finally {
    await handle.destroy();
  }
  return sent;
}

/* Marks made on a version that has a newer one go on to that one, and work on
   what went to another drawing goes there (KAL-1055). */
async function carryLateWork(args) {
  const [{ carryLateVersionWork }, { carryLateWentOn }] = await Promise.all([import('./lateVersionWork.js'), import('../suite/lateWentOn.js')]);
  await carryLateVersionWork(args);
  await carryLateWentOn(args);
}

let running = null;

/** One pass over the noted documents. Never throws; returns how many were sent. */
export function sendUnsentMarks({
  supabase, actorId, fileStamp = null, store = offlineDocuments(), send = sendOne, carryLate = carryLateWork, timeoutMs = SERVER_ANSWER_MS,
} = {}) {
  if (!supabase?.from || !actorId || globalThis.navigator?.onLine === false) return Promise.resolve(0);
  if (Object.keys(unsentDocuments(actorId)).length === 0 && lateVersionWork(actorId).length === 0) return Promise.resolve(0);
  if (running) return running;
  running = (async () => {
    let count = 0;
    for (const [documentId, entry] of Object.entries(unsentDocuments(actorId))) {
      if (heldOfflineCopy(documentId)) continue; // waits for the person (#1997)
      const answer = await serverRow(supabase, documentId, timeoutMs);
      if (!answer) break; // no server: the next pass tries again
      if (!answer.row || answer.row.locked_at) continue; // gone or locked: the viewer says so
      if (entry.copy && !(await sameFile({ entry, row: answer.row, actorId, store, fileStamp }))) continue;
      try {
        if (await send({ supabase, actorId, documentId, since: entry.since || 0 })) {
          if (answer.row.superseded_by) noteLateVersionWork(actorId, documentId);
          forgetUnsentMarks(actorId, documentId);
          count += 1;
        }
      } catch (error) {
        console.warn('[offline-docs] offline marks not sent yet:', error?.message || error);
      }
    }
    for (const documentId of lateVersionWork(actorId)) {
      if (unsentDocuments(actorId)[documentId] || isLateWorkResting(documentId)) continue; // still on its way to the old version
      try {
        await carryLate({ client: supabase, actorId, documentId });
        forgetLateVersionWork(actorId, documentId);
      } catch (error) {
        restLateWork(documentId);
        console.warn('[versions] late work not brought across yet:', error?.message || error);
      }
    }
    return count;
  })().finally(() => { running = null; });
  return running;
}
