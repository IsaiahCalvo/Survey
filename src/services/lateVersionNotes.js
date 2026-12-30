/**
 * Older versions somebody worked on after a newer one took over. The note
 * outlives a quit; offlineMarksSender.js brings the work across
 * (lateVersionWork.js) once the old version has it all.
 */
const KEY = 'survey.lateVersionWork.v1';
const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 60 * 60_000;
const waits = new Map(); // documentId -> { next, wait }: not every 30 seconds while something is wrong

function readAll() {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function setNoted(actorId, ids) {
  const all = readAll();
  if (ids.length) all[actorId] = ids; else delete all[actorId];
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(all)); } catch { /* blocked storage */ }
}

/** Older versions this person worked on, whose late work has not gone across yet. */
export function lateVersionWork(actorId) {
  const ids = actorId && readAll()[actorId];
  return Array.isArray(ids) ? ids : [];
}
export function noteLateVersionWork(actorId, documentId) {
  const ids = lateVersionWork(actorId);
  if (actorId && documentId && !ids.includes(documentId)) setNoted(actorId, [...ids, documentId]);
}
export function forgetLateVersionWork(actorId, documentId) {
  waits.delete(documentId);
  setNoted(actorId, lateVersionWork(actorId).filter((id) => id !== documentId));
}

export function isLateWorkResting(documentId, now = Date.now()) {
  return (waits.get(documentId)?.next || 0) > now;
}
export function restLateWork(documentId, now = Date.now()) {
  const wait = Math.min(LONGEST_WAIT_MS, 2 * (waits.get(documentId)?.wait || FIRST_WAIT_MS));
  waits.set(documentId, { next: now + wait, wait });
}
