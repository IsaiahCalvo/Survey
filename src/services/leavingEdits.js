/**
 * leavingEdits.js — a second copy of an edit made as the page closes.
 *
 * Safari ends a closed page before the database (IndexedDB) has kept its last
 * write, also when the page ended the transaction by hand (leavingPage.js):
 * words and paths still open in a closed window were lost about half the time
 * (KAL-1053). localStorage is kept at once in every browser. So an edit put in
 * the outbox while the page is leaving is written there too, and the next
 * outbox that opens on this device takes it in (annotationDocOutbox.js).
 */
export const LEAVING_EDIT_PREFIX = 'survey:leaving-edit:';
// localStorage holds about 5 MB in all, and a last edit is a few KB.
const MAX_BYTES = 512 * 1024;

const local = () => { try { return globalThis.localStorage || null; } catch { return null; } };

const toText = (bytes) => {
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) {
    text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return btoa(text);
};
const toBytes = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

/** Keeps `record` (an outbox row, already normalized). True when it did. */
export function keepLeavingEdit(record, storage = local()) {
  if (!storage || !(record?.update instanceof Uint8Array) || record.update.length > MAX_BYTES) return false;
  try {
    storage.setItem(LEAVING_EDIT_PREFIX + record.key, JSON.stringify({ ...record, update: toText(record.update) }));
    return true;
  } catch { return false; } // full, or storage is off
}

export function dropLeavingEdit(key, storage = local()) {
  try { storage?.removeItem(LEAVING_EDIT_PREFIX + key); } catch { /* storage is off */ }
}

/** The edits closed pages left behind. One that can't be read is removed. */
export function leftEdits(storage = local()) {
  const found = [];
  try {
    for (const name of Array.from({ length: storage?.length || 0 }, (_, at) => storage.key(at))) {
      if (!name?.startsWith(LEAVING_EDIT_PREFIX)) continue;
      try {
        const record = JSON.parse(storage.getItem(name));
        found.push({ ...record, update: toBytes(record.update) });
      } catch { storage.removeItem(name); }
    }
  } catch { /* storage is off */ }
  return found;
}
