// Owner 2026-12-08: with your picture at the top bar's right end, the Text
// row (every text tool on, 'tool-groups-five' off) must still fit at 1440:
// the bar keeps room for the longest row of the layout, not only Shapes' 8.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewRowFor, widestLoadoutTools } from '../src/utils/toolbarRows.js';
import { planTopBar, widestSubtoolsWidth } from '../src/utils/responsiveToolbar.js';

// The one-row Text list with every text tool on and Page comment (so no Note),
// in PDFViewer's order (reviewRowList).
const ALL = ['text', 'callout', 'stamp', 'image', 'hyperlink', 'pin', 'snapshot', 'signature', 'text-highlight', 'text-underline', 'text-squiggly', 'text-strikeout', 'text-redact', 'area-redact', 'text-remove', 'equation', 'audio-note'].map((id) => ({ id }));

test('five groups split the list into Text and Insert, Equation in neither', () => {
  const text = reviewRowFor(ALL, 'review', true).map((t) => t.id);
  const insert = reviewRowFor(ALL, 'insert', true).map((t) => t.id);
  assert.ok(!text.includes('equation') && !insert.includes('equation'));
  assert.equal(text[0], 'text');
  assert.ok(insert.includes('pin') && !text.includes('pin'));
  assert.deepEqual(reviewRowFor(ALL, 'review', false), ALL);
});

test('the widest loadout counts the longest row, never under eight', () => {
  assert.equal(widestLoadoutTools(ALL, false), 17);
  assert.equal(widestLoadoutTools(ALL.slice(0, 2), false), 8);
  assert.equal(widestLoadoutTools(ALL, true), Math.max(8, reviewRowFor(ALL, 'review', true).length, reviewRowFor(ALL, 'insert', true).length));
  assert.equal(widestSubtoolsWidth(6), 283);
  assert.equal(widestSubtoolsWidth(6, 17), 17 * 28 + 16 * 6 + 17);
  assert.equal(widestSubtoolsWidth(6, 3), 283);
});

test('the viewer draws and counts one list, and the bar plans with the count', () => {
  const read = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const viewer = read('PDFViewer.jsx');
  assert.match(viewer, /reviewRowFor\(reviewRowList, subRowCategory, toolGroupsFiveOn\)/);
  assert.match(viewer, /widestLoadoutTools\(reviewRowList, toolGroupsFiveOn\)/);
  assert.match(viewer, /widestLoadoutTools: widestLoadoutToolCount,/);
  assert.match(read('AppShell.jsx'), /widestLoadoutTools: bottomToolbarApi\?\.widestLoadoutTools,/);
});

test('at 1440 with the picture, the icons move left so 17 tools clear Share', () => {
  // Measured live 2026-12-08 at 1440: Undo/Redo end 72, icons 672-768 with
  // Pan / Select 79px left of them, the first right-hand button at 1334.
  const clusterWidth = 96;
  const reserve = widestSubtoolsWidth(6, 17) + 34;
  const { clusterLeft } = planTopBar({ barWidth: 1440, startRight: 72, leftBlockWidth: 79, exportLeft: 1334, clusterWidth, loadoutReserve: reserve, spanLeft: 48, spanRight: 1392, edgeClearance: 8 });
  assert.ok(clusterLeft + clusterWidth + reserve - 34 <= 1334 - 8);
  assert.ok(clusterLeft >= 72);
});
