// Wave 1 to stable (PR 1994), Gemini's review: the gold look, the right rail
// View card, Page comments and the marker tap card are on for everyone. These
// guard that coral does not come back on Survey's own surfaces, that the four
// flags show on a first visit and with blocked storage, and the fixes for
// Viewers, the marker tap card and the dark-mode email bar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURE_FLAGS, FLAG_CACHE_KEY, isFeatureOn, refreshFeatureFlags } from '../src/featureFlags.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');
const CORAL = /#(ba4f2c|e07a5e|a64525|8f3a1e|e89179|c7634a)\b/i;
const STABLE_FOUR = ['one-look', 'view-strip', 'page-comments-one', 'marker-tap-card'];
const PROD = { MODE: 'production' };

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

function filesUnder(dir, keep) {
  const out = [];
  for (const name of readdirSync(join(root, dir))) {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) out.push(...filesUnder(rel, keep));
    else if (keep(rel)) out.push(rel);
  }
  return out;
}

test('coral stays off Survey: tab icon, first paint, public pages, free tools, emails', () => {
  const files = [
    'public/favicon.svg',
    'index.html',
    'supabase/functions/_shared/emailLayout.ts',
    // The Kal Voe suite pages show every app, Walkthru's coral included.
    ...filesUnder('public', (p) => /\.(html|css|svg)$/.test(p) && !p.startsWith(join('public', 'kal-voe'))),
    ...filesUnder('tools', (p) => p.endsWith('.html')),
    ...filesUnder('debug/email-templates-staged', (p) => p.endsWith('.html')),
  ];
  assert.ok(files.length > 20, 'the sweep found the pages');
  for (const file of files) assert.doesNotMatch(read(file), CORAL, file);
  const email = read('supabase/functions/_shared/emailLayout.ts');
  assert.match(email, /export const EMAIL_CORAL = '#8b6500';/);
  assert.match(email, /export const EMAIL_D_CORAL = '#d8a84e';/);
});

test('the four stable flags are on before any answer, in a production build', () => {
  for (const key of STABLE_FOUR) {
    assert.equal(FEATURE_FLAGS[key].stage, 'rollout', key);
    assert.equal(FEATURE_FLAGS[key].defaultOn, true, key);
    assert.equal(isFeatureOn(key, { storage: memoryStorage(), env: PROD }), true, `${key}: first visit`);
    assert.equal(isFeatureOn(key, { storage: null, env: PROD }), true, `${key}: blocked storage`);
    // The server's saved answer still decides, and a browser override wins.
    assert.equal(isFeatureOn(key, { storage: memoryStorage({ [FLAG_CACHE_KEY]: JSON.stringify({ [key]: false }) }), env: PROD }), false, key);
    assert.equal(isFeatureOn(key, { storage: memoryStorage({ [`survey.flag.${key}`]: '0' }), env: PROD }), false, key);
    // Test builds keep their seeded flags in charge.
    assert.equal(isFeatureOn(key, { storage: memoryStorage(), env: { MODE: 'e2e' } }), false, key);
  }
  // Other rollout flags still wait for /flags.
  assert.equal(isFeatureOn('pro-lock', { storage: memoryStorage(), env: PROD }), false);
});

test('blocked storage keeps the server answer for this visit', async () => {
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  const supabase = { rpc: async () => ({ data: { 'pro-lock': true, 'one-look': false }, error: null }) };
  assert.equal(await refreshFeatureFlags(supabase, { storage: blocked, force: true }), true);
  assert.equal(isFeatureOn('pro-lock', { storage: blocked, env: PROD }), true);
  assert.equal(isFeatureOn('one-look', { storage: blocked, env: PROD }), false);
  // A browser that can save goes back to its own saved answer.
  const ok = { rpc: async () => ({ data: {}, error: null }) };
  const storage = memoryStorage();
  await refreshFeatureFlags(ok, { storage, force: true });
  assert.equal(isFeatureOn('pro-lock', { storage, env: PROD }), false);
});

