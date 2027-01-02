// KAL-1088 (Isaiah 2027-01-01): "I should be able to see all settings tabs at
// once without scrolling, vertically along the left", the real Kal Voe logo in
// place of a yellow dot, and the same Settings in all three apps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settingsSectionAsked, settingsSectionByKey, settingsSections } from '../src/home/settingsSections.js';
import { SIGN_OUT_ELSEWHERE, readSignInSecurity, signInSecurityRows, signOutEverywhereElse } from '../src/home/settingsSecurity.js';
import { SAVE_BACK_CHOICES, saveBackChoice, saveBackLine, saveBackPatch, syncWords } from '../src/home/settingsSync.js';
import { linkedAccountRows } from '../src/components/linkedAccountsModel.js';
import * as icons from '../src/utils/suiteIcons.js';
import { logoKalVoe } from '../src/utils/brandLogos.js';
import { kalVoeOutline } from '../scripts/build-brand-logos.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ids = (app, who) => settingsSections(app, who).map((one) => one.id);
const all = { signedIn: true, company: true };

test('the three apps have the same sections in the same order, each with its own', () => {
  assert.deepEqual(ids('survey', all), ['general', 'security', 'annotations', 'connected-services', 'sync', 'subscription', 'company', 'privacy']);
  assert.deepEqual(ids('walkthru', all), ['general', 'security', 'annotations', 'nodes', 'capture', 'connected-services', 'sync', 'subscription', 'company', 'privacy']);
  assert.deepEqual(ids('plot', all), ['general', 'security', 'annotations', 'connected-services', 'sync', 'company', 'privacy']);
});

test('with no account only what this device keeps is there', () => {
  for (const app of ['survey', 'walkthru', 'plot']) assert.deepEqual(ids(app), ['general', 'annotations', 'connected-services', 'privacy'], app);
  assert.deepEqual(ids('survey', { company: true }), ids('survey'));
});

test('every section has an icon all three apps can draw', () => {
  for (const { icon, id } of settingsSections('walkthru', all)) {
    if (id === 'nodes') continue; // Walkthru's own Node
    assert.ok(icons[`icon${icon[0].toUpperCase()}${icon.slice(1)}`], icon);
  }
  const names = settingsSections('walkthru', all).map((one) => one.icon);
  assert.equal(new Set(names).size, names.length, 'two things never share an icon');
});

test('a link to a section opens it, an old name too, and anything else opens General', () => {
  const here = settingsSections('survey', { signedIn: true });
  assert.equal(settingsSectionAsked('subscription', here), 'subscription');
  assert.equal(settingsSectionAsked('crash-reports', here), 'privacy');
  assert.equal(settingsSectionAsked('connected', here), 'connected-services');
  assert.equal(settingsSectionAsked('company', here), 'general');
  assert.equal(settingsSectionAsked(null, here), 'general');
});

test('the arrow keys walk the sections and go round', () => {
  const here = settingsSections('plot', { signedIn: true });
  assert.equal(settingsSectionByKey('ArrowDown', 'general', here), 'security');
  assert.equal(settingsSectionByKey('ArrowUp', 'general', here), 'privacy');
  assert.equal(settingsSectionByKey('ArrowDown', 'privacy', here), 'general');
  assert.equal(settingsSectionByKey('End', 'general', here), 'privacy');
  assert.equal(settingsSectionByKey('Enter', 'general', here), null);
});

test('the rail never scrolls and never fades a section out', () => {
  const css = read('src/home/settingsRail.css').replace(/\/\*[^]*?\*\//g, '');
  assert.doesNotMatch(css, /overflow(?:-[xy])?:\s*(?:auto|scroll)|mask-image/);
  assert.match(css, /\.settings-rail \{[^}]*flex-direction: column/);
  assert.match(css, /\.settings-rail__item \{[^}]*flex: 0 1 32px;[^}]*min-height: 0;/);
  assert.doesNotMatch(read('src/components/AccountSettings.css'), /account-tabs-fade|account-sidebar-btn/);
});

const server = (answers, asked = []) => ({
  url: 'https://auth.test', publicKey: 'public', token: 'token',
  fetchImpl: async (url, { method, headers }) => {
    const path = url.replace('https://auth.test/auth/v1', '');
    asked.push([method, path, headers.Authorization]);
    const answer = answers[path];
    return typeof answer === 'number' ? { ok: answer < 400, status: answer } : { ok: true, status: 200, json: async () => answer };
  },
});

test('sign-in is read from the server, and a failed read is never "none"', async () => {
  const asked = [];
  const now = await readSignInSecurity(server({
    '/user': { identities: [{ provider: 'email' }, { provider: 'google' }], factors: [{ status: 'unverified' }, { status: 'verified' }] },
    '/settings': { passkeys_enabled: true },
    '/passkeys': [{ friendly_name: 'Passkey from iPhone' }, {}],
  }, asked));
  assert.deepEqual(now, { password: true, twoStep: true, passkeys: ['Passkey from iPhone', 'Passkey'], linked: ['google'], company: false });
  assert.deepEqual(asked.map(([method, path, token]) => [method, path, Boolean(token)]), [['GET', '/user', true], ['GET', '/settings', false], ['GET', '/passkeys', true]]);
  await assert.rejects(readSignInSecurity(server({ '/user': 503, '/settings': {} })));
  await assert.rejects(readSignInSecurity(server({ '/user': { identities: [] }, '/settings': { passkeys_enabled: true }, '/passkeys': 500 })));
});

