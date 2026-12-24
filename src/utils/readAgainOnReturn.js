/** The least time between two reads, so switching windows back and forth stays cheap. */
export const READ_AGAIN_MS = 60_000;

/** Home stays mounted under an open document; its lists are not on screen then. */
const documentOnScreen = (doc) => Boolean(doc.querySelector('[data-viewer-tab]:not([data-tab-behind])'));

/**
 * Runs `read` when the person comes back to this window, so a file or a name
 * another person or app changed shows without a reload (#2207, #2494, #2183,
 * #2241). On Home: when the last read is over a minute old. Under an open
 * document: only after a minute away. Back online: at once. Walkthru and Plot
 * do the same. Returns a stop function.
 */
export function readAgainOnReturn(read, { now = Date.now, win = window, doc = document } = {}) {
  let last = now();
  let hiddenAt = doc.visibilityState === 'hidden' ? now() : null;
  const readNow = () => {
    last = now();
    read();
  };
  const back = () => {
    if (doc.visibilityState === 'hidden') {
      hiddenAt = hiddenAt ?? now();
      return;
    }
    const since = documentOnScreen(doc) ? hiddenAt : last;
    hiddenAt = null;
    if (win.navigator?.onLine === false) return;
    if (since !== null && now() - since >= READ_AGAIN_MS) readNow();
  };
  doc.addEventListener('visibilitychange', back);
  win.addEventListener('focus', back);
  win.addEventListener('online', readNow);
  return () => {
    doc.removeEventListener('visibilitychange', back);
    win.removeEventListener('focus', back);
    win.removeEventListener('online', readNow);
  };
}
