// Settings > General > When the app opens (KAL-1088): the documents that were
// open last, or Home. Kept on this device. A reload is not a start: it always
// stays where you were.

const KEY = 'survey.startAt';
const RUNNING = 'survey.running';

const store = (name) => { try { return globalThis[name]; } catch { return null; } };

export function readStartAt(storage = store('localStorage')) {
  try { return storage?.getItem(KEY) === 'home' ? 'home' : 'last'; } catch { return 'last'; }
}

export function writeStartAt(value, storage = store('localStorage')) {
  const next = value === 'home' ? 'home' : 'last';
  try { if (next === 'home') storage?.setItem(KEY, next); else storage?.removeItem(KEY); } catch { /* storage off: this visit only */ }
  return next;
}

// Asked once as the app starts; the mark lives as long as the tab.
let freshStart = null;
export function startsOnHome({ local = store('localStorage'), tab = store('sessionStorage') } = {}) {
  if (freshStart === null) {
    try { freshStart = tab?.getItem(RUNNING) !== '1'; tab?.setItem(RUNNING, '1'); } catch { freshStart = false; }
  }
  return freshStart && readStartAt(local) === 'home';
}
export const forgetStartForTests = () => { freshStart = null; };
