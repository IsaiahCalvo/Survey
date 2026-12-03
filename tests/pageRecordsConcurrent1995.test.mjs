// #1995: two devices change the page list of one document at the same time
// (Nightly 'page-records'). The shared document keeps one list; the device
// whose list was dropped merges its change back in when that is safe, or
// says the changes clash. Never a silent loss.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Y from 'yjs';
import {
  PAGE_RECORDS_META_KEY,
  mergeConcurrentPageRecords,
  newPageRecordsRev,
  pageRecordsValue,
  resolveIncomingPageRecords,
} from '../src/utils/pageRecords.js';

const P = (src, rot = 0) => ({ src, rot, blank: null });
const BLANK = { src: null, rot: 0, blank: { width: 612, height: 792 } };
const strip = (pages) => pages.map((p) => ({ src: p.src, rot: p.rot, blank: p.blank }));

// One window, as PDFViewer runs it: a page change saves the list with its
// parent; a list from the shared document goes through
// resolveIncomingPageRecords, and a merged list is saved again.
function makeWindow(clientID, base) {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  const meta = doc.getMap('meta');
  const w = { doc, shown: base, shared: { rev: null, pages: null }, mine: { revs: new Map(), last: null }, conflicts: 0 };
  w.save = (pagesBefore = null) => {
    if (w.mine.revs.size === 0 && pagesBefore) w.shared = { ...w.shared, pages: pagesBefore };
    const rev = newPageRecordsRev();
    const parent = w.mine.last || w.shared.rev;
    w.mine = { revs: new Map([...w.mine.revs, [rev, w.shown]]), last: rev };
    doc.transact(() => {
      meta.set(PAGE_RECORDS_META_KEY, pageRecordsValue({ writer: String(clientID), sha: 'abc', pages: w.shown, rev, parent }));
    }, 'local');
  };
  w.change = (pages) => { const before = w.shown; w.shown = pages; w.save(before); };
  meta.observe((event) => {
    if (!event.keysChanged.has(PAGE_RECORDS_META_KEY)) return;
    const arrival = resolveIncomingPageRecords({ value: meta.get(PAGE_RECORDS_META_KEY), shared: w.shared, mine: w.mine });
    if (!arrival || arrival.ignore) return;
    if (arrival.conflict) w.conflicts += 1;
    w.shared = arrival.shared;
    w.mine = arrival.mine;
    w.shown = arrival.pages;
    if (arrival.merged) w.save();
  });
  return w;
}

function sync(a, b) {
  for (let i = 0; i < 4; i += 1) {
    Y.applyUpdate(b.doc, Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)), 'remote');
    Y.applyUpdate(a.doc, Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc)), 'remote');
  }
}

const stored = (w) => strip(w.doc.getMap('meta').get(PAGE_RECORDS_META_KEY).pages);

for (const [aId, bId] of [[1, 2], [2, 1]]) {
  test(`the reported case: A moves sheet 2 first while B adds a blank page; both are kept (client ids ${aId}/${bId})`, () => {
    const base = [P(1), P(2)];
    const a = makeWindow(aId, base);
    const b = makeWindow(bId, base);
    a.change([P(2), P(1)]);
    b.change([P(1), P(2), BLANK]);
    sync(a, b);
    const want = strip([P(2), P(1), BLANK]);
    assert.deepEqual(strip(a.shown), want);
    assert.deepEqual(strip(b.shown), want);
    assert.deepEqual(stored(a), want);
    assert.deepEqual(stored(b), want);
    // A drew on its page 1 (original sheet 2): page 1 is still sheet 2.
    assert.equal(a.shown[0].src, 2);
    assert.equal(a.conflicts + b.conflicts, 0);
  });

  test(`a clash is said, never silent, and both end on the same list (client ids ${aId}/${bId})`, () => {
    const base = [P(1), P(2), P(3)];
    const a = makeWindow(aId, base);
    const b = makeWindow(bId, base);
    a.change([P(2), P(3)]);              // delete sheet 1
    b.change([P(3), P(1), P(2)]);        // move sheet 3 first
    sync(a, b);
    assert.deepEqual(strip(a.shown), strip(b.shown));
    assert.deepEqual(stored(a), stored(b));
    assert.equal(a.conflicts + b.conflicts, 1, 'the device whose change was dropped says so');
  });
}

test('turns on different pages both stay', () => {
  const base = [P(1), P(2)];
  const a = makeWindow(1, base);
  const b = makeWindow(2, base);
  a.change([P(1, 90), P(2)]);
  b.change([P(1), P(2, 180)]);
  sync(a, b);
  assert.deepEqual(strip(a.shown), strip([P(1, 90), P(2, 180)]));
  assert.deepEqual(strip(b.shown), strip(a.shown));
});

test('one change after another (not at the same time) is no clash', () => {
  const base = [P(1), P(2)];
  const a = makeWindow(1, base);
  const b = makeWindow(2, base);
  a.change([P(2), P(1)]);
  sync(a, b);
  b.change([P(2), P(1), BLANK]);
  a.change([P(2, 90), P(1)]);
  sync(a, b);
  assert.equal(a.conflicts + b.conflicts, 0);
  assert.deepEqual(strip(a.shown), strip([P(2, 90), P(1), BLANK]));
  assert.deepEqual(strip(b.shown), strip(a.shown));
});

test('merge rules', () => {
  const parent = [P(1), P(2)];
  assert.deepEqual(mergeConcurrentPageRecords({ parent, mine: [P(2), P(1)], theirs: [P(1), P(2), BLANK] }).pages.map((p) => p.src), [2, 1, null]);
  assert.deepEqual(mergeConcurrentPageRecords({ parent, mine: [P(1), P(2), BLANK], theirs: [P(2), P(1)] }).pages.map((p) => p.src), [2, 1, null]);
  assert.equal(mergeConcurrentPageRecords({ parent, mine: [P(2), P(1)], theirs: [P(2), P(1)] }).same, true);
  // Both added pages at the end: marks on them would collide.
  assert.equal(mergeConcurrentPageRecords({ parent, mine: [...parent, BLANK], theirs: [...parent, P(1)] }).conflict, true);
  // The same page turned two ways.
  assert.equal(mergeConcurrentPageRecords({ parent, mine: [P(1, 90), P(2)], theirs: [P(1, 270), P(2)] }).conflict, true);
  // Unknown parent: never guessed.
  assert.equal(mergeConcurrentPageRecords({ parent: null, mine: [P(1)], theirs: [P(2)] }).conflict, true);
});

test('PDFViewer saves each list with its parent and sends arrivals through the merge', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const arrival = resolveIncomingPageRecords\(\{ value, shared: rec\.shared, mine: rec\.mine, initial \}\);/);
  assert.match(viewer, /if \(merged\) writePageRecords\(\);/);
  assert.match(viewer, /const parent = rec\.mine\.last \|\| rec\.shared\.rev;/);
  assert.match(viewer, /rev,\n\s+parent,\n\s+\}\), 'local'\);/);
  assert.match(viewer, /The pages were changed on another device at the same time/);
});
