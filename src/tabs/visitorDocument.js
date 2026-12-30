/**
 * The file a visitor (no account) has open, so the app comes back to it.
 *
 * A refresh keeps "Continue without an account" for the tab; this brings the
 * open file back with it, as useTabSession does for a signed-in person. A
 * phone app has no tabs: the phone ends the page when it runs short of memory
 * and opens a new one, which is still the same visit. So there the file also
 * comes back, with no sign-in card over it, for as long as SAME_VISIT_MS.
 *
 * Only the id is kept here. The file and its marks are in services/deviceFiles.js.
 */
import { isDeviceDocumentId } from '../services/deviceFiles.js';
import { isNativeApp } from '../utils/proLock.js';

export const VISITOR_FILE_KEY = 'survey.visitorOpenFile.v1';
export const SAME_VISIT_MS = 30 * 60 * 1000;
// A file that ends the page each time it opens must not hold the app shut.
export const MAX_TRIES = 2;

const storageOf = (name) => {
  try { return globalThis[name] || null; } catch { return null; }
};
const readFrom = (storage) => {
  try {
    const kept = JSON.parse(storage?.getItem(VISITOR_FILE_KEY) || 'null');
    return isDeviceDocumentId(kept?.id) ? { id: kept.id, at: Number(kept.at) || 0, tries: Number(kept.tries) || 0 } : null;
  } catch {
    return null;
  }
};

/** The file to come back to, or null. */
export function visitorFileToReopen({
  session = storageOf('sessionStorage'),
  local = storageOf('localStorage'),
  native = isNativeApp(),
  now = Date.now(),
} = {}) {
  const kept = readFrom(session) || (native ? readFrom(local) : null);
  if (!kept || kept.tries >= MAX_TRIES) return null;
  if (native && !(now - kept.at >= 0 && now - kept.at < SAME_VISIT_MS)) return null;
  return kept;
}

/** Keeps which file is open; null forgets it (back on Home, or signed in). */
export function keepVisitorFile(id, {
  session = storageOf('sessionStorage'),
  local = storageOf('localStorage'),
  native = isNativeApp(),
  now = Date.now(),
  tries = 0,
} = {}) {
  const record = isDeviceDocumentId(id) ? JSON.stringify({ id, at: now, tries }) : null;
  for (const storage of native ? [session, local] : [session]) {
    try {
      if (record) storage?.setItem(VISITOR_FILE_KEY, record);
      else storage?.removeItem(VISITOR_FILE_KEY);
    } catch { /* private window or a full disk: Home opens, as before */ }
  }
}
