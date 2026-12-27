// Text marks on words that do not read left to right on the page: a turned
// page, or a note drawn up the side of a sheet. An underline came out as a
// stub across the end of the line (90 / 270) or over the words (180).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTextMarkupAnnotation, getTextMarkupRangeHandlePositions, mergeLineQuads, quadBounds,
  readingLineQuads, resizeTextMarkupHorizontalEdge,
} from '../src/utils/pdfTextMarkup.js';
import { buildTextMarkupRenderSpec } from '../src/utils/textMarkupRenderSpec.js';
import { cutQuads } from '../src/utils/textMarkupRemove.js';
import { boxQuad, orientBoxQuad, quadPageBox, quadTurn } from '../src/utils/textMarkupTurn.js';

// One line of words, 200 long and 12 high, as it lies on the page at each turn.
const PAGE_BOX = {
  0: { left: 50, top: 80, right: 250, bottom: 92 },
  90: { left: 600, top: 50, right: 612, bottom: 250 },
  180: { left: 300, top: 700, right: 500, bottom: 712 },
  270: { left: 90, top: 400, right: 102, bottom: 600 },
};
const run = (turn) => ({ start: 0, end: 20, ...PAGE_BOX[turn], rtl: false, ...(turn ? { turn } : {}) });
const mark = (markupType, turn) => createTextMarkupAnnotation({
  id: 'm1', pageNumber: 1, markupType, selectedText: 'x'.repeat(20), textRange: { start: 0, end: 20 },
  textRangeModel: { text: 'x'.repeat(20), runs: [run(turn)] },
  quads: readingLineQuads([boxQuad(PAGE_BOX[turn])], [run(turn)]), color: '#ff0000', opacity: 1,
});
const ends = (annotation) => buildTextMarkupRenderSpec(annotation).runs[0];

test('level words keep exactly the quads they always had', () => {
  const boxes = [boxQuad({ left: 50, top: 80, right: 90, bottom: 92 }), boxQuad({ left: 90, top: 80, right: 250, bottom: 92 })];
  assert.deepEqual(readingLineQuads(boxes, [run(0)]), mergeLineQuads(boxes));
  assert.deepEqual(ends(mark('underline', 0)), [[50, 91.4], [250, 91.4]]);
});

test('an underline runs the length of the words, on their bottom edge, at every turn', () => {
  assert.deepEqual(ends(mark('underline', 90)), [[600.6, 50], [600.6, 250]]);
  assert.deepEqual(ends(mark('underline', 180)), [[500, 700.6], [300, 700.6]]);
  assert.deepEqual(ends(mark('underline', 270)), [[101.4, 600], [101.4, 400]]);
  assert.deepEqual(ends(mark('strikeout', 90)), [[606, 50], [606, 250]]);
  const wave = ends(mark('squiggly', 270));
  assert.ok(Math.abs(wave.at(-1)[1] - wave[0][1]) > 195);
});

test('the pieces of one turned line join up, and two lines stay two', () => {
  const pieces = [{ left: 600, top: 50, right: 612, bottom: 120 }, { left: 600, top: 120, right: 612, bottom: 250 }, { left: 578, top: 50, right: 590, bottom: 250 }];
  const quads = readingLineQuads(pieces.map(boxQuad), [run(90), { ...run(90), left: 578, right: 590 }]);
  assert.equal(quads.length, 2);
  assert.deepEqual(quads.map(quadTurn), [90, 90]);
  assert.deepEqual(quads.map(quadPageBox).sort((a, b) => a.left - b.left)[1], { left: 600, right: 612, top: 50, bottom: 250 });
});

test('Remove text marks cuts a turned line along its words', () => {
  const { quads, changed } = cutQuads(mark('underline', 90).data.quads, [{ left: 599, top: 100, right: 613, bottom: 150 }]);
  assert.equal(changed, true);
  assert.deepEqual(quads.map(quadPageBox), [{ left: 600, right: 612, top: 50, bottom: 100 }, { left: 600, right: 612, top: 150, bottom: 250 }]);
  assert.deepEqual(quads.map(quadTurn), [90, 90]);
});

test('the end handles sit at the first and last letter and drag along the words', () => {
  const annotation = mark('underline', 90);
  assert.deepEqual(getTextMarkupRangeHandlePositions(annotation), { ml: { x: 606, y: 50 }, mr: { x: 606, y: 250 } });
  const shorter = resizeTextMarkupHorizontalEdge(annotation, 'mr', { x: 606, y: 150 }, 792, 612);
  assert.deepEqual(shorter.data.textRange, { start: 0, end: 10 });
  assert.deepEqual(quadBounds(shorter.data.quads), { left: 600, top: 50, width: 12, height: 100 });
  assert.equal(quadTurn(shorter.data.quads[0]), 90);
  assert.equal(shorter.data.textRangeModel, annotation.data.textRangeModel);
});

test('a box from a PDF file takes its corners from the words under it', () => {
  assert.deepEqual(orientBoxQuad(boxQuad(PAGE_BOX[0]), 0), boxQuad(PAGE_BOX[0]));
  assert.deepEqual(orientBoxQuad(boxQuad(PAGE_BOX[270]), 270), {
    x1: 90, y1: 600, x2: 90, y2: 400, x3: 102, y3: 600, x4: 102, y4: 400,
  });
});
