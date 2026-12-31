/**
 * This account's kept file lists (KAL-1082, home/keptLists.js): one holder for
 * the page, so the file window, what warms it and New / Import share the lists
 * and never ask twice for the same one.
 */
import { clearKeptLists, keptLists } from '../home/keptLists.js';

const local = () => { try { return globalThis.localStorage || null; } catch { return null; } };
let held = null; // { owner, kept }

export function fileListsFor(owner, storage = local()) {
  if (held?.owner !== owner) held = { owner, kept: keptLists(storage, owner) };
  return held.kept;
}

/** Sign-out: every account's lists leave the device. */
export function forgetFileLists(storage = local()) {
  held?.kept.end();
  held = null;
  clearKeptLists(storage);
}
