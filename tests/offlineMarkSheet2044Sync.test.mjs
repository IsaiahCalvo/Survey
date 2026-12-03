import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import {
  docToByPage, getMetaValue, setMetaValue, syncByPageToDoc,
} from '../src/services/annotationDocStore.js';
import {
  PAGE_RECORDS_META_KEY, pageRecordsValue, resolveIncomingPageRecords,
} from '../src/utils/pageRecords.js';
import { applySheetMoveSaves, planSheetFixes, sheetNote } from '../src/utils/pageRecordsMarkSheets.js';
import { transformPageState } from '../src/utils/pageAnnotationReindex.js';
import { applyPageViewOperation, pageViewFromRecords, pageViewRecords } from '../src/utils/pageViewDocument.js';

const base = { numPages: 4 };
const original = pageViewRecords(base);
const key = PAGE_RECORDS_META_KEY;
const mark = (id, pageNumber) => ({ type: 'rect', left: 20, top: 30, width: 40, height: 50, data: { id, pageNumber } });
const emptyMine = () => ({ revs: new Map(), last: null });
const sync = (from, to) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), 'remote');
const saveList = (doc, rev, parent, pages) => setMetaValue(doc, key, pageRecordsValue({
  writer: doc.clientID, sha: 'pdf-sha', pages, rev, parent,
}), 'local');

function putMark(doc, page, object) {
  const previous = docToByPage(doc);
  syncByPageToDoc(doc, { ...previous, [page]: { objects: [...(previous[page]?.objects || []), object] } }, { prevByPage: previous });
}

function repair(doc, pages, notes, rev) {
  const previous = docToByPage(doc);
  const plan = planSheetFixes({ pages, byPage: previous, notes });
  let byPage = previous;
  if (plan.restores.length) {
    const batch = { type: 'batch', operations: plan.restores.map(({ record, afterPage }) => ({
      type: 'restore', entry: record, afterPage, from: {}, fromPage: 1,
    })) };
    const state = transformPageState({ annotationsByPage: previous }, batch);
    const view = pageViewFromRecords(base, pages);
    pages = pageViewRecords(applyPageViewOperation(view, batch));
    assert.deepEqual(pages, plan.pages);
    const parent = getMetaValue(doc, key).rev;
    saveList(doc, rev, parent, pages);
    byPage = applySheetMoveSaves(state.annotationsByPage, planSheetFixes({ pages, byPage: state.annotationsByPage, notes }).moves);
  } else {
    byPage = applySheetMoveSaves(previous, plan.moves);
  }
  syncByPageToDoc(doc, byPage, { prevByPage: previous });
  return pages;
}

for (const [left, right] of [[20, 30], [30, 20]]) {
  test(`concurrent recoveries converge after reorder, insert and delete (writers ${left}/${right})`, () => {
    const online = new Y.Doc();
    const first = new Y.Doc();
    const second = new Y.Doc();
    const fresh = new Y.Doc();
    online.clientID = 10;
    first.clientID = left;
    second.clientID = right;
    try {
      saveList(online, 'original', null, original);
      putMark(online, 1, mark('already-on-one', 1));
      sync(online, first);
      sync(online, second);
      const notesFirst = { 'offline-two': sheetNote(original, 2), 'offline-four': sheetNote(original, 4) };
      const notesSecond = { 'offline-three': sheetNote(original, 3) };
      putMark(first, 2, mark('offline-two', 2));
      putMark(first, 4, mark('offline-four', 4));
      putMark(second, 3, mark('offline-three', 3));

      const batch = { type: 'batch', operations: [
        { type: 'move', from: 4, to: 1 },
        { type: 'insert', afterPage: 1, sheetId: 'new-blank' },
        { type: 'delete', page: 5 },
        { type: 'delete', page: 4 },
      ] };
      const previous = docToByPage(online);
      const changed = pageViewRecords(applyPageViewOperation(base, batch));
      saveList(online, 'changed', 'original', changed);
      syncByPageToDoc(online, transformPageState({ annotationsByPage: previous }, batch).annotationsByPage, { prevByPage: previous });
      sync(online, first);
      sync(online, second);

      // Neither repair has seen the other. Both independently claim page 4.
      const firstList = repair(first, changed, notesFirst, 'restore-two');
      const secondList = repair(second, changed, notesSecond, 'restore-three');
      assert.equal(firstList[3].src, 2);
      assert.equal(secondList[3].src, 3);
      sync(first, second);
      sync(second, first);
      for (const [doc, ours, notes, rev] of [
        [first, firstList, notesFirst, 'restore-two'], [second, secondList, notesSecond, 'restore-three'],
      ]) {
        const arrival = resolveIncomingPageRecords({
          value: getMetaValue(doc, key), shared: { pages: changed, rev: 'changed' },
          mine: { revs: new Map([[rev, ours]]), last: rev },
        });
        if (!arrival.ignore) repair(doc, arrival.pages, notes, `retry-${rev}`);
      }
      sync(first, second);
      sync(second, first);
      for (const [doc, notes] of [[first, notesFirst], [second, notesSecond]]) {
        const incoming = resolveIncomingPageRecords({
          value: getMetaValue(doc, key), mine: emptyMine(), initial: true,
        });
        repair(doc, incoming.pages, notes, 'no-further-restore');
      }
      sync(first, fresh);
      sync(second, fresh);

      const pages = getMetaValue(fresh, key).pages;
      assert.deepEqual(pages.slice(0, 3), changed);
      assert.deepEqual(pages.slice(3).map(({ src }) => src).sort(), [2, 3]);
      const placed = Object.entries(docToByPage(fresh)).flatMap(([page, { objects }]) => objects.map((object) => {
        assert.equal(object.data.pageNumber, Number(page));
        return [object.data.id, pages[page - 1].src];
      })).sort(([id], [other]) => id.localeCompare(other));
      assert.deepEqual(placed, [
        ['already-on-one', 1], ['offline-four', 4], ['offline-three', 3], ['offline-two', 2],
      ]);
    } finally {
      for (const doc of [online, first, second, fresh]) doc.destroy();
    }
  });
}
