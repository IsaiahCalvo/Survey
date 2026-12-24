// #2339: files picked in the desktop app's Open/Save dialogs stay trusted for
// reading and writing, also after a restart. The list was one per computer,
// so signed in as another Survey account the page could read the first
// person's picked files and learn their full paths. Now it belongs to one
// account: the same rule as the desktop file links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bindDesktopFileAccount } from '../src/services/desktopFileAccount.js';

const require = createRequire(import.meta.url);
const { createDialogPathStore } = require('../src/electron/dialogPathStore.cjs');
const { isAppDataPath } = require('../src/electron/fsPathGuard.cjs');

function makeStore(saved = null) {
  const disk = { data: saved };
  const active = new Set();
  const store = createDialogPathStore({ active, read: () => disk.data, write: (d) => { disk.data = JSON.parse(JSON.stringify(d)); } });
  return { store, active, disk };
}

const PICK = ['/Users/alice/Jobs/plan.pdf', '/Users/alice/Else/book.xlsx'];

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

test('a list saved before #2348 loses the folders and keeps the files', () => {
  const { store, active } = makeStore({ version: 2, lastAccount: 'alice', byAccount: { alice: ['/Users/alice/plan.pdf', '/Users/alice', '/Users/alice/Jobs/a.xlsx', '/Users/alice/Jobs'] } });
  store.setAccount('alice');
  assert.deepEqual([...active], ['/Users/alice/plan.pdf', '/Users/alice/Jobs/a.xlsx']);
});

