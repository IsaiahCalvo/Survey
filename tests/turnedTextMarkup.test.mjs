import assert from 'node:assert/strict';
import test from 'node:test';
import { createTextMarkupAnnotation, getTextMarkupRangeHandlePositions, mergeLineQuads, orientTextQuad, resizeTextMarkupHorizontalEdge, textQuadTurn } from '../src/utils/pdfTextMarkup.js';
import { buildTextMarkupRenderSpec } from '../src/utils/textMarkupRenderSpec.js';

const box = (left, top, right, bottom) => ({ x1: left, y1: top, x2: right, y2: top, x3: left, y3: bottom, x4: right, y4: bottom });
const mark = (markupType, quads, extra = {}) => createTextMarkupAnnotation({ id: 'a', pageNumber: 1, markupType, selectedText: 'abcdefghij', quads, ...extra });

test('corners follow the text, whichever way it reads', () => {
  for (const turn of [0, 90, 180, 270]) assert.equal(textQuadTurn(orientTextQuad(turn % 180 ? box(10, 20, 22, 120) : box(10, 20, 110, 32), turn)), turn);
});

test('an underline runs beside sideways words, on the side of their feet', () => {
  const [down] = buildTextMarkupRenderSpec(mark('underline', [orientTextQuad(box(100, 50, 112, 250), 90)])).runs;
  assert.deepEqual(down, [[100.6, 50], [100.6, 250]]);
  const [up] = buildTextMarkupRenderSpec(mark('underline', [orientTextQuad(box(100, 50, 112, 250), 270)])).runs;
  assert.deepEqual(up, [[111.4, 250], [111.4, 50]]);
  const [over] = buildTextMarkupRenderSpec(mark('underline', [orientTextQuad(box(100, 50, 300, 62), 180)])).runs;
  assert.deepEqual(over, [[300, 50.6], [100, 50.6]]);
});

test('pieces of one sideways line join into one', () => {
  const merged = mergeLineQuads([orientTextQuad(box(100, 50, 112, 90), 90), orientTextQuad(box(100, 90, 112, 200), 90)]);
  assert.deepEqual(merged, [orientTextQuad(box(100, 50, 112, 200), 90)]);
});

test('the ends of a sideways mark sit on its ends and move along the text', () => {
  const a = mark('highlight', [orientTextQuad(box(100, 50, 112, 150), 90)], {
    textRange: { start: 0, end: 10 },
    textRangeModel: { text: 'abcdefghij', runs: [{ start: 0, end: 10, left: 100, top: 50, right: 112, bottom: 150 }] },
  });
  const ends = getTextMarkupRangeHandlePositions(a);
  assert.deepEqual([ends.ml.x, ends.ml.y, ends.mr.x, ends.mr.y], [106, 50, 106, 150]);
  const shorter = resizeTextMarkupHorizontalEdge(a, 'mr', { x: 106, y: 100 }, 600, 800);
  assert.equal(shorter.data.selectedText, 'abcde');
  assert.deepEqual(shorter.data.quads, [orientTextQuad(box(100, 50, 112, 100), 90)]);
  assert.deepEqual([shorter.top, shorter.height], [50, 50]);
});
