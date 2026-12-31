// The files kept on this device are one list for every tab of this browser.
// A tab that renames, deletes or changes one tells the others here: they read
// the list again, and a file that went closes, so nobody draws on a file that
// has nowhere left to keep the marks (KAL-1053).
let channel = null;

function open() {
  if (channel || typeof BroadcastChannel !== 'function') return channel;
  try { channel = new BroadcastChannel('survey-device-files'); } catch { return null; }
  channel.unref?.(); // Node only: a test ends without closing it
  return channel;
}

/** @param {{ changed?: true, renamed?: { id: string, name: string }, leave?: { id: string, why?: string } }} news */
export function tellOtherTabs(news) {
  try { open()?.postMessage(news); } catch { /* the other tab reads it at its next open */ }
}

/** @param {(news: object) => void} hear */
export function hearOtherTabs(hear) {
  open()?.addEventListener('message', ({ data }) => { if (data) hear(data); });
}
