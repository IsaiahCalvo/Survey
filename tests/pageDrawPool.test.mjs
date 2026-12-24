/* The whole set in a grid (KAL-1002): every sheet is on screen at once, so a
   few workers draw them and the page's own thread stays free for the rails,
   zoom and scroll. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createPageDrawPool, pageDrawPoolSize, PAGE_DRAW_POOL_MAX_WORKERS } from '../src/utils/pageDrawPool.js';
import { getPageFarDraws, setPageFarDraws } from '../src/utils/pageFarDraws.js';
import { pagePreviewSource, previewStoreKey } from '../src/utils/pagePreviewSource.js';
import { farRasterScale, pageTextIsPickable, THUMB_LONG_SIDE } from '../src/utils/pageRasterLod.js';
import { thumbnailAnnotationsForWorker } from '../src/utils/thumbnailWithoutMarks.js';

const viewer = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

// Workers that draw when told to: `finish(page)` ends the draw of that page.
function fakeWorkers({ answer = (page) => ({ bitmap: { page, close() {} }, blob: null }) } = {}) {
  const made = [];
  const drawing = new Map();
  const order = [];
  return {
    made,
    order,
    finish: async (page, result = answer(page)) => { drawing.get(page)(result); drawing.delete(page); await tick(); },
    createRenderer: () => {
      const renderer = {
        dead: false,
        opened: [],
        openFile: async (file) => { renderer.opened.push(file); return true; },
        closeFile() {},
        render: (file, page) => new Promise((resolve) => { order.push(page); drawing.set(page, resolve); }),
        destroy() { renderer.dead = true; },
      };
      made.push(renderer);
      return renderer;
    },
  };
}
const poolWith = (workers, options = {}) => {
  const pool = createPageDrawPool({ createRenderer: workers.createRenderer, cores: 3, idleMs: 5, ...options });
  pool.addFile('f', new Uint8Array(8));
  return pool;
};

test('one core stays free, and big files get fewer workers', () => {
  assert.equal(pageDrawPoolSize(1e6, 4), 3);
  assert.equal(pageDrawPoolSize(1e6, 32), PAGE_DRAW_POOL_MAX_WORKERS);
  assert.equal(pageDrawPoolSize(150e6, 8), 2);
  assert.equal(pageDrawPoolSize(900e6, 8), 1);
});

test('pages on screen go first, nearest the reader, then the ones drawn ahead', async () => {
  const workers = fakeWorkers();
  const pool = poolWith(workers, { cores: 2 }); // one worker
  const ask = (pageNumber, kind, rank) => pool.draw({ file: 'f', pageNumber, scale: 1, kind, rank: () => rank });
  ask(9, 'prefetch', 0);
  ask(5, 'fill', 4);
  ask(2, 'fill', 1);
  ask(7, 'sharpen', 0);
  await tick();
  for (const page of [2, 5, 7, 9]) await workers.finish(page);
  assert.deepEqual(workers.order, [2, 5, 7, 9]);
  assert.equal(workers.made.length, 1);
  assert.deepEqual(workers.made[0].opened, ['f'], 'the file is opened once');
  pool.stop();
});

test('the same draw asked for twice is done once, and both get it', async () => {
  const workers = fakeWorkers();
  const pool = poolWith(workers);
  const a = pool.draw({ file: 'f', pageNumber: 1, scale: 1 });
  const b = pool.draw({ file: 'f', pageNumber: 1, scale: 1 });
  a.cancel();
  await tick();
  await workers.finish(1);
  assert.equal((await b.promise).bitmap.page, 1);
  assert.deepEqual(workers.order, [1]);
  pool.stop();
});

test('a page scrolled away before its turn is not drawn', async () => {
  const workers = fakeWorkers();
  const pool = poolWith(workers, { cores: 2 });
  pool.draw({ file: 'f', pageNumber: 1, scale: 1 });
  await tick();
  const gone = pool.draw({ file: 'f', pageNumber: 2, scale: 1 });
  gone.cancel();
  assert.equal(await gone.promise, null);
  await workers.finish(1);
  assert.deepEqual(workers.order, [1]);
  pool.stop();
});

test('a stuck worker is ended and its page left to the viewer; three in a row end the pool', async () => {
  const workers = fakeWorkers();
  const pool = poolWith(workers, { cores: 2, timeoutMs: 5 });
  const results = await Promise.all([1, 2, 3, 4].map((pageNumber) => pool.draw({ file: 'f', pageNumber, scale: 1 }).promise));
  assert.deepEqual(results, [null, null, null, null]);
  assert.equal(workers.made.length, 3);
  assert.ok(workers.made.every((worker) => worker.dead));
  assert.equal(pool.dead, true);
  assert.equal(pool.hasFile('f'), false, 'the viewer draws from here on');
});

test('with nothing left to draw the workers end, and start again when asked', async () => {
  const workers = fakeWorkers();
  const pool = poolWith(workers, { cores: 2 });
  pool.draw({ file: 'f', pageNumber: 1, scale: 1 });
  await tick();
  await workers.finish(1);
  await new Promise((resolve) => { setTimeout(resolve, 30); });
  assert.equal(workers.made[0].dead, true);
  const again = pool.draw({ file: 'f', pageNumber: 2, scale: 1 });
  await tick();
  await workers.finish(2);
  assert.equal((await again.promise).bitmap.page, 2);
  assert.equal(workers.made.length, 2);
  pool.stop();
});

test('a small page is drawn at the next step up; a page big enough to read is not a far draw', () => {
  const [w, h] = [3024, 2160];
  assert.equal(farRasterScale(w, h, 100 / w), THUMB_LONG_SIDE / w);
  assert.equal(farRasterScale(w, h, 400 / w), 512 / w);
  assert.equal(farRasterScale(w, h, 900 / w), 1024 / w);
  assert.equal(farRasterScale(w, h, 1100 / w), 0);
  assert.equal(farRasterScale(w, h, 1100 / w, 2), 2048 / w, 'half that size on a sharp screen');
  assert.equal(farRasterScale(w, h, 2100 / w, 2), 0);
  assert.equal(farRasterScale(0, 0, 1), 0);
});

test('a sheet in a whole set grid gets no text layer; a page fitted to a phone does', () => {
  const sheet = (scale, options) => pageTextIsPickable(3024, 2160, scale, options);
  assert.equal(sheet(0.04), false, 'whole set');
  assert.equal(sheet(0.2), false, 'two sheets side by side: 8 pt words are under 2 px');
  assert.equal(sheet(0.2, { asked: true }), true, 'the Text Select tool still gets them');
  assert.equal(sheet(0.04, { asked: true }), false);
  assert.equal(sheet(0.3), true, 'one sheet fitted to the window');
  assert.equal(pageTextIsPickable(612, 792, 0.5), true, 'a letter page at half size');
  assert.equal(pageTextIsPickable(612, 792, 0.45, { isPhone: true }), true);
});

test('a page says which file it comes from, and blank paper comes from none', () => {
  const doc = { numPages: 2 };
  assert.deepEqual(pagePreviewSource(doc, 1), { doc, page: 2, rot: 0 });
  const floors = { previewSourceAt: (pageNumber) => (pageNumber === 1 ? { doc, page: 2, rot: 90 } : null) };
  assert.deepEqual(pagePreviewSource(floors, 0), { doc, page: 2, rot: 90 });
  assert.equal(pagePreviewSource(floors, 1), null);
  assert.equal(previewStoreKey({ page: 1, rot: 0 }), '0:r0', 'the key previews were always kept under');
  assert.equal(previewStoreKey({ page: 2, rot: 90 }, 180), '1r90:r180');
});

test('panels find the open viewer\'s workers by its document, and lose them when it closes', () => {
  const doc = {};
  const api = {};
  assert.equal(getPageFarDraws(doc), null);
  setPageFarDraws(doc, api);
  assert.equal(getPageFarDraws(doc), api);
  setPageFarDraws(doc, null);
  assert.equal(getPageFarDraws(doc), null);
  assert.equal(getPageFarDraws(null), null);
});

test('a worker draws a thumbnail only when all or none of the page\'s annotations belong on it', async () => {
  const page = (...subtypes) => ({ getAnnotations: async () => subtypes.map((subtype) => ({ subtype })) });
  assert.equal(await thumbnailAnnotationsForWorker(page()), false);
  assert.equal(await thumbnailAnnotationsForWorker(page('Square', 'Ink')), false);
  assert.equal(await thumbnailAnnotationsForWorker(page('Widget')), true);
  assert.equal(await thumbnailAnnotationsForWorker(page('Widget', 'Ink')), null);
});

test('viewer: pages move over to the workers when they are ready', () => {
  // The page list is memoised: without farDraws in its deps, all 99 sheets
  // stayed on the page's own thread.
  assert.match(viewer, /tileLiveZoomSignal,\s*getPageLeftAtScale, farDraws\]\)/);
  assert.match(viewer, /if \(await drawFar\(\)\) return;/);
  assert.match(viewer, /farDraw\?\.cancel\(\);/);
});
