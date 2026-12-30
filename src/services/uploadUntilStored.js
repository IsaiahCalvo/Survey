// #2425: a file that is already open in a tab goes to the cloud in the
// background. When the signal dropped in the middle, the upload failed once
// and nothing tried again: the file stayed in the list with nothing behind it,
// and opening it later blamed the PDF. The tab still holds the bytes, so keep
// trying while Survey is open: as soon as the signal is back, and every so
// often in case the browser never noticed it was gone.
const FIRST_WAIT_MS = 5_000;
const LONGEST_WAIT_MS = 60_000;

function waitForNextTry(waitMs, target) {
  return new Promise((resolve) => {
    let timer;
    const done = () => {
      clearTimeout(timer);
      target?.removeEventListener?.('online', done);
      resolve();
    };
    timer = setTimeout(done, waitMs);
    target?.addEventListener?.('online', done);
  });
}

// Open documents whose file is not in the cloud, and why: 'offline' and
// 'server' are still being tried, 'failed' is not (KAL-1018). With '-kept' the
// file waits on this device too, so closing Survey loses nothing. The save
// dot, the message over the page and the leave-the-page question read this, so
// none of them says "Up to date" about a file only this device holds.
const notStored = new Map();
const listeners = new Set();
const setNotStored = (id, why) => {
  if (!id || (notStored.get(id) || null) === (why || null)) return;
  if (why) notStored.set(id, why);
  else notStored.delete(id);
  listeners.forEach((listener) => listener());
};
export const fileNotStored = (id) => (id && notStored.get(id)) || null;
/** True while leaving the page would lose a document's file. */
export const anyFileOnlyInTab = () => [...notStored.values()].some((why) => !why.endsWith('-kept'));
export const subscribeFilesNotStored = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const WORDS = {
  offline: 'The connection dropped, so this document isn’t in the cloud yet. Keep Survey open: it uploads by itself when the connection is back.',
  'offline-kept': 'The connection dropped, so this document is only on this device for now. It uploads by itself when the connection is back.',
  server: 'The cloud isn’t answering, so this document isn’t saved there yet. The problem is on our side. Keep Survey open: it uploads by itself.',
  'server-kept': 'The cloud isn’t answering, so this document is only on this device for now. The problem is on our side. It uploads by itself.',
  failed: 'The cloud didn’t take this document’s file. Export it now to keep a copy.',
};
export const fileNotStoredWords = (why) => WORDS[why] || '';

// The server's own trouble passes, as a lost signal does.
const serverTrouble = (error) => {
  const status = Number(error?.status ?? error?.statusCode);
  return status >= 500 || status === 429;
};

/**
 * Runs `upload` until it lands. A failure that is neither the connection's nor
 * the server's own trouble is thrown at once. `onWaiting` runs on the first
 * failure; the promise resolves to true when the upload had to wait, else
 * false. `documentId`: the open document these bytes belong to. `keep` puts them
 * on this device while they wait, and resolves to true when they are.
 */
export async function uploadUntilStored(upload, { isNetworkFailure, onWaiting, keep, documentId = null, target = globalThis.window } = {}) {
  let waitMs = FIRST_WAIT_MS;
  let kept = '';
  for (let tries = 0; ; tries += 1) {
    try {
      await upload();
      setNotStored(documentId, null);
      return tries > 0;
    } catch (error) {
      const why = isNetworkFailure(error) ? 'offline' : (serverTrouble(error) ? 'server' : 'failed');
      if (why === 'failed') {
        setNotStored(documentId, why);
        throw error;
      }
      if (tries === 0 && await keep?.()) kept = '-kept';
      setNotStored(documentId, why + kept);
      if (tries === 0) onWaiting?.(fileNotStoredWords(why + kept));
      await waitForNextTry(waitMs, target);
      waitMs = Math.min(waitMs * 2, LONGEST_WAIT_MS);
    }
  }
}
