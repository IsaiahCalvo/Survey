import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plotAppUrl, plotJobUrl, suiteAppLinks, walkthruAppUrl } from '../src/suite/suiteApps.js';

test('each app opens in the matching release channel', () => {
  assert.deepEqual(suiteAppLinks('nightly'), [
    { name: 'Survey', href: 'https://survey-nightly.kalvoe.com' },
    { name: 'Walkthru', href: 'https://walkthru-nightly.kalvoe.com' },
    { name: 'Plot', href: 'https://plot.kalvoe.com/?nightly=1' },
  ]);
  assert.deepEqual(suiteAppLinks('stable'), [
    { name: 'Survey', href: 'https://survey.kalvoe.com' },
    { name: 'Walkthru', href: 'https://walkthru.kalvoe.com' },
    { name: 'Plot', href: 'https://plot.kalvoe.com/?nightly=0' },
  ]);
  assert.equal(walkthruAppUrl('anything-else'), 'https://walkthru.kalvoe.com');
  assert.equal(plotAppUrl('anything-else'), 'https://plot.kalvoe.com/?nightly=0');
});

test('Plot export opens the project and job in the matching channel', () => {
  const url = new URL(plotJobUrl('nightly', { projectId: 'project', jobId: 'drawing' }));
  assert.deepEqual(Object.fromEntries(url.searchParams), { nightly: '1', project: 'project', job: 'drawing' });
});

test('the profile menu uses the release channel and a single app switcher', () => {
  const src = readFileSync(new URL('../src/home/HubShell.jsx', import.meta.url), 'utf8');
  assert.match(src, /suiteAppLinks\(releaseChannel\(\)\)\.map/);
  assert.doesNotMatch(src, /Open Walkthru/);
  const css = readFileSync(new URL('../src/home/suiteImport.css', import.meta.url), 'utf8');
  assert.match(css, /\.suite-app-switcher \.hub-menu__item \{ flex: 1; min-width: 0; width: auto;/);
});
