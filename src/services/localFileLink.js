/**
 * The file a desktop document was opened from (Nightly flag
 * `local-file-link`, 2026-11-14).
 *
 * Drawboard PDF for Mac copies an opened file into its own folder, writes the
 * copy back over the original on Save, and never notices another app changing
 * the original meanwhile: its next Save silently wipes that app's work
 * (drawboard-trial/file-model/adobe-round-trip-2026-11-14.md). Survey's
 * desktop app keeps the document in the cloud and, before this, never wrote
 * back to the file at all.
 *
 * This link remembers the file's fingerprint (SHA-256) when the document
 * opens, watches the file, and:
 *   - tells the viewer when another app changes or removes it;
 *   - writes the annotated PDF back to it only while it is still the file
 *     Survey last read or wrote, so another app's change is never overwritten.
 *
 * `api` is the desktop bridge (window.electronAPI): readFile, writeFileAtomic,
 * startFileWatcher, stopFileWatcher, onFileChanged. Plain functions so the
 * rules can be tested without Electron.
 */

export const LOCAL_FILE_REOPEN_EVENT = 'survey:local-file-reopen';

const toBytes = (data) => {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (Array.isArray(data)) return Uint8Array.from(data);
  if (data && Array.isArray(data.data)) return Uint8Array.from(data.data); // a Buffer sent as JSON
  return new Uint8Array(0);
};

export async function sha256Hex(data) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toBytes(data));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isMissing = (error) => /ENOENT|no such file|not found/i.test(String(error?.code || error?.message || error || ''));

/** Whether this device can link a document to its file at all. */
export function canLinkLocalFile(api, filePath) {
  return Boolean(filePath && api?.readFile && api?.writeFileAtomic && api?.startFileWatcher && api?.onFileChanged);
}

export function fileNameOf(filePath) {
  return String(filePath || '').split(/[\\/]/).pop() || 'the file';
}

/**
 * @param {object} args
 * @param {object} args.api            the desktop bridge
 * @param {string} args.filePath
 * @param {(change: {kind: 'changed', bytes: Uint8Array, sha: string} | {kind: 'gone'}) => void} [args.onOutsideChange]
 * @param {string} [args.watchId]
 */
export function createLocalFileLink({ api, filePath, onOutsideChange = () => {}, watchId = `local-file-link:${filePath}` }) {
  // The fingerprints Survey itself read or wrote. A watcher event whose bytes
  // match one of them is Survey's own write coming back, not another app.
  let knownSha = null;
  const ownWrites = new Set();
  let stopped = false;
  let removeListener = null;
  // An outside change already told to the viewer: told once until it changes again.
  let toldSha = null;

  const read = async () => {
    try {
      const bytes = toBytes(await api.readFile(filePath));
      return { state: 'present', bytes, sha: await sha256Hex(bytes) };
    } catch (error) {
      if (isMissing(error)) return { state: 'gone' };
      throw error;
    }
  };

  const onWatch = async ({ watchId: changedId, event } = {}) => {
    if (stopped || changedId !== watchId) return;
    if (event === 'unlink') {
      if (toldSha !== 'gone') { toldSha = 'gone'; onOutsideChange({ kind: 'gone' }); }
      return;
    }
    let now;
    try { now = await read(); } catch { return; }
    if (stopped) return;
    if (now.state === 'gone') {
      if (toldSha !== 'gone') { toldSha = 'gone'; onOutsideChange({ kind: 'gone' }); }
      return;
    }
    if (now.sha === knownSha || ownWrites.has(now.sha)) return;
    if (now.sha === toldSha) return;
    toldSha = now.sha;
    onOutsideChange({ kind: 'changed', bytes: now.bytes, sha: now.sha });
  };

  return {
    filePath,
    get knownSha() { return knownSha; },

    /**
     * Reads the file once and starts watching it. With no `expectSha` the file
     * as it is now is the one Survey knows (it was just picked). With one (a
     * link remembered from an earlier session, #2319) Survey knows only the
     * file it last read or wrote: if the file differs now, another app changed
     * it meanwhile, so the viewer is told and Save will not overwrite it.
     */
    async start({ expectSha = null } = {}) {
      const first = await read();
      if (first.state === 'gone') throw new Error(`${fileNameOf(filePath)} is no longer there.`);
      knownSha = expectSha || first.sha;
      removeListener = api.onFileChanged(onWatch);
      await api.startFileWatcher(filePath, watchId);
      if (first.sha !== knownSha && toldSha !== first.sha) {
        toldSha = first.sha;
        onOutsideChange({ kind: 'changed', bytes: first.bytes, sha: first.sha });
      }
      return knownSha;
    },

    /**
     * Writes `bytes` over the file if it is still the one Survey knows.
     * Returns { ok: true } or { ok: false, reason: 'changed' | 'gone' }.
     */
    async save(bytes) {
      const data = toBytes(bytes);
      const now = await read();
      if (now.state === 'gone') return { ok: false, reason: 'gone' };
      if (now.sha !== knownSha) return { ok: false, reason: 'changed' };
      const sha = await sha256Hex(data);
      ownWrites.add(sha);
      await api.writeFileAtomic(filePath, data);
      knownSha = sha;
      toldSha = null;
      return { ok: true, sha };
    },

    /** Takes the file as it is now as the one Survey knows (after the person chose to keep theirs). */
    async adoptCurrent() {
      const now = await read();
      if (now.state === 'present') { knownSha = now.sha; toldSha = null; }
      return now.state === 'present' ? now.sha : null;
    },

    async stop() {
      stopped = true;
      try { removeListener?.(); } catch { /* listener already gone */ }
      try { await api.stopFileWatcher?.(watchId); } catch { /* watcher already gone */ }
    },
  };
}

