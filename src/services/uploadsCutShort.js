/**
 * New PDFs a page is sending right now (KAL-1053). The row goes in before its
 * bytes, so a page closed or loaded again in the middle left a document in the
 * list with nothing behind it, for good. Now the bytes sit on this device while
 * they go, with a note in localStorage. The page holds a lock with the
 * document's id, which the browser lets go of when the page ends, however it
 * ends. A note nobody holds goes into the queue for work made offline
 * (offlineLibrary.js), which sends the bytes, and the row if it is missing.
 */
import { isDocumentWaiting, queueNewProject } from './offlineLibrary.js';
import { pendingUploadFiles } from './pendingUploadFiles.js';
import { ownDocumentObjectPath } from './documentFileReplace.js';

const NOTES = 'survey.uploadsSending.v1:';
const LOCK = 'survey-upload-sending:';
const NO_LOCKS_MS = 15 * 60_000;
const sendingHere = new Set();

function readNotes(userId) {
  try {
    const notes = JSON.parse(globalThis.localStorage?.getItem(NOTES + userId) || '{}');
    return notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : {};
  } catch { return {}; }
}
function changeNotes(userId, edit) {
  const notes = readNotes(userId);
  edit(notes);
  try {
    if (Object.keys(notes).length) globalThis.localStorage.setItem(NOTES + userId, JSON.stringify(notes));
    else globalThis.localStorage.removeItem(NOTES + userId);
  } catch { /* blocked storage: the upload goes on without its copy */ }
}

function holdLock(id) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    locks.request(LOCK + id, () => new Promise((letGo) => { resolve(letGo); })).catch(() => resolve(() => {}));
  });
}

/**
 * Keeps a new PDF on this device while this page sends it. `bytes`: a Blob or
 * bytes. Returns at once; a file with no room here goes up as it always did.
 * `end()` when the upload is over, whichever way: the copy goes, unless the
 * queue for offline work has taken the document on.
 */
export function holdUploadWhileSending({ userId, id, name, bytes, sha, pageCount = null, projectId = null, files = pendingUploadFiles() }) {
  sendingHere.add(id);
  let letGo = () => {};
  const held = (async () => {
    letGo = await holdLock(id);
    const size = bytes.byteLength ?? bytes.size;
    changeNotes(userId, (notes) => {
      notes[id] = {
        at: Date.now(),
        row: { id, name, file_path: ownDocumentObjectPath(userId, id), file_size: size, page_count: pageCount, project_id: projectId, content_sha256: sha },
      };
    });
    // A private window in Safari stores no files, but it does store their bytes.
    await files.put(userId, id, bytes)
      .catch(async () => files.put(userId, id, await bytes.arrayBuffer())).catch(() => {});
  })();
  let ended = null;
  return {
    end: () => {
      ended ||= (async () => {
        await held;
        changeNotes(userId, (notes) => { delete notes[id]; });
        if (!isDocumentWaiting(userId, id)) await files.remove(userId, id).catch(() => {});
        sendingHere.delete(id);
        letGo();
      })();
      return ended;
    },
  };
}

/** Puts uploads whose page is gone into the queue. Answers how many. */
export async function takeOverCutUploads(userId, { files = pendingUploadFiles(), queue = queueNewProject } = {}) {
  const notes = Object.entries(readNotes(userId)).filter(([id]) => !sendingHere.has(id));
  if (!notes.length) return 0;
  let held = null;
  try { held = (await globalThis.navigator?.locks?.query?.())?.held?.map((lock) => lock.name) || null; } catch { /* no locks here */ }
  let taken = 0;
  for (const [id, { at, row }] of notes) {
    if (held ? held.includes(LOCK + id) : Date.now() - at < NO_LOCKS_MS) continue;
    // The page went before the bytes were on this device: nothing to send.
    const here = isDocumentWaiting(userId, id) || await files.read(userId, id).catch(() => null);
    if (here && !isDocumentWaiting(userId, id) && !queue(userId, { documents: [row] })) continue;
    changeNotes(userId, (now) => { delete now[id]; });
    if (here) taken += 1;
  }
  return taken;
}

/** Its bytes on this device are in use: the offline sender's clean-up leaves them. */
export const isUploadHeld = (userId, id) => Boolean(readNotes(userId)[id]);

/** The row of a PDF that is still going up, or was cut off, by its place in storage. */
export const sendingDocumentByPath = (userId, path) => (path
  ? Object.values(readNotes(userId)).find((note) => note?.row?.file_path === path)?.row ?? null
  : null);
