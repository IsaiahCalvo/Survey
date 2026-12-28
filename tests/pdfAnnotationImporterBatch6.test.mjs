import assert from 'node:assert/strict';
import test from 'node:test';

import { convertPdfAnnotationToFabric } from '../src/utils/pdfAnnotationImporter.js';

const viewport = {
  convertToViewportRectangle: ([x1, y1, x2, y2]) => [x1, y1, x2, y2],
};

test('no-appearance Circle keeps PDF.js numeric dashed border style', () => {
  const result = convertPdfAnnotationToFabric({
    id: 'circle-no-ap',
    subtype: 'Circle',
    rect: [20, 20, 120, 80],
    color: new Uint8ClampedArray([26, 51, 217]),
    interiorColor: null,
    hasAppearance: false,
    borderStyle: { width: 2, style: 2, dashArray: [5, 3] },
  }, viewport, 1);

  assert.deepEqual(result.strokeDashArray, [5, 3]);
});

test('no-appearance FreeText uses C for its frame, IC for its tint, and parsed DA for text', () => {
  const result = convertPdfAnnotationToFabric({
    id: 'freetext-no-ap',
    subtype: 'FreeText',
    rect: [45, 415, 275, 480],
    color: new Uint8ClampedArray([242, 242, 255]),
    interiorColor: new Uint8ClampedArray([255, 242, 204]),
    contents: 'Three lines',
    hasAppearance: false,
    borderStyle: { width: 1, style: 1, dashArray: [3] },
    defaultAppearanceData: {
      fontSize: 10,
      fontName: 'Helv',
      fontColor: new Uint8ClampedArray([0, 0, 178]),
    },
  }, viewport, 1);

  assert.equal(result.stroke, '#f2f2ff');
  assert.equal(result.backgroundColor, 'rgba(255, 242, 204, 1)');
  assert.equal(result.fill, '#0000b2');
});

test('imported FreeText draws with a real font name, not the short name in the file', () => {
  const family = (fontName, defaultStyleString) => convertPdfAnnotationToFabric({
    id: `font-${fontName}`,
    subtype: 'FreeText',
    rect: [45, 415, 275, 480],
    contents: 'Words',
    hasAppearance: false,
    borderStyle: { width: 1 },
    defaultStyleString,
    defaultAppearanceData: { fontSize: 10, fontName },
  }, viewport, 1).fontFamily;
  assert.equal(family('Helv'), 'Helvetica');
  assert.equal(family('TiRo'), 'Times New Roman');
  assert.equal(family('CoBo'), 'Courier New');
  assert.equal(family('ArialMT'), 'Arial');
  assert.equal(family('F1'), 'Helvetica');
  assert.equal(family('F1', 'font: 12pt; font-family: "Calibri",sans-serif'), 'Calibri');
  assert.equal(family(undefined), 'Helvetica');
});

test('two imported pen strokes that cross are one shape with no hole where they meet', () => {
  const stroke = (path) => ({
    path, stroke: true, fill: false, strokeColor: [1, 0, 0], strokeWidth: 4, lineCap: 'round', lineJoin: 'round', dashArray: [],
  });
  const result = convertPdfAnnotationToFabric({
    id: 'crossing-ink',
    subtype: 'Ink',
    rect: [0, 0, 100, 100],
    color: [1, 0, 0],
    borderStyle: { width: 4 },
    inkLists: [[10, 10, 90, 90], [10, 90, 90, 10]],
    hasAppearance: true,
    _appearance: {
      path: [['M', 10, 10], ['L', 90, 90], ['M', 10, 90], ['L', 90, 10]],
      hasStroke: true,
      strokeWidth: 4,
      paintOperations: [
        stroke([['M', 10, 10], ['L', 90, 90]]),
        stroke([['M', 10, 90], ['L', 90, 10]]),
      ],
    },
  }, { ...viewport, convertToViewportPoint: (x, y) => [x, y] }, 1);
  const layer = Array.isArray(result) ? result[0] : result;
  // Inside an odd number of rings = painted.
  const inside = (x, y) => layer.polygons.flat().reduce((odd, ring) => {
    let hit = odd;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }, false);
  assert.equal(inside(50 - layer.left, 50.1 - layer.top), true, 'the crossing is painted');
  assert.equal(inside(30 - layer.left, 30.1 - layer.top), true);
  assert.equal(inside(50 - layer.left, 20 - layer.top), false);
});
