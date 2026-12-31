#!/usr/bin/env node
// Says whether a pull request changes something the Signed-in E2E suite
// exercises. ci.yml asks once the unit tests and the build are green, and then
// starts the eight browser-test machines (KAL-1077). Until then the suite was
// its own workflow with this list as `paths:`, and one machine per pull request
// sat waiting for "Build and tests" to finish.
//
// Notes and unit tests kept beside the code in src/ change nothing the browser
// runs (KAL-944). No list, or a longer one than GitHub gives, runs the suite.
//
//   node scripts/ci-browser-tests.mjs <changed_files count> < changed.txt
//
// Writes browser_tests=true|false to $GITHUB_OUTPUT when set.
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MAX_LISTED_FILES } from './ci-docs-only.mjs';

export const EXERCISED = [
  /^src\//,
  /^supabase\/migrations\//,
  /^supabase\/config\.toml$/,
  /^scripts\/e2e-local-supabase\.mjs$/,
  /^scripts\/e2e-fake-[^/]*\.mjs$/,
  /^scripts\/e2e-preview\.config\.mjs$/,
  /^scripts\/e2e-signed-in-shard\.mjs$/,
  /^tests\/e2e-signed-in\//,
  /^playwright\.e2e-signed-in\.config\.mjs$/,
  /^tests\/e2e-speed\//,
  /^playwright\.speed\.config\.mjs$/,
  /^scripts\/perf\/big-doc-seed\.mjs$/,
  /^vite\.config\.js$/,
  /^viteEnvConfig\.mjs$/,
  /^index\.html$/,
  /^package(?:-lock)?\.json$/,
  /^\.github\/workflows\/e2e-signed-in\.yml$/,
];
const NOT_IN_THE_BROWSER = /^src\/(?:.*\.md$|(?:.*\/)?__tests__\/|(?:.*\/)?[^/]*\.test\.[^/]*$)/;

/** @param {string[]} paths every changed path (renames list both names) */
export function needsBrowserTests(paths, { expectedCount } = {}) {
  const files = paths.map((path) => path.trim()).filter(Boolean);
  if (files.length === 0 || expectedCount >= MAX_LISTED_FILES) return true;
  return files.some((path) => !NOT_IN_THE_BROWSER.test(path) && EXERCISED.some((rule) => rule.test(path)));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const needed = needsBrowserTests(readFileSync(0, 'utf8').split('\n'), { expectedCount: Number(process.argv[2]) });
  console.log(`browser_tests=${needed}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `browser_tests=${needed}\n`);
}
