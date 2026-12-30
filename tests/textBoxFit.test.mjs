// A text box narrowed from its side grows downward to fit its rewrapped
// words (Drawboard), and never shrinks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitTextBoxToWords, growTextBoxToFit, isTextSideHandle, probeStyleValue, textBoxAfterResize } from '../src/utils/textBoxFit.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';

test('only the left / right grabbers rewrap', () => {
  assert.equal(isTextSideHandle('ml'), true);
  assert.equal(isTextSideHandle('mr'), true);
  for (const h of ['tl', 'tr', 'bl', 'br', 'mt', 'mb']) assert.equal(isTextSideHandle(h), false, h);
});

test('the box grows to its words plus padding, from its top edge', () => {
  assert.deepEqual(growTextBoxToFit({ left: 10, top: 20, height: 30 }, 50.2, 6), { left: 10, top: 20, height: 63 });
});

test('a box already tall enough, or with no measure, keeps its size', () => {
  assert.deepEqual(growTextBoxToFit({ left: 10, top: 20, height: 80 }, 40, 6), { left: 10, top: 20, height: 80 });
  assert.deepEqual(growTextBoxToFit({ left: 10, top: 20, height: 30 }, null, 6), { left: 10, top: 20, height: 30 });
});

test('a turned box keeps its turned top-left corner', () => {
  const grown = growTextBoxToFit({ left: 0, top: 0, height: 20, angle: 90 }, 28, 6);
  assert.equal(grown.height, 40);
  assert.ok(Math.abs(grown.left - -10) < 1e-9);
  assert.ok(Math.abs(grown.top - -10) < 1e-9);
});

test('single and group side resizes grow text to fit', () => {
  const hook = readFileSync(new URL('../src/hooks/useSVGInteraction.js', import.meta.url), 'utf8');
  // DELIBERATE CHANGE (KAL-1065): the live picture of a single box and its
  // save share textBoxAfterResize (tested below), so the box can't jump.
  assert.equal(hook.split('textBoxAfterResize(').length - 1, 2);
  assert.match(hook, /fit: isFeatureOn\('text-fit-height'\), measure: measureTextContentHeight/);
  assert.match(hook, /Object\.assign\(target, \(isFeatureOn\('text-fit-height'\) && markKindOf\(target\) !== 'stamp' \? fitTextBoxToWords : growTextBoxToFit\)\(target, measureTextContentHeight\(target\)\)\);/);
});

test('Nightly text-fit-height: a side drag fits the box to its words both ways', () => {
  assert.deepEqual(fitTextBoxToWords({ left: 10, top: 20, height: 30 }, 50.2, 6), { left: 10, top: 20, height: 63 });
  assert.deepEqual(fitTextBoxToWords({ left: 10, top: 20, height: 235 }, 14, 6), { left: 10, top: 20, height: 26 }, 'a tall box comes back down');
  assert.deepEqual(fitTextBoxToWords({ left: 10, top: 20, height: 26 }, 14, 6), { left: 10, top: 20, height: 26 });
  assert.deepEqual(fitTextBoxToWords({ left: 10, top: 20, height: 30 }, null, 6), { left: 10, top: 20, height: 30 });
  const shrunk = fitTextBoxToWords({ left: 0, top: 0, height: 40, angle: 90 }, 8, 6);
  assert.equal(shrunk.height, 20);
  assert.ok(Math.abs(shrunk.left - 10) < 1e-9);
  assert.ok(Math.abs(shrunk.top - 10) < 1e-9);
  assert.equal(FEATURE_FLAGS['text-fit-height']?.stage, 'rollout');
});

test('the measuring probe keeps a numeric font weight unitless, so bold text measures bold', () => {
  assert.equal(probeStyleValue('fontWeight', 700), '700');
  assert.equal(probeStyleValue('lineHeight', 1.2), '1.2');
  assert.equal(probeStyleValue('fontSize', 14), '14px');
  assert.equal(probeStyleValue('fontWeight', 'bold'), 'bold');
  assert.match(readFileSync(new URL('../src/utils/textContentMeasure.js', import.meta.url), 'utf8'), /probe\.style\[key\] = probeStyleValue\(key, value\)/);
});

test('the words are measured with the wrap the page draws them with', () => {
  // Without it a word-wrapped box measured one line too few and cut its last
  // line off when narrowed (KAL-975).
  const source = readFileSync(new URL('../src/utils/textContentMeasure.js', import.meta.url), 'utf8');
  assert.match(source, /buildPlainTextContentStyle\(\{[^}]*wrapWords: textWrapsWords\(obj\),\s*\}\)/);
});

test('a side drag fits a text box to its words, and only grows a stamp', () => {
  const drag = { scaleX: 2, scaleY: 1, left: 10, top: 20 };
  const how = { side: true, fit: true, measure: () => 14 };
  const box = { type: 'textbox', width: 100, height: 60, text: 'APPROVED' };
  const fitted = textBoxAfterResize(box, drag, {}, how);
  assert.equal(fitted.width, 200);
  assert.ok(fitted.height < 60);
  const stamp = textBoxAfterResize({ ...box, data: { stampPreset: 'approved' } }, drag, {}, how);
  assert.equal(stamp.height, 60);
  assert.equal(textBoxAfterResize(box, { ...drag, scaleY: 2 }, {}, { ...how, side: false }).height, 120);
});