// ── Links kept across restarts (#2319) ─────────────────────────────────────
// A tab that comes back after the desktop app restarts, or a document opened
// with "Open existing", is opened from the cloud row, not from the file, so
// the viewer has no disk path. This device remembers, per document, the file
// it was linked to and the fingerprint Survey last read or wrote there.

export const LOCAL_FILE_LINK_REMEMBERED_EVENT = 'survey:local-file-link-remembered';
// Kept per account (`survey.localFileLinks.v1:<user id>`); another account
// signing in clears them (bindLocalFileLinksToAuth). No account, nothing kept.
export const LOCAL_FILE_LINKS_PREFIX = 'survey.localFileLinks.v1';
const linksKey = (userId) => `${LOCAL_FILE_LINKS_PREFIX}:${userId}`;
const MAX_LINKS = 200;
// A fingerprint no file has: the file is treated as changed until Survey writes it.
export const UNKNOWN_FILE_SHA = 'unknown';

/** A path on this computer's disk, not a cloud storage path ("user-id/doc.pdf"). */
export function isDiskPath(filePath) {
  return typeof filePath === 'string' && /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(filePath);
}

const isWindowsPath = (filePath) => /^([A-Za-z]:[\\/]|\\\\)/.test(filePath);
const onMac = () => {
  try {
    const nav = globalThis.navigator;
    return /Mac/.test(nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || '');
  } catch { return false; }
};

/**
 * One spelling per file, for comparing paths. Windows and macOS disks ignore
 * letter case, so "C:\\Plans\\A.pdf" and "c:/plans/a.pdf" are one file there.
 * Linux keeps case, so its paths compare as written.
 */
