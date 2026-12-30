// Suite library store (KAL-585): keeps My library / Company library on this
// device and syncs it with the server one change at a time.
//
// Works offline: every add, rename and remove lands in this device's copy at
// once and joins a queue (the outbox). The queue goes to the server in order,
// one change per request, whenever there is a connection. A change the server
// refuses (not allowed) is dropped and the server's copy comes back; a change
// that fails for want of a connection waits for the next try.
//
// Entry ids are made here, so an insert that reached the server but whose
// answer was lost is harmless to send again (the server already has that id).
//
// The client and storage are passed in, so the Node tests drive this file
// with a fake server.
import {
  LIBRARY_KIND,
  LIBRARY_SCOPE,
  LIBRARY_WORDS,
  companyOf,
  linkTemplateCategories,
  manageRefusal,
  mergeServerEntries,
  nameTakenWords,
  nameTooLong,
  newEntryProblem,
  newLibraryEntry,
  normalizeEntryName,
  rowFromEntry,
  sameNameEntry,
} from './libraryModel.js';

export const LIBRARY_TABLE = 'library_entries';
const STORAGE_PREFIX = 'survey.suiteLibrary.v1:';
const OP_KEY_INFIX = ':op:';
const FLUSH_LOCK_SUFFIX = ':flushLock';
const FLUSH_LEASE_MS = 15_000;
const FLUSH_RENEW_MS = 5_000;
// A request another tab still has open can change the saved name even after
// its lease ran out (a throttled tab stops renewing). Each sending tab leaves
// an in-flight note and beats on it while the request is open; others stay
// "Syncing" while the beat is alive, however long the request takes. A note
// counts as gone only when its tab stops beating (closed or crashed): Chrome
// runs a hidden tab's timers about once a minute, so the window is wider.
const INFLIGHT_BEAT_MS = 5_000;
const INFLIGHT_STALE_MS = 180_000;
const FLUSH_WAIT_MS = 25;

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205', 'PGRST204']);
const REFUSED_CODES = new Set(['42501', 'PGRST301', '23514', '23503', '22023']);

function defaultMintId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Older webviews: a v4-shaped id from Math.random (never used for security).
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

function safeStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

function legacyOpIdFor(op, index = 0) {
  if (op?.opId) return String(op.opId);
  if (op?.op === 'add' && op.entry?.id) return `legacy:add:${op.entry.id}`;
  return `legacy:${op?.op || 'op'}:${op?.id || index}:${op?.at || ''}:${op?.name || ''}`;
}

function compareOps(a, b) {
  const ao = Number.isFinite(a?.order) ? a.order : 0;
  const bo = Number.isFinite(b?.order) ? b.order : 0;
  if (ao !== bo) return ao - bo;
  const at = String(a?.queuedAt || a?.at || a?.entry?.createdAt || '');
  const bt = String(b?.queuedAt || b?.at || b?.entry?.createdAt || '');
  if (at !== bt) return at.localeCompare(bt);
  return String(a?.opId || '').localeCompare(String(b?.opId || ''));
}

/** Human-readable sync status for the Library screen. "Synced" only appears once every pending change has reached the server. */
export function libraryStatusLine(state) {
  const waiting = Array.isArray(state?.outbox) ? state.outbox.length : 0;
  if (state?.status === 'not-on-server') {
    return `Saved on this device. The library is not on the server yet${waiting ? ` (${waiting} waiting)` : ''}.`;
  }
  if (state?.status === 'offline') {
    if (!waiting) return 'Offline';
    // Short: it stands beside the page's name on a phone. With a connection it
    // is the server that didn't take it, as the dot on your picture says (KAL-1018).
    return `${globalThis.navigator?.onLine === true ? 'Saved locally' : 'Offline'}. ${waiting} change${waiting === 1 ? '' : 's'} waiting.`;
  }
  if (state?.status === 'syncing') return 'Syncing…';
  if (waiting > 0) return `${waiting} change${waiting === 1 ? '' : 's'} waiting to sync…`;
  return 'Synced';
}

/** What kind of failure a Supabase error is: 'offline' | 'missing' | 'refused' | 'duplicate' | 'other'. */
export function classifyLibraryError(error) {
  if (!error) return null;
  const code = String(error.code || '');
  if (code === '23505') return 'duplicate';
  if (MISSING_TABLE_CODES.has(code)) return 'missing';
  if (REFUSED_CODES.has(code)) return 'refused';
  const message = String(error.message || error || '');
  if (!code || /fetch|network|offline|timed? ?out|Load failed/i.test(message)) return 'offline';
  return 'other';
}

// One tab at a time decides or sends a repair. Web Locks give one tab the
// turn and free it if that tab dies. Without them (older webviews), a claim
// note is written, then read back after a short wait: a tab whose claim was
// overwritten, or that finds another tab's live claim, steps aside.
const REPAIR_CLAIM_MS = 10_000;
export async function takeRepairTurn(name, decide, {
  locks = null, storage = null, tabId, waitMs = FLUSH_WAIT_MS * 2, allowUnclaimed = true,
} = {}) {
  if (locks && typeof locks.request === 'function') {
    let entered = false;
    try {
      return await locks.request(name, { mode: 'exclusive' }, () => {
        entered = true;
        return decide();
      });
    } catch (error) {
      if (entered) throw error;
      // The lock manager refused the request. Fall through to the claim note.
    }
  }
  if (!storage) return allowUnclaimed ? decide() : false;
  const token = defaultMintId();
  try {
    const held = JSON.parse(storage.getItem(name) || 'null');
    if (held && held.tabId !== tabId && Number(held.until) > Date.now()) return false;
    storage.setItem(name, JSON.stringify({ tabId, token, until: Date.now() + REPAIR_CLAIM_MS }));
  } catch {
    return allowUnclaimed ? decide() : false;
  }
  await new Promise((resolve) => { setTimeout(resolve, waitMs); });
  try {
    const mine = JSON.parse(storage.getItem(name) || 'null');
    if (!mine || mine.token !== token) return false;
    return await decide();
  } finally {
    try {
      const mine = JSON.parse(storage.getItem(name) || 'null');
      if (mine?.token === token) storage.removeItem(name);
    } catch { /* leave it to expire */ }
  }
}

