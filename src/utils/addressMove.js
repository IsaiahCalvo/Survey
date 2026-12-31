// KAL-899: Survey's web app now lives at survey.kalvoe.com, next to Walkthru
// and Plot. surveytool.app keeps working: a web visit there is sent on to the
// same page at the new address, but only when nothing would be left behind.
//
// Browser storage belongs to one address, so a move can strand work that has
// not reached the server yet. A visit stays on surveytool.app when:
// - it is the phone app, the desktop app, Teams, or an embedded page;
// - it is a sign-in, invite, reset or agent link (their one-time keys were
//   saved on this address when the flow started);
// - this browser still holds local-only work here (unsynced markup, queued
//   photos, files kept only on this device, unsent agent messages, a file
//   handed over by a free PDF tool), or we cannot tell;
// - the browser is offline.
//
// A Microsoft sign-in started on survey.kalvoe.com still returns to
// surveytool.app (the address registered with Microsoft). Its state carries
// MS_STATE_TAG, and that return is sent on with its query, so the new address
// can finish the sign-in with the keys it saved.

export const NEW_ORIGIN = 'https://survey.kalvoe.com';
export const OLD_HOSTS = new Set(['surveytool.app', 'www.surveytool.app']);
export const MS_STATE_TAG = '~kv';

const STAY_PATHS = /^\/(?:mobile|teams|api|mcp|\.well-known|invite|reset-password|agent-link|oauth|agentid|sign|auth)(?:\/|$)/;
const AUTH_PARAMS = [
  'code', 'state', 'error', 'error_code', 'error_description', 'token',
  'token_hash', 'access_token', 'refresh_token', 'provider_token',
];

// IndexedDB stores whose rows exist only in this browser until they sync.
export const LOCAL_ONLY_STORES = [
  { db: 'survey-annotation-outbox-v2', stores: ['pending', 'quarantined'] },
  { db: 'survey-media-uploads', stores: ['queued'] },
  { db: 'survey-device-files-v1', stores: ['meta'] },
  { db: 'survey-agent', stores: ['waiting'] },
  { db: 'survey-tools-handoff', stores: ['files'] },
];

