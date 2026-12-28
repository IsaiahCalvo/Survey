// KAL-1028 (GitHub #2801): the display copies of cloud documents' marks filled
// the browser's 10 MB, and every other write then failed. A full store now
// clears the oldest display copies whose marks the document's own store holds,
// and nothing else: every other key, and a copy no store has caught up with,
// can be the only copy of offline, signed-out or not yet sent work.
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

const { checkOldRenderCopies } = await import('../src/services/renderCopyCheck.js');
const { RENDER_COPY_PREFIX, RENDER_COPIES_MAX_CHARS, installStorageRoom, listRenderCopies, trimRenderCopies } = await import('../src/utils/renderCopyRoom.js');
const {
  loadCloudRenderAnnotationsByPage, loadAnnotationsByPage, loadSurveyMarkers,
  saveAnnotationsByPage, saveCallouts, saveCloudRenderAnnotationsByPage, savePDFData, saveSurveyMarkers,
} = await import('../src/viewerShared.js');

const store = globalThis.localStorage;
const isCopy = (key) => key.startsWith(RENDER_COPY_PREFIX);
const work = () => store.snapshot((key) => !isCopy(key));
const copyIds = () => listRenderCopies(store).filter(({ cleared }) => !cleared).map(({ pdfId }) => pdfId);
const meta = (pdfId, settled = true) => ({ documentId: `doc-${pdfId}`, cutoverTs: null, settled });
const marks = (pages, chars, tag = 'm') => Object.fromEntries(Array.from({ length: pages }, (_, p) => [
  String(p + 1), { objects: [{ id: `${tag}-${p}`, path: 'x'.repeat(Math.floor(chars / pages)) }] },
]));
let day = 0;
// A copy as an earlier visit left it.
function oldCopy(pdfId, pages, chars, facts = { settled: true }) {
  day += 1;
  const index = {};
  for (let p = 1; p <= pages; p += 1) {
    index[p] = 'gen1';
    nativeSetItem.call(store, `${RENDER_COPY_PREFIX}${pdfId}#${p}`, `gen1 1.a.b\n${JSON.stringify({ objects: [{ id: `${pdfId}-${p}`, path: 'y'.repeat(Math.floor(chars / pages)) }] })}`);
  }
  nativeSetItem.call(store, `${RENDER_COPY_PREFIX}${pdfId}`, JSON.stringify({
    version: 2, savedAt: new Date(Date.UTC(2026, 10, day)).toISOString(), documentId: `doc-${pdfId}`, cutoverTs: null, ...facts, pages: index,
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
function fillStore({ copies = 7, chars = 700_000, facts } = {}) {
  store.clear();
  for (const [key, value] of Object.entries(ONLY_COPIES)) nativeSetItem.call(store, key, value);
  for (let i = 1; i <= copies; i += 1) oldCopy(`Old ${i}.pdf-${i}`, 100, chars, facts);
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
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Set #1.pdf-1', meta('Set #1.pdf-1')), {}, 'a cleared one paints from the server, not in part');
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
  assert.deepEqual(loadCloudRenderAnnotationsByPage('A.pdf-1', meta('A.pdf-1')), {});
  save('A.pdf-1', a);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('A.pdf-1', meta('A.pdf-1')), a);
});

test('an open document whose copy was cleared for work is kept again once it is opened again', () => {
  store.clear();
  const pages = marks(10, 1_000_000, 'open');
  const save = (next) => { saveCloudRenderAnnotationsByPage('Open.pdf-1', meta('Open.pdf-1'), next); mock.timers.tick(1600); };
  save(pages);
  store.setItem('big work', 'w'.repeat(5_000_000));
  assert.deepEqual(copyIds(), [], 'the work went first');
  store.removeItem('big work');
  const edited = { ...pages, 3: { objects: [{ id: 'new' }] } };
  save(edited);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Open.pdf-1', meta('Open.pdf-1')), {}, 'never a part of it');
  save(edited);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Open.pdf-1', meta('Open.pdf-1')), edited);
});

test('a document open here goes after the ones that are not, however old its copy', () => {
  store.clear();
  saveCloudRenderAnnotationsByPage('Open now.pdf-1', meta('Open now.pdf-1'), marks(4, 400_000));
  mock.timers.tick(1600);
  oldCopy('Closed.pdf-1', 4, 4_500_000);
  store.setItem('work', 'w'.repeat(600_000));
  assert.deepEqual(copyIds(), ['Open now.pdf-1']);
});

test('a copy cleared for work half way through its own slow write leaves no part behind', () => {
  store.clear();
  const idle = [];
  globalThis.requestIdleCallback = (callback) => { idle.push(callback); return idle.length; };
  const realNow = performance.now;
  let now = 0;
  performance.now = () => { now += 3; return now; };
  try {
    for (const settled of [true, false]) {
      const pdfId = `Slow ${settled}.pdf-1`;
      const pages = marks(12, 1_200_000, 'slow');
      saveCloudRenderAnnotationsByPage(pdfId, meta(pdfId, settled), pages);
      mock.timers.tick(1600);
      idle.shift()({ timeRemaining: () => 9 });
      assert.ok(idle.length, 'more to write');
      const work = () => store.setItem('big work', 'w'.repeat(5_200_000));
      if (settled) work();
      else assert.throws(work, { name: 'QuotaExceededError' }, 'marks no store holds yet are not cleared half written');
      store.removeItem('big work');
      while (idle.length) idle.shift()({ timeRemaining: () => 9 });
      assert.deepEqual(copyIds(), settled ? [] : [pdfId]);
      if (!settled) assert.deepEqual(loadCloudRenderAnnotationsByPage(pdfId, meta(pdfId)), pages);
    }
  } finally {
    performance.now = realNow;
    delete globalThis.requestIdleCallback;
  }
});

test('marks drawn before the document\'s store opened are never cleared, and are written even after a clear', () => {
  store.clear();
  const early = { 1: { objects: [{ id: 'drawn-early' }] } };
  saveCloudRenderAnnotationsByPage('Early.pdf-1', meta('Early.pdf-1', false), early);
  mock.timers.tick(1600);
  for (let i = 1; i <= 7; i += 1) oldCopy(`Newer ${i}.pdf-1`, 10, 700_000);
  store.setItem('work', 'w'.repeat(4_900_000));
  trimRenderCopies(store, null, 0);
  assert.deepEqual(copyIds(), ['Early.pdf-1']);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Early.pdf-1', meta('Early.pdf-1')), early);

  // Settled, cleared for room, then an early mark on the next look at it.
  store.clear();
  saveCloudRenderAnnotationsByPage('Again.pdf-1', meta('Again.pdf-1'), marks(2, 1000));
  mock.timers.tick(1600);
  trimRenderCopies(store, null, 0);
  assert.deepEqual(copyIds(), []);
  saveCloudRenderAnnotationsByPage('Again.pdf-1', meta('Again.pdf-1', false), early);
  mock.timers.tick(1600);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Again.pdf-1', meta('Again.pdf-1')), early);
});

test('a cleared copy does not let an old backup paint deleted marks', () => {
  store.clear();
  saveAnnotationsByPage('Cloud.pdf-1', { 1: { objects: [{ id: 'deleted-later' }] } }); // Cmd+S
  saveCloudRenderAnnotationsByPage('Cloud.pdf-1', meta('Cloud.pdf-1'), { 1: { objects: [] } });
  mock.timers.tick(1600);
  trimRenderCopies(store, null, 0);
  assert.deepEqual(copyIds(), []);
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Cloud.pdf-1', meta('Cloud.pdf-1')), {}, 'an empty copy, not none: the viewer falls back only on none');
});

test('Save on a cloud document whose work is safe does not cost any display copy', () => {
  fillStore();
  const before = store.snapshot();
  assert.equal(saveAnnotationsByPage('Cloud.pdf-1', marks(3, 900_000), { duplicate: true }), false);
  assert.deepEqual(store.snapshot(), before);
  assert.equal(saveAnnotationsByPage('Cloud.pdf-1', marks(3, 900_000)), true, 'work that is not safe elsewhere still gets the room');
});

test('a write that could not fit with every copy gone clears none', () => {
  store.clear();
  nativeSetItem.call(store, 'other work', 'w'.repeat(1_500_000));
  for (let i = 1; i <= 5; i += 1) oldCopy(`Old ${i}.pdf-${i}`, 10, 700_000);
  assert.equal(saveAnnotationsByPage('Local.pdf-1', marks(5, 4_500_000)), false);
  assert.equal(copyIds().length, 5);
});

test('copies from before this change are cleared only once the server says it holds their marks', async () => {
  fillStore({ facts: {} });
  store.removeItem('filler');
  oldCopy('Device.pdf-1', 1, 10, { documentId: 'device-1' });
  nativeSetItem.call(store, 'filler', 'z'.repeat(store.max - store.used() - 26));
  const before = store.snapshot();
  assert.throws(() => store.setItem('new', 'x'.repeat(1000)), { name: 'QuotaExceededError' });
  const asked = [];
  const client = (held, error = null) => ({
    from: (table) => ({ select: () => ({ in: (_column, ids) => ({
      limit: async () => { asked.push(table); return error ? { data: null, error } : { data: table === 'annotation_updates' ? ids.filter((id) => held(id)).map((document_id) => ({ document_id })) : [], error: null }; },
    }) }) }),
  });
  await checkOldRenderCopies({ client: client(() => true, new Error('offline')), storage: store });
  assert.deepEqual(store.snapshot(), before, 'no answer clears nothing');
  // The server knows all but the two oldest.
  await checkOldRenderCopies({ client: client((id) => { assert.doesNotMatch(id, /^device-/); return !/Old [12]\./.test(id); }), storage: store });
  assert.deepEqual(new Set(copyIds()), new Set(['Device.pdf-1', ...[1, 2, 5, 6, 7].map((i) => `Old ${i}.pdf-${i}`)]), 'under the limit, the unknown two untouched');
  for (const i of [1, 2]) for (const [key, value] of Object.entries(before)) if (key.includes(`Old ${i}.`)) assert.equal(store.getItem(key), value);
  store.setItem('new', 'x'.repeat(1000));
  assert.deepEqual(work(), { ...Object.fromEntries(Object.entries(before).filter(([key]) => !isCopy(key))), new: 'x'.repeat(1000) });
  store.removeItem('filler');
  for (const { pdfId } of listRenderCopies(store).filter((c) => /Old [3-7]\./.test(c.pdfId))) for (const key of Object.keys(store.snapshot(isCopy))) if (key.includes(pdfId)) store.removeItem(key);
  asked.length = 0;
  await checkOldRenderCopies({ client: client(() => true), storage: store });
  assert.deepEqual(asked, [], 'few old copies: the server is not asked');
});

test('two tabs: a copy another tab cleared is left alone, one it wrote again is kept up', () => {
  store.clear();
  const pages = marks(3, 3000, 'tab');
  const save = (next) => { saveCloudRenderAnnotationsByPage('Tabs.pdf-1', meta('Tabs.pdf-1'), next); mock.timers.tick(1600); };
  save(pages);
  const key = `${RENDER_COPY_PREFIX}Tabs.pdf-1`;
  const other = (newValue) => { store.removeItem(key); if (newValue) nativeSetItem.call(store, key, newValue); win.dispatchEvent(Object.assign(new Event('storage'), { key, newValue })); };
  const whole = store.getItem(key);
  other(JSON.stringify({ version: 2, documentId: 'doc-Tabs.pdf-1', cutoverTs: null, cleared: true, pages: {} }));
  save({ ...pages, 1: { objects: [] } });
  assert.deepEqual(copyIds(), []);
  other(whole);
  save({ ...pages, 1: { objects: [] } });
  assert.deepEqual(loadCloudRenderAnnotationsByPage('Tabs.pdf-1', meta('Tabs.pdf-1'))[1], { objects: [] });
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
  const early = new Map();
  let refused = 0;
  for (let i = 0; i < 4000; i += 1) {
    if (random(2)) {
      const doc = random(30);
      const key = `${RENDER_COPY_PREFIX}Doc ${doc}.pdf-1${random(4) ? `#${random(9)}` : ''}`;
      // Every fifth document's store has not caught up with its copy.
      const settled = doc % 5 ? '"settled":true,' : '';
      const value = `{"savedAt":"2026-12-${10 + random(18)}T00:00:00Z","documentId":"d${doc}",${settled}"pages":{}}${'c'.repeat(random(400))}`;
      try { nativeSetItem.call(small, key, value); if (doc % 5 === 0 && small.getItem(key.replace(/#\d+$/, ''))) early.set(key, value); } catch { /* full */ }
    } else {
      const key = `annotationsByPage_File ${random(25)}.pdf-1`;
      const value = `${i}:${'w'.repeat(random(3000))}`;
      try { small.setItem(key, value); accepted.set(key, value); } catch (error) {
        assert.equal(error.name, 'QuotaExceededError');
        assert.deepEqual(listRenderCopies(small).filter((c) => c.settled), [], 'refused only once no copy it may clear is left');
        refused += 1;
      }
    }
  }
  assert.ok(accepted.size > 20 && refused > 0, `${accepted.size} kept, ${refused} refused`);
  assert.deepEqual(small.snapshot((key) => !isCopy(key)), Object.fromEntries(accepted));
  assert.ok(early.size > 0);
  for (const [key, value] of early) assert.equal(small.getItem(key), value, key);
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
