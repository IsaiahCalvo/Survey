/**
 * Jobs and walks a page is adding right now (KAL-1053). They come in one sheet
 * after the other, so a page closed on the way left the first sheets in the
 * list, and nothing said that the rest was missing. A note stays on this device
 * while one comes in, with the job file itself beside it. The page holds a lock
 * that the browser lets go of when the page ends, however it ends. The next
 * open takes a note nobody holds and adds the same job again: sheets and
 * devices that are here already are found, not doubled.
 */
import { createPendingUploadFiles } from '../services/pendingUploadFiles.js';

const NOTES = 'survey.jobsComingIn.v1:';
const LOCK = 'survey-job-coming-in:';
const NO_LOCKS_MS = 15 * 60_000;
const KEPT_MS = 7 * 24 * 60 * 60_000;
/** A job that takes the page down with it is not tried at every open. */
const MOST_TRIES = 2;
const holding = new Set();

let shared = null;
const jobFiles = () => (shared ||= createPendingUploadFiles({ name: 'survey-jobs-coming-in-v1' }));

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
  } catch { /* blocked storage: the job goes in without its note */ }
}

const keyOf = (walk) => `${walk?.download ? 'file' : 'walk'}:${walk?.walk?.id || walk?.walk?.name || ''}`;

function holdLock(key) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request) return Promise.resolve(() => {});
  return new Promise((resolve) => {
    locks.request(LOCK + key, () => new Promise((letGo) => { resolve(letGo); })).catch(() => resolve(() => {}));
  });
}

/**
 * Notes that `walk` is on its way into `project`. A newer send of the same job
 * takes the place of an older note. `end()` once it is in, or has failed with a
 * message: then the person knows.
 */
export function holdJobWhileAdding({ userId, projectId = null, walk, files = jobFiles() }) {
  if (!userId) return { end: async () => {} };
  const key = keyOf(walk);
  holding.add(key);
  let letGo = () => {};
  const held = (async () => {
    letGo = await holdLock(key);
    const tries = walk.cutTries || 0;
    changeNotes(userId, (notes) => {
      notes[key] = { at: Date.now(), tries, projectId, name: walk.walk?.name || '', walkId: walk.download ? null : walk.walk?.id || null };
    });
    if (walk.file) await files.put(userId, key, walk.file).catch(() => {});
  })();
  let ended = null;
  return {
    end: () => {
      ended ||= (async () => {
        await held;
        changeNotes(userId, (notes) => { delete notes[key]; });
        await files.remove(userId, key).catch(() => {});
        holding.delete(key);
        letGo();
      })();
      return ended;
    },
  };
}

/**
 * The next job whose page is gone, or null. `file` or `walkId` says what to add
 * again; with neither, or after `MOST_TRIES`, `again` is false and the person
 * has to add it. `done()` takes the note away; adding it again does so too.
 */
export async function takeCutJob(userId, { files = jobFiles(), now = Date.now } = {}) {
  const notes = Object.entries(readNotes(userId)).filter(([key]) => !holding.has(key));
  if (!notes.length) return null;
  let held = null;
  try { held = (await globalThis.navigator?.locks?.query?.())?.held?.map((lock) => lock.name) || null; } catch { /* no locks here */ }
  for (const [key, note] of notes) {
    if (held ? held.includes(LOCK + key) : now() - note.at < NO_LOCKS_MS) continue;
    const done = async () => {
      if (holding.has(key)) return; // it is being added again right now
      changeNotes(userId, (all) => { delete all[key]; });
      await files.remove(userId, key).catch(() => {});
    };
    if (now() - note.at > KEPT_MS) { await done(); continue; }
    const file = await files.read(userId, key).catch(() => null);
    const tries = (note.tries || 0) + 1;
    changeNotes(userId, (all) => { if (all[key]) all[key] = { ...all[key], tries }; });
    return { ...note, tries, file: file ? new Blob([file]) : null, again: Boolean(file || note.walkId) && tries <= MOST_TRIES, done };
  }
  return null;
}
