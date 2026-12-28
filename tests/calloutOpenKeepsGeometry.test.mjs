// KAL-1031: opening a file must not redraw its Callouts at a guessed page
// size. An open first empties the page sizes, then fills them a few pages at a
// time; a Callout on a page with no size yet was redrawn as if the page were
// US Letter, so on an 11x17 sheet it was saved at half its width, then again
// at the right one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyCalloutListToByPage,
  calloutToAnnotationObject,
  deriveCalloutsFromByPage,
  projectCalloutsIntoByPage,
} from '../src/utils/calloutAnnotationBridge.js';

const TABLOID = { width: 1224, height: 792 };
const callout = (id, pageNumber, text = 'Note') => ({
  id,
  pageNumber,
  arrowTip: { x: 0.4, y: 0.3 },
  knee: { x: 0.35, y: 0.4 },
  textBoxPosition: { x: 0.25, y: 0.5 },
  textBoxWidth: 0.1,
  textBoxHeight: 0.05,
  text,
  style: { fontFamily: 'Helvetica', fontSize: 16, borderColor: '#ff0000', lineThickness: 2 },
});
const stored = (...list) => {
  const byPage = {};
  for (const c of list) (byPage[c.pageNumber] ||= { objects: [] }).objects.push(calloutToAnnotationObject(c, TABLOID));
  return byPage;
};
const at = (byPage, page, id) => byPage[page].objects.find((o) => o.data.id === id);
// What the viewer runs each time a page size arrives.
const onPageSizes = (byPage, sizes) => projectCalloutsIntoByPage(byPage, deriveCalloutsFromByPage(byPage), sizes, { preserveUnmeasured: true });

test('an open on an 11x17 sheet leaves every Callout as it was stored, at each step', () => {
  const opened = stored(callout('a', 1), callout('b', 2), callout('c', 9));
  let now = opened;
  for (const sizes of [{}, { 1: TABLOID }, { 1: TABLOID, 2: TABLOID }, { 1: TABLOID, 2: TABLOID, 9: TABLOID }]) {
    now = onPageSizes(now, sizes);
    assert.deepEqual(now, opened, `sizes known for pages ${Object.keys(sizes).join(', ') || 'none'}`);
  }
});

test('an open adds no selection keys to a Callout whose last edit saved none', () => {
  const opened = stored(callout('a', 1), callout('b', 1));
  const box = at(opened, 1, 'a').objects.find((o) => o.data.calloutPart === 'textBox');
  delete box.hasBorders;
  delete box.hasControls;
  assert.deepEqual(onPageSizes(opened, { 1: TABLOID }), opened);
});

test('a Callout saved at the wrong width by the old code is put right once its page is measured', () => {
  const c = callout('a', 1);
  const wrong = { 1: { objects: [calloutToAnnotationObject(c, { width: 612, height: 792 })] } };
  assert.notDeepEqual(wrong, stored(c));
  assert.deepEqual(onPageSizes(wrong, { 1: TABLOID }), stored(c));
});

test('a change to one Callout while pages are still being measured leaves the others alone', () => {
  const opened = stored(callout('a', 1), callout('b', 2), callout('c', 2));
  const list = deriveCalloutsFromByPage(opened).map((c) => (c.id === 'b' ? { ...c, text: 'Changed' } : c));
  const next = applyCalloutListToByPage(opened, list, { 1: TABLOID });
  assert.equal(at(next, 2, 'c'), at(opened, 2, 'c'), 'untouched, on a page with no size yet');
  assert.deepEqual(at(next, 1, 'a'), at(opened, 1, 'a'), 'untouched, on a measured page');
  assert.equal(deriveCalloutsFromByPage(next).find((c) => c.id === 'b').text, 'Changed');
  assert.deepEqual(onPageSizes(next, { 1: TABLOID, 2: TABLOID }), stored(callout('a', 1), callout('b', 2, 'Changed'), callout('c', 2)));
});

test('a deleted Callout goes, also from a page with no size yet', () => {
  const opened = stored(callout('b', 2), callout('c', 2));
  const next = applyCalloutListToByPage(opened, deriveCalloutsFromByPage(opened).filter((c) => c.id !== 'b'), {});
  assert.deepEqual(next[2].objects.map((o) => o.data.id), ['c']);
  assert.equal(at(next, 2, 'c'), at(opened, 2, 'c'));
});

test('the viewer keeps stored Callouts on pages it has not measured', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  const calls = viewer.match(/projectCalloutsIntoByPage\(prev[^\n]*/g) || [];
  assert.equal(calls.length, 1);
  assert.match(calls[0], /\{ preserveUnmeasured: true \}/);
});
