// KAL-652 batch 23: Connected services and Crash reports in Settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const settings = readFileSync(new URL('../src/components/AccountSettings.jsx', import.meta.url), 'utf8');
const crash = readFileSync(new URL('../src/components/CrashReportsPanel.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/components/AccountSettings.css', import.meta.url), 'utf8');

// KAL-917 (Isaiah 2026-12-08): Microsoft showed twice, "Reconnect" for
// OneDrive and "Unlink" as a sign-in method. Now one row per account, one
// state, one button; only Reconnect is the accent button.
test('each linked account shows one state and one button', async () => {
  const { linkedAccountRows } = await import('../src/components/linkedAccountsModel.js');
  const azure = { provider: 'azure', identity_id: 'a', identity_data: { email: 'me@corp.com' } };
  const email = { provider: 'email', identity_id: 'e' };
  const reconnect = linkedAccountRows({ user: { email: 'me@x.com' }, identities: [email, azure], ms: { needsReconnect: true } });
  assert.deepEqual(reconnect.map((row) => [row.key, row.state, row.action]), [
    ['kalvoe', 'signed-in', null], ['microsoft', 'reconnect', 'reconnect'], ['google', 'none', 'link'],
  ]);
  assert.equal(reconnect.filter((row) => row.key === 'microsoft').length, 1);
  const linked = linkedAccountRows({ user: {}, identities: [email, azure], ms: { isAuthenticated: true, account: { username: 'me@corp.com' } } });
  assert.equal(linked[1].status, 'Linked as me@corp.com · sign-in and OneDrive');
  assert.equal(linked[1].unlinkBlocked, false);
  const onlyWay = linkedAccountRows({ user: {}, identities: [azure], ms: {} });
  assert.equal(onlyWay[1].unlinkBlocked, true);
  assert.equal(linkedAccountRows({ user: {}, identities: [email], ms: {} })[1].status, 'Not linked');
  assert.equal(linkedAccountRows({ user: {}, identities: [email], ms: {}, showGoogle: false }).length, 2);
  // Offline, the saved link can't be read: that is not "Not linked".
  for (const identities of [[email], [email, azure]]) {
    const unread = linkedAccountRows({ user: {}, identities, ms: { linkUnknown: true } })[1];
    assert.deepEqual([unread.state, unread.action], ['unknown', 'retry']);
    assert.doesNotMatch(unread.status, /Not linked/);
    const reading = linkedAccountRows({ user: {}, identities, ms: { checking: true } })[1];
    assert.deepEqual([reading.state, reading.action], ['checking', null]);
  }
});

test('Settings draws the rows from the one model; only Reconnect is the accent button', () => {
  assert.match(settings, /linkedAccountRows\(\{/);
  assert.match(settings, /row\.action === 'reconnect' \? 'account-btn-primary' : 'account-btn-secondary'/);
  assert.doesNotMatch(settings, /Connected Sign-In Methods/);
  assert.doesNotMatch(settings, /backgroundColor: 'var\(--warning\)'/);
  assert.doesNotMatch(settings, /alternative login method/);
});

test('Copy and Clear show only when there are crash reports; the status line stays mounted', () => {
  assert.match(crash, /\{records\.length > 0 && \(\s*<>/);
  assert.doesNotMatch(crash, /disabled=\{records\.length === 0\}/);
  assert.match(crash, /<span className="crash-reports-note" role="status" aria-live="polite">\{note\}<\/span>\s*<\/div>/);
  assert.match(css, /\.crash-reports-actions\.is-quiet \{ margin-bottom: 0; \}/);
});

test('Unlink asks first and says what stops working (#2564)', async () => {
  const { linkedAccountRows, unlinkConfirmWords } = await import('../src/components/linkedAccountsModel.js');
  const azure = { provider: 'azure', identity_id: 'a' };
  const google = { provider: 'google', identity_id: 'g' };
  const words = (identities, ms, key) => unlinkConfirmWords(linkedAccountRows({ user: {}, identities, ms }).find((row) => row.key === key)).message;
  assert.equal(words([google, azure], { isAuthenticated: true }, 'microsoft'), 'You won’t be able to open your OneDrive files or sign in with Microsoft until you link it again.');
  // The only sign-in stays when its OneDrive link goes.
  assert.equal(words([azure], { isAuthenticated: true }, 'microsoft'), 'You won’t be able to open your OneDrive files until you link it again.');
  assert.equal(words([google, azure], {}, 'google'), 'You won’t be able to sign in with Google until you link it again.');
  // The question comes before anything is let go.
  assert.ok(settings.indexOf('askInDialog(unlinkConfirmWords(row))') < settings.indexOf('await msLogout()'));
  assert.ok(settings.includes('askInDialog(unlinkConfirmWords(row))'));
});

// KAL-1053: a OneDrive or Google Drive connected in New / Import, in Save to
// OneDrive… or in another Kal Voe app is kept by the server. Settings read only
// its own link and said "Not linked" while OneDrive worked.
test('a drive the server keeps shows as linked, and Unlink lets it go', async () => {
  const { linkedAccountRows, unlinkConfirmWords } = await import('../src/components/linkedAccountsModel.js');
  const email = { provider: 'email', identity_id: 'e' };
  const googleId = { provider: 'google', identity_id: 'g', identity_data: { email: 'me@gmail.test' } };
  const drives = { microsoft: { connected: true, email: 'me@corp.test' }, google: { connected: true, email: 'me@gmail.test' } };
  const [, ms, google] = linkedAccountRows({ user: {}, identities: [email], drives });
  assert.deepEqual([ms.state, ms.action, ms.unlinkBlocked, ms.status], ['linked', 'unlink', false, 'Linked as me@corp.test · OneDrive']);
  assert.deepEqual([google.state, google.action, google.unlinkBlocked, google.status], ['linked', 'unlink', false, 'Linked as me@gmail.test · Google Drive']);
  assert.equal(unlinkConfirmWords(google).message, 'You won’t be able to open your Google Drive files until you link it again.');
  assert.equal(linkedAccountRows({ user: {}, identities: [email, googleId], drives })[2].status, 'Linked as me@gmail.test · sign-in and Google Drive');
  // The only sign-in stays, but its drive can still be let go.
  assert.equal(linkedAccountRows({ user: {}, identities: [googleId], drives })[2].unlinkBlocked, false);
  assert.equal(linkedAccountRows({ user: {}, identities: [googleId], drives: {} })[2].unlinkBlocked, true);
  for (const identities of [[email], [email, googleId]]) {
    assert.deepEqual(linkedAccountRows({ user: {}, identities, drives: { checking: true } }).slice(1).map((r) => r.state), ['checking', 'checking']);
    assert.deepEqual(linkedAccountRows({ user: {}, identities, drives: { failed: true } }).slice(1).map((r) => r.action), ['retry', 'retry']);
  }
  assert.match(settings, /driveCall\('disconnect'/);
});
