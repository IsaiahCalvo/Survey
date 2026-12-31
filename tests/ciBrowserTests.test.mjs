// Which pull requests start the browser tests, and that they hold no machine
// while they wait (KAL-1077).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { needsBrowserTests } from '../scripts/ci-browser-tests.mjs';
import { MAX_LISTED_FILES } from '../scripts/ci-docs-only.mjs';

const workflow = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');

test('a change the browser runs starts the suite', () => {
  for (const path of [
    'src/App.jsx', 'src/styles/tokens.css', 'supabase/migrations/20261230000000_x.sql', 'supabase/config.toml',
    'tests/e2e-signed-in/share.spec.mjs', 'tests/e2e-speed/budget.mjs', 'scripts/e2e-fake-google.mjs',
    'vite.config.js', 'index.html', 'package.json', 'package-lock.json', '.github/workflows/e2e-signed-in.yml',
  ]) assert.equal(needsBrowserTests(['docs/a.md', path]), true, path);
});

test('a change it never sees does not', () => {
  for (const path of [
    'docs/E2E-SIGNED-IN.md', 'tests/share.test.mjs', 'src/survey/README.md', 'src/utils/__tests__/a.js',
    'src/utils/a.test.mjs', 'mobile-expo/App.js', 'supabase/functions/send-email/index.ts', 'accounts/index.html',
  ]) assert.equal(needsBrowserTests([path]), false, path);
});

test('a list that is missing or cut short runs the suite', () => {
  assert.equal(needsBrowserTests([]), true);
  assert.equal(needsBrowserTests(['docs/a.md'], { expectedCount: MAX_LISTED_FILES }), true);
});

test('the suite starts after the gate, and holds no machine while it waits', () => {
  const ci = workflow('ci.yml');
  const e2e = workflow('e2e-signed-in.yml');
  assert.match(ci, /needs: \[changes, ci-gate\][\s\S]*needs\.ci-gate\.result == 'success'[\s\S]*uses: \.\/\.github\/workflows\/e2e-signed-in\.yml/);
  assert.match(ci, /types: \[opened, synchronize, reopened, ready_for_review\]/);
  assert.match(e2e, /^ {2}workflow_call:/m);
  assert.doesNotMatch(e2e, /sleep \d+/);
});
