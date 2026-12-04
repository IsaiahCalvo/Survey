// #2044: a mark drawn on one device that another device had not seen when it
// changed the pages kept its old page number: it showed on the wrong sheet,
// or on none. The device that drew it notes its sheet and, when a page list
// arrives, moves it to that sheet, or puts a deleted sheet back with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applySheetMoveSaves, applySheetMovesToPageState, planSheetFixes, readSheetNotes, sheetKeys, sheetMoveSaves, sheetNote, writeSheetNotes,
} from '../src/utils/pageRecordsMarkSheets.js';

import {
  identifyPageRecords, mergeConcurrentPageRecords, normalizePageRecords, pageRecordsValue,
} from '../src/utils/pageRecords.js';
import { applyPageViewOperation, pageViewFromRecords, pageViewRecords } from '../src/utils/pageViewDocument.js';
import { transformPageState } from '../src/utils/pageAnnotationReindex.js';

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
  assert.deepEqual(plan.restores, [{ afterPage: 3, record: { src: 2, rot: 0, blank: null } }]);
  assert.deepEqual(plan.pages.map((p) => p.src), [1, 3, 4, 2]);
  assert.deepEqual(plan.moves, {}, 'restore before moving onto the missing page');
  const again = planSheetFixes({ pages: plan.pages, byPage, notes: plan.notes });
  assert.deepEqual(again.restores, []);
  assert.deepEqual(again.moves, { b1: { from: 2, to: 4 } });
  const moved = applyPlan(byPage, again);
  assert.deepEqual(moved[4].objects.map((o) => o.data.id), ['b1']);
  assert.deepEqual(moved[2].objects.map((o) => o.data.id), ['old3']);
  assert.deepEqual(moved[3].objects.map((o) => o.data.id), ['old4']);
});

test('a mark the other device saw and moved is not moved twice', () => {
  const before = base(3);
  const notes = { seen: sheetNote(before, 3) };
  const after = without(before, 1);
  const byPage = { 2: { objects: [box('seen')] } };
  assert.deepEqual(planSheetFixes({ pages: after, byPage, notes }).moves, {});
});

test('a missing mark is left alone, and its note still works if sync delivers it later', () => {
  const notes = { late: sheetNote(base(2), 1) };
  const pages = without(base(2), 1);
  const pending = planSheetFixes({ pages, byPage: {}, notes });
  assert.deepEqual(pending.restores, []);
  assert.deepEqual(pending.notes, notes);
  const arrived = planSheetFixes({ pages, byPage: { 1: { objects: [box('late')] } }, notes: pending.notes });
  assert.deepEqual(arrived.restores.map(({ record }) => record.src), [1]);
});

test('notes are kept per document on this device', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  writeSheetNotes('doc-1', { a: sheetNote(base(2), 2, 1000) }, { storage });
  assert.equal(readSheetNotes('doc-1', { storage, now: 2000 }).a.key, 's:2:0');
  assert.deepEqual(readSheetNotes('doc-2', { storage, now: 2000 }), {});
  assert.deepEqual(readSheetNotes('doc-1', { storage, now: 1000 + 31 * 24 * 3600 * 1000 }), {});
});

test('PDFViewer repairs after render and avoids replacing sheet notes during repair', () => {
  const src = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  const hook = readFileSync(new URL('../src/hooks/usePageOperations.js', import.meta.url), 'utf8');
  assert.match(hook, /type: 'restore', afterPage, entry: record, appendOnly: true/);
  assert.match(src, /applySheetMovesToPageState\(next, fix\.moves\)/);
  assert.match(src, /if \(noteSheets && made\.length\) noteSheets\(pageNumber, made\);/);
  assert.match(src, /if \(merged\) writePageRecords\(\);[\s\S]{0,350}keepSheetsRequestRef\.current =/);
  assert.match(src, /if \(keepSheetsRequestRef\.current !== request\) return;/);
  assert.match(src, /return \(\) => clearTimeout\(timer\);\n\s+\}, \[keepSheetsTick, pdfDoc, annotationsByPage/);
  assert.match(src, /source: 'page-records:keep-sheet', action: 'move-to-page', applyWithoutOwnedStep: true, skipHistory: true/);
  assert.match(src, /replaceSheet \? ids : ids\.filter\(\(id\) => !notes\[id\]\)/);
  assert.match(src, /noteMarkSheetsRef\.current\?\.\(to, movedIds, true\);/);
});

