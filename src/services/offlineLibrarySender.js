/**
 * Sends what offlineLibrary.js holds: projects first, then the documents in
 * them, then templates. AppShell runs it at the start, when the connection
 * comes back, every half minute while something waits, and right after a save
 * that had to wait.
 *
 * Every step can run twice: a new thing is looked up by its id before it is
 * added, so one whose answer was lost is found, not added again. Anything the
 * server could not answer stays and is tried later. What the server turns down
 * (the plan's limit) stays on the device too, and the person hears why once.
 */
import { freeProjectName } from '../home/projectNameRules.js';
import { configOfRow, mergeTemplateConfig, sameTemplateContent, saveTemplateRow, TEMPLATE_REFUSED_MESSAGE } from './templateMerge.js';
import { announceSent, noteAttempt, readWaiting, settleEntry } from './offlineLibrary.js';
import { isNetworkFailure } from './offlineDocuments.js';
import { createOrReuseDocumentRow } from './documentRowDedupe.js';
import { isUploadHeld } from './uploadsCutShort.js';

const LOCK = 'survey-offline-library';
const TURNED_DOWN_WAIT_MS = 10 * 60_000;
const ERROR_WAIT_MS = 2 * 60_000;
// Fields of a waiting document's row the server takes.
const DOCUMENT_FIELDS = ['id', 'name', 'name_aliases', 'file_path', 'file_size', 'page_count', 'project_id', 'content_sha256', 'thumbnail_url'];

/** The server looked at it and said no. Anything else is worth another try. */
export function isTurnedDown(error) {
  return /^(42501|P0001|2[23]\w{3})$/.test(String(error?.code || '')) || error?.message === TEMPLATE_REFUSED_MESSAGE
    || /^(403|413)$/.test(String(error?.statusCode ?? error?.status ?? '')); // Storage
}

const WHY = {
  projects: 'Your plan has no room for another project.',
  documents: 'Your plan has no room for it, or you can no longer add to its project.',
  templates: 'Your plan or your role on it does not let you save it.',
};
const whyNot = (kind, entry) => `${quoted(entry.row?.name ?? entry.name)} is still only on this device. ${WHY[kind]}`;

const answer = async (request) => {
  const { data, error } = await request;
  if (error) throw error;
  return data;
};
const quoted = (name) => `“${name}”`;
const pick = (row, fields) => Object.fromEntries(fields.filter((field) => row[field] !== undefined).map((field) => [field, row[field]]));
const uniqueClash = (error) => String(error?.code) === '23505';

const waitUntil = new Map(); // entry -> when to ask again after a no
const told = new Set(); // said once while the app runs
let orphans = new Set();

async function sendProject({ client, userId, id, entry, say }) {
  let row = await answer(client.from('projects').select('*').eq('id', id).maybeSingle());
  if (entry.kind === 'rename') {
    if (!row) {
      say(`The project you renamed to ${quoted(entry.name)} offline is no longer there.`);
    } else if (row.name !== entry.name && row.name !== entry.base) {
      say(`This project was renamed to ${quoted(row.name)} somewhere else, so your offline name ${quoted(entry.name)} wasn’t used.`);
    } else if (row.name !== entry.name) {
      const saved = await answer(client.from('projects')
        .update({ name: entry.name, updated_at: new Date().toISOString() })
        .eq('id', id).eq('name', entry.base).select().maybeSingle());
      if (!saved) {
        const now = await answer(client.from('projects').select('name').eq('id', id).maybeSingle());
        if (now?.name !== entry.base) throw new Error('renamed meanwhile'); // the next pass says so
        say(`You can’t rename ${quoted(entry.base)}: you can only look at it.`);
      }
      row = saved || row;
    }
    if (row) announceSent(userId, { projects: [row] });
    // A newer rename made meanwhile starts from the name the server has now.
    settleEntry(userId, 'projects', id, entry.opId, (now) => ({ ...now, base: row?.name ?? now.base }));
    return;
  }

  let asked = entry.attempted?.asked ?? entry.row.name;
  if (!row) {
    asked = entry.row.name;
    const mine = await answer(client.from('projects').select('name').eq('user_id', userId).is('user_archived_at', null));
    const name = freeProjectName(asked, mine.map((project) => project.name));
    noteAttempt(userId, 'projects', id, { asked, sent: name });
    row = await answer(client.from('projects').insert({ id, user_id: userId, name }).select().single());
    if (name !== asked) say(`You already have a project called ${quoted(asked)}, so the one you made offline is now ${quoted(name)}.`);
  }
  if (entry.archive) return; // goes to Archive once its documents are in it
  announceSent(userId, { projects: [row] });
  const next = (now) => (now.row.name === asked ? null : { opId: now.opId, kind: 'rename', name: now.row.name, base: row.name });
  // Renamed here after an earlier try that did reach the server.
  if (entry.row.name !== asked) settleEntry(userId, 'projects', id, null, next);
  else settleEntry(userId, 'projects', id, entry.opId, next);
}

