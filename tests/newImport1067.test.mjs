// KAL-1067: the parts of the small New / Import window that all three apps share.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  QUICK_PAPERS, SHEET_ROOM, driveWord, keepPaper, keepWork, knownWork, lastPaper, sheetPaths, sheetSize, workIsStale,
} from '../src/home/newImport.js';
import { BLANK_PAGE_SIZES, BLANK_PAPERS, blankPageBox } from '../src/utils/blankPdf.js';
import { isPaperTemplate } from '../src/home/paperTemplates.js';
import { askOtherAppWork } from '../src/suite/otherAppWork.js';

const box = (start = {}) => {
  const map = new Map(Object.entries(start));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

test('every quick paper is one the PDF maker knows, and its sheet fits its room in any size and turn', () => {
  for (const { id, paper } of QUICK_PAPERS) {
    assert.ok(BLANK_PAPERS.some((p) => p.id === paper) || isPaperTemplate(paper), paper);
    for (const size of BLANK_PAGE_SIZES) {
      for (const turn of ['portrait', 'landscape']) {
        const sheet = sheetSize(blankPageBox(size.id, turn));
        assert.equal(Math.max(sheet.width, sheet.height), SHEET_ROOM);
        assert.equal(Object.keys(sheetPaths(id, sheet)).length > 0, id !== 'blank');
      }
    }
  }
});

test('the size and turn picked last come back, and a broken or unknown one falls to the default', () => {
  const store = box();
  assert.deepEqual(lastPaper(store, ['letter', 'a4'], 'a4'), { sizeId: 'a4', orientation: 'portrait' });
  keepPaper(store, { sizeId: 'letter', orientation: 'landscape' });
  assert.deepEqual(lastPaper(store, ['letter', 'a4'], 'a4'), { sizeId: 'letter', orientation: 'landscape' });
  assert.deepEqual(lastPaper(store, ['a4'], 'a4').sizeId, 'a4');
  assert.deepEqual(lastPaper(box({ 'kalvoe.new-paper': '{' }), ['a4'], 'a4'), { sizeId: 'a4', orientation: 'portrait' });
  assert.deepEqual(lastPaper(null, ['a4'], 'a4'), { sizeId: 'a4', orientation: 'portrait' });
});

test('what is known of the other apps is kept by account, and asked again soon only while one has nothing', () => {
  const store = box();
  const names = ['Walkthru', 'Plot'];
  const minute = 60 * 1000;
  assert.equal(workIsStale(knownWork(store, 'me'), names), true);
  keepWork(store, 'me', { Walkthru: true, Plot: false }, 1000);
  assert.deepEqual(knownWork(store, 'me').apps, { Walkthru: true, Plot: false });
  assert.equal(knownWork(store, 'you'), null);
  assert.equal(knownWork(store, null), null);
  assert.equal(workIsStale(knownWork(store, 'me'), names, 1000 + 4 * minute), false);
  assert.equal(workIsStale(knownWork(store, 'me'), names, 1000 + 6 * minute), true);
  keepWork(store, 'me', { Walkthru: true, Plot: true }, 1000);
  assert.equal(workIsStale(knownWork(store, 'me'), names, 1000 + 60 * minute), false);
  assert.equal(workIsStale(knownWork(store, 'me'), names, 1000 + 25 * 60 * minute), true);
  assert.equal(workIsStale(knownWork(store, 'me'), names, 0), true, 'a clock set back');
});

test('one live walk or one Plot job in a Project is enough, and one row of each is read', async () => {
  const seen = [];
  const query = (name, answer) => {
    const chain = new Proxy({}, { get: (_, method) => (method === 'then' ? (...args) => Promise.resolve(answer).then(...args) : (...args) => { seen.push([name, method, ...args]); return chain; }) });
    return chain;
  };
  const client = (walks, jobs) => ({
    schema: (schema) => ({ from: (table) => query(`${schema}.${table}`, walks) }),
    rpc: (name) => query(name, jobs),
  });
  assert.deepEqual(await askOtherAppWork(client({ data: [{ id: 1 }] }, { data: [] })), { Walkthru: true, Plot: false });
  assert.deepEqual(seen.filter(([, method]) => method === 'limit'), [['walkthru.walkthroughs', 'limit', 1], ['plot_list_jobs', 'limit', 1]]);
  assert.ok(seen.some((call) => call.join() === 'walkthru.walkthroughs,is,archived_at,'));
  assert.ok(seen.some((call) => call.join() === 'plot_list_jobs,not,project_id,is,'));
  await assert.rejects(askOtherAppWork(client({ data: [] }, { error: new Error('offline') })), /offline/);
});

test('a drive says the same word for the same state in every app', () => {
  assert.equal(driveWord({ signedIn: false, connected: null }), 'Sign in');
  assert.equal(driveWord({ signedIn: false, connected: false }), 'Sign in');
  assert.equal(driveWord({ signedIn: true, connected: false }), 'Connect');
  assert.equal(driveWord({ signedIn: true, connected: null }), null, 'the server has not answered yet');
  assert.equal(driveWord({ signedIn: true, connected: true }), null);
  assert.equal(driveWord({ signedIn: false, connected: true }), null, "Plot's OneDrive needs no Kal Voe account");
});
