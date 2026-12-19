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