test('the first paint uses the suite ground', () => {
  const html = read('index.html');
  assert.match(html, /<meta name="theme-color" content="#131315" \/>/);
  assert.match(html, /body \{\s*margin: 0;[\s\S]*?background: #131315;/);
  assert.doesNotMatch(html, /#0d0f14/);
});

test('a Viewer still finds the On the page filter in the View drawer', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /\{pinsOn && labelled && textViewOnly && \(\s*<PinFilterMenu renderButton=\{pinFilterButton\} \/>/);
  assert.match(shell, /const pinFilterButton = \(\{ open, ref, onClick, on \}\) => \(/);
});

test('marker tap card: needs a template, keeps phone Duplicate and Delete without More, re-places on resize', () => {
  const bar = read('src/components/SelectionQuickBar.jsx');
  assert.match(bar, /markerIds\.length === 1\s*&& \(Boolean\(surveyTemplate\) \|\| isWaitingMarker\(surveyMarkers\?\.\[markerIds\[0\]\]\)\)/);
  assert.match(bar, /const markerActionsHidden = Boolean\(markerCard\) && !\(phone && !phoneMoreOn\);/);
  assert.match(bar, /if \(!markerActionsHidden\) groups\.push\(/);
  assert.match(bar, /new ResizeObserver\(\(\) => schedule\(\)\)/);
});

test('dark-mode email: the profile-change bar keeps the bright gold', () => {
  assert.match(read('supabase/functions/_shared/emailLayout.ts'), /sel\(`\.em-tile\.em-lead`\) \+ `\{border-left-color:\$\{EMAIL_D_CORAL\} !important;\}`/);
  assert.match(read('supabase/functions/send-profile-change-notification/index.ts'), /class="em-tile em-lead"/);
});

test('a fresh server answer beats a stale saved one it could not replace', async () => {
  const saved = JSON.stringify(Object.fromEntries(STABLE_FOUR.map((k) => [k, true])));
  // Reads work, writes are refused (a full or locked store).
  const stuck = { getItem: (k) => (k === FLAG_CACHE_KEY ? saved : null), setItem: () => { throw new Error('quota'); } };
  const supabase = { rpc: async () => ({ data: Object.fromEntries(STABLE_FOUR.map((k) => [k, false])), error: null }) };
  assert.equal(await refreshFeatureFlags(supabase, { storage: stuck, force: true }), true);
  for (const key of STABLE_FOUR) assert.equal(isFeatureOn(key, { storage: stuck, env: PROD }), false, key);
  // Saving works again: the saved answer is back in charge.
  const storage = memoryStorage();
  await refreshFeatureFlags({ rpc: async () => ({ data: { 'one-look': true }, error: null }) }, { storage, force: true });
  assert.equal(isFeatureOn('one-look', { storage, env: PROD }), true);
});

test('the gold look follows a flag answer that arrives after load', () => {
  const shell = readFileSync(new URL('../src/suiteLook.js', import.meta.url), 'utf8');
  assert.match(shell, /target\.addEventListener\(FLAGS_CHANGED_EVENT, \(\) => applySuiteLook\(\)\);/);
  assert.match(shell, /if \(!followingFlags && typeof target\?\.addEventListener === 'function'\) \{/);
});

test('a repeated answer saves itself once storage takes writes again', async () => {
  const onAnswer = JSON.stringify(Object.fromEntries(STABLE_FOUR.map((k) => [k, true])));
  const disk = new Map([[FLAG_CACHE_KEY, onAnswer]]);
  let refuse = true;
  const flaky = {
    getItem: (k) => (disk.has(k) ? disk.get(k) : null),
    setItem: (k, v) => { if (refuse) throw new Error('quota'); disk.set(k, String(v)); },
  };
  const off = Object.fromEntries(STABLE_FOUR.map((k) => [k, false]));
  const supabase = { rpc: async () => ({ data: off, error: null }) };
  // First save fails: the off answer lives in memory only.
  assert.equal(await refreshFeatureFlags(supabase, { storage: flaky, force: true }), true);
  assert.equal(disk.get(FLAG_CACHE_KEY), onAnswer);
  // Writes work again and the same answer comes back: it is saved now.
  refuse = false;
  assert.equal(await refreshFeatureFlags(supabase, { storage: flaky, force: true }), false);
  const saved = JSON.parse(disk.get(FLAG_CACHE_KEY));
  for (const key of STABLE_FOUR) assert.equal(saved[key], false, key);
  // A fresh page that can't reach the server reads the saved off answer.
  const fresh = { getItem: (k) => (disk.has(k) ? disk.get(k) : null), setItem: () => {} };
  for (const key of STABLE_FOUR) assert.equal(isFeatureOn(key, { storage: fresh, env: PROD }), false, key);
});