test('each way in says what there is and where it changes', () => {
  const rows = (now) => Object.fromEntries(signInSecurityRows(now).map((row) => [row.key, row]));
  const some = rows({ password: true, twoStep: false, passkeys: [], linked: [], company: false });
  assert.deepEqual([some.password.button, some.passkeys.state, some.passkeys.button, some['two-step'].state, some['two-step'].button], ['Change password', 'None', 'Add passkey', 'Off', 'Turn on']);
  const more = rows({ password: false, twoStep: true, passkeys: ['a', 'b', 'c', 'd'], linked: ['google', 'azure'], company: false });
  assert.deepEqual([more.password.button, more.passkeys.state, more.passkeys.hint, more['two-step'].state], ['Add password', '4', 'a, b and 2 more.', 'On']);
  assert.equal(more.companies.hint, 'You can sign in with Google and Microsoft.');
  // Before the answer every row stands, and none claims a state.
  assert.deepEqual(signInSecurityRows(null).map((row) => [row.key, row.state]), [['password', ''], ['passkeys', ''], ['two-step', ''], ['companies', '']]);
  // Passkeys and two-step sign-in change on the accounts page only.
  for (const row of signInSecurityRows(null)) assert.equal(row.page, { password: 'password', companies: '' }[row.key] ?? 'security');
  assert.deepEqual(Object.keys(rows({ password: false, twoStep: false, passkeys: null, linked: [], company: true })), ['company']);
});

test('Sign out everywhere else ends the others and keeps this one', async () => {
  const asked = [];
  await signOutEverywhereElse(server({ '/logout?scope=others': 204 }, asked));
  assert.deepEqual(asked, [['POST', '/logout?scope=others', 'Bearer token']]);
  assert.match(SIGN_OUT_ELSEWHERE.ask, /not sent online yet is lost/);
});

test('a file saves back as often as picked, or not at all', () => {
  assert.equal(saveBackChoice({ off: true, minutes: 5 }), 'off');
  assert.equal(saveBackChoice({ off: false, minutes: 60 }), '60');
  assert.equal(saveBackChoice({ off: false, minutes: 7 }), '5');
  assert.deepEqual(saveBackPatch('off'), { syncOff: true });
  assert.deepEqual(saveBackPatch('15'), { syncOff: false, syncMinutes: 15 });
  for (const { value } of SAVE_BACK_CHOICES) if (value !== 'off') assert.equal(saveBackChoice({ minutes: value }), value);
  assert.equal(saveBackLine({ place: 'OneDrive', savedAt: 1 }, () => '2 min ago'), 'Saved to OneDrive 2 min ago.');
  assert.equal(saveBackLine({ place: 'OneDrive', off: true, error: 'x' }), 'Does not save back to OneDrive.');
});

test('the sync state never says up to date while work waits', () => {
  assert.equal(syncWords({ online: true, waiting: 0 }).label, 'Up to date');
  assert.deepEqual([syncWords({ online: true, waiting: 1 }).label, syncWords({ online: true, waiting: 1 }).canSend], ['Not saved', true]);
  assert.match(syncWords({ online: true, waiting: 1 }).detail, /to 1 document are/);
  assert.match(syncWords({ online: false, waiting: 2 }).detail, /to 2 documents are kept/);
  assert.equal(syncWords({ online: true, waiting: 2, sending: true }).label, 'Saving...');
});

test('OneDrive the server keeps wins over a browser sign-in that ran out', () => {
  const ms = (drives) => linkedAccountRows({ user: {}, identities: [{ provider: 'email' }], ms: { needsReconnect: true }, drives }).find((row) => row.key === 'microsoft');
  const linked = ms({ microsoft: { connected: true, email: 'me@corp.test' } });
  assert.deepEqual([linked.state, linked.action, linked.status], ['linked', 'unlink', 'Linked as me@corp.test · OneDrive']);
  assert.equal(ms({ checking: true }).state, 'checking');
  assert.equal(ms({ failed: true }).state, 'unknown');
  assert.equal(ms({}).state, 'reconnect');
  const jsx = read('src/components/AccountSettings.jsx');
  assert.match(jsx, /await connectForDrive\('msgraph'\)/);
});

test('the Kal Voe row wears the company logo, drawn from its own file', () => {
  assert.doesNotMatch(read('src/components/AccountSettings.jsx') + read('src/components/AccountSettings.css'), /account-connected-account-mark/);
  assert.match(logoKalVoe.body, /style="fill:var\(--kv-text\)"/);
  assert.ok(logoKalVoe.body.length < 2_000, 'the 23 KB tracing stays out of the app');
  // Every corner of the file's own outline is within a unit of a 720 tile of ours.
  const edge = (shapes) => shapes.flatMap((points) => points.map((point, i) => [point, points[(i + 1) % points.length]]));
  const near = ([x, y], [[ax, ay], [bx, by]]) => {
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  };
  const ours = edge(kalVoeOutline());
  const file = kalVoeOutline(undefined, 0).flat();
  assert.ok(Math.max(...file.map((point) => Math.min(...ours.map((side) => near(point, side))))) < 1);
});
