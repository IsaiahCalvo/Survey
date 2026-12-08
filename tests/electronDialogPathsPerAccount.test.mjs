// #2339: files picked in the desktop app's Open/Save dialogs stay trusted for
// reading and writing, also after a restart. The list was one per computer,
// so signed in as another Survey account the page could read the first
// person's picked files and learn their full paths. Now it belongs to one
// account: the same rule as the desktop file links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bindDesktopFileAccount } from '../src/services/desktopFileAccount.js';

const require = createRequire(import.meta.url);
const { createDialogPathStore } = require('../src/electron/dialogPathStore.cjs');
const { isAppStatePath } = require('../src/electron/fsPathGuard.cjs');

function makeStore(saved = null) {
  const disk = { data: saved };
  const active = new Set();
  const store = createDialogPathStore({ active, read: () => disk.data, write: (d) => { disk.data = JSON.parse(JSON.stringify(d)); } });
  return { store, active, disk };
}

const PICK = ['/Users/alice/Jobs/plan.pdf', '/Users/alice/Jobs'];

test('nothing is trusted until the page says who is signed in, even after a restart', () => {
  const first = makeStore();
  first.store.setAccount('alice');
  first.store.record(PICK);
  const restarted = makeStore(first.disk.data);
  assert.equal(restarted.active.size, 0);
  restarted.store.setAccount('alice');
  assert.deepEqual([...restarted.active], PICK);
});

test('another account signing in never sees, and forgets, the last one\'s picks', () => {
  const { store, active, disk } = makeStore();
  store.setAccount('alice');
  store.record(PICK);
  store.setAccount(null);
  assert.equal(active.size, 0, 'signed out: nothing trusted');
  store.setAccount('bob');
  assert.equal(active.size, 0);
  assert.equal(JSON.stringify(disk.data).includes('alice'), false, 'gone from disk too');
  store.setAccount('alice');
  assert.equal(active.size, 0, 'alice picks again after bob signed in');
});

test('the same person signing out and back in keeps their picks', () => {
  const { store, active } = makeStore();
  store.setAccount('alice');
  store.record(PICK);
  store.setAccount(null);
  store.setAccount('alice');
  assert.deepEqual([...active], PICK);
});

test('picks made with no account last this run only and are never saved', () => {
  const { store, active, disk } = makeStore();
  store.record(['/tmp/x.pdf']);
  assert.ok(active.has('/tmp/x.pdf'));
  assert.equal(disk.data, null);
  store.setAccount('alice');
  assert.equal(active.has('/tmp/x.pdf'), false);
});

test('the list from before (owner unknown) is dropped on the first start; nobody gets it', () => {
  const { store, active, disk } = makeStore(['/Users/alice/old/a.xlsx', '/Users/alice/old']);
  assert.deepEqual(disk.data, { version: 2, lastAccount: null, byAccount: {} }, 'wiped from disk at once');
  store.setAccount('bob');
  assert.equal(active.size, 0, 'bob, first to sign in, does not inherit alice\'s picks');
  const again = makeStore(disk.data);
  again.store.setAccount('alice');
  assert.equal(again.active.size, 0, 'alice re-picks her files once');
});

test('an unreadable store starts empty; bad entries are dropped', () => {
  const broken = createDialogPathStore({ active: new Set(), read: () => { throw new Error('ENOENT'); } });
  broken.setAccount('alice');
  const odd = makeStore({ version: 2, lastAccount: 'alice', byAccount: { alice: ['/ok', 7, null] } });
  odd.store.setAccount('alice');
  assert.deepEqual([...odd.active], ['/ok']);
});