test('tester on PR 2048: moving in one update leaves each mark on exactly one page', () => {
  // Case 2a: drawn offline on page 4 of 4, page 1 deleted elsewhere. The
  // store moved the other device's marks; this one still says page 4.
  const pages = without(base(4), 1);
  const notes = { m: sheetNote(base(4), 4) };
  const byPage = { 1: { objects: [box('a')] }, 2: { objects: [box('b')] }, 4: { objects: [box('m')] } };
  const plan = planSheetFixes({ pages, byPage, notes });
  assert.deepEqual(plan.moves, { m: { from: 4, to: 3 } });
  const next = { ...byPage };
  for (const { page, objects } of sheetMoveSaves(byPage, plan.moves)) next[page] = { ...(byPage[page] || {}), objects };
  const where = Object.entries(next).flatMap(([page, v]) => (v.objects || []).map((o) => [o.data.id, Number(page)]));
  assert.deepEqual(where.filter(([id]) => id === 'm'), [['m', 3]]);
  assert.deepEqual(where.filter(([id]) => id !== 'm').sort(), [['a', 1], ['b', 2]]);
  // Planned again on the moved marks: nothing left to do, so the runs stop.
  assert.deepEqual(planSheetFixes({ pages, byPage: next, notes: plan.notes }).moves, {});
});


test('identical blank sheets and copies keep distinct ids through move, delete, rotate and reload', () => {
  const doc = { numPages: 3 };
  const addBlank = (afterPage, sheetId) => ({ type: 'insert', afterPage, sheetId });
  let view = applyPageViewOperation(doc, { type: 'batch', operations: [
    addBlank(1, 'blank-a'),
    addBlank(2, 'blank-b'),
    { type: 'duplicate', page: 1, afterPage: 3, sheetId: 'copy-a' },
    { type: 'duplicate', page: 1, afterPage: 4, sheetId: 'copy-b' },
  ] });
  const prior = pageViewRecords(view);
  const notes = { blank: sheetNote(prior, 3), copy: sheetNote(prior, 5) };
  view = applyPageViewOperation(view, { type: 'batch', operations: [
    { type: 'delete', page: 2 },
    { type: 'delete', page: 3 },
    { type: 'move', from: 3, to: 1 },
    { type: 'rotate', page: 2, delta: 90 },
    addBlank(0, 'blank-c'),
  ] });
  const value = pageRecordsValue({ writer: 'peer', sha: 'hash', pages: pageViewRecords(view) });
  const reloaded = pageViewFromRecords(doc, normalizePageRecords(value).pages);
  const pages = pageViewRecords(reloaded);
  assert.deepEqual(sheetKeys(pages), ['id:blank-c', 'id:copy-b', 's:1:0', 'id:blank-b', 's:2:0', 's:3:0']);
  const byPage = { 3: { objects: [box('blank')] }, 5: { objects: [box('copy')] } };
  const plan = planSheetFixes({ pages, byPage, notes });
  assert.deepEqual(plan.restores, []);
  assert.deepEqual(plan.moves, { blank: { from: 3, to: 4 }, copy: { from: 5, to: 2 } });
});

test('legacy records get repeatable ids before an edit, and those ids survive the new order', () => {
  const blank = { src: null, rot: 0, blank: { width: 100, height: 100 } };
  const [one, two] = base(2);
  const legacy = [one, blank, one, blank, two];
  const identified = identifyPageRecords(legacy);
  assert.deepEqual(identifyPageRecords(legacy), identified);
  assert.deepEqual(sheetKeys(identified), ['s:1:0', 'id:legacy:blank:0', 'id:legacy:copy:1:1', 'id:legacy:blank:1', 's:2:0']);
  const reordered = [identified[2], identified[3], two, identified[1]];
  assert.deepEqual(identifyPageRecords(reordered), reordered);
});

