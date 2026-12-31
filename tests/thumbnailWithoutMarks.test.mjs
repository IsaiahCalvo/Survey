// A page thumbnail's image has no marks of the file's own: PageMarksOverlay
// draws them over it as they are now, so a moved one showed twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { thumbnailOperationsFilter } from '../src/utils/thumbnailWithoutMarks.js';

const { OPS } = pdfjs;
const page = (annotations, operations) => ({
  getAnnotations: async () => annotations,
  getOperatorList: async () => ({
    fnArray: operations.map(([fn]) => fn),
    argsArray: operations.map(([, args]) => args ?? null),
  }),
});
const kept = async (annotations, operations) => {
  const filter = await thumbnailOperationsFilter(page(annotations, operations));
  return operations.map((_, index) => index).filter((index) => filter(index));
};

test('the steps of the file\'s own marks are left out, the page and form fields stay', async () => {
  assert.deepEqual(await kept(
    [{ id: '8R', subtype: 'Square' }, { id: '9R', subtype: 'Widget' }],
    [
      [OPS.fill],
      [OPS.beginAnnotation, ['8R']], [OPS.dependency, ['font1']], [OPS.stroke], [OPS.endAnnotation],
      [OPS.beginAnnotation, ['9R']], [OPS.fill], [OPS.endAnnotation],
      [OPS.stroke],
    ],
  ), [0, 2, 5, 6, 7, 8]);
});

test('a watermark is part of the page, so it stays', async () => {
  const watermark = { id: '7R', subtype: 'Watermark', hasAppearance: true };
  assert.equal(await thumbnailOperationsFilter(page([watermark], [])), undefined);
  assert.deepEqual(await kept([watermark, { id: '8R', subtype: 'Square', hasAppearance: true }], [
    [OPS.beginAnnotation, ['7R']], [OPS.fill], [OPS.endAnnotation],
    [OPS.beginAnnotation, ['8R']], [OPS.stroke], [OPS.endAnnotation],
  ]), [0, 1, 2]);
});

test('a page with no marks is drawn as it is', async () => {
  assert.equal(await thumbnailOperationsFilter(page([{ id: '9R', subtype: 'Widget' }], [])), undefined);
});