// Moved to Archive here before the server had it. A try whose answer was lost
// may have done it already.
async function toArchive({ client, archive }, type, id) {
  const row = await answer(client.from(`${type}s`).select('user_archived_at').eq('id', id).maybeSingle());
  if (row && !row.user_archived_at) await archive({ type, id });
}

async function addDocument({ env, userId, id, entry, say }) {
  const { client, files, uploadPdf, removePdf, hasMarks, provenance } = env;
  const bytes = await files.read(userId, id);
  if (!bytes) {
    say(`${quoted(entry.row.name)} could not be sent: its file is no longer on this device. Upload it again.`);
    return null;
  }
  await uploadPdf(entry.row.file_path, bytes);
  const sending = pick(entry.row, DOCUMENT_FIELDS);
  const insert = (fields) => answer(client.from('documents').insert({ user_id: userId, ...provenance(), ...fields }).select().single());
  noteAttempt(userId, 'documents', id, sending);
  try {
    return { row: await insert(sending), bytes };
  } catch (error) {
    if (uniqueClash(error)) {
      // The same file is already in this place. With marks on this copy it
      // stays its own document; without, one document is enough.
      if (hasMarks(id)) return { row: await insert({ ...sending, content_sha256: null }), bytes };
      const { row } = await createOrReuseDocumentRow({ supabase: client, userId, documentData: sending, provenance: provenance() });
      if (row.id !== id) {
        await removePdf(entry.row.file_path).catch(() => {});
        say(`${quoted(entry.row.name)} was already there${row.name === entry.row.name ? '' : ` as ${quoted(row.name)}`}, so it was not added twice.`);
      }
      return { row, bytes };
    }
    if (String(error?.code) === '23503' && sending.project_id) {
      say(`The project for ${quoted(entry.row.name)} is no longer there, so it is in Documents.`);
      return { row: await insert({ ...sending, project_id: null }), bytes };
    }
    if (isTurnedDown(error)) await removePdf(entry.row.file_path).catch(() => {});
    throw error;
  }
}

async function sendDocument({ env, userId, id, entry, say }) {
  const { client, files, keepCopy, uploadPdf } = env;
  let row = await answer(client.from('documents').select('*').eq('id', id).maybeSingle());
  let bytes = null;
  if (row) {
    // Its row went in while the connection dropped or the page closed, before
    // this queue had it. One whose file changed since keeps the newer file.
    if (!entry.attempted && row.file_path === entry.row.file_path && row.content_sha256 === entry.row.content_sha256) {
      bytes = await files.read(userId, id);
      if (bytes) await uploadPdf(row.file_path, bytes);
    }
    // It is there already. Only what changed here since that try is left.
    const before = entry.attempted || entry.row;
    const later = Object.fromEntries(Object.entries(pick(entry.row, DOCUMENT_FIELDS))
      .filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(before[field])));
    if (Object.keys(later).length) {
      row = await answer(client.from('documents').update(later).eq('id', id).select().single());
      noteAttempt(userId, 'documents', id, pick(entry.row, DOCUMENT_FIELDS));
    }
  } else {
    const added = await addDocument({ env, userId, id, entry, say });
    ({ row, bytes } = added || { row: null, bytes: null });
  }
  if (row && entry.archive) await toArchive(env, 'document', row.id);
  else if (row) {
    await keepCopy({ id, row, bytes });
    if (!readWaiting(userId).projects[row.project_id]?.archive) announceSent(userId, { documents: [row] });
  }
  settleEntry(userId, 'documents', id, entry.opId, row?.id === id ? undefined : () => null);
  if (!readWaiting(userId).documents[id]) await files.remove(userId, id);
}