test('the page reports the account on every sign-in change; no desktop API, nothing happens', async () => {
  const subs = [];
  const client = { auth: { onAuthStateChange: (cb) => subs.push(cb) } };
  const told = [];
  bindDesktopFileAccount(client, { desktopApi: () => ({ setFileAccount: async (id) => { told.push(id); } }) });
  subs.forEach((cb) => cb('INITIAL_SESSION', { user: { id: 'alice' } }));
  subs.forEach((cb) => cb('SIGNED_OUT', null));
  assert.deepEqual(told, ['alice', null]);
  const webSubs = [];
  bindDesktopFileAccount({ auth: { onAuthStateChange: (cb) => webSubs.push(cb) } }, { desktopApi: () => undefined });
  webSubs.forEach((cb) => cb('INITIAL_SESSION', { user: { id: 'alice' } }));
  bindDesktopFileAccount({ auth: { onAuthStateChange: (cb) => cb('INITIAL_SESSION', null) } }, { desktopApi: () => ({ setFileAccount: () => { throw new Error('old app'); } }) });
});

test('electron-main keeps the list through the store and the page can set the account (source pins)', () => {
  const main = readFileSync(new URL('../src/electron-main.js', import.meta.url), 'utf8');
  assert.match(main, /const dialogPathStore = createDialogPathStore\(\{\s*active: dialogAllowedPaths,/);
  assert.match(main, /dialogPathStore\.record\(\[resolved, path\.dirname\(resolved\)\]\);/);
  assert.match(main, /ipcMain\.handle\('fs:setAccount'/);
  assert.doesNotMatch(main, /dialogAllowedPaths\.add\(/, 'only the store fills the trusted list');
  const preload = readFileSync(new URL('../src/preload.js', import.meta.url), 'utf8');
  assert.match(preload, /setFileAccount: \(userId\) => ipcRenderer\.invoke\('fs:setAccount', userId \?\? null\)/);
  const db = readFileSync(new URL('../src/hooks/useDatabase.js', import.meta.url), 'utf8');
  assert.match(db, /if \(supabase\) bindDesktopFileAccount\(supabase\);/);
});

test('the page can never reach the app\'s own files in userData, even through a link', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'k2339-'));
  const userData = path.join(base, 'userData');
  mkdirSync(path.join(userData, 'Local Storage', 'leveldb'), { recursive: true });
  writeFileSync(path.join(userData, 'allowed-file-paths.json'), '{}');
  writeFileSync(path.join(userData, 'ms-auth-cache.bin'), 'x');
  writeFileSync(path.join(userData, 'ok.txt'), 'fine');
  const opts = { userData, caseless: false };
  assert.equal(isAppStatePath(path.join(userData, 'allowed-file-paths.json'), opts), true);
  assert.equal(isAppStatePath(path.join(userData, 'ms-auth-cache.bin'), opts), true);
  assert.equal(isAppStatePath(path.join(userData, 'Local Storage', 'leveldb', '000003.log'), opts), true);
  assert.equal(isAppStatePath(path.join(userData, 'sub', '..', 'allowed-file-paths.json'), opts), true);
  assert.equal(isAppStatePath(path.join(userData, 'ok.txt'), opts), false, 'the page\'s own files there still work');
  assert.equal(isAppStatePath(path.join(userData, 'sub', 'allowed-file-paths.json'), opts), false, 'only the top-level names');
  assert.equal(isAppStatePath(userData, opts), false);
  assert.equal(isAppStatePath(path.join(base, 'elsewhere.json'), opts), false);
  const link = path.join(base, 'peek.json');
  symlinkSync(path.join(userData, 'allowed-file-paths.json'), link);
  assert.equal(isAppStatePath(link, opts), true, 'a link pointing at it is refused');
  assert.equal(isAppStatePath(path.join(userData, 'ALLOWED-FILE-PATHS.JSON'), { userData, caseless: true }), true, 'Windows and macOS ignore case');
});

test('electron-main refuses app state before any other path check (source pin)', () => {
  const main = readFileSync(new URL('../src/electron-main.js', import.meta.url), 'utf8');
  const guard = main.indexOf('if (isAppStatePath(resolved, { userData: app.getPath(\'userData\') }))');
  assert.ok(guard > 0, 'assertAllowedPath checks app state');
  assert.ok(guard < main.indexOf('if (isPathAllowed(resolved, { entries: [...dialogAllowedPaths, ...buildAllowedRoots()] }))'));
});