// Issues, Tasks and comments still waiting to go (projectItemsOutbox.js), and
// an edit a closed page left behind (leavingEdits.js).
const WAITING_ITEMS = /^survey(?:\.projectItems\.outbox\.|:leaving-edit:)/;
const hasWaitingItems = (storage) => {
  for (let i = 0; i < (storage?.length || 0); i += 1) {
    const key = storage.key(i) || '';
    if (WAITING_ITEMS.test(key) && !/^(?:|\{"ops":\[\].*)$/s.test(storage.getItem(key) || '')) return true;
  }
  return false;
};

const readParams = (location) => {
  const params = new URLSearchParams(location?.search || '');
  const hash = String(location?.hash || '').replace(/^#/, '');
  // Only a hash that looks like key=value pairs carries auth params.
  const hashParams = hash.includes('=') ? new URLSearchParams(hash) : new URLSearchParams();
  return { params, hashParams };
};

/** A Microsoft sign-in return whose state says it began on the new address. */
export const isNewAddressMicrosoftReturn = (location) => {
  const { params } = readParams(location);
  const state = params.get('state') || '';
  return Boolean(params.get('code') || params.get('error'))
    && state.endsWith(MS_STATE_TAG);
};

/**
 * Where to send this visit, or null to stay. Checks only what the address,
 * the window and the browser say; local-only data is checked separately.
 * `needsDataCheck` is false only for a Microsoft return started on the new
 * address, which has nothing of its own to strand here.
 */
export const planAddressMove = (win) => {
  const location = win?.location;
  if (!location || !OLD_HOSTS.has(String(location.hostname || '').toLowerCase())) return null;
  if (location.protocol !== 'https:') return null;
  try {
    if (win.top && win.top !== win) return null;
  } catch {
    return null;
  }
  if (win.electronAPI || win.ReactNativeWebView) return null;
  if (typeof win.Capacitor?.isNativePlatform === 'function' && win.Capacitor.isNativePlatform()) return null;
  if (win.navigator?.onLine === false) return null;
  if (/\bElectron\//.test(String(win.navigator?.userAgent || ''))) return null;

  const { params, hashParams } = readParams(location);
  if (['expo', 'capacitor'].includes(params.get('nativeShell'))) return null;
  if (['expo', 'capacitor'].includes(win.document?.documentElement?.dataset?.nativeShell)) return null;

  const target = `${NEW_ORIGIN}${location.pathname || '/'}${location.search || ''}${location.hash || ''}`;
  if (isNewAddressMicrosoftReturn(location)) return { target, needsDataCheck: false };

  if (STAY_PATHS.test(location.pathname || '/')) return null;
  if (AUTH_PARAMS.some((name) => params.has(name) || hashParams.has(name))) return null;
  return { target, needsDataCheck: true };
};

const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timed out')), ms);
  Promise.resolve(promise).then(
    (value) => { clearTimeout(timer); resolve(value); },
    (error) => { clearTimeout(timer); reject(error); },
  );
});

// Opens an existing database without a version, so it never creates one or
// changes its shape, and counts rows in the named stores.
const countRows = (idb, dbName, storeNames) => new Promise((resolve, reject) => {
  let request;
  try {
    request = idb.open(dbName);
  } catch (error) {
    reject(error);
    return;
  }
  request.onupgradeneeded = () => {
    // Only reached if the database vanished after it was listed. Don't
    // create it: undo the open and treat it as empty.
    try { request.transaction?.abort(); } catch { /* already aborting */ }
  };
  request.onblocked = () => reject(new Error('blocked'));
  request.onerror = () => {
    if (request.error?.name === 'AbortError') resolve(0);
    else reject(request.error || new Error('open failed'));
  };
  request.onsuccess = () => {
    const db = request.result;
    const present = storeNames.filter((name) => db.objectStoreNames.contains(name));
    if (present.length === 0) {
      db.close();
      resolve(0);
      return;
    }
    let total = 0;
    let tx;
    try {
      tx = db.transaction(present, 'readonly');
    } catch (error) {
      db.close();
      reject(error);
      return;
    }
    for (const name of present) {
      const countRequest = tx.objectStore(name).count();
      countRequest.onsuccess = () => { total += Number(countRequest.result) || 0; };
    }
    tx.oncomplete = () => { db.close(); resolve(total); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('count failed')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('count aborted')); };
  };
});

/**
 * True when this browser holds work that exists only on this address, or
 * when that can't be told (no database list, an error, a slow answer).
 */
export const hasLocalOnlyWork = async (idb, { timeoutMs = 2000, storage = null } = {}) => {
  if (!idb || typeof idb.databases !== 'function' || typeof idb.open !== 'function') return true;
  try {
    if (hasWaitingItems(storage)) return true;
    const listed = await withTimeout(idb.databases(), timeoutMs);
    const names = new Set((listed || []).map((entry) => entry?.name).filter(Boolean));
    for (const { db, stores } of LOCAL_ONLY_STORES) {
      if (!names.has(db)) continue;
      const rows = await withTimeout(countRows(idb, db, stores), timeoutMs);
      if (rows > 0) return true;
    }
    return false;
  } catch {
    return true;
  }
};

/**
 * Sends a safe web visit on surveytool.app to the same page at
 * survey.kalvoe.com. Resolves true when it has started that move (the caller
 * should not render the app), false when the visit stays.
 */
export const moveToNewAddressIfSafe = async (win = typeof window === 'undefined' ? null : window) => {
  let plan;
  try {
    plan = planAddressMove(win);
  } catch {
    return false;
  }
  if (!plan) return false;
  if (plan.needsDataCheck) {
    let storage = null;
    try { storage = win.localStorage; } catch { /* storage is off: nothing waits in it */ }
    if (await hasLocalOnlyWork(win.indexedDB, { storage })) return false;
  }
  try {
    win.location.replace(plan.target);
    return true;
  } catch {
    return false;
  }
};
