/**
 * Projects, documents and templates made or changed with no connection
 * (KAL-997). Every app works offline and syncs later; before this, a new
 * project, a rename and a template save all stopped at "needs a connection".
 *
 * One small queue per person, in localStorage, laid over the lists the server
 * gave (`withWaiting…`), so the work shows at once and after a restart. The
 * bytes of a new PDF are too big for it and sit in pendingUploadFiles.js.
 * offlineLibrarySender.js sends the queue when the server answers again.
 *
 * Nothing is doubled: a new thing gets its id here, so the server knows it
 * when it comes a second time (its first answer was lost). Nothing is lost: an
 * entry goes only once the server has it, and only if it was not changed again
 * while it was on its way (`opId`).
 *
 * Shape: { projects, documents, templates }, each { [id]: entry }.
 *   project   { kind: 'create', row } | { kind: 'rename', name, base }
 *   document  { kind: 'create', row }
 *   template  { kind: 'create' | 'edit', name, config, base, raw?, shared? }
 * plus on any of them:
 *   attempted  what was last sent, noted before sending
 *   archive    moved to Archive before the server ever had it
 */
import { configOfRow, mergeTemplateConfig, sameTemplateContent } from './templateMerge.js';

export const OFFLINE_LIBRARY_PREFIX = 'survey.offlineLibrary.v1:';
export const OFFLINE_LIBRARY_EVENT = 'survey:offline-library-changed';
const KINDS = ['projects', 'documents', 'templates'];
export const NOTHING_WAITING = Object.freeze({ projects: {}, documents: {}, templates: {} });

const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const keyOf = (userId) => `${OFFLINE_LIBRARY_PREFIX}${userId}`;
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const newOpId = () => globalThis.crypto.randomUUID();
const nowIso = () => new Date().toISOString();

let lastRead = { text: null, value: NOTHING_WAITING };
/** What waits for this person. The same object until something changes. */
export function readWaiting(userId) {
  let text = null;
  try { text = userId ? storage()?.getItem(keyOf(userId)) ?? null : null; } catch { /* blocked storage */ }
  if (!text) return NOTHING_WAITING;
  if (lastRead.text === text) return lastRead.value;
  try {
    const saved = JSON.parse(text);
    const value = Object.fromEntries(KINDS.map((kind) => [kind, isObject(saved?.[kind]) ? saved[kind] : {}]));
    lastRead = { text, value };
    return value;
  } catch {
    return NOTHING_WAITING;
  }
}

export const isAnythingWaiting = (userId) => KINDS.some((kind) => Object.keys(readWaiting(userId)[kind]).length > 0);

// detail: `queued` = the person's own work, so it is worth trying to send;
// `sent` = rows the server has now.
function announce(detail) {
  try { globalThis.dispatchEvent?.(new CustomEvent(OFFLINE_LIBRARY_EVENT, { detail })); } catch { /* no DOM */ }
}

/** Settings > Sync: send what waits now (offlineLibraryStart.js does the work). */
export const sendWaitingNow = (userId) => announce({ userId, queued: true });

/* Reads, changes and writes in one go. False when this device has no room. */
function change(userId, edit, { queued = true } = {}) {
  if (!userId) return false;
  const next = { ...readWaiting(userId) };
  for (const kind of KINDS) next[kind] = { ...next[kind] };
  edit(next);
  try {
    if (KINDS.every((kind) => Object.keys(next[kind]).length === 0)) storage().removeItem(keyOf(userId));
    else storage().setItem(keyOf(userId), JSON.stringify(next));
  } catch {
    return false;
  }
  announce({ userId, queued });
  return true;
}

