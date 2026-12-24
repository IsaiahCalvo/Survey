// Nightly 'help-menu' (Drawboard Projects parity AE-12 / 17 / 19 / 20).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HELP_LINKS, SITE_ORIGIN, START_STEPS, versionLine } from '../src/help/helpSupport.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('More help has the shared rows in the shared order (KAL-1001)', () => {
  assert.deepEqual(HELP_LINKS.map(({ label, note, url }) => [label, note, url]), [
    ['Docs', 'How each part of Survey works', 'https://kalvoe.com/docs/survey'],
    ['Questions and answers', 'Answers to common questions', 'https://survey.kalvoe.com/faq/'],
    ['Email us', 'support@kalvoe.com', 'mailto:support@kalvoe.com'],
    ['Service status', 'Is everything up right now?', 'https://survey.kalvoe.com/status/'],
    ["What's new", 'Recent changes', 'https://survey.kalvoe.com/whats-new/'],
    ['Privacy', 'What we keep and why', 'https://kalvoe.com/privacy'],
    ['Terms', 'The terms of use', 'https://kalvoe.com/terms'],
  ]);
});

test('help links on our own site point at pages it builds', () => {
  const site = read('scripts/build-marketing.mjs');
  assert.match(site, new RegExp(`export const ORIGIN = '${SITE_ORIGIN.replace(/\./g, '\\.')}'`));
  const own = HELP_LINKS.filter(({ url }) => url.startsWith(SITE_ORIGIN));
  assert.equal(own.length, 3);
  for (const { url } of own) {
    const path = url.slice(SITE_ORIGIN.length).replace(/\/$/, '');
    assert.match(site, new RegExp(`path: '${path}'`), path);
  }
});

test('the start guide is short and the version line skips unknowns', () => {
  assert.ok(START_STEPS.length >= 3 && START_STEPS.length <= 6);
  assert.equal(versionLine({ version: '1.2.3', build: 'abc' }), 'Survey 1.2.3, build abc');
  assert.equal(versionLine({ version: 'unknown', build: 'unknown' }), 'Survey');
  assert.equal(versionLine(), 'Survey');
});

test('the flag is beta, the account menu uses it, the dialog sits on the shell, a migration adds the row', () => {
  assert.equal(FEATURE_FLAGS['help-menu'].stage, 'rollout');
  const hub = read('src/home/HubShell.jsx');
  assert.match(hub, /isFeatureOn\('help-menu'\)/);
  assert.match(hub, /<HelpSupportDialog /);
  const dialog = read('src/help/HelpSupportDialog.jsx');
  assert.match(dialog, /import DialogCard from '\.\.\/components\/DialogCard\.jsx';/);
  assert.match(dialog, /target="_blank" rel="noopener noreferrer"/);
  assert.match(read('supabase/migrations/20261115214100_help_menu_flag.sql'), /'help-menu', 'off'/);
});
