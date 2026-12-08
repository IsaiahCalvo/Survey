import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plotAppUrl, plotJobUrl, walkthruAppUrl } from '../src/suite/suiteApps.js';

test('each app opens in the matching release channel', () => {
  assert.equal(walkthruAppUrl('nightly'), 'https://walkthru-nightly.kalvoe.com');
  assert.equal(walkthruAppUrl('stable'), 'https://walkthru.kalvoe.com');
  assert.equal(plotAppUrl('nightly'), 'https://plot.kalvoe.com/?nightly=1');
  assert.equal(walkthruAppUrl('anything-else'), 'https://walkthru.kalvoe.com');
  assert.equal(plotAppUrl('anything-else'), 'https://plot.kalvoe.com/?nightly=0');
});

test('Plot export opens the project and job in the matching channel', () => {
  const url = new URL(plotJobUrl('nightly', { projectId: 'project', jobId: 'drawing' }));
  assert.deepEqual(Object.fromEntries(url.searchParams), { nightly: '1', project: 'project', job: 'drawing' });
});

// Isaiah, 2026-12-08 (KAL-917): no Survey / Walkthru / Plot app tabs in any app.
test('Home has no Survey / Walkthru / Plot app tabs', () => {
  const src = readFileSync(new URL('../src/home/HubShell.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /suite-app-switcher|SuiteAppLinks|aria-label="Kal Voe apps"/);
  const css = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /suite-app-switcher/);
});
