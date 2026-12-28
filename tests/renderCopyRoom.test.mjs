// KAL-1028 (GitHub #2801): the display copies of cloud documents' marks filled
// the browser's 10 MB, and every other write then failed. A full store now
// clears the oldest display copies, and nothing but display copies: every other
// key can be the only copy of offline, signed-out or not yet sent work.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// localStorage as Chrome counts it: keys plus values, 5.2 million characters.
class Storage {
  #items = new Map();
  constructor(max = 5_242_880) { this.max = max; }
  get length() { return this.#items.size; }
  key(index) { return [...this.#items.keys()][index] ?? null; }
  getItem(key) { return this.#items.get(key) ?? null; }
  removeItem(key) { this.#items.delete(key); }
  clear() { this.#items.clear(); }
  used() { let sum = 0; for (const [key, value] of this.#items) sum += key.length + value.length; return sum; }
  snapshot(keep = () => true) { return Object.fromEntries([...this.#items].filter(([key]) => keep(key))); }
  setItem(key, value) {
    const text = String(value);
    const old = this.#items.has(key) ? key.length + this.#items.get(key).length : 0;
    if (this.used() - old + key.length + text.length > this.max) {
      throw Object.assign(new Error(`Setting the value of '${key}' exceeded the quota.`), { name: 'QuotaExceededError', code: 22 });
    }
    this.#items.set(key, text);
  }
}
const nativeSetItem = Storage.prototype.setItem;

const win = new EventTarget();
win.localStorage = globalThis.localStorage = new Storage();
win.sessionStorage = new Storage();
globalThis.window = win;
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
mock.timers.enable({ apis: ['setTimeout'] });

const { RENDER_COPY_PREFIX, RENDER_COPIES_MAX_CHARS, installStorageRoom, listRenderCopies } = await import('../src/utils/renderCopyRoom.js');
const {
  loadCloudRenderAnnotationsByPage, loadAnnotationsByPage, loadSurveyMarkers,
  saveAnnotationsByPage, saveCallouts, saveCloudRenderAnnotationsByPage, savePDFData, saveSurveyMarkers,
} = await import('../src/viewerShared.js');

const store = globalThis.localStorage;
const isCopy = (key) => key.startsWith(RENDER_COPY_PREFIX);
const work = () => store.snapshot((key) => !isCopy(key));
const copyIds = () => listRenderCopies(store).map(({ pdfId }) => pdfId);
const meta = (pdfId) => ({ documentId: `doc-${pdfId}`, cutoverTs: null });
const marks = (pages, chars, tag = 'm') => Object.fromEntries(Array.from({ length: pages }, (_, p) => [
  String(p + 1), { objects: [{ id: `${tag}-${p}`, path: 'x'.repeat(Math.floor(chars / pages)) }] },
]));
let day = 0;
// A copy as an earlier visit left it.
function oldCopy(pdfId, pages, chars) {
  day += 1;
  const index = {};
  for (let p = 1; p <= pages; p += 1) {
    index[p] = 'gen1';
    nativeSetItem.call(store, `${RENDER_COPY_PREFIX}${pdfId}#${p}`, `gen1 1.a.b\n${JSON.stringify({ objects: [{ id: `${pdfId}-${p}`, path: 'y'.repeat(Math.floor(chars / pages)) }] })}`);
  }
  nativeSetItem.call(store, `${RENDER_COPY_PREFIX}${pdfId}`, JSON.stringify({
    version: 2, savedAt: new Date(Date.UTC(2026, 10, day)).toISOString(), documentId: `doc-${pdfId}`, cutoverTs: null, pages: index,
  }));
}
// Work only this browser has, one of each kind.
const ONLY_COPIES = {
  'annotationsByPage_Site.pdf-100': '{"1":{"objects":[{"id":"offline-mark"}]}}',
  'annotationsByPage_cloudRenderAnnotationsByPage_.pdf-1': '{"1":{"objects":[{"id":"odd-name"}]}}',
  'surveyMarkers_Site.pdf-100': '{"m1":{"note":{"text":"not sent"}}}',
  'callouts_Site.pdf-100': '[{"id":"c1"}]',
  'pdfData_Site.pdf-100': '{"items":{"i":1},"annotations":{}}',
  'pdfSidebar_Site.pdf-100': '{"bookmarks":[1]}',
  'survey.offlineLibrary.u1': '[{"op":"create"}]',
  'survey.templatesDraft.v1': '{"id":"d"}',
  'crdt_dual_write_queue_u1': '{"a":{"side":"crdt"}}',
  'annotationPersistenceGeneration:d1:u1': '2',
};
function fillStore({ copies = 7, chars = 700_000 } = {}) {
  store.clear();
  for (const [key, value] of Object.entries(ONLY_COPIES)) nativeSetItem.call(store, key, value);
  for (let i = 1; i <= copies; i += 1) oldCopy(`Old ${i}.pdf-${i}`, 100, chars);
  nativeSetItem.call(store, 'filler', 'z'.repeat(store.max - store.used() - 'filler'.length - 20));
  assert.throws(() => nativeSetItem.call(store, 'pdfData_New.pdf-1', 'x'.repeat(100)), { name: 'QuotaExceededError' }, 'the store is full');
}

test('before: with the store full, a new upload and a mark on a local file are refused (the report)', () => {
  fillStore();
  const error = mock.method(console, 'error', () => {});
  savePDFData('New.pdf-1', { a: 'x'.repeat(100) }, {});
  assert.equal(store.getItem('pdfData_New.pdf-1'), null);
  assert.equal(saveAnnotationsByPage('New.pdf-1', marks(1, 100)), false);
  error.mock.restore();
});

test('a full store makes room for any write by clearing only the oldest display copy', () => {
  installStorageRoom(win);
  installStorageRoom(win); // twice is once
  fillStore();
  const before = work();
  savePDFData('New.pdf-1', { a: 'x'.repeat(100) }, {});
  assert.deepEqual(JSON.parse(store.getItem('pdfData_New.pdf-1')).items, { a: 'x'.repeat(100) });
  assert.deepEqual(copyIds(), [2, 3, 4, 5, 6, 7].map((i) => `Old ${i}.pdf-${i}`), 'the oldest went, whole; the others stay whole');
  assert.equal(store.snapshot(isCopy)[`${RENDER_COPY_PREFIX}Old 2.pdf-2#100`] != null, true);
  const after = work();
  delete after['pdfData_New.pdf-1'];
  assert.deepEqual(after, before, 'every other key is as it was');
});

test('work that needs more room clears more copies, and is kept', () => {
  fillStore();
  const mine = marks(4, 2_000_000, 'mine');
  assert.equal(saveAnnotationsByPage('Local.pdf-9', mine), true);
  assert.deepEqual(loadAnnotationsByPage('Local.pdf-9'), mine);
  assert.deepEqual(copyIds(), [4, 5, 6, 7].map((i) => `Old ${i}.pdf-${i}`));
  saveCallouts('Local.pdf-9', []);
  for (const [key, value] of Object.entries(ONLY_COPIES)) assert.equal(store.getItem(key), value, key);
});

test('a photo in a note on a local file keeps its bytes when old copies hold the room', () => {
  fillStore();
  const markers = { m: { id: 'm', note: { text: 'crack', photos: [{ name: 'a.jpg', dataUrl: `data:image/jpeg;base64,${'A'.repeat(900_000)}` }] } } };
  assert.equal(saveSurveyMarkers('Local.pdf-9', markers), true);
  assert.deepEqual(loadSurveyMarkers('Local.pdf-9'), markers);
});

test('no copies left to clear: the write fails as before, and no work is given up for it', () => {
  fillStore({ copies: 1, chars: 1000 });
  const before = work();
  assert.equal(saveAnnotationsByPage('Local.pdf-9', marks(1, 100_000)), false);
  assert.throws(() => store.setItem('anything', 'x'.repeat(100_000)), { name: 'QuotaExceededError' });
  assert.deepEqual(work(), before);
});

test('unsaved local work alone never gets cleared by a new cloud document', () => {
  store.clear();
  for (let i = 0; i < 5; i += 1) assert.equal(saveAnnotationsByPage(`Offline ${i}.pdf-1`, marks(3, 1_000_000, `o${i}`)), true);
  const before = work();
  saveCloudRenderAnnotationsByPage('Cloud.pdf-1', meta('Cloud.pdf-1'), marks(20, 2_000_000));
  mock.timers.tick(1600);
  assert.deepEqual(work(), before);
  assert.deepEqual(copyIds(), [], 'a copy that does not fit beside the work leaves no part behind');
});

test('the copies together stay under their limit: the one just used stays, the oldest go', () => {
  store.clear();
  for (let i = 1; i <= 40; i += 1) {
    const pdfId = `Set #${i}.pdf-${i}`;
    const pages = marks(20, 300_000, pdfId);
    saveCloudRenderAnnotationsByPage(pdfId, meta(pdfId), pages);
    mock.timers.tick(1600);
    assert.deepEqual(loadCloudRenderAnnotationsByPage(pdfId, meta(pdfId)), pages);
    const total = listRenderCopies(store).reduce((sum, { chars }) => sum + chars, 0);
    assert.ok(total <= RENDER_COPIES_MAX_CHARS, `${total} after ${i}`);
  }
  const kept = copyIds();
  assert.ok(kept.length >= 12, `${kept.length} documents still open at once`);
  for (const pdfId of kept) assert.ok(loadCloudRenderAnnotationsByPage(pdfId, meta(pdfId)), `${pdfId} is whole`);
  assert.equal(loadCloudRenderAnnotationsByPage('Set #1.pdf-1', meta('Set #1.pdf-1')), null, 'a cleared one paints from the server, not in part');
});

test('one big set still keeps its copy, at the cost of the older ones', () => {
  fillStore({ copies: 5, chars: 200_000 });
  store.removeItem('filler');
  const big = marks(240, 4_300_000, 'big');
  saveCloudRenderAnnotationsByPage('Big.pdf-1', meta('Big.pdf-1'), big);
  mock.timers.tick(1600);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Big.pdf-1', meta('Big.pdf-1')), big);
  assert.deepEqual(copyIds(), ['Big.pdf-1']);
});

test('a set past the whole store does not clear the other documents for nothing', () => {
  store.clear();
  for (let i = 1; i <= 5; i += 1) oldCopy(`Old ${i}.pdf-${i}`, 10, 700_000);
  saveCloudRenderAnnotationsByPage('Huge.pdf-1', meta('Huge.pdf-1'), marks(300, 22_000_000));
  mock.timers.tick(1600);
  assert.deepEqual(copyIds(), [1, 2, 3, 4, 5].map((i) => `Old ${i}.pdf-${i}`));
});

test('two big documents open at once do not clear each other after every edit', () => {
  store.clear();
  const a = marks(50, 2_600_000, 'a');
  const b = marks(50, 2_600_000, 'b');
  const save = (pdfId, pages) => { saveCloudRenderAnnotationsByPage(pdfId, meta(pdfId), pages); mock.timers.tick(1600); };
  save('A.pdf-1', a);
  save('B.pdf-1', b);
  assert.deepEqual(copyIds(), ['B.pdf-1']);
  for (let i = 0; i < 5; i += 1) save('A.pdf-1', { ...a, 1: { objects: [{ id: `edit${i}` }] } });
  assert.deepEqual(copyIds(), ['B.pdf-1'], 'B keeps its copy while A is edited');
  // A opened again: its copy is kept again.
  assert.equal(loadCloudRenderAnnotationsByPage('A.pdf-1', meta('A.pdf-1')), null);
  save('A.pdf-1', a);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('A.pdf-1', meta('A.pdf-1')), a);
});

test('an open document whose copy was cleared for work writes all of it again on its next change', () => {
  store.clear();
  const pages = marks(10, 1_000_000, 'open');
  saveCloudRenderAnnotationsByPage('Open.pdf-1', meta('Open.pdf-1'), pages);
  mock.timers.tick(1600);
  store.setItem('big work', 'w'.repeat(5_000_000));
  assert.deepEqual(copyIds(), [], 'the work went first');
  store.removeItem('big work');
  const edited = { ...pages, 3: { objects: [{ id: 'new' }] } };
  saveCloudRenderAnnotationsByPage('Open.pdf-1', meta('Open.pdf-1'), edited);
  mock.timers.tick(1600);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Open.pdf-1', meta('Open.pdf-1')), edited);
});

test('a copy cleared for work half way through its own slow write still ends whole', () => {
  store.clear();
  const idle = [];
  globalThis.requestIdleCallback = (callback) => { idle.push(callback); return idle.length; };
  const realNow = performance.now;
  let now = 0;
  performance.now = () => { now += 3; return now; };
  try {
    const pages = marks(12, 1_200_000, 'slow');
    saveCloudRenderAnnotationsByPage('Slow.pdf-1', meta('Slow.pdf-1'), pages);
    mock.timers.tick(1600);
    idle.shift()({ timeRemaining: () => 9 });
    assert.ok(idle.length, 'more to write');
    store.setItem('big work', 'w'.repeat(5_200_000));
    assert.deepEqual(copyIds(), []);
    store.removeItem('big work');
    while (idle.length) idle.shift()({ timeRemaining: () => 9 });
    assert.deepEqual(loadCloudRenderAnnotationsByPage('Slow.pdf-1', meta('Slow.pdf-1')), pages);
  } finally {
    performance.now = realNow;
    delete globalThis.requestIdleCallback;
  }
});

test('any run of writes on a small store keeps every write it accepted', () => {
  // Safari's 5 MB is 2.6 million characters.
  const small = new Storage(30_000);
  const fake = { localStorage: small };
  // A store of its own, with the browser's own setItem under it.
  const proto = Object.create(Storage.prototype, { setItem: { value: nativeSetItem, writable: true, configurable: true } });
  Object.setPrototypeOf(small, proto);
  installStorageRoom(fake);
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const accepted = new Map();
  let refused = 0;
  for (let i = 0; i < 4000; i += 1) {
    if (random(2)) {
      const key = `${RENDER_COPY_PREFIX}Doc ${random(30)}.pdf-1${random(4) ? `#${random(9)}` : ''}`;
      try { nativeSetItem.call(small, key, `{"savedAt":"2026-12-${10 + random(18)}T00:00:00Z"}${'c'.repeat(random(3000))}`); } catch { /* full */ }
    } else {
      const key = `annotationsByPage_File ${random(25)}.pdf-1`;
      const value = `${i}:${'w'.repeat(random(3000))}`;
      try { small.setItem(key, value); accepted.set(key, value); } catch (error) {
        assert.equal(error.name, 'QuotaExceededError');
        assert.deepEqual(listRenderCopies(small), [], 'refused only once no copy is left');
        refused += 1;
      }
    }
  }
  assert.ok(accepted.size > 20 && refused > 0, `${accepted.size} kept, ${refused} refused`);
  assert.deepEqual(small.snapshot((key) => !isCopy(key)), Object.fromEntries(accepted));
});

test('other failures and session storage pass straight through', () => {
  fillStore();
  const before = store.snapshot();
  win.sessionStorage.max = 10;
  assert.throws(() => win.sessionStorage.setItem('k', 'x'.repeat(50)), { name: 'QuotaExceededError' });
  assert.throws(() => store.setItem('never fits', 'x'.repeat(5_300_000)), { name: 'QuotaExceededError' });
  assert.deepEqual(store.snapshot(), before, 'nothing is cleared for a value no browser could hold');
});

test('wiring: it is on before the app starts, and only display copies can match', () => {
  assert.match(readFileSync(new URL('../src/entry.jsx', import.meta.url), 'utf8'), /\ninstallStorageRoom\(\);\n[\s\S]*import\('\.\/main\.jsx'\)/);
  const shared = readFileSync(new URL('../src/viewerShared.js', import.meta.url), 'utf8');
  assert.ok(shared.includes(`const cloudRenderCacheKey = (pdfId) => \`${RENDER_COPY_PREFIX}\${pdfId}\``));
});
