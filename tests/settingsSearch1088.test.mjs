// KAL-1088 (Isaiah 2027-01-02): "if I type something like 'link,' I get
// 'connected services'... If I type in 'security' or 'password,' I get brought
// into 'sign in and security' and 'passkeys' and all that kind of stuff."
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settingsEntries } from '../src/home/settingsSections.js';
import { markMatches, nearSettings, plain, searchSettings, slips } from '../src/home/settingsSearch.js';

const queries = JSON.parse(readFileSync(new URL('./fixtures/settings-search-queries.json', import.meta.url), 'utf8'));
const APPS = ['survey', 'walkthru', 'plot'];
const entries = Object.fromEntries(APPS.map((app) => [app, settingsEntries(app, { signedIn: true })]));
const found = (text, app = 'survey') => { const { results, elsewhere, away } = searchSettings(text, entries[app]); return (away ? [...elsewhere, ...results] : [...results, ...elsewhere]).map((one) => one.id); };

test('his own words bring up what he named, in all three apps', () => {
  for (const app of APPS) {
    const link = found('link', app);
    assert.equal(link[0], 'connected-services', app);
    for (const id of ['onedrive', 'google-drive', 'sign-in-google', 'sign-in-microsoft']) assert.ok(link.includes(id), `${app}: link finds ${id}`);
    const security = found('security', app);
    assert.equal(security[0], 'security', app);
    assert.ok(security.includes('passkeys') && security.includes('two-step'), app);
    const password = found('password', app);
    assert.equal(password[0], 'password', app);
    assert.ok(password.includes('passkeys'), app);
    assert.equal(found('passkey', app)[0], 'passkeys', app);
  }
  assert.equal(found('nodes', 'walkthru')[0], 'node-categories');
});

test('every name finds itself first: a section, a setting, and what stands somewhere else', () => {
  for (const app of APPS) for (const one of entries[app]) {
    // What is not in Settings comes after what is, and first of its kind.
    const list = one.kind === 'elsewhere' ? 'elsewhere' : 'results';
    for (const text of [one.label, one.label.toUpperCase()]) assert.equal(searchSettings(text, entries[app])[list][0]?.id, one.id, `${app}: ${text}`);
  }
});

test('the plain words people typed still find their setting first', () => {
  const wrong = [];
  let asked = 0;
  for (const app of APPS) for (const [text, wanted] of queries.finds[app]) {
    asked += 1;
    if (!wanted.includes(found(text, app)[0])) wrong.push(`${app}: "${text}" wants ${wanted.join(' or ')}, got ${found(text, app).slice(0, 3).join(', ')}`);
  }
  assert.ok(asked > 150);
  assert.deepEqual(wrong, []);
});

test('words that have nothing to do with Settings find nothing', () => {
  for (const text of [...queries.nothing, '', '   ', '!!!']) assert.deepEqual(found(text), [], text);
});

test('a slip is read as one only when no setting has the word', () => {
  assert.equal(found('passwrod')[0], 'password');
  assert.equal(found('microsft')[0], 'sign-in-microsoft');
  assert.equal(searchSettings('passwrod', entries.survey).typos, true);
  assert.equal(searchSettings('password', entries.survey).typos, false);
  assert.equal(slips('sing', 'sign', 2), 1, 'two letters the wrong way round are one slip');
  assert.equal(slips('pan', 'password', 2), 3, 'it stops counting past the most');
  assert.equal(plain('  Contraseña, Two-step! '), 'contrasena two step');
});

test('at most eight settings and three from somewhere else, each once', () => {
  for (const app of APPS) for (const text of ['a', 's', 'sign', 'account', 'the', 'google drive files link']) {
    const { results, elsewhere } = searchSettings(text, entries[app]);
    assert.ok(results.length <= 8 && elsewhere.length <= 3, text);
    assert.equal(new Set(results.map((one) => one.id)).size, results.length);
  }
});

test('with no account the search says what needs one instead of hiding it', () => {
  const guest = settingsEntries('survey');
  const [first] = searchSettings('password', guest).results;
  assert.deepEqual([first.id, first.locked], ['password', true]);
  assert.ok(!searchSettings('dark mode', guest).results[0].locked);
});

test('a search looks at each name a few times, never at the whole list again and again', () => {
  // Counted, not timed: a slow machine can't fail it. Every name is read into
  // words once, so the second search reads none.
  let reads = 0;
  const counted = entries.survey.map((one) => Object.defineProperty({ ...one }, 'words', { get() { reads += 1; return one.words; } }));
  searchSettings('conect my drve', counted);
  const first = reads;
  assert.ok(first <= counted.length * 2, `${first} reads of ${counted.length} entries`);
  for (const text of ['c', 'co', 'con', 'conn', 'connect', 'how do i log in with my face']) searchSettings(text, counted);
  assert.ok(reads - first <= counted.length * 6, 'only the copies it answers with are read again');
});

test('near names are offered when nothing fits, and the words typed stand out', () => {
  assert.ok(nearSettings('annotatoins', entries.survey).some((one) => one.id === 'annotations'));
  assert.ok(nearSettings('zxqwv', entries.survey).length === 0);
  assert.deepEqual(markMatches('Sign-in and security', 'sec'), [['Sign', false], ['-', false], ['in', false], [' ', false], ['and', false], [' ', false], ['sec', true], ['urity', false]]);
  assert.equal(markMatches('Two-step sign-in', 'two').map(([text]) => text).join(''), 'Two-step sign-in');
});