export function samePathKey(filePath, { caseless = null } = {}) {
  if (typeof filePath !== 'string') return '';
  if (isWindowsPath(filePath)) return filePath.replace(/\//g, '\\').toLowerCase();
  return (caseless ?? onMac()) ? filePath.toLowerCase() : filePath;
}

export function isSameFilePath(a, b, options) {
  return isDiskPath(a) && isDiskPath(b) && samePathKey(a, options) === samePathKey(b, options);
}

const defaultStorage = () => {
  try { return globalThis.localStorage || null; } catch { return null; }
};

const readLinks = (storage, userId) => {
  try {
    const parsed = JSON.parse(storage?.getItem(linksKey(userId)) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
};

/** The file this document was last linked to on this device: { filePath, sha } or null. */
export function recallLocalFileLink(documentId, { userId = null, storage = defaultStorage() } = {}) {
  if (!documentId || !userId || !storage) return null;
  const entry = readLinks(storage, userId)[String(documentId)];
  return entry && isDiskPath(entry.filePath) ? { filePath: entry.filePath, sha: entry.sha || UNKNOWN_FILE_SHA } : null;
}

export function rememberLocalFileLink(documentId, { filePath, sha } = {}, { userId = null, storage = defaultStorage(), caseless = null } = {}) {
  if (!documentId || !userId || !storage || !isDiskPath(filePath)) return;
  const links = readLinks(storage, userId);
  // One file, one linked document: a new version that took the file over
  // (#2325) leaves the old one unlinked, also after a restart.
  Object.keys(links).forEach((id) => {
    if (id !== String(documentId) && isSameFilePath(links[id]?.filePath, filePath, { caseless })) delete links[id];
  });
  links[String(documentId)] = { filePath, sha: sha || UNKNOWN_FILE_SHA, at: Date.now() };
  const ids = Object.keys(links);
  if (ids.length > MAX_LINKS) {
    ids.sort((a, b) => (links[a].at || 0) - (links[b].at || 0))
      .slice(0, ids.length - MAX_LINKS)
      .forEach((id) => { delete links[id]; });
  }
  try { storage.setItem(linksKey(userId), JSON.stringify(links)); } catch { /* storage full or off: the link lasts this session only */ }
}

/** Forget every account's links, or every account's but `keepUserId`'s. */
export function clearLocalFileLinks({ keepUserId = null, storage = defaultStorage() } = {}) {
  if (!storage) return;
  try {
    const keys = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(LOCAL_FILE_LINKS_PREFIX)) keys.push(key);
    }
    const keep = keepUserId ? linksKey(keepUserId) : null;
    keys.forEach((key) => { if (key !== keep) storage.removeItem(key); });
  } catch { /* storage off */ }
}

/**
 * The links belong to one account: when a different account signs in on
 * this computer, every other account's links are forgotten, so the next
 * person never sees which files the last one linked. Signing out and back in
 * as the same person keeps them, with the fingerprints Survey last wrote, so
 * Save goes on writing to the same file instead of warning about a change
 * that never happened.
 */
export function bindLocalFileLinksToAuth(client, { storage = defaultStorage() } = {}) {
  if (!client?.auth?.onAuthStateChange) return;
  client.auth.onAuthStateChange((event, session) => {
    const actor = session?.user?.id ?? null;
    if (actor) clearLocalFileLinks({ keepUserId: actor, storage });
  });
}

/**
 * A file picked on disk turned out to be a document Survey already has
 * ("Open existing", or identical bytes under another name): link the document
 * to it. `pickedSha` is passed only when the picked bytes are the document's
 * own, so writing the document back over them loses nothing. Otherwise Survey
 * keeps the fingerprint it last wrote to this same file; a file Survey never
 * wrote counts as changed, so Save asks first instead of overwriting it.
 */
export function linkPickedFile(documentId, filePath, { userId = null, pickedSha = null, storage = defaultStorage(), caseless = null } = {}) {
  if (!documentId || !userId || !isDiskPath(filePath)) return;
  const prior = recallLocalFileLink(documentId, { userId, storage });
  const sha = pickedSha || (prior && isSameFilePath(prior.filePath, filePath, { caseless }) ? prior.sha : UNKNOWN_FILE_SHA);
  rememberLocalFileLink(documentId, { filePath, sha }, { userId, storage, caseless });
  try {
    globalThis.dispatchEvent?.(new CustomEvent(LOCAL_FILE_LINK_REMEMBERED_EVENT, { detail: { documentId: String(documentId) } }));
  } catch { /* no window (tests) */ }
}

// One file is watched by one open document (#2325). When a document links to
// a file (a new version after "Upload as new version", or Open existing), any
// other open tab linked to the same file lets go of it, or its watcher would
// report the new tab's own saves as another app's change.
export const LOCAL_FILE_LINK_CLAIMED_EVENT = 'survey:local-file-link-claimed';

export function announceLocalFileClaim({ filePath, documentId = null, tabId = null } = {}) {
  if (!isDiskPath(filePath)) return;
  try {
    globalThis.dispatchEvent?.(new CustomEvent(LOCAL_FILE_LINK_CLAIMED_EVENT, { detail: { filePath, documentId, tabId } }));
  } catch { /* no window (tests) */ }
}

/** Whether a claim (the event's detail) takes the file away from this tab's link. */
export function claimTakesFileFrom(claim, { filePath, documentId = null, tabId = null } = {}, { caseless = null } = {}) {
  if (!claim || !isSameFilePath(claim.filePath, filePath, { caseless })) return false;
  if (tabId && claim.tabId === tabId) return false;
  if (documentId && claim.documentId === documentId) return false;
  return true;
}