test('picking a file opens that file to the page, not its folder; a workbook also shows its Excel lock file (real IPC handlers)', (t) => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const base = mkdtempSync(path.join(tmpdir(), 'k2348-ipc-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(path.join(base, 'tmp'));
  const env = { ...process.env, TMPDIR: path.join(base, 'tmp'), TEMP: path.join(base, 'tmp'), TMP: path.join(base, 'tmp') };
  delete env.NODE_ENV;
  const run = spawnSync(process.execPath, [path.join(repo, 'tests', 'helpers', 'electronAppDataHarness.cjs'), repo, base, 'picks'], { encoding: 'utf8', env, timeout: 60_000 });
  assert.equal(run.status, 0, run.stderr);
  const r = Object.fromEntries(run.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => { const { name, value } = JSON.parse(l); return [name, value]; }));
  const refused = { served: false, code: 'EPERM' };
  assert.deepEqual(r['list:pdf-only'], refused);
  assert.equal(r['read:plan.pdf'].value, 'plan.pdf');
  assert.equal(r['read:book.xlsx'].value, 'book.xlsx');
  for (const name of ['~$book.xlsx', 'secret.txt', 'sub/deep.txt']) assert.deepEqual(r[`read:${name}`], refused, name);
  assert.equal(r['exists:~$book.xlsx'].value, true, 'Survey can still tell the workbook is open in Excel');
  assert.equal(r['exists:~$other.xlsx'].value, false);
  assert.equal(r['exists:secret.txt'].value, false);
  assert.deepEqual(r['list:jobs'], { served: true, value: ['~$book.xlsx'] });
  assert.deepEqual(r['write:beside'], refused);
  assert.equal(r['write:picked'].served, true);
  assert.equal(r['atomic:picked'].served, true);
  assert.deepEqual(r.after, ['hi', 'hi', false]);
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
  assert.match(main, /dialogPathStore\.record\(\[resolved\]\);/, 'the picked file only, never its folder (#2348)');
  assert.match(main, /ipcMain\.handle\('fs:setAccount'/);
  assert.doesNotMatch(main, /dialogAllowedPaths\.add\(/, 'only the store fills the trusted list');
  const preload = readFileSync(new URL('../src/preload.js', import.meta.url), 'utf8');
  assert.match(preload, /setFileAccount: \(userId\) => ipcRenderer\.invoke\('fs:setAccount', userId \?\? null\)/);
  const db = readFileSync(new URL('../src/hooks/useDatabase.js', import.meta.url), 'utf8');
  assert.match(db, /if \(supabase\) bindDesktopFileAccount\(supabase\);/);
});

test('the page can never reach anything in userData, even through a link or inside a picked folder', (t) => {
  const base = mkdtempSync(path.join(tmpdir(), 'k2339-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const userData = path.join(base, 'userData');
  mkdirSync(path.join(userData, 'Cache', 'Cache_Data'), { recursive: true });
  writeFileSync(path.join(userData, 'allowed-file-paths.json'), '{}');
  writeFileSync(path.join(userData, 'Cache', 'Cache_Data', 'f_000001'), 'documents');
  const opts = { userData, caseless: false };
  assert.equal(isAppDataPath(userData, opts), true, 'listing the folder itself is refused');
  assert.equal(isAppDataPath(path.join(userData, 'allowed-file-paths.json'), opts), true);
  assert.equal(isAppDataPath(path.join(userData, 'Cache', 'Cache_Data', 'f_000001'), opts), true, 'Chromium web cache');
  assert.equal(isAppDataPath(path.join(userData, 'DIPS-wal'), opts), true, 'any name, even ones not made yet');
  assert.equal(isAppDataPath(path.join(base, 'x', '..', 'userData', 'Cookies'), opts), true);
  assert.equal(isAppDataPath(path.join(base, 'elsewhere.json'), opts), false);
  assert.equal(isAppDataPath(path.join(base, 'userData2', 'a.pdf'), opts), false, 'a sibling with a longer name is fine');
  const link = path.join(base, 'peek');
  symlinkSync(path.join(userData, 'Cache'), link, 'dir');
  assert.equal(isAppDataPath(path.join(link, 'Cache_Data', 'f_000001'), opts), true, 'a link pointing in is refused');
  assert.equal(isAppDataPath(path.join(userData.toUpperCase(), 'Cookies'), { userData, caseless: true }), true, 'Windows and macOS ignore case');
});

test('electron-main refuses userData before any other path check, and it is no root (source pin)', () => {
  const main = readFileSync(new URL('../src/electron-main.js', import.meta.url), 'utf8');
  const guard = main.indexOf('if (isAppDataPath(resolved, { userData: app.getPath(\'userData\') }))');
  assert.ok(guard > 0, 'assertAllowedPath checks app state');
  assert.doesNotMatch(main, /path\.resolve\(app\.getPath\('userData'\)\)/, 'userData is not an allowed root');
  assert.ok(guard < main.indexOf('if (isPathAllowed(resolved, { entries: [...dialogAllowedPaths, ...buildAllowedRoots()] }))'));
});

test('the page\'s fs calls get nothing from a synthetic profile; a same-prefix sibling still works (real IPC handlers)', (t) => {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const base = mkdtempSync(path.join(tmpdir(), 'k2339-ipc-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const env = { ...process.env };
  delete env.NODE_ENV; // the packaged-app rules (file:// app page)
  const run = spawnSync(process.execPath, [path.join(repo, 'tests', 'helpers', 'electronAppDataHarness.cjs'), repo, base], { encoding: 'utf8', env, timeout: 60_000 });
  assert.equal(run.status, 0, run.stderr);
  const r = Object.fromEntries(run.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => { const { name, value } = JSON.parse(l); return [name, value]; }));
  const refused = { served: false, code: 'EPERM' };
  for (const rel of ['allowed-file-paths.json', 'ms-auth-cache.bin', 'Cache/Cache_Data/f_000001', 'Local Storage/leveldb/000003.log', 'DIPS-wal', 'Network Persistent State']) {
    assert.deepEqual(r[`read:${rel}`], refused, `read ${rel}`);
    assert.deepEqual(r[`exists:${rel}`], { served: true, value: false }, `exists ${rel} reads as missing`);
  }
  assert.deepEqual(r['list:userData'], refused, 'listing userData shows no names');
  assert.deepEqual(r['list:Cache'], refused);
  assert.deepEqual(r['write:Cache'], refused);
  assert.equal(r['write:Cache:created'], false);
  assert.deepEqual(r['write:list'], refused);
  assert.equal(r['write:list:kept'], true);
  assert.deepEqual(r['read:dotdot'], refused);
  assert.deepEqual(r['read:sibling'], { served: true, value: 'fine' }, 'Survey-sibling is not inside Survey');
  assert.deepEqual(r['exists:sibling'], { served: true, value: true });
  assert.deepEqual(r['list:sibling'], { served: true, value: ['ok.txt'] });
  assert.equal(r['write:sibling'].served, true);
  assert.equal(r['write:sibling:content'], 'hi');
});