async function sendTemplate({ client, userId, id, entry, archive, say }) {
  const stored = await answer(client.from('templates').select('id, name, config, updated_at').eq('id', id).maybeSingle());
  let row;
  if (stored) {
    const base = entry.base || entry.attempted || null;
    if (entry.base && !sameTemplateContent(configOfRow(stored), entry.raw || entry.base)
      && !sameTemplateContent(configOfRow(stored), entry.config)) {
      say(`Someone else changed ${quoted(entry.name)} too. Both changes are kept.`);
    }
    row = await saveTemplateRow({
      client, id, base, raw: entry.raw,
      updates: { name: entry.name, config: entry.config, updated_at: new Date().toISOString() },
    });
  } else if (entry.shared) {
    say(`${quoted(entry.name)} is no longer shared with you, so your offline changes to it couldn’t be saved.`);
  } else {
    noteAttempt(userId, 'templates', id, entry.config);
    row = await answer(client.from('templates')
      .insert({ id, user_id: userId, name: entry.name, config: entry.config }).select().single());
  }
  if (row && entry.archive) await toArchive({ client, archive }, 'template', id);
  else if (row) announceSent(userId, { templates: [row] });
  settleEntry(userId, 'templates', id, entry.opId, (now) => {
    if (!row) return null;
    const base = configOfRow(row);
    const { raw: _raw, attempted: _attempted, ...rest } = now;
    return { ...rest, kind: 'edit', base, config: mergeTemplateConfig({ base: entry.config, mine: now.config, theirs: base }) };
  });
}

async function sendAll(env) {
  const { client, userId, files, archive, now = Date.now } = env;
  const notes = [];
  let sent = false; // something reached the server
  const say = (text) => notes.push(text);
  const attempt = async (kind, id, entry, send) => {
    const key = `${userId}:${kind}:${id}`;
    if ((waitUntil.get(key) || 0) > now()) return false;
    try {
      await send();
      sent = true;
      waitUntil.delete(key);
      return true;
    } catch (error) {
      if (isNetworkFailure(error)) throw error; // nothing else would get through either
      if (!isTurnedDown(error)) {
        console.warn(`[offline-library] ${key} not sent yet:`, error?.message || error);
        waitUntil.set(key, now() + ERROR_WAIT_MS);
        return false;
      }
      waitUntil.set(key, now() + TURNED_DOWN_WAIT_MS);
      const text = whyNot(kind, entry);
      if (!told.has(key + text)) { told.add(key + text); say(text); }
      return false;
    }
  };

  try {
    const session = await client.auth.getSession();
    if (session?.data?.session?.user?.id !== userId) return { notes, sent };

    const absent = new Set();
    for (const [id, entry] of Object.entries(readWaiting(userId).projects)) {
      const sent = await attempt('projects', id, entry, () => sendProject({ client, userId, id, entry, say }));
      if (!sent && entry.kind === 'create') absent.add(id);
    }
    for (const id of Object.keys(readWaiting(userId).documents)) {
      const entry = readWaiting(userId).documents[id];
      if (!entry || absent.has(entry.row.project_id)) continue;
      await attempt('documents', id, entry, () => sendDocument({ env, userId, id, entry, say }));
    }
    const { projects, documents } = readWaiting(userId);
    for (const [id, entry] of Object.entries(projects)) {
      if (!entry.archive || absent.has(id) || Object.values(documents).some(({ row }) => row.project_id === id)) continue;
      await toArchive(env, 'project', id);
      settleEntry(userId, 'projects', id, entry.opId);
    }
    for (const [id, entry] of Object.entries(readWaiting(userId).templates)) {
      await attempt('templates', id, entry, () => sendTemplate({ client, userId, id, entry, archive, say }));
    }

    // Files whose entry never got written (no room, a crash). One seen twice
    // in a row is not on its way into the queue.
    const left = (await files.ids(userId)).filter((id) => !readWaiting(userId).documents[id] && !isUploadHeld(userId, id));
    for (const id of left) if (orphans.has(id)) await files.remove(userId, id);
    orphans = new Set(left);
  } catch (error) {
    console.warn('[offline-library] waiting for the connection:', error?.message || error);
  }
  return { notes, sent };
}

const NOTHING_SENT = { notes: [], sent: false };
let running = null;
/**
 * One pass. Never throws. Resolves to { notes, sent }: what the person should
 * hear, and whether the lists have to be read again.
 * env: client, userId, files, uploadPdf(path, bytes), removePdf(path),
 *   archive({ type, id }), keepCopy({ id, row, bytes }), hasMarks(id),
 *   provenance().
 */
export function sendOfflineLibrary(env) {
  if (globalThis.navigator?.onLine === false) return Promise.resolve(NOTHING_SENT);
  running ||= (async () => {
    const locks = globalThis.navigator?.locks;
    // Two windows never send the same thing at once.
    if (!locks?.request) return sendAll(env);
    return locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? sendAll(env) : NOTHING_SENT));
  })().catch(() => NOTHING_SENT).finally(() => { running = null; });
  return running;
}
