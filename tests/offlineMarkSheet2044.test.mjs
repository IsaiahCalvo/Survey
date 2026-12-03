// #2044: a mark drawn on one device that another device had not seen when it
// changed the pages kept its old page number: it showed on the wrong sheet,
// or on none. The device that drew it notes its sheet and, when a page list
// arrives, moves it to that sheet, or puts a deleted sheet back with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  planSheetFixes, readSheetNotes, sheetKeys, sheetMoveSaves, sheetNote, writeSheetNotes,
} from '../src/utils/pageRecordsMarkSheets.js';

const base = (n) => Array.from({ length: n }, (_, i) => ({ src: i + 1, rot: 0, blank: null }));
const box = (id) => ({ type: 'rect', data: { id } });
const without = (pages, ...srcs) => pages.filter((p) => !srcs.includes(p.src));

function applyPlan(byPage, plan) {
  const next = { ...byPage };
  for (const { page, objects } of sheetMoveSaves(byPage, plan.moves)) next[page] = { objects };
  return next;
}

test('keys tell sheets apart: base page and copy, blanks by order', () => {
  assert.deepEqual(sheetKeys([{ src: 2 }, { src: 1 }, { src: 2 }, { src: null, blank: { width: 1, height: 1 } }]), ['s:2:0', 's:1:0', 's:2:1', 'b:0']);
});

test('case 1: drawn offline on page 2, page 1 deleted elsewhere: it stays on its sheet, now page 1', () => {
  const before = base(4);
  const notes = { m1: sheetNote(before, 2) };
  const after = without(before, 1);
  // The deleting device moved every mark it knew; this one kept page 2.
  const byPage = { 1: { objects: [box('old2')] }, 2: { objects: [box('old3'), box('m1')] }, 3: { objects: [] } };
  const plan = planSheetFixes({ pages: after, byPage, notes });
  assert.deepEqual(plan.moves, { m1: { from: 2, to: 1 } });
  assert.deepEqual(plan.restores, []);
  const moved = applyPlan(byPage, plan);
  assert.deepEqual(moved[1].objects.map((o) => o.data.id), ['old2', 'm1']);
  assert.deepEqual(moved[2].objects.map((o) => o.data.id), ['old3']);
  // Run again: nothing more moves.
  assert.deepEqual(planSheetFixes({ pages: after, byPage: moved, notes: plan.notes }).moves, {});
});

test('case 2: drawn offline on page 4, page 1 or 3 deleted elsewhere: it shows on page 3, not lost', () => {
  for (const gone of [1, 3]) {
    const before = base(4);
    const notes = { m4: sheetNote(before, 4) };
    const after = without(before, gone);
    const byPage = { 4: { objects: [box('m4')] } };
    const plan = planSheetFixes({ pages: after, byPage, notes });
    assert.deepEqual(plan.moves, { m4: { from: 4, to: 3 } }, `page ${gone} deleted`);
    const moved = applyPlan(byPage, plan);
    assert.deepEqual(moved[3].objects.map((o) => o.data.id), ['m4']);
    assert.deepEqual(moved[4].objects, []);
  }
});

test('case 3: a mark added on a page another device deleted meanwhile: the page comes back with it', () => {
  const before = base(4);
  const notes = { b1: sheetNote(before, 2) };
  const after = without(before, 2);
  // The deleting device moved old pages 3 and 4 to 2 and 3; the new mark
  // kept number 2.
  const byPage = { 1: { objects: [box('old1')] }, 2: { objects: [box('old3'), box('b1')] }, 3: { objects: [box('old4')] } };
  const plan = planSheetFixes({ pages: after, byPage, notes });
  assert.deepEqual(plan.restores, [{ afterPage: 1, record: { src: 2, rot: 0, blank: null } }]);
  assert.deepEqual(plan.pages.map((p) => p.src), [1, 2, 3, 4]);
  assert.deepEqual(plan.moves, {}, 'nothing moves until the page is back');
  // The put-back is a page change: every mark after page 1 shifts down one.
  const shifted = { 1: byPage[1], 3: byPage[2], 4: byPage[3] };
  const again = planSheetFixes({ pages: plan.pages, byPage: shifted, notes: plan.notes });
  assert.deepEqual(again.restores, []);
  assert.deepEqual(again.moves, { b1: { from: 3, to: 2 } });
  const moved = applyPlan(shifted, again);
  assert.deepEqual(moved[2].objects.map((o) => o.data.id), ['b1']);
  assert.deepEqual(moved[3].objects.map((o) => o.data.id), ['old3']);
  assert.deepEqual(moved[4].objects.map((o) => o.data.id), ['old4']);
});

test('a mark the other device saw and moved is not moved twice', () => {
  const before = base(3);
  const notes = { seen: sheetNote(before, 3) };
  const after = without(before, 1);
  const byPage = { 2: { objects: [box('seen')] } };
  assert.deepEqual(planSheetFixes({ pages: after, byPage, notes }).moves, {});
});

test('notes for marks that are gone are dropped', () => {
  const notes = { gone: sheetNote(base(2), 1) };
  assert.deepEqual(planSheetFixes({ pages: base(2), byPage: {}, notes }).notes, {});
});

test('notes are kept per document on this device', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  writeSheetNotes('doc-1', { a: sheetNote(base(2), 2, 1000) }, { storage });
  assert.equal(readSheetNotes('doc-1', { storage, now: 2000 }).a.key, 's:2:0');
  assert.deepEqual(readSheetNotes('doc-2', { storage, now: 2000 }), {});
  assert.deepEqual(readSheetNotes('doc-1', { storage, now: 1000 + 31 * 24 * 3600 * 1000 }), {});
});

test('PDFViewer notes new marks and keeps them with their sheet when a page list arrives', () => {
  const src = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  assert.match(src, /if \(noteSheets && made\.length\) noteSheets\(pageNumber, made\);/);
  assert.match(src, /noteMarkSheetsRef\.current = \(pageNumber, ids\) => \{/);
  assert.match(src, /if \(merged\) writePageRecords\(\);\n\s+keepMarksWithSheets\(\);\n\s+if \(sameAsShown\) return;/);
  assert.match(src, /source: 'page-records:keep-sheet', checkpointPolicy: 'skip'/);
  assert.match(src, /await restoreSheetRef\.current\?\.\(step\.record, step\.afterPage\)/);
  const ops = readFileSync(new URL('../src/hooks/usePageOperations.js', import.meta.url), 'utf8');
  assert.match(ops, /\{ type: 'restore', afterPage: Math\.max\(0, Number\(afterPage\) \|\| 0\), entry, from: \{\}, fromPage: 1 \}/);
});
