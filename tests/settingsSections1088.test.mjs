// KAL-1088 (Isaiah 2027-01-01): "I should be able to see all settings tabs at
// once without scrolling, vertically along the left", the real Kal Voe logo in
// place of a yellow dot, and the same Settings in all three apps. 2027-01-02:
// Company in Plot too, Nodes with the annotations, logins apart from files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isSettingsSection, settingLabel, settingsEntries, settingsSectionAsked, settingsSectionByKey, settingsSections } from '../src/home/settingsSections.js';
import { SIGN_OUT_ELSEWHERE, readSignInSecurity, signInRows, signInSecurityRows, signOutEverywhereElse } from '../src/home/settingsSecurity.js';
import { SAVE_BACK_CHOICES, saveBackChoice, saveBackLine, saveBackPatch, syncWords } from '../src/home/settingsSync.js';
import { driveRows } from '../src/home/settingsConnected.js';
import * as icons from '../src/utils/suiteIcons.js';
import { logoKalVoe } from '../src/utils/brandLogos.js';
import { kalVoeOutline } from '../scripts/build-brand-logos.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ids = (app, who) => settingsSections(app, who).map((one) => one.id);
const all = { signedIn: true };

test('the three apps have the same sections in the same order; only Photos and audio is not for Plot', () => {
  const twelve = ['account', 'security', 'notifications', 'plan', 'general', 'annotations', 'media', 'connected-services', 'sync', 'company', 'privacy', 'help'];
  assert.deepEqual(ids('survey', all), twelve);
  assert.deepEqual(ids('walkthru', all), twelve);
  assert.deepEqual(ids('plot', all), twelve.filter((id) => id !== 'media'));
  assert.deepEqual(settingsSections('survey', all), settingsSections('walkthru', all), 'the same names, icons and lines');
});

test('a Node is an annotation, and a login is not a file link', () => {
  const where = (app) => Object.fromEntries(settingsEntries(app, all).filter((one) => one.kind === 'setting').map((one) => [one.id, one.section]));
  assert.equal(where('walkthru')['node-categories'], 'annotations');
  assert.equal(where('survey')['node-categories'], undefined);
  for (const app of ['survey', 'walkthru', 'plot']) {
    const at = where(app);
    assert.deepEqual([at['sign-in-google'], at['sign-in-microsoft'], at.passkeys, at.onedrive, at['google-drive'], at.agents], ['security', 'security', 'security', 'connected-services', 'connected-services', 'connected-services'], app);
    assert.equal(at['company-people'], 'company', app);
  }
});

test('every setting has a name of its own in a section its app shows', () => {
  for (const app of ['survey', 'walkthru', 'plot']) {
    const shown = new Set(ids(app, all));
    const settings = settingsEntries(app, all).filter((one) => one.kind === 'setting');
    for (const one of settings) { assert.ok(shown.has(one.section), `${app} ${one.id}`); assert.equal(settingLabel(one.id, app), one.label); }
    assert.equal(new Set(settings.map((one) => one.id)).size, settings.length);
    assert.equal(new Set(settings.map((one) => one.label)).size, settings.length);
    for (const id of shown) assert.ok(settings.some((one) => one.section === id), `${app} ${id} is not empty`);
  }
  assert.throws(() => settingLabel('nothing'));
});

test('with no account only what this device keeps is there', () => {
  for (const app of ['survey', 'walkthru', 'plot']) assert.deepEqual(ids(app), ['account', 'general', 'annotations', 'connected-services', 'privacy', 'help'], app);
  // The search still knows the rest, and says to sign in.
  const entries = settingsEntries('survey');
  assert.equal(entries.find((one) => one.id === 'password').locked, true);
  assert.ok(!entries.find((one) => one.id === 'appearance').locked);
});

test('every section has an icon all three apps can draw', () => {
  for (const { icon } of settingsSections('walkthru', all)) assert.ok(icons[`icon${icon[0].toUpperCase()}${icon.slice(1)}`], icon);
  const names = settingsSections('walkthru', all).map((one) => one.icon);
  assert.equal(new Set(names).size, names.length, 'two things never share an icon');
});

test('a link to a section opens it, an old name too, and anything else opens the first', () => {
  const here = settingsSections('survey', all);
  assert.equal(settingsSectionAsked('plan', here), 'plan');
  for (const [old, now] of Object.entries({ subscription: 'plan', connected: 'connected-services', nodes: 'annotations', capture: 'media', 'crash-reports': 'help' })) {
    assert.equal(settingsSectionAsked(old, here), now, old);
    assert.equal(isSettingsSection(old), true, old);
  }
  // A page this person can't see, and nothing at all.
  assert.equal(settingsSectionAsked('company', settingsSections('survey')), 'account');
  assert.equal(settingsSectionAsked(null, here), 'account');
  assert.equal(isSettingsSection('nowhere'), false);
});

