// src/electron/dialogPathStore.cjs
//
// Files picked in the desktop app's Open/Save dialogs stay trusted
// for reading and writing, also after a restart (electron-main.js,
// assertAllowedPath). #2339: that list was one per computer, so signed in as
// another Survey account, the page could still read the first person's
// picked files and learn their full paths. Now the list belongs to one
// account, the same rule as the desktop file links (localFileLink.js):
//   * nothing is trusted until the page says who is signed in;
//   * signing out stops trusting the account's paths but keeps them, so the
//     same person signing back in picks up where they left off;
//   * a different account signing in forgets every other account's paths;
//   * picks made with no account are trusted for this run only, never saved.
// The list from before (a plain array, owner unknown) is dropped on the first
// start: nobody can say whose picks those were, so nobody gets them. People
// pick their files once more; Survey's own file links already re-ask when a
// link is lost.

const nodePath = require('path');

const MAX_PATHS = 400;

function createDialogPathStore({ active, read = () => null, write = () => {} } = {}) {
  if (!(active instanceof Set)) throw new TypeError('createDialogPathStore needs the active Set');
  let lastAccount = null;
  let byAccount = {};
  let current = null;
  let guest = [];

  let dropLegacy = false;
  try {
    const saved = read();
    if (Array.isArray(saved)) {
      dropLegacy = true;
    } else if (saved && typeof saved === 'object' && saved.version === 2) {
      lastAccount = typeof saved.lastAccount === 'string' ? saved.lastAccount : null;
      for (const [id, paths] of Object.entries(saved.byAccount || {})) {
        if (!Array.isArray(paths)) continue;
        const kept = paths.filter((p) => typeof p === 'string');
        // Before #2348 each picked file was saved with its folder: drop the folders.
        const folders = new Set(kept.map((p) => nodePath.dirname(p)));
        byAccount[id] = kept.filter((p) => !folders.has(p));
      }
    }
  } catch (_) { /* no store yet, or unreadable: start empty */ }

  const save = () => {
    try { write({ version: 2, lastAccount, byAccount }); } catch (_) { /* best-effort */ }
  };
  if (dropLegacy) save();
  const refill = () => {
    active.clear();
    for (const p of current ? (byAccount[current] || []) : guest) active.add(p);
  };

  return {
    /** Trust these paths for whoever is signed in now (or this run, if no one). */
    record(paths) {
      const list = current ? (byAccount[current] ||= []) : guest;
      for (const p of paths) {
        if (typeof p !== 'string' || !p) continue;
        if (!list.includes(p)) list.push(p);
        active.add(p);
      }
      if (list.length > MAX_PATHS) list.splice(0, list.length - MAX_PATHS);
      if (current) save();
    },
    /** The page says who is signed in: a user id, or null when no one is. */
    setAccount(userId) {
      const id = typeof userId === 'string' && userId ? userId : null;
      if (id === current) return;
      if (!id) {
        current = null;
        guest = [];
        refill();
        return;
      }
      byAccount = { [id]: byAccount[id] || [] };
      lastAccount = id;
      current = id;
      guest = [];
      refill();
      save();
    },
    get account() { return current; },
  };
}

module.exports = { createDialogPathStore, MAX_PATHS };
