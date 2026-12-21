// Owner 2026-12-21: "we only have toggle options, but we should be able to use
// a slider" for the stroke width. One log-scale slider maths for the desktop
// size card and the phone sheet (src/utils/annotationSize.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sizeSliderFractionOf, sizeSliderMarks, sizeSliderValueAt } from '../src/utils/annotationSize.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('the ends of the track are the first and last size', () => {
  assert.equal(sizeSliderValueAt(0, 1, 50, 1), 1);
  assert.equal(sizeSliderValueAt(1, 1, 50, 1), 50);
  assert.equal(sizeSliderValueAt(-3, 1, 50, 1), 1);
  assert.equal(sizeSliderValueAt(9, 1, 50, 1), 50);
});

test('thin widths get most of the track (log scale), on clean steps', () => {
  // Half the track is about 7pt of a 1-50pt range, not 25.
  assert.equal(sizeSliderValueAt(0.5, 1, 50, 1), 7);
  // A width that keeps a decimal moves in halves under 10, whole above.
  assert.equal(sizeSliderValueAt(0.1, 1, 50, 1), 1.5);
  assert.equal(sizeSliderValueAt(0.7, 1, 50, 1), 15);
  // A whole-number size (eraser, counter) never lands on a half.
  for (let i = 0; i <= 20; i += 1) {
    assert.equal(Number.isInteger(sizeSliderValueAt(i / 20, 1, 100, 0)), true);
  }
});

test('any size between the picks can be reached, not only the presets', () => {
  const seen = new Set();
  for (let i = 0; i <= 400; i += 1) seen.add(sizeSliderValueAt(i / 400, 1, 50, 1));
  for (const width of [5, 7, 9, 14, 25]) assert.equal(seen.has(width), true, `${width} pt`);
});

test('the thumb sits where its value is, and a mixed value has no thumb', () => {
  for (const width of [1, 2.5, 7, 15, 50]) {
    assert.equal(sizeSliderValueAt(sizeSliderFractionOf(width, 1, 50), 1, 50, 1), width);
  }
  assert.equal(sizeSliderFractionOf('', 1, 50), null);
  assert.equal(sizeSliderFractionOf(null, 1, 50), null);
  assert.equal(sizeSliderFractionOf(200, 1, 50), 1);
});

test('the desktop size card has the slider between the typed number and the picks', () => {
  const control = read('../src/components/AnnotationSizeControl.jsx');
  const card = control.slice(control.indexOf('function SizeCard'));
  const field = card.indexOf('annotation-size-card__field');
  const slider = card.indexOf('<SizeSlider');
  const chips = card.indexOf('annotation-size-card__chips');
  assert.ok(field > 0 && slider > field && chips > slider, 'field, slider, picks');
  // One drag is one undo step: moves are drafts, letting go commits once.
  assert.match(control, /onDraft=\{\(next\) => updateDraft\(String\(next\)\)\}/);
  assert.match(control, /onRelease=\{\(next\) => onCommit\(String\(next\)\)\}/);
});

test('the phone sheet Width slides on the same scale; Counter size keeps its stops', () => {
  const chrome = read('../src/mobile/MobilePdfViewerChrome.jsx');
  assert.match(chrome, /continuous=\{tool === 'counter' \? null : \{ decimals: ANNOTATION_WIDTH_DECIMALS \}\}/);
  const controls = read('../src/mobile/MobileToolSheetControls.jsx');
  assert.match(controls, /sizeSliderValueAt\(t, lo, hi, continuous\.decimals \?\? 0\)/);
});

test('the width slider marks are Drawboard\'s 1 2 5 10 20 50, placed on the log scale (KAL-965)', () => {
  const marks = sizeSliderMarks(1, 50);
  assert.deepEqual(marks.map((mark) => mark.value), [1, 2, 5, 10, 20, 50]);
  assert.equal(marks[0].fraction, 0);
  assert.equal(marks[5].fraction, 1);
  for (const mark of marks) {
    assert.equal(sizeSliderValueAt(mark.fraction, 1, 50, 1), mark.value);
  }
  // A narrower slider shows only the marks inside it.
  assert.deepEqual(sizeSliderMarks(0.5, 12).map((mark) => mark.value), [1, 2, 5, 10]);
});