test('two deleted sheets are recovered in one batch after a reorder and insert, with no duplicate marks', () => {
  const before = base(5);
  const blank = { src: null, rot: 0, blank: { width: 300, height: 250 }, sheetId: 'inserted' };
  const after = [before[4], blank, before[0]];
  const notes = { two: sheetNote(before, 2), alsoTwo: sheetNote(before, 2), four: sheetNote(before, 4) };
  const byPage = {
    1: { objects: [box('known-five')] },
    2: { objects: [box('two'), box('alsoTwo')] },
    3: { objects: [box('known-one')] },
    4: { objects: [box('two'), { type: 'rect', data: { id: 'four', pageNumber: 4 } }] },
  };
  const plan = planSheetFixes({ pages: after, byPage, notes });
  assert.deepEqual(plan.restores.map(({ record, afterPage }) => [record.src, afterPage]), [[2, 3], [4, 4]]);
  const operation = {
    type: 'batch',
    operations: plan.restores.map(({ record, afterPage }) => ({
      type: 'restore', entry: record, afterPage, appendOnly: true,
    })),
  };
  const state = transformPageState({ annotationsByPage: byPage }, operation);
  const doc = pageViewFromRecords({ numPages: 5 }, after);
  const pages = pageViewRecords(applyPageViewOperation(doc, operation));
  assert.deepEqual(pages, plan.pages);
  const done = planSheetFixes({ pages, byPage: state.annotationsByPage, notes });
  const result = applySheetMoveSaves(state.annotationsByPage, done.moves);
  assert.deepEqual(result[1].objects, [box('known-five')]);
  assert.deepEqual(result[3].objects, [box('known-one')]);
  assert.deepEqual(result[4].objects.map((o) => o.data.id).sort(), ['alsoTwo', 'two']);
  assert.deepEqual(result[5].objects, [{ type: 'rect', data: { id: 'four', pageNumber: 5 } }]);
  assert.deepEqual(Object.values(result).flatMap((page) => page.objects).filter((o) => o.data.id === 'two'), [box('two')]);
  const repeated = planSheetFixes({ pages, byPage: result, notes });
  assert.deepEqual(repeated.restores, []);
  assert.equal(applySheetMoveSaves(result, repeated.moves), result);
});

test('a deleted marked blank and copy come back with the exact identities and blank dimensions', () => {
  const [one, two] = base(2);
  const copy = { ...one, sheetId: 'copy' };
  const blank = { src: null, rot: 90, blank: { width: 300, height: 250, paper: 'engineering' }, sheetId: 'blank' };
  const before = [one, copy, blank, two];
  const pages = [two, one];
  const notes = { copy: sheetNote(before, 2), blank: sheetNote(before, 3) };
  const byPage = { 2: { objects: [box('copy')] }, 3: { objects: [box('blank')] } };
  const plan = planSheetFixes({ pages, byPage, notes });
  assert.deepEqual(plan.restores.map(({ record }) => record), [copy, blank]);
  assert.deepEqual(plan.pages, [two, one, copy, blank]);
  const fixes = planSheetFixes({ pages: plan.pages, byPage, notes });
  assert.deepEqual(fixes.moves, { copy: { from: 2, to: 3 }, blank: { from: 3, to: 4 } });
});


test('merging an append and an equally long replacement never adds the same recovered sheet twice', () => {
  const [one, two, three] = base(3);
  const blank = { src: null, rot: 0, blank: { width: 300, height: 250 }, sheetId: 'returned-blank' };
  for (const recovered of [two, blank]) {
    const parent = [one, three];
    const append = [one, three, recovered];
    const replace = [one, recovered];
    assert.deepEqual(mergeConcurrentPageRecords({ parent, mine: replace, theirs: append }), { pages: replace });
    assert.deepEqual(mergeConcurrentPageRecords({ parent, mine: append, theirs: replace }), { same: true });
  }
});

