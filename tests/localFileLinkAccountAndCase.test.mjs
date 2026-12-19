// PR 2323 review: desktop file links are kept per account and forgotten when
// another account signs in (kept for the same person across a sign out), and
// a path is one file however its letter case is written on Windows and macOS
// (whose disks ignore case), so two tabs never watch one file and Save is
// never refused for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bindLocalFileLinksToAuth, claimTakesFileFrom, clearLocalFileLinks, isSameFilePath, linkPickedFile,
  recallLocalFileLink, rememberLocalFileLink, samePathKey, UNKNOWN_FILE_SHA,
} from '../src/services/localFileLink.js';

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
    map: m,
  };
}

function fakeAuth() {
  const subs = [];
  return {
    client: { auth: { onAuthStateChange: (cb) => { subs.push(cb); return { data: { subscription: { unsubscribe() {} } } }; } } },
    emit: (event, userId) => subs.forEach((cb) => cb(event, userId ? { user: { id: userId } } : null)),
  };
}

const PATH = '/Users/me/plan.pdf';

test('one account never sees another account\'s links on the same computer', () => {
  const storage = memoryStorage();
  rememberLocalFileLink('doc-1', { filePath: PATH, sha: 'a' }, { userId: 'alice', storage });
  assert.deepEqual(recallLocalFileLink('doc-1', { userId: 'alice', storage }), { filePath: PATH, sha: 'a' });
  assert.equal(recallLocalFileLink('doc-1', { userId: 'bob', storage }), null);
  assert.ok(storage.map.has('survey.localFileLinks.v1:alice'));
});

test('with no account nothing is kept or recalled', () => {
  const storage = memoryStorage();
  rememberLocalFileLink('doc-1', { filePath: PATH, sha: 'a' }, { storage });
  linkPickedFile('doc-2', PATH, { storage });
  assert.equal(storage.map.size, 0);
  assert.equal(recallLocalFileLink('doc-1', { storage }), null);
});

test('another account signing in drops the last one\'s links; the same person keeps theirs', () => {
  const storage = memoryStorage();
  const { client, emit } = fakeAuth();
  storage.setItem('survey.localFileLinks.v1', JSON.stringify({ old: { filePath: PATH } })); // before #2323 review
  rememberLocalFileLink('doc-1', { filePath: PATH, sha: 'a' }, { userId: 'alice', storage });
  rememberLocalFileLink('doc-9', { filePath: '/x.pdf', sha: 'b' }, { userId: 'bob', storage });
  storage.setItem('unrelated', 'kept');
  bindLocalFileLinksToAuth(client, { storage });

  emit('INITIAL_SESSION', 'alice');
  assert.deepEqual([...storage.map.keys()].sort(), ['survey.localFileLinks.v1:alice', 'unrelated']);

  // Sign out and back in as the same person: the link and its fingerprint stay,
  // so Save keeps writing to the file and Open existing doesn't warn.
  emit('SIGNED_OUT', null);
  emit('INITIAL_SESSION', null);
  emit('SIGNED_IN', 'alice');
  assert.deepEqual(recallLocalFileLink('doc-1', { userId: 'alice', storage }), { filePath: PATH, sha: 'a' });

  emit('SIGNED_OUT', null);
  emit('SIGNED_IN', 'carol');
  assert.equal(recallLocalFileLink('doc-1', { userId: 'alice', storage }), null);
  assert.deepEqual([...storage.map.keys()], ['unrelated']);
});

test('Windows paths are one file whatever their case or slashes', () => {
  assert.equal(samePathKey('C:\\Plans\\A.pdf'), samePathKey('c:/plans/a.PDF'));
  assert.equal(isSameFilePath('C:\\Plans\\A.pdf', 'c:\\plans\\a.pdf'), true);
  assert.equal(isSameFilePath('\\\\server\\Share\\A.pdf', '\\\\SERVER\\share\\a.pdf'), true);
  assert.equal(isSameFilePath('C:\\Plans\\A.pdf', 'C:\\Plans\\B.pdf'), false);
});

test('macOS paths ignore case; Linux paths keep it', () => {
  assert.equal(isSameFilePath('/Users/Me/Plan.pdf', '/users/me/plan.pdf', { caseless: true }), true);
  assert.equal(isSameFilePath('/home/me/Plan.pdf', '/home/me/plan.pdf', { caseless: false }), false);
  assert.equal(isSameFilePath('user/doc.pdf', 'user/doc.pdf'), false, 'cloud paths are never disk files');
});

