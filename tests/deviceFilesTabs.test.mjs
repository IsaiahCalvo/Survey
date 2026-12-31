// KAL-1053: a file renamed or deleted in one tab stayed as it was in the other,
// which went on drawing on a file that was gone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hearOtherTabs, tellOtherTabs } from '../src/services/deviceFilesTabs.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the other tabs hear it, the tab that did it does not', async () => {
  const here = []; const there = [];
  hearOtherTabs((news) => here.push(news));
  const other = new BroadcastChannel('survey-device-files');
  other.onmessage = ({ data }) => there.push(data);
  tellOtherTabs({ renamed: { id: 'device-1', name: 'Plan.pdf' } });
  for (let i = 0; i < 200 && !there.length; i += 1) await new Promise((done) => setTimeout(done, 5));
  other.postMessage({ leave: { id: 'device-1', why: 'deleted' } });
  for (let i = 0; i < 200 && !here.length; i += 1) await new Promise((done) => setTimeout(done, 5));
  other.close();
  assert.deepEqual(there, [{ renamed: { id: 'device-1', name: 'Plan.pdf' } }]);
  assert.deepEqual(here, [{ leave: { id: 'device-1', why: 'deleted' } }]);
});

test('a rename, a delete, a save to the account and changed pages are all told', () => {
  const actions = read('src/home/deviceFileActions.js');
  for (const news of ["tellOtherTabs({ renamed:", "leaveOpenTabs(id)", "leaveOpenTabs(row.id, 'account')", "why: 'pages'"]) assert.ok(actions.includes(news), news);
  assert.ok(read('src/services/deviceFiles.js').includes('tellOtherTabs({ changed: true })'));
});
