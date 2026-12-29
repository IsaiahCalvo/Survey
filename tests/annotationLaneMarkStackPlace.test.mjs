// A partly erased mark keeps its place in the page's stack when a page change
// moves it to another page number, and when Undo brings it back after a delete.
// Its stored object is owned by an eraser lane, so the capture writes it on a
// path of its own, and that path left it with no stacking position: the mark
// fell behind every other mark on the page, for everyone and for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloud, openFor, until, hasMark } from './helpers/liveSyncFakeCloud.mjs';
import { buildEraseIntent } from '../src/utils/annotationEraseTransaction.js';
import { prepareEraseIntentForCommit } from '../src/utils/annotationEraseCommitPlan.js';

const mark = (id, path = [['M', 10, 10], ['L', 50, 60]]) => ({
  type: 'path', path,
  left: 10, top: 10, width: 40, height: 50,
  stroke: '#ff0000', strokeWidth: 3, fill: null, opacity: 1,
  meta: { authorId: 'user-a' },
  data: { id, type: 'pen', authorId: 'user-a' },
});
const order = (byPage, page) => (byPage[page]?.objects || []).map((o) => o.data.id);

async function withPartlyErased(documentId, run) {
  const cloud = createCloud(documentId);
  const a = await openFor(cloud.makeClient('user-a'), documentId);
  const b = await openFor(cloud.makeClient('user-b'), documentId);
  try {
    assert.ok(await until(() => a.isRealtimeReady() && b.isRealtimeReady()));
    a.applyByPage({ 2: { objects: [mark('low'), mark('mid'), mark('cut'), mark('top')] } });
    await a.drain();
    const screen = a.getByPage();
    a.applyByPage(screen);
    const before = screen[2].objects[2];
    const intent = prepareEraseIntentForCommit({
      intent: buildEraseIntent({
        mutationId: `partial-${documentId}`,
        pageNumber: 2,
        renderer: 'svg',
        gesture: { points: [{ x: 20, y: 20 }], radius: 4, mode: 'partial' },
        targets: [{
          domain: 'page-object', storageKey: 'cut', kind: 'pen', operation: 'replace',
          pageNumber: 2, index: 2, before, after: { ...before, path: [['M', 10, 10], ['L', 30, 35]] },
        }],
      }),
      annotationsByPage: screen,
      userId: 'user-a',
      includeDeleteHistory: false,
    });
    const result = await a.commitEraseIntent(intent, { permissionContext: { mode: 'local-only' } });
    assert.equal(result.status, 'committed');
    a.applyByPage(result.byPage);
    await a.drain();
    assert.deepEqual(order(a.getByPage(), 2), ['low', 'mid', 'cut', 'top']);
    await run(a, b);
  } finally {
    await Promise.all([a.destroy(), b.destroy()]);
  }
}

test('a page put in before it moves a partly erased mark without changing the order', async () => {
  await withPartlyErased('lane-stack-page-move', async (a, b) => {
    const shown = a.getByPage();
    a.applyByPage({ 3: { ...shown[2], objects: shown[2].objects.map((o) => structuredClone(o)) } });
    await a.drain();
    assert.deepEqual(order(a.getByPage(), 3), ['low', 'mid', 'cut', 'top'], 'saved copy');
    assert.ok(await until(() => order(b.getByPage(), 3).length === 4));
    assert.deepEqual(order(b.getByPage(), 3), ['low', 'mid', 'cut', 'top'], 'other screen');
  });
});

test('a partly erased mark moved onto a page with marks lands on top, as other marks do', async () => {
  await withPartlyErased('lane-stack-page-join', async (a) => {
    const shown = a.getByPage();
    a.applyByPage({ ...shown, 1: { objects: [mark('p1'), mark('p2')] } });
    const next = a.getByPage();
    a.applyByPage(next);
    const cut = next[2].objects.find((o) => o.data.id === 'cut');
    const moved = structuredClone(cut);
    a.applyByPage({
      1: { ...next[1], objects: [...next[1].objects, moved] },
      2: { ...next[2], objects: next[2].objects.filter((o) => o !== cut) },
    });
    assert.deepEqual(order(a.getByPage(), 1), ['p1', 'p2', 'cut']);
    assert.deepEqual(order(a.getByPage(), 2), ['low', 'mid', 'top']);
  });
});

test('Undo of a delete puts a partly erased mark back in its old place', async () => {
  await withPartlyErased('lane-stack-delete-undo', async (a) => {
    const shown = a.getByPage();
    a.applyByPage({ 2: { ...shown[2], objects: shown[2].objects.filter((o) => o.data.id !== 'cut') } });
    assert.equal(hasMark(a, 'cut'), false);
    a.applyByPage(shown);
    assert.deepEqual(order(a.getByPage(), 2), ['low', 'mid', 'cut', 'top']);
  });
});