test('a claim on the same file in another case takes it from the other tab', () => {
  const mine = { filePath: 'C:\\Plans\\Plan.pdf', documentId: 'doc-v1', tabId: 'tab-1' };
  assert.equal(claimTakesFileFrom({ filePath: 'c:\\plans\\plan.pdf', documentId: 'doc-v2', tabId: 'tab-2' }, mine), true);
  const macMine = { filePath: '/Users/me/Plan.pdf', documentId: 'doc-v1', tabId: 'tab-1' };
  assert.equal(claimTakesFileFrom({ filePath: '/users/me/plan.pdf', documentId: 'doc-v2', tabId: 'tab-2' }, macMine, { caseless: true }), true);
  assert.equal(claimTakesFileFrom({ filePath: '/home/me/plan.pdf', documentId: 'doc-v2', tabId: 'tab-2' }, { ...macMine, filePath: '/home/me/Plan.pdf' }, { caseless: false }), false);
});

test('remembering the same file in another case unlinks the old version', () => {
  const storage = memoryStorage();
  rememberLocalFileLink('doc-v1', { filePath: 'C:\\Plans\\Plan.pdf', sha: 'a' }, { userId: 'alice', storage });
  rememberLocalFileLink('doc-v2', { filePath: 'c:\\plans\\plan.pdf', sha: 'b' }, { userId: 'alice', storage });
  assert.equal(recallLocalFileLink('doc-v1', { userId: 'alice', storage }), null);
  assert.deepEqual(recallLocalFileLink('doc-v2', { userId: 'alice', storage }), { filePath: 'c:\\plans\\plan.pdf', sha: 'b' });
});

test('Open existing on the same file in another case keeps the fingerprint Survey last wrote', () => {
  const storage = memoryStorage();
  rememberLocalFileLink('doc-1', { filePath: '/Users/me/Plan.pdf', sha: 'last' }, { userId: 'alice', storage, caseless: true });
  linkPickedFile('doc-1', '/users/me/plan.pdf', { userId: 'alice', storage, caseless: true });
  assert.equal(recallLocalFileLink('doc-1', { userId: 'alice', storage }).sha, 'last');
  linkPickedFile('doc-1', '/users/me/other.pdf', { userId: 'alice', storage, caseless: true });
  assert.equal(recallLocalFileLink('doc-1', { userId: 'alice', storage }).sha, UNKNOWN_FILE_SHA);
});

test('clearLocalFileLinks keeps only the named account', () => {
  const storage = memoryStorage();
  rememberLocalFileLink('d', { filePath: PATH }, { userId: 'a', storage });
  rememberLocalFileLink('d', { filePath: PATH }, { userId: 'b', storage });
  clearLocalFileLinks({ keepUserId: 'b', storage });
  assert.deepEqual([...storage.map.keys()], ['survey.localFileLinks.v1:b']);
});

test('the app binds the links to sign-in and passes the account at every call (source pins)', () => {
  const db = readFileSync(new URL('../src/hooks/useDatabase.js', import.meta.url), 'utf8');
  assert.match(db, /if \(supabase\) bindLocalFileLinksToAuth\(supabase\);/);
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const linkUserId = user\?\.id \|\| null;/);
  assert.match(viewer, /rememberLocalFileLink\(linkDocumentId, \{ filePath: linkPath, sha \}, \{ userId: linkUserId \}\)/);
  assert.match(viewer, /\[pdfFilePath, tabId, linkDocumentId, linkUserId, localFileLinkRecall\]/);
});

test('when another account takes over an open tab, Save says the link is gone instead of nothing (source pins)', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const localFileLinkHadRef = useRef\(null\);/);
  assert.match(viewer, /localFileLinkHadRef\.current = \{ documentId: linkDocumentId, filePath: linkPath \};/);
  const noLink = viewer.slice(viewer.indexOf('if (!canLinkLocalFile(api, linkPath)) {'), viewer.indexOf('const name = fileNameOf(linkPath);'));
  assert.match(noLink, /else if \(had && had\.documentId === linkDocumentId\) localFileLinkLostRef\.current = \{ filePath: had\.filePath \};/);
});
