// Settings > Connected services, the logins, and Crash reports (KAL-652 batch
// 23, KAL-917, KAL-1088).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { disconnectWords, driveRows } from '../src/home/settingsConnected.js';
import { removeLoginWords, signInRows } from '../src/home/settingsSecurity.js';

const read = (path) => readFileSync(new URL(`../src/components/${path}`, import.meta.url), 'utf8');
const services = read('SettingsConnected.jsx');
const security = read('SettingsSecurity.jsx');
const crash = read('CrashReportsPanel.jsx');

const rows = (o) => driveRows(o).map((row) => [row.key, row.state, row.action]);
const login = (identities, key = 'sign-in-microsoft') => signInRows({ identities }).find((row) => row.key === key);
const email = { provider: 'email', identity_id: 'e' };
const azure = { provider: 'azure', identity_id: 'a', identity_data: { email: 'me@corp.com' } };
const google = { provider: 'google', identity_id: 'g', identity_data: { email: 'me@gmail.test' } };

// KAL-917 (Isaiah 2026-12-08): Microsoft showed twice, "Reconnect" for
// OneDrive and "Unlink" as a sign-in method. Since KAL-1088 files and logins
// are two things on two pages, and each row has one state and one button.
test('each drive shows one state and one button', () => {
  assert.deepEqual(rows({ ms: { ranOut: true } }), [['onedrive', 'reconnect', 'reconnect'], ['google-drive', 'none', 'connect']]);
  const [linked] = driveRows({ ms: { linked: true, email: 'me@corp.com' } });
  assert.deepEqual([linked.state, linked.line, linked.action, linked.kept], ['on', 'me@corp.com', 'disconnect', false]);
  assert.equal(driveRows({})[0].line, 'Not connected');
  // Offline, the saved link can't be read: that is not "Not connected".
  assert.deepEqual(rows({ ms: { unknown: true } })[0], ['onedrive', 'unknown', 'retry']);
  assert.doesNotMatch(driveRows({ ms: { unknown: true } })[0].line, /Not connected/);
  assert.deepEqual(rows({ ms: { checking: true } })[0], ['onedrive', 'checking', null]);
  assert.deepEqual(rows({ drives: { checking: true } }), [['onedrive', 'checking', null], ['google-drive', 'checking', null]]);
  assert.deepEqual(rows({ drives: { failed: true } }), [['onedrive', 'unknown', 'retry'], ['google-drive', 'unknown', 'retry']]);
});

// KAL-1053: a OneDrive or Google Drive connected in New / Import, in Save to
// OneDrive… or in another Kal Voe app is kept by the server. Settings read only
// its own link and said "Not linked" while OneDrive worked.
test('a drive the server keeps shows as connected, over a browser sign-in that ran out, and Disconnect lets it go', () => {
  const drives = { microsoft: { connected: true, email: 'me@corp.test' }, google: { connected: true, email: 'me@gmail.test' } };
  const [ms, drive] = driveRows({ drives, ms: { ranOut: true } });
  assert.deepEqual([ms.state, ms.action, ms.line, ms.kept], ['on', 'disconnect', 'me@corp.test', true]);
  assert.deepEqual([drive.state, drive.action, drive.line, drive.kept], ['on', 'disconnect', 'me@gmail.test', true]);
  assert.match(services, /if \(row\.kept\) \{\s*const off = await driveCall\('disconnect', \{ provider: row\.provider \}\)/);
  // The server keeps a new one: a browser's own sign-in ends after a day.
  assert.match(services, /await connectForDrive\(row\.provider\)/);
});

test('a login shows who it is, and the only way in can never be taken away', () => {
  assert.deepEqual([login([email, azure]).line, login([email, azure]).action, login([email, azure]).why], ['me@corp.com', 'remove', '']);
  assert.deepEqual([login([email]).line, login([email]).action], ['Not added', 'add']);
  assert.match(login([azure]).why, /only way you sign in/);
  assert.equal(login([google, azure]).why, '');
  // Not read yet: no state and no button.
  assert.deepEqual([login(null).line, login(null).action], [null, null]);
  assert.match(security, /disabled=\{Boolean\(busy\) \|\| Boolean\(login\.why\)\}/);
});

test('only Reconnect is the accent button', () => {
  assert.match(services, /row\.action === 'reconnect' && <Button kind="accent"/);
  assert.match(services, /row\.action === 'connect' && <Button disabled=/);
  assert.match(services, /row\.action === 'disconnect' && <Button disabled=/);
});

test('Copy and Clear show only when there are crash reports; the status line stays mounted', () => {
  assert.match(crash, /\{records\.length > 0 && \(\s*<>/);
  assert.doesNotMatch(crash, /disabled=\{records\.length === 0\}/);
  assert.match(crash, /<span className="kvset-state" role="status">\{note\}<\/span>\s*\{records\.length > 0/);
});

test('Disconnect and Remove ask first and say what stops working (#2564)', () => {
  const [ms] = driveRows({ ms: { linked: true } });
  assert.match(disconnectWords(ms).message, /^You won’t be able to open your OneDrive files, and files that save back there stop, until you connect it again\. Nothing in OneDrive is deleted\.$/);
  // A login that goes leaves the files connected, and says so.
  assert.match(removeLoginWords(login([email, azure])).message, /Your Microsoft files stay connected\./);
  // The question comes before anything is let go.
  assert.ok(services.indexOf('await ask(disconnectWords(row))') < services.indexOf("driveCall('disconnect'"));
  assert.ok(services.indexOf('await ask(disconnectWords(row))') < services.indexOf('await ms.logout()'));
  assert.ok(security.indexOf('await ask(removeLoginWords(login))') < security.indexOf('await unlinkIdentityAccount(identity)'));
  assert.ok(services.includes('await ask(disconnectWords(row))') && security.includes('await ask(removeLoginWords(login))'));
});