export function createLibraryStore({
  client,
  userId,
  storage = safeStorage(),
  mintId = defaultMintId,
  now = () => new Date().toISOString(),
  loadCompany = null,
  locks = (typeof navigator !== 'undefined' ? navigator.locks : null) || null,
  inflightBeatMs = INFLIGHT_BEAT_MS,
} = {}) {
  const key = `${STORAGE_PREFIX}${userId || 'signed-out'}`;
  const opPrefix = `${key}${OP_KEY_INFIX}`;
  const lockKey = `${key}${FLUSH_LOCK_SUFFIX}`;
  const tabId = defaultMintId();
  const listeners = new Set();
  const waitWakeups = new Set();
  // Ops whose per-op storage write failed (e.g. QuotaExceededError) stay queued
  // in memory so they are never silently dropped or falsely shown as "Synced".
  const memoryOnlyOps = new Map();
  let flushing = null;
  let pageLeaving = false;
  let localOrder = 0;
  let localWriteRevision = 0;
  let memoryServerRows = null;
  let localReadOrder = 0;
  let latestCommittedReadOrder = 0;

  const opKeyFor = (opId) => `${opPrefix}${opId}`;

  const removeStorageKey = (storageKey) => {
    try {
      if (!storage) return;
      if (typeof storage.removeItem === 'function') storage.removeItem(storageKey);
      else storage.setItem(storageKey, '');
    } catch { /* ignore storage cleanup errors */ }
  };

  const readOpRecord = (opId) => {
    try {
      const raw = storage?.getItem(opKeyFor(opId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.op) {
        return { ...parsed, opId: String(parsed.opId || opId) };
      }
    } catch { /* corrupt record is skipped */ }
    return null;
  };

  const writeOpRecord = (record) => {
    if (!storage) {
      memoryOnlyOps.set(record.opId, record);
      return false;
    }
    try {
      storage.setItem(opKeyFor(record.opId), JSON.stringify(record));
      memoryOnlyOps.delete(record.opId);
      return true;
    } catch {
      // Storage full or blocked: keep the pending op in memory so flush() still
      // sends it and status never falsely shows "Synced".
      memoryOnlyOps.set(record.opId, record);
      return false;
    }
  };

  const isOpStillCurrent = (opId) => Boolean(memoryOnlyOps.has(opId) || readOpRecord(opId));

  const readFlushLock = () => {
    try {
      const raw = storage?.getItem(lockKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed
        && typeof parsed === 'object'
        && typeof parsed.owner === 'string'
        && Number(parsed.expiresAt) > Date.now()
      ) {
        return parsed;
      }
    } catch { /* broken lock is treated as free */ }
    return null;
  };

  const isAnotherTabFlushing = () => {
    const lock = readFlushLock();
    return Boolean(lock && lock.owner !== tabId);
  };

  // Codex, PR 2005 recheck 2: B said "Synced" while A's stale rename was
  // still in flight and could still land.
  // Codex, PR 2005 recheck 3: a note that expired by age let B say "Synced"
  // while A's slow request could still land. The note now lives as long as
  // A's tab beats on it.
  const inflightPrefix = `${lockKey}:inflight:`;
  let inflightBeat = null;
  const writeInFlightNote = (opId) => {
    try {
      storage?.setItem(inflightPrefix + tabId, JSON.stringify({ opId, beat: Date.now() }));
    } catch { /* storage full or blocked: other tabs fall back to the lease */ }
  };
  const clearRequestInFlight = () => {
    if (inflightBeat) clearInterval(inflightBeat);
    inflightBeat = null;
    removeStorageKey(inflightPrefix + tabId);
  };
  const markRequestInFlight = (opId) => {
    if (inflightBeat) clearInterval(inflightBeat);
    writeInFlightNote(opId);
    inflightBeat = setInterval(() => writeInFlightNote(opId), inflightBeatMs);
    inflightBeat.unref?.();
  };
  // A closing tab drops its note at once, so others need not wait it out.
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('pagehide', () => {
      pageLeaving = true;
      clearRequestInFlight();
      for (const wake of waitWakeups) wake();
    });
    globalThis.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      pageLeaving = false;
      void flush();
    });
  }
  const anotherTabRequestInFlight = (opId) => {
    if (!storage || typeof storage.length !== 'number' || typeof storage.key !== 'function') return false;
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const storageKey = storage.key(i);
        if (typeof storageKey !== 'string' || !storageKey.startsWith(inflightPrefix)) continue;
        if (storageKey === inflightPrefix + tabId) continue;
        const note = JSON.parse(storage.getItem(storageKey) || 'null');
        if (note && (!opId || note.opId === opId) && Date.now() - Number(note.beat) < INFLIGHT_STALE_MS) return true;
      }
    } catch { /* unreadable: treat as none */ }
    return false;
  };
  const otherTabBusy = () => isAnotherTabFlushing() || anotherTabRequestInFlight();

  const tryAcquireFlushLock = () => {
    const token = defaultMintId();
    if (!storage) return { token, persisted: false };
    const existing = readFlushLock();
    if (existing && existing.owner !== tabId) return null;
    try {
      storage.setItem(lockKey, JSON.stringify({
        owner: tabId,
        token,
        opId: null,
        expiresAt: Date.now() + FLUSH_LEASE_MS,
      }));
      const verify = readFlushLock();
      if (verify && (verify.owner !== tabId || (verify.token && verify.token !== token))) return null;
      return { token, persisted: true };
    } catch {
      // Lock key could not be written (e.g. quota): allow in-memory flush unless
      // another tab currently holds a valid lock on disk.
      return isAnotherTabFlushing() ? null : { token, persisted: false };
    }
  };

  const ownsFlushLock = (lease) => {
    if (!lease) return false;
    if (!storage) return true;
    const existing = readFlushLock();
    if (!lease.persisted) return !existing || existing.owner === tabId;
    return Boolean(
      existing
      && existing.owner === tabId
      && existing.token === lease.token,
    );
  };

  const renewFlushLock = (lease, opId = null) => {
    if (!lease) return false;
    // No storage: the lease lives in memory only, and only this tab holds it
    // (Codex, PR 2005: refusing it here spun the flush loop forever).
    if (!storage) return true;
    if (!ownsFlushLock(lease)) return false;
    if (!lease.persisted) return true;
    try {
      storage.setItem(lockKey, JSON.stringify({
        owner: tabId,
        token: lease.token,
        opId,
        expiresAt: Date.now() + FLUSH_LEASE_MS,
      }));
      return ownsFlushLock(lease);
    } catch {
      return false;
    }
  };

  const releaseFlushLock = (lease) => {
    if (!storage || !lease || !lease.persisted) return;
    const existing = readFlushLock();
    if (existing && existing.owner === tabId && existing.token === lease.token) {
      removeStorageKey(lockKey);
    }
  };

  const read = () => {
    if (!storage && memoryOnlyOps.size === 0 && !memoryServerRows) return null;
    let saved = null;
    try {
      const raw = storage?.getItem(key);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') saved = parsed;
    } catch { /* a broken copy starts empty; the server fills it again */ }

    const byId = new Map();
    // 1. Discover any per-op records directly when storage supports enumeration
    //    (protects against concurrent main-key writes in two browser tabs).
    try {
      if (storage && typeof storage.length === 'number' && typeof storage.key === 'function') {
        for (let i = 0; i < storage.length; i += 1) {
          const storageKey = storage.key(i);
          if (typeof storageKey !== 'string' || !storageKey.startsWith(opPrefix)) continue;
          const opId = storageKey.slice(opPrefix.length);
          if (!opId) continue;
          const rec = readOpRecord(opId);
          if (rec) byId.set(rec.opId, rec);
        }
      }
    } catch { /* fall back to manifest ids */ }

    // 2. Load per-op records named in the manifest (works on minimal
    //    getItem/setItem storages without key enumeration).
    if (Array.isArray(saved?.outboxIds)) {
      for (const rawId of saved.outboxIds) {
        const opId = String(rawId || '');
        if (!opId || byId.has(opId)) continue;
        const rec = readOpRecord(opId);
        if (rec) byId.set(rec.opId, rec);
      }
    }

    // 3. Migrate legacy inline outbox entries from older storage format into
    //    separate per-op records so one tab cannot drop another's queued work.
    if (Array.isArray(saved?.outbox) && saved.outbox.length > 0) {
      let migratedAny = false;
      const migratedIds = [];
      saved.outbox.forEach((op, index) => {
        if (!op || typeof op !== 'object' || !op.op) return;
        const opId = legacyOpIdFor(op, index);
        migratedIds.push(opId);
        if (!byId.has(opId)) {
          const rec = {
            ...op,
            opId,
            queuedAt: op.queuedAt || op.at || op.entry?.createdAt || '',
            order: Number.isFinite(op.order) ? op.order : index + 1,
          };
          byId.set(opId, rec);
          writeOpRecord(rec);
          migratedAny = true;
        }
      });
      if (migratedAny && storage) {
        const mergedIds = [...new Set([
          ...(Array.isArray(saved.outboxIds) ? saved.outboxIds.map(String) : []),
          ...migratedIds,
          ...byId.keys(),
        ])];
        try {
          storage.setItem(key, JSON.stringify({
            serverRows: Array.isArray(saved.serverRows) ? saved.serverRows : [],
            outboxIds: mergedIds,
            company: saved.company ?? null,
            status: saved.status ?? null,
            writeRevision: Number(saved.writeRevision) || 0,
          }));
        } catch { /* ignore migration write failure */ }
      }
    }

    // 4. Preserve in-memory pending ops whose storage write failed (e.g. quota).
    for (const [opId, rec] of memoryOnlyOps) {
      if (!byId.has(opId)) byId.set(opId, rec);
    }

    const outbox = [...byId.values()].sort(compareOps);
    for (const op of outbox) {
      if (Number.isFinite(op.order) && op.order > localOrder) localOrder = op.order;
    }

    const diskWriteRevision = Number(saved?.writeRevision) || 0;
    // With no browser storage at all, the memory copy is the only copy.
    const useMemoryRows = Boolean(memoryServerRows && (!storage || localWriteRevision > diskWriteRevision));
    const writeRevision = useMemoryRows ? localWriteRevision : diskWriteRevision;
    if (diskWriteRevision > localWriteRevision) localWriteRevision = diskWriteRevision;

    return {
      serverRows: useMemoryRows
        ? memoryServerRows
        : (Array.isArray(saved?.serverRows) ? saved.serverRows : []),
      outbox,
      company: saved?.company ?? null,
      sharedStatus: typeof saved?.status === 'string' ? saved.status : null,
      writeRevision,
      hasSaved: Boolean(saved || outbox.length > 0 || useMemoryRows),
    };
  };

  const initialStatusFor = (outbox, sharedStatus) => {
    if (outbox.length > 0) {
      if (sharedStatus === 'offline' || sharedStatus === 'not-on-server') return sharedStatus;
      return 'syncing';
    }
    if (otherTabBusy()) return 'syncing';
    if (sharedStatus === 'offline' || sharedStatus === 'not-on-server') return sharedStatus;
    return 'idle';
  };

  const saved = read() || { serverRows: [], outbox: [], company: null, sharedStatus: null, writeRevision: 0 };
  localWriteRevision = Math.max(localWriteRevision, Number(saved.writeRevision) || 0);
  let state = {
    serverRows: saved.serverRows,
    outbox: saved.outbox,
    company: saved.company,
    entries: mergeServerEntries(saved.serverRows, saved.outbox),
    status: initialStatusFor(saved.outbox, saved.sharedStatus), // idle | syncing | offline | not-on-server
    error: '',
  };

  const notify = () => {
    for (const fn of listeners) {
      try { fn(state); } catch { /* one listener must not stop the rest */ }
    }
  };

  const persistMeta = ({ serverRows, outbox, company, sharedStatus, writeRevision } = state) => {
    const rev = Number.isFinite(writeRevision) ? writeRevision : localWriteRevision;
    if (rev > localWriteRevision) localWriteRevision = rev;
    if (!storage) {
      memoryServerRows = serverRows;
      return;
    }
    try {
      const latest = read();
      // Union active opIds with whatever is currently on disk so a stale tab
      // can never drop another tab's separate op record from the manifest.
      const diskIds = latest ? latest.outbox.map((op) => op.opId) : [];
      const localIds = (outbox || []).map((op) => op.opId).filter(Boolean);
      const outboxIds = [...new Set([...diskIds, ...localIds])].filter((id) => Boolean(readOpRecord(id)));
      const statusToStore = sharedStatus !== undefined
        ? sharedStatus
        : (latest?.sharedStatus ?? null);
      const revToStore = Math.max(rev, latest?.writeRevision ?? 0);
      localWriteRevision = Math.max(localWriteRevision, revToStore);
      storage.setItem(key, JSON.stringify({
        serverRows,
        outboxIds,
        company,
        status: statusToStore,
        writeRevision: revToStore,
      }));
      memoryServerRows = null;
    } catch {
      // Storage full or blocked: keep the confirmed serverRows in memory so
      // syncFromStorage() does not revert to stale disk rows.
      memoryServerRows = serverRows;
    }
  };

  const set = (patch, { persist = true, sharedStatus, writeRevision } = {}) => {
    state = { ...state, ...patch };
    state.entries = mergeServerEntries(state.serverRows, state.outbox);
    if (persist) {
      persistMeta({
        serverRows: state.serverRows,
        outbox: state.outbox,
        company: state.company,
        sharedStatus,
        writeRevision,
      });
    }
    notify();
  };

  /** Re-read shared storage so another tab's queued or completed changes are reflected here. */
  function syncFromStorage({ silent = false } = {}) {
    const latest = read();
    if (!latest) return state;
    for (const wake of waitWakeups) wake();
    if (!latest.hasSaved) return state;

    const nextOutbox = latest.outbox;
    const nextServerRows = latest.serverRows;
    const nextCompany = latest.company ?? state.company;
    let nextStatus = state.status;
    if (flushing) {
      nextStatus = state.status;
    } else if (nextOutbox.length > 0) {
      if (latest.sharedStatus === 'offline' || latest.sharedStatus === 'not-on-server') {
        nextStatus = latest.sharedStatus;
      } else {
        nextStatus = 'syncing';
      }
    } else if (otherTabBusy()) {
      nextStatus = 'syncing';
    } else if (latest.sharedStatus === 'offline' || latest.sharedStatus === 'not-on-server') {
      nextStatus = latest.sharedStatus;
    } else if (latest.sharedStatus === 'idle' || state.status === 'syncing') {
      nextStatus = 'idle';
    }

    const unchanged = JSON.stringify(state.outbox) === JSON.stringify(nextOutbox)
      && JSON.stringify(state.serverRows) === JSON.stringify(nextServerRows)
      && JSON.stringify(state.company) === JSON.stringify(nextCompany)
      && state.status === nextStatus;
    if (unchanged) return state;

    state = {
      ...state,
      serverRows: nextServerRows,
      outbox: nextOutbox,
      company: nextCompany,
      entries: mergeServerEntries(nextServerRows, nextOutbox),
      status: nextStatus,
    };
    if (!silent) notify();
    return state;
  }

  const waitForFlushTurn = (ms = FLUSH_WAIT_MS) => new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      waitWakeups.delete(done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    waitWakeups.add(done);
  });

  const who = () => ({ userId, company: state.company });

  const nextOrder = () => {
    localOrder = Math.max(Date.now(), localOrder + 1);
    return localOrder;
  };

  const makeOpRecord = (op) => ({
    ...op,
    opId: op.opId || defaultMintId(),
    queuedAt: op.queuedAt || now(),
    order: nextOrder(),
  });

  const enqueueOps = (ops, { startFlush = true } = {}) => {
    if (!Array.isArray(ops) || ops.length === 0) return [];
    syncFromStorage({ silent: true });
    const records = ops.map((op) => {
      const rec = makeOpRecord(op);
      writeOpRecord(rec);
      return rec;
    });
    const latest = read();
    const mergedOutbox = latest
      ? latest.outbox
      : [...state.outbox, ...records].sort(compareOps);
    // When storage is minimal (no key enumeration), ensure our new records are
    // included before persistMeta writes outboxIds.
    const byId = new Map(mergedOutbox.map((op) => [op.opId, op]));
    for (const rec of records) byId.set(rec.opId, rec);
    const nextOutbox = [...byId.values()].sort(compareOps);
    const nextServerRows = latest?.hasSaved ? latest.serverRows : state.serverRows;
    const nextCompany = latest?.company ?? state.company;
    const nextStatus = state.status === 'idle' ? 'syncing' : state.status;
    set(
      { serverRows: nextServerRows, outbox: nextOutbox, company: nextCompany, status: nextStatus, error: '' },
      { sharedStatus: nextStatus === 'offline' || nextStatus === 'not-on-server' ? nextStatus : null },
    );
    if (startFlush) void flush();
    return records;
  };

  const queueMany = (ops) => enqueueOps(ops, { startFlush: true });
  const queue = (op) => queueMany([op])[0];

  const currentWriteRevision = () => {
    const latest = read();
    return Math.max(localWriteRevision, latest?.writeRevision ?? 0);
  };

  async function refresh() {
    if (!client || !userId) return state;
    syncFromStorage();
    try {
      if (typeof loadCompany === 'function') {
        const company = companyOf(await loadCompany());
        syncFromStorage({ silent: true });
        set({ company });
      }
    } catch { /* keep the company this device last knew */ }
    // Snapshot writeRevision before starting the server read so a delayed read
    // response can never overwrite rows from a newer confirmed write.
    const startWriteRevision = currentWriteRevision();
    const readOrder = ++localReadOrder;
    const { data, error } = await client.from(LIBRARY_TABLE)
      .select('id, kind, parent_id, name, scope, company_id, created_by, created_at, updated_at, removed_at')
      .order('created_at', { ascending: true });
    if (error) {
      const kind = classifyLibraryError(error);
      const nextStatus = kind === 'missing' ? 'not-on-server' : 'offline';
      syncFromStorage({ silent: true });
      set({ status: nextStatus }, { sharedStatus: nextStatus });
      return state;
    }
    syncFromStorage({ silent: true });
    const latestWriteRevision = currentWriteRevision();
    const staleRead = latestWriteRevision !== startWriteRevision || readOrder < latestCommittedReadOrder;
    const hasPending = state.outbox.length > 0 || otherTabBusy();
    if (staleRead) {
      notify();
      if (hasPending) await flush();
      return state;
    }
    latestCommittedReadOrder = readOrder;
    const nextStatus = hasPending ? 'syncing' : 'idle';
    set(
      { serverRows: data || [], status: nextStatus },
      { sharedStatus: hasPending ? null : 'idle', writeRevision: latestWriteRevision },
    );
    if (hasPending) await flush();
    return state;
  }

  async function sendOne(op) {
    if (op.op === 'add') {
      const { error } = await client.from(LIBRARY_TABLE).insert(rowFromEntry(op.entry));
      return { error, refusedQuietly: false };
    }
    const patch = op.op === 'rename'
      ? { name: normalizeEntryName(op.name) }
      : { removed_at: op.at };
    // A rename only replaces a name this device last saw (the confirmed name
    // or one it queued since), so an older write that lands late can never
    // overwrite a later rename made in another tab.
    const from = op.op === 'rename' && Array.isArray(op.from) && op.from.length ? op.from : null;
    let query = client.from(LIBRARY_TABLE).update(patch).eq('id', op.id);
    const guarded = Boolean(from) && typeof query.in === 'function';
    if (guarded) query = query.in('name', from);
    // A row the rules hide from an update comes back as no rows, not an
    // error, so ask for the row back and treat "none" as refused.
    const { data, error } = await query.select('id');
    const landed = !error && Array.isArray(data) && data.length > 0;
    if (error || landed || !guarded) return { error, landed, refusedQuietly: !error && !landed };
    // No row matched the guard: the rules hide it, or its name moved on.
    const current = await readServerName(op.id);
    if (current.error) return { error: current.error, landed: false, refusedQuietly: false };
    if (current.name == null) return { error: null, landed: false, refusedQuietly: true };
    const serverName = normalizeEntryName(current.name);
    if (serverName === normalizeEntryName(op.name)) return { error: null, landed: false, refusedQuietly: false };
    const seen = from.map((name) => normalizeEntryName(name));
    if (!seen.includes(serverName)) return { error: null, landed: false, refusedQuietly: false, superseded: true };
    return { error: null, landed: false, refusedQuietly: true };
  }

  /** The entry's name as the server holds it now ({ name: null } if hidden or gone). */
  async function readServerName(id) {
    try {
      const { data, error } = await client.from(LIBRARY_TABLE).select('id, name').eq('id', id);
      if (error) return { error };
      const row = Array.isArray(data) ? data[0] : data;
      return { name: row?.name ?? null };
    } catch (err) {
      return { error: err };
    }
  }

  /** Remove only the single finished op from shared storage and merge any accepted row. */
  const commitCompletedOp = (op, { accepted }) => {
    memoryOnlyOps.delete(op.opId);
    removeStorageKey(opKeyFor(op.opId));
    // Re-try persisting any remaining memory-only ops now that a key was freed.
    for (const rec of [...memoryOnlyOps.values()]) writeOpRecord(rec);
    const latest = read();
    const baseRows = latest?.hasSaved ? latest.serverRows : state.serverRows;
    const nextRows = accepted ? serverRowsWith(baseRows, op) : baseRows;
    const remaining = (latest ? latest.outbox : state.outbox).filter((item) => item.opId !== op.opId);
    const nextCompany = latest?.company ?? state.company;
    const nextWriteRevision = accepted
      ? Math.max(localWriteRevision, latest?.writeRevision ?? 0) + 1
      : Math.max(localWriteRevision, latest?.writeRevision ?? 0);
    set(
      { serverRows: nextRows, outbox: remaining, company: nextCompany },
      { sharedStatus: remaining.length === 0 ? 'idle' : null, writeRevision: nextWriteRevision },
    );
  };

  /** True if a later queued rename on the same entry supersedes this rename. */
  const isSupersededRename = (op, outbox) => {
    if (!op || op.op !== 'rename') return false;
    return outbox.some((later) => (
      later.opId !== op.opId
      && later.op === 'rename'
      && later.id === op.id
      && compareOps(op, later) < 0
    ));
  };

  /**
   * A slow write that finished AFTER this tab lost its flush lease is never
   * committed locally. The rename guard keeps it from replacing a later name,
   * so a repair is sent only when the server really holds this stale name
   * (for example a rename back to an earlier name) and nothing queued fixes it.
   */
  const reconcileStaleWrite = async (op, kind, result) => {
    syncFromStorage({ silent: true });
    if (kind !== null || op.op !== 'rename' || !result?.landed) return false;
    const hasPendingNameWrite = state.outbox.some((item) => (
      item.id === op.id && (item.op === 'rename' || item.op === 'remove')
    ));
    if (hasPendingNameWrite) return false;
    const latestRow = state.serverRows.find((row) => row.id === op.id);
    if (!latestRow) return false;
    const authoritativeName = normalizeEntryName(latestRow.name);
    if (!authoritativeName || authoritativeName === normalizeEntryName(op.name)) return false;
    const current = await readServerName(op.id);
    if (current.error || current.name == null) return false;
    if (normalizeEntryName(current.name) !== normalizeEntryName(op.name)) return false;
    // Codex, PR 2005 recheck 3: the check and the queueing were a separate
    // read then write, so two tabs could both queue the repair. One tab at a
    // time decides, and a tab that finds a repair already queued sends none.
    return withRepairTurn(op.id, () => {
      syncFromStorage({ silent: true });
      if (state.outbox.some((item) => item.id === op.id && (item.op === 'rename' || item.op === 'remove'))) return false;
      enqueueOps([{
        op: 'rename',
        id: op.id,
        name: authoritativeName,
        at: latestRow.updated_at || now(),
        from: [current.name, op.name],
        repair: true,
      }], { startFlush: false });
      return true;
    });
  };

  const withRepairTurn = (entryId, decide) => takeRepairTurn(`${lockKey}:repair:${entryId}`, decide, { locks, storage, tabId });

  /** Send the queue to the server, one change at a time, in order, coordinated across tabs. */
  function flush() {
    if (flushing) return flushing;
    if (pageLeaving) return Promise.resolve(state);
    syncFromStorage();
    if (!client || !userId) return Promise.resolve(state);
    if (state.outbox.length === 0 && !otherTabBusy()) {
      if (state.status === 'syncing') set({ status: 'idle' }, { sharedStatus: 'idle' });
      return Promise.resolve(state);
    }
    flushing = (async () => {
      let refusedAny = '';
      let reloadAfter = false;
      for (;;) {
        // Nothing of ours to send, but another tab's request is still open:
        // stay "Syncing" until it settles (it may queue a repair).
        syncFromStorage({ silent: true });
        while (!pageLeaving && state.outbox.length === 0 && anotherTabRequestInFlight()) {
          if (state.status !== 'syncing') set({ status: 'syncing' }, { persist: false });
          await waitForFlushTurn();
          syncFromStorage({ silent: true });
        }
        if (pageLeaving) return state;
        let lease = tryAcquireFlushLock();
        while (!lease) {
          syncFromStorage({ silent: true });
          if (state.outbox.length === 0 && !otherTabBusy()) {
            set({ status: 'idle' }, { persist: false });
            return state;
          }
          if (state.status !== 'syncing') set({ status: 'syncing' }, { persist: false });
          await waitForFlushTurn();
          if (pageLeaving) return state;
          lease = tryAcquireFlushLock();
        }
        let retryWithFreshLease = false;
        let waitForClaim = false;
        try {
          syncFromStorage({ silent: true });
          if (state.outbox.length === 0 && !anotherTabRequestInFlight()) {
            set({ status: 'idle', error: refusedAny }, { sharedStatus: 'idle' });
            return state;
          }
          set({ status: 'syncing' }, { persist: false });
          const sendAndCommit = async (op, isRepair) => {
            if (pageLeaving) return 'stop';
            if (isRepair) {
              syncFromStorage({ silent: true });
              if (state.outbox[0]?.opId !== op.opId || isSupersededRename(op, state.outbox)) return 'continue';
              // A live note still protects the request if its claim aged out.
              if (anotherTabRequestInFlight(op.opId)) return false;
            }
            const sendWriteRevision = currentWriteRevision();
            if (!renewFlushLock(lease, op.opId)) {
              return 'retry';
            }
            // Keep the lease alive while a slow request is genuinely in flight.
            const heartbeat = setInterval(() => {
              if (pageLeaving || !renewFlushLock(lease, op.opId)) clearInterval(heartbeat);
            }, FLUSH_RENEW_MS);
            heartbeat.unref?.();
            let result;
            markRequestInFlight(op.opId);
            try {
              result = await sendOne(op);
            } catch (err) {
              result = { error: err };
            } finally {
              clearInterval(heartbeat);
            }
            const kind = result.error
              ? classifyLibraryError(result.error)
              : (result.refusedQuietly ? 'refused' : (result.superseded ? 'superseded' : null));

            // The repair turn protects this op even if a waiting tab took the
            // flush lease. For other ops, reclaim an expired lease if safe.
            let canCommit = (isRepair || ownsFlushLock(lease)) && isOpStillCurrent(op.opId);
            if (!canCommit && isOpStillCurrent(op.opId) && currentWriteRevision() === sendWriteRevision) {
              const reclaimed = tryAcquireFlushLock();
              if (reclaimed && isOpStillCurrent(op.opId) && currentWriteRevision() === sendWriteRevision) {
                lease = reclaimed;
                canCommit = true;
              } else if (reclaimed) {
                releaseFlushLock(reclaimed);
              }
            }
            if (!canCommit) {
              await reconcileStaleWrite(op, kind, result);
              // Cleared only now, so any repair is queued before other tabs
              // may call it done.
              clearRequestInFlight();
              syncFromStorage({ silent: true });
              return state.outbox.length > 0 || otherTabBusy() ? 'retry' : 'settle';
            }

            if (kind === 'offline' || kind === 'missing') {
              const nextStatus = kind === 'missing' ? 'not-on-server' : 'offline';
              clearRequestInFlight();
              syncFromStorage({ silent: true });
              set({ status: nextStatus }, { sharedStatus: nextStatus });
              return 'stop';
            }
            // Done (or already on the server): the change becomes part of the
            // server copy; refused or broken: only this specific op is dropped.
            const accepted = kind === null || kind === 'duplicate';
            // Someone else renamed it first: drop this rename and show theirs.
            if (kind === 'superseded') reloadAfter = true;
            if (kind === 'refused' || kind === 'other') {
              refusedAny = kind === 'refused'
                ? (op.op === 'add' ? LIBRARY_WORDS.refusedAdd : LIBRARY_WORDS.refusedManage)
                : String(result.error?.message || 'The library could not save that change.');
            }
            commitCompletedOp(op, { accepted });
            clearRequestInFlight();
            return 'continue';
          };
          for (;;) {
            if (pageLeaving) return state;
            syncFromStorage({ silent: true });
            if (state.outbox.length === 0) break;
            if (!ownsFlushLock(lease)) {
              retryWithFreshLease = true;
              break;
            }
            const op = state.outbox[0];
            if (isSupersededRename(op, state.outbox)) {
              commitCompletedOp(op, { accepted: false });
              continue;
            }
            // Older queued repairs have a guard with two copies of the
            // same name. Regular renames deduplicate their guard.
            const isRepair = op.op === 'rename' && (op.repair || (
              op.from?.length === 2 && normalizeEntryName(op.from[0]) === normalizeEntryName(op.from[1])
            ));
            // Use the operation ID. The repair decision uses a separate lock
            // for the entry and never waits for a flush.
            const outcome = isRepair
              ? await takeRepairTurn(`${lockKey}:send:${op.opId}`, () => sendAndCommit(op, true), {
                locks, storage, tabId, allowUnclaimed: memoryOnlyOps.has(op.opId),
              })
              : await sendAndCommit(op, false);
            if (pageLeaving || outcome === 'stop') return state;
            if (outcome === 'continue') continue;
            retryWithFreshLease = outcome !== 'settle';
            waitForClaim = outcome === false;
            break;
          }
          if (!retryWithFreshLease) {
            syncFromStorage({ silent: true });
            if (state.outbox.length === 0 && !otherTabBusy()) {
              set({ status: 'idle', error: refusedAny }, { sharedStatus: 'idle' });
              if (refusedAny || reloadAfter) {
                // Bring back the server's copy of whatever was refused or replaced.
                releaseFlushLock(lease);
                lease = null;
                flushing = null;
                await refresh();
              }
              return state;
            }
            retryWithFreshLease = true;
          }
        } finally {
          clearRequestInFlight();
          releaseFlushLock(lease);
        }
        if (!retryWithFreshLease || pageLeaving) return state;
        if (waitForClaim) await waitForFlushTurn();
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  function add({ kind = LIBRARY_KIND.CATEGORY, name, parentId = null, scope = LIBRARY_SCOPE.MINE }) {
    syncFromStorage({ silent: true });
    const entry = newLibraryEntry({
      id: mintId(), kind, name, parentId, scope,
      companyId: scope === LIBRARY_SCOPE.COMPANY ? state.company?.id : null,
      userId, now: now(),
    });
    const problem = newEntryProblem(entry, { ...who(), entries: state.entries });
    if (problem) return { ok: false, reason: problem };
    queue({ op: 'add', entry });
    return { ok: true, entry };
  }

  function rename(id, name) {
    syncFromStorage({ silent: true });
    const entry = state.entries.find((e) => e.id === id);
    if (!entry) return { ok: false, reason: 'That entry is gone.' };
    const refusal = manageRefusal(entry, who());
    if (refusal) return { ok: false, reason: refusal };
    const clean = normalizeEntryName(name);
    if (!clean) return { ok: false, reason: LIBRARY_WORDS.emptyName };
    if (nameTooLong(clean)) return { ok: false, reason: LIBRARY_WORDS.longName };
    if (clean === entry.name) return { ok: true, entry };
    const twin = sameNameEntry(state.entries, { ...entry, name: clean });
    if (twin) return { ok: false, reason: nameTakenWords(twin.name) };
    // The names this rename may replace: the confirmed one and any this
    // device queued since (an earlier rename may land first or not at all).
    const confirmed = state.serverRows.find((row) => row.id === id)?.name;
    const queued = state.outbox
      .filter((item) => item.op === 'rename' && item.id === id)
      .map((item) => item.name);
    const from = [...new Set([confirmed, entry.name, ...queued].filter(Boolean))];
    queue({ op: 'rename', id, name: clean, at: now(), from });
    return { ok: true };
  }

  function remove(id) {
    syncFromStorage({ silent: true });
    const entry = state.entries.find((e) => e.id === id);
    if (!entry) return { ok: false, reason: 'That entry is gone.' };
    const refusal = manageRefusal(entry, who());
    if (refusal) return { ok: false, reason: refusal };
    queue({ op: 'remove', id, at: now() });
    return { ok: true };
  }

  /**
   * Link my templates' categories to the library (making entries as needed)
   * and queue the new entries. Returns the templates to save.
   */
  function linkTemplates(templates) {
    syncFromStorage({ silent: true });
    const result = linkTemplateCategories(templates, {
      entries: state.entries, userId, company: state.company, mintId, now: now(),
    });
    if (result.created.length > 0) {
      queueMany(result.created.map((entry) => ({ op: 'add', entry })));
    }
    return result;
  }

  let firstRefresh = null;
  return {
    storageKey: key,
    getState: () => state,
    syncFromStorage,
    /** The first server read (company and entries), started once. */
    ready() {
      if (!firstRefresh) firstRefresh = refresh().catch(() => state);
      return firstRefresh;
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    refresh,
    flush,
    add,
    rename,
    remove,
    linkTemplates,
  };
}

/** The server copy after a change it accepted (so the list does not wait for a re-read). */
function serverRowsWith(rows, op) {
  if (op.op === 'add') {
    if (rows.some((r) => r.id === op.entry.id)) return rows;
    return [...rows, { ...rowFromEntry(op.entry), created_at: op.entry.createdAt, updated_at: op.entry.updatedAt, removed_at: null }];
  }
  return rows.map((r) => {
    if (r.id !== op.id) return r;
    if (op.op === 'rename') return { ...r, name: normalizeEntryName(op.name), updated_at: op.at };
    if (op.op === 'remove') return { ...r, removed_at: op.at };
    return r;
  });
}

const RETRY_FIRST_MS = 15_000;
const RETRY_MOST_MS = 120_000;

/**
 * Sends what waits again by itself. A weak signal gives no 'online' event, so
 * a change that failed to send stood there until the next change or the next
 * time the window came to the front.
 */
export function keepSending(store) {
  let timer = null;
  let wait = RETRY_FIRST_MS;
  return store.subscribe(() => {
    const { outbox, status } = store.getState();
    if (outbox.length === 0) {
      clearTimeout(timer);
      timer = null;
      wait = RETRY_FIRST_MS;
    } else if (status === 'offline' && !timer) {
      timer = setTimeout(() => {
        timer = null;
        wait = Math.min(wait * 2, RETRY_MOST_MS);
        void store.flush();
      }, wait);
    }
  });
}

// One store per signed-in person, shared by the Library tab and template saves.
const stores = new Map();
export function libraryStoreFor({ client, userId, loadCompany }) {
  if (!userId) return null;
  let store = stores.get(userId);
  if (!store) {
    store = createLibraryStore({ client, userId, loadCompany });
    stores.set(userId, store);
    keepSending(store);
    if (typeof window !== 'undefined') {
      const syncFromOtherTab = (event) => {
        if (event && event.key && event.key !== store.storageKey && !event.key.startsWith(`${store.storageKey}:`)) return;
        store.syncFromStorage();
      };
      window.addEventListener('online', () => { void store.flush(); });
      window.addEventListener('storage', syncFromOtherTab);
      window.addEventListener('focus', () => {
        store.syncFromStorage();
        if (store.getState().outbox.length > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          void store.flush();
        }
      });
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) return;
          store.syncFromStorage();
          if (store.getState().outbox.length > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            void store.flush();
          }
        });
      }
    }
  }
  return store;
}

export const __test = { serverRowsWith };