test('the arrow keys walk the sections and go round', () => {
  const here = settingsSections('plot', all);
  assert.equal(settingsSectionByKey('ArrowDown', 'account', here), 'security');
  assert.equal(settingsSectionByKey('ArrowUp', 'account', here), 'help');
  assert.equal(settingsSectionByKey('ArrowDown', 'help', here), 'account');
  assert.equal(settingsSectionByKey('End', 'account', here), 'help');
  assert.equal(settingsSectionByKey('Enter', 'account', here), null);
});

test('all twelve sections fit at every size, and none is faded out', () => {
  const css = read('src/home/settingsWindow.css').replace(/\/\*[^]*?\*\//g, '');
  assert.doesNotMatch(css, /mask-image|overflow-x:\s*(?:auto|scroll)/);
  const of = (text, selector, name) => Number([...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, names]) => names.trim() === selector).map((m) => m[2].match(new RegExp(`(?:^|[ ;])${name}: (\\d+)px`))?.[1]).filter(Boolean).at(-1));
  const phone = css.slice(css.indexOf('@media (max-width: 640px), (max-height: 500px)'));
  // The least room a row takes, and the gaps, against the smallest windows we
  // check: a laptop 600px tall, a phone 568px tall. 4 groups, 12 rows.
  assert.ok(12 * of(css, '.kvset-item', 'min-height') + 8 * 2 + 3 * of(css, '.kvset-group + .kvset-group', 'margin-top') <= 600 - 48 - 24 - 32 - 12);
  assert.ok(12 * of(phone, '.kvset-item', 'min-height') + 3 * of(phone, '.kvset-group + .kvset-group', 'margin-top') + 4 * 2 <= 568 - 52 - 8);
  // A phone on its side: three columns of four.
  assert.match(css, /grid-template-rows: repeat\(4, minmax\(0, 52px\)\); grid-auto-flow: column;/);
  assert.doesNotMatch(read('src/components/AccountSettings.css'), /account-tabs-fade|account-sidebar-btn|account-form-group/);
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
  assert.deepEqual(now, { password: true, twoStep: true, passkeys: ['Passkey from iPhone', 'Passkey'], identities: [{ provider: 'email' }, { provider: 'google' }], company: false });
  assert.deepEqual(asked.map(([method, path, token]) => [method, path, Boolean(token)]), [['GET', '/user', true], ['GET', '/settings', false], ['GET', '/passkeys', true]]);
  await assert.rejects(readSignInSecurity(server({ '/user': 503, '/settings': {} })));
  await assert.rejects(readSignInSecurity(server({ '/user': { identities: [] }, '/settings': { passkeys_enabled: true }, '/passkeys': 500 })));
});

test('each way in says what there is and where it changes', () => {
  const rows = (now) => Object.fromEntries(signInSecurityRows(now).map((row) => [row.key, row]));
  const some = rows({ password: true, twoStep: false, passkeys: [], identities: [], company: false });
  assert.deepEqual([some.password.button, some.passkeys.state, some.passkeys.button, some['two-step'].state, some['two-step'].button], ['Change', 'None', 'Add', 'Off', 'Turn on']);
  const more = rows({ password: false, twoStep: true, passkeys: ['a', 'b', 'c', 'd'], identities: [], company: false });
  assert.deepEqual([more.password.button, more.passkeys.state, more.passkeys.line, more.passkeys.button, more['two-step'].state, more['two-step'].button], ['Add', '4', 'a, b and 2 more', 'Manage', 'On', 'Manage']);
  // Before the answer every row stands with its button, and none claims a state.
  assert.deepEqual(signInSecurityRows(null).map((row) => [row.key, row.state || '', Boolean(row.button)]), [['password', '', true], ['passkeys', '', true], ['two-step', '', true]]);
  // Passkeys and two-step sign-in change on the accounts page only.
  for (const row of signInSecurityRows(null)) assert.equal(row.page, row.key === 'password' ? 'password' : 'security');
  assert.deepEqual(Object.keys(rows({ password: false, twoStep: false, passkeys: null, identities: [], company: true })), ['company']);
  // Each row's name is the one the search shows.
  for (const row of signInSecurityRows(null)) assert.ok(settingLabel(row.key));
  for (const row of signInRows({ identities: [] })) assert.ok(settingLabel(row.key));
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
  const ms = (drives) => driveRows({ ms: { ranOut: true }, drives }).find((row) => row.key === 'onedrive');
  const linked = ms({ microsoft: { connected: true, email: 'me@corp.test' } });
  assert.deepEqual([linked.state, linked.action, linked.line], ['on', 'disconnect', 'me@corp.test']);
  assert.equal(ms({ checking: true }).state, 'checking');
  assert.equal(ms({ failed: true }).state, 'unknown');
  assert.equal(ms({}).state, 'reconnect');
});

test('the Kal Voe account wears the company logo, drawn from its own file', () => {
  assert.match(read('src/components/AccountSettings.jsx'), /<span className="kvset-person__logo"><Icon name="kalvoe"/);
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