/** Calls back when the queue changes, in this window or another one. */
export function subscribeWaiting(listener) {
  const onStorage = (event) => { if (!event.key || event.key.startsWith(OFFLINE_LIBRARY_PREFIX)) listener(event); };
  globalThis.addEventListener?.(OFFLINE_LIBRARY_EVENT, listener);
  globalThis.addEventListener?.('storage', onStorage);
  return () => {
    globalThis.removeEventListener?.(OFFLINE_LIBRARY_EVENT, listener);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}

/** The server has these rows now: the lists take them before the entry goes. */
export function announceSent(userId, sent) { announce({ userId, sent }); }

/* ---- putting work in ---- */

/** A new project and its picked PDFs, together: both are kept or neither. */
export function queueNewProject(userId, { project = null, documents = [] }) {
  const at = nowIso();
  return change(userId, (next) => {
    if (project) {
      next.projects[project.id] = {
        opId: newOpId(), kind: 'create', row: { user_id: userId, created_at: at, updated_at: at, ...project },
      };
    }
    for (const row of documents) {
      next.documents[row.id] = {
        opId: newOpId(), kind: 'create', row: { user_id: userId, archived: false, created_at: at, updated_at: at, ...row },
      };
    }
  });
}

/** `base`: the name this screen showed. The first one counts. */
export function queueProjectRename(userId, { id, name, base }) {
  return change(userId, ({ projects }) => {
    const was = projects[id];
    if (was?.kind === 'create') projects[id] = { ...was, opId: newOpId(), row: { ...was.row, name, updated_at: nowIso() } };
    else if (was && was.base === name) delete projects[id]; // back to what the server has
    else projects[id] = { opId: newOpId(), kind: 'rename', name, base: was?.base ?? base };
  });
}

/** A change to a document the server does not have yet. */
export function patchWaitingDocument(userId, id, patch) {
  let row = null;
  const kept = change(userId, ({ documents }) => {
    const was = documents[id];
    if (!was) return;
    row = { ...was.row, ...patch };
    documents[id] = { ...was, opId: newOpId(), row };
  });
  return kept ? row : null;
}

/**
 * Template saves. `entries`: [{ id, name, config, base, raw, shared }].
 * `base` is what the edit started from; none = a new template. An edit of a template that already
 * waits goes on top of the waiting one, which keeps its first base: that is
 * what the server still has.
 */
export function queueTemplates(userId, entries) {
  return change(userId, ({ templates }) => {
    for (const { id, name, config, base = null, raw = null, shared = false } of entries) {
      const was = templates[id];
      const stacked = was ? mergeTemplateConfig({ base: base || was.config, mine: config, theirs: was.config }) : config;
      templates[id] = was
        ? { ...was, opId: newOpId(), name: stacked.name || name || was.name, config: stacked }
        : {
          opId: newOpId(), kind: base ? 'edit' : 'create', name: name || config.name, config, base, at: nowIso(),
          ...(raw && !sameTemplateContent(raw, base) ? { raw } : {}), ...(shared ? { shared } : {}),
        };
    }
  });
}

/* ---- laying it over the server's lists ---- */

const visible = (entries) => Object.entries(entries).filter(([, entry]) => !entry.archive);

export function withWaitingProjects(rows, waiting) {
  if (!Object.keys(waiting.projects).length) return rows;
  const known = new Set(rows.map((row) => row.id));
  const made = visible(waiting.projects)
    .filter(([id, entry]) => entry.kind === 'create' && !known.has(id))
    .map(([, entry]) => ({ ...entry.row, waiting_to_send: true }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return [...made, ...rows.filter((row) => !waiting.projects[row.id]?.archive).map((row) => {
    const entry = waiting.projects[row.id];
    if (entry?.kind === 'rename') return { ...row, name: entry.name };
    return entry ? { ...row, name: entry.row.name } : row;
  })];
}

export function withWaitingDocuments(rows, waiting, projectId = null) {
  if (!Object.keys(waiting.documents).length) return rows;
  const known = new Set(rows.map((row) => row.id));
  const made = visible(waiting.documents)
    .filter(([id, { row }]) => !known.has(id) && !waiting.projects[row.project_id]?.archive
      && (!projectId || row.project_id === projectId))
    .map(([, entry]) => ({ ...entry.row, waiting_to_send: true }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return [...made, ...rows.filter((row) => !waiting.documents[row.id]?.archive)];
}

const waitingConfig = (entry, row) => (row
  ? mergeTemplateConfig({
    base: entry.base || entry.attempted || null, mine: entry.config, theirs: configOfRow(row), raw: entry.raw || undefined,
  })
  : entry.config);

export function withWaitingTemplates(rows, waiting, userId) {
  if (!Object.keys(waiting.templates).length) return rows;
  const known = new Set(rows.map((row) => row.id));
  const made = visible(waiting.templates)
    .filter(([id, entry]) => entry.kind === 'create' && !known.has(id))
    .map(([id, entry]) => ({
      id, user_id: userId, name: entry.name, config: entry.config, created_at: entry.at, updated_at: entry.at, waiting_to_send: true,
    }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return [...made, ...rows.filter((row) => !waiting.templates[row.id]?.archive).map((row) => {
    const entry = waiting.templates[row.id];
    if (!entry) return row;
    const config = waitingConfig(entry, row);
    return { ...row, name: config.name || entry.name || row.name, config };
  })];
}

/* ---- asking about one thing ---- */

export const isDocumentWaiting = (userId, documentId) => Boolean(readWaiting(userId).documents[documentId]);
export const isTemplateWaiting = (userId, rowId) => Boolean(readWaiting(userId).templates[rowId]);
export const waitingDocumentByPath = (userId, path) => (path
  ? Object.values(readWaiting(userId).documents).find((entry) => entry.row.file_path === path)?.row ?? null
  : null);

/* ---- Archive, before the server has it ---- */

const KIND_OF = { project: 'projects', document: 'documents', template: 'templates' };

/** Only a thing the server never had is archived (or brought back) here. */
export function setWaitingArchived(userId, { type, id }, archive) {
  const kind = KIND_OF[type];
  if (readWaiting(userId)[kind]?.[id]?.kind !== 'create') return false;
  return change(userId, (next) => { next[kind][id] = { ...next[kind][id], opId: newOpId(), archive }; });
}

/* ---- the sender's side ---- */

/** Noted before sending, so a lost answer can be told from someone's change. */
export function noteAttempt(userId, kind, id, attempted) {
  return change(userId, (next) => { if (next[kind][id]) next[kind][id] = { ...next[kind][id], attempted }; }, { queued: false });
}

/**
 * The server has it. The entry goes, unless it changed on this device since
 * `opId`: then `next(entry)` says what is left to send (null = nothing).
 */
export function settleEntry(userId, kind, id, opId, next = (entry) => entry) {
  return change(userId, (state) => {
    const now = state[kind][id];
    if (!now) return;
    const left = now.opId === opId ? null : next(now);
    if (left) state[kind][id] = left; else delete state[kind][id];
  }, { queued: false });
}
