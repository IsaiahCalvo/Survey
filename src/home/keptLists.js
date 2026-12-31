/**
 * The last file lists this account saw, kept on this device (KAL-1082). Owner,
 * 2026-12-31: "It has to load fresh every single time... I want this stuff to
 * be instant". A list shows as it was last time, and the app asks again behind
 * it.
 *
 * One entry in storage for each account, so signing out drops it whole. Names
 * and places of files only: never a token, never what a file holds. Survey
 * holds the one copy; Walkthru and Plot carry this file byte for byte, so it
 * imports nothing.
 */

const KEY = 'kalvoe.file-lists.';
const MOST = 40;
const MOST_ROWS = 200;
const DAYS = 14 * 24 * 60 * 60 * 1000;

/**
 * @param {Storage | null | undefined} storage
 * @param {string} owner whose lists: the account's id, or a word for "no account"
 */
export function keptLists(storage, owner, now = () => Date.now()) {
  const name = KEY + owner;
  const read = () => {
    try {
      const all = JSON.parse(storage?.getItem(name) || 'null');
      return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
    } catch {
      return {};
    }
  };
  let lists = read();
  let ended = false;
  const write = () => {
    if (ended) return;
    try {
      if (Object.keys(lists).length) storage?.setItem(name, JSON.stringify(lists));
      else storage?.removeItem(name);
    } catch {
      // Full, or a private window: this visit still has them.
      try { storage?.removeItem(name); } catch { /* nothing kept */ }
    }
  };
  const good = (entry) => Boolean(entry) && Array.isArray(entry.rows) && Number.isFinite(entry.at) && now() - entry.at < DAYS;

  return {
    /** `{ rows, at, ... }` as it was put, or null. */
    get(key) {
      const entry = Object.hasOwn(lists, key) ? lists[key] : null;
      return good(entry) ? entry : null;
    },
    put(key, value) {
      const { [key]: _old, ...rest } = lists;
      // The newest last, so the ones not looked at for longest go first.
      const cut = value.rows.length > MOST_ROWS;
      lists = { ...rest, [key]: { ...value, rows: value.rows.slice(0, MOST_ROWS), ...(cut ? { more: true } : {}), at: now() } };
      const keys = Object.keys(lists);
      for (const old of keys.slice(0, Math.max(0, keys.length - MOST))) delete lists[old];
      write();
    },
    /** Every kept list whose key starts so. */
    all(prefix = '') {
      return Object.keys(lists).filter((key) => key.startsWith(prefix) && good(lists[key])).map((key) => lists[key]);
    },
    /** Signed out: an answer still on its way leaves nothing behind. */
    end() {
      lists = {};
      write();
      ended = true;
    },
    drop(prefix = '') {
      lists = Object.fromEntries(Object.entries(lists).filter(([key]) => !key.startsWith(prefix)));
      write();
    },
  };
}

/** Signing out, or another account on this device: `except` keeps one account's lists. */
export function clearKeptLists(storage, { except = null } = {}) {
  try {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) if (key?.startsWith(KEY) && key !== KEY + except) storage.removeItem(key);
  } catch { /* nothing kept here */ }
}
