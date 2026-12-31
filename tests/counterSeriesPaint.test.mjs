import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getCounterSeriesList,
  resolveCounterSeriesPaint,
} from '../src/utils/counterNumbering.js';

test('active counter series paint carries its fill and number colors to the toolbar', () => {
  const annotationsByPage = {
    1: {
      objects: [
        {
          type: 'circle',
          fill: '#0000ff',
          data: {
            type: 'counter',
            seriesId: 'series-4',
            createdAt: 1,
            numberColor: '#ffffff',
          },
        },
      ],
    },
  };

  const seriesList = getCounterSeriesList(annotationsByPage);
  assert.equal(seriesList[0].numberColor, '#ffffff');
  assert.deepEqual(
    resolveCounterSeriesPaint(seriesList, 'series-4'),
    { fill: '#0000ff', numberColor: '#ffffff' },
  );
});

test('a fresh counter series gets renderer defaults before its first pin exists', () => {
  assert.deepEqual(
    resolveCounterSeriesPaint([], 'new-series', '#ef4444'),
    { fill: '#ef4444', numberColor: '#ffffff' },
  );
});

// KAL-1064: a new colour for a count took the last shape's strength (0 with no
// fill), so its pins came out clear; a new strength took the tool's colour.
test('a count keeps its own colour and strength when only one of them changes', () => {
  const viewer = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
  for (const [channel, state] of [['numberColor', 'stroke'], ['fill', 'fill']]) {
    assert.ok(viewer.includes(`pickBarTool === 'counter' ? activeCounterPaintOpacity('${channel}') : ${state}OpacityStateRef.current`), channel);
    assert.ok(viewer.includes(`pickBarTool === 'counter' ? getHexFromColor(activeCounterPaint('${channel}')) : ${state}ColorStateRef.current, opacity`), channel);
  }
});