test('a put-back append keeps unrelated page metadata and moves only the noted annotation', () => {
  const [one, two, three] = base(3);
  const pages = [one, three];
  const notes = { recovered: sheetNote([one, two, three], 2) };
  const mark = { ...box('recovered'), pageNumber: 2 };
  const state = {
    annotationsByPage: { 2: { objects: [mark] }, 4: { objects: [box('unrelated')] } },
    annotations: { recovered: mark, unrelated: { pageNumber: 4 } },
    surveyMarkers: { linked: { annotationId: 'recovered', pageNumber: 2 }, unrelated: { pageNumber: 4 } },
    pageNames: { 2: 'Sheet three', 4: 'Pending name' },
    bookmarks: [{ pageIds: [2, 4], children: [{ targetPage: 4 }] }],
  };
  const plan = planSheetFixes({ pages, byPage: state.annotationsByPage, notes });
  const [restore] = plan.restores;
  const operation = { type: 'restore', appendOnly: true, afterPage: restore.afterPage, entry: restore.record };
  const view = pageViewFromRecords({ numPages: 3 }, pages);
  assert.deepEqual(pageViewRecords(applyPageViewOperation(view, operation)), plan.pages);
  const appended = transformPageState(state, operation);
  assert.equal(appended, state);
  assert.throws(() => applyPageViewOperation(view, { ...operation, afterPage: 1 }), /must be appended/);

  const moves = planSheetFixes({ pages: plan.pages, byPage: appended.annotationsByPage, notes }).moves;
  const moved = applySheetMovesToPageState(appended, moves);
  assert.deepEqual(moved.annotationsByPage[2].objects, []);
  assert.deepEqual(moved.annotationsByPage[3].objects, [{ ...mark, pageNumber: 3 }]);
  assert.equal(moved.annotations.recovered.pageNumber, 3);
  assert.equal(moved.annotations.unrelated, state.annotations.unrelated);
  assert.equal(moved.annotationsByPage[4], state.annotationsByPage[4]);
  assert.equal(moved.surveyMarkers.linked.pageNumber, 3);
  assert.equal(moved.surveyMarkers.unrelated, state.surveyMarkers.unrelated);
  assert.equal(moved.pageNames, state.pageNames);
  assert.equal(moved.bookmarks, state.bookmarks);
});

test('merging untagged blanks deduplicates overlap and keeps additional blank occurrences', () => {
  const [one, two, three] = base(3);
  const blank = { src: null, rot: 0, blank: { width: 300, height: 250 } };
  const differentBlank = { ...blank, blank: { ...blank.blank, paper: 'engineering' } };
  const parent = [one, two, three];
  const replace = [one, three, blank];
  const append = [...parent, blank];
  assert.deepEqual(mergeConcurrentPageRecords({ parent, mine: replace, theirs: append }), { pages: replace });
  assert.deepEqual(mergeConcurrentPageRecords({ parent, mine: append, theirs: replace }), { same: true });
  assert.deepEqual(mergeConcurrentPageRecords({ parent, mine: replace, theirs: [...append, blank, differentBlank] }), {
    pages: [...replace, blank, differentBlank],
  });
  const withBlank = [one, blank, three];
  const withTurn = [one, blank, { ...three, rot: 90 }];
  assert.deepEqual(mergeConcurrentPageRecords({ parent: withBlank, mine: withTurn, theirs: [...withBlank, blank] }), {
    pages: [...withTurn, blank],
  });
});

test('second untagged copy and blank notes follow the full list, including after IDs are assigned', () => {
  const [one, two] = base(2);
  const firstBlank = { src: null, rot: 0, blank: { width: 300, height: 250 } };
  const secondBlank = { ...firstBlank, blank: { width: 250, height: 300 } };
  const before = [one, firstBlank, one, secondBlank, two];
  const notes = { copy: sheetNote(before, 3), blank: sheetNote(before, 4) };
  assert.deepEqual([notes.copy.key, notes.blank.key], ['s:1:1', 'b:1']);
  const byPage = { 3: { objects: [box('copy')] }, 4: { objects: [box('blank')] } };
  const reordered = [two, one, firstBlank, one, secondBlank];
  for (const pages of [reordered, identifyPageRecords(reordered)]) {
    const plan = planSheetFixes({ pages, byPage, notes });
    assert.deepEqual(plan.restores, []);
    assert.deepEqual(plan.moves, { copy: { from: 3, to: 4 }, blank: { from: 4, to: 5 } });
  }

  const remaining = [one, firstBlank, two];
  const plan = planSheetFixes({ pages: remaining, byPage, notes });
  assert.deepEqual(plan.restores.map(({ afterPage, record }) => [afterPage, record.src, record.blank]), [
    [3, 1, null], [4, null, secondBlank.blank],
  ]);
  for (const pages of [plan.pages, identifyPageRecords(plan.pages)]) {
    const fixed = planSheetFixes({ pages, byPage, notes });
    assert.deepEqual(fixed.restores, []);
    assert.deepEqual(fixed.moves, { copy: { from: 3, to: 4 }, blank: { from: 4, to: 5 } });
  }
});

test('assigning IDs to a mixed legacy list keeps a recovered blank distinct from the untagged blank', () => {
  const blank = { src: null, rot: 0, blank: { width: 300, height: 250 } };
  const recovered = identifyPageRecords([blank])[0];
  assert.deepEqual(sheetKeys(identifyPageRecords([blank, recovered])), [
    'id:legacy:blank:1', 'id:legacy:blank:0',
  ]);
});
