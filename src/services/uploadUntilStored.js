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

/**
 * Runs `upload` until it lands. A failure that isn't the connection's is
 * thrown at once. `onWaiting` runs on the first failure; the promise resolves
 * to true when the upload had to wait, else false.
 */
export async function uploadUntilStored(upload, { isNetworkFailure, onWaiting, target = globalThis.window } = {}) {
  let waitMs = FIRST_WAIT_MS;
  for (let tries = 0; ; tries += 1) {
    try {
      await upload();
      return tries > 0;
    } catch (error) {
      if (!isNetworkFailure(error)) throw error;
      if (tries === 0) onWaiting?.(error);
      await waitForNextTry(waitMs, target);
      waitMs = Math.min(waitMs * 2, LONGEST_WAIT_MS);
    }
  }
}
