import test from 'node:test';
import assert from 'node:assert/strict';
import { createStylusPalmRejection, penSampleFields, pointerSamples } from '../src/utils/stylusPalmRejection.js';
import { pointerMayUseTool, resolveTouchStartRoute } from '../src/utils/pencilMode.js';
import { PALM_CONTACT_MIN_PX, isPalmContact } from '../src/utils/touchContact.js';
import { penWidthFactors } from '../src/utils/penTypes.js';

const finger = { pointerType: 'touch', width: 18, height: 20 };
const pen = (type, pointerId = 1) => ({ type, pointerId, pointerType: 'pen' });

test('blocks touch until the last pen lifts, then gives the palm 350 ms to leave', () => {
  let time = 0;
  const tracker = createStylusPalmRejection({ now: () => time });
  assert.equal(tracker.isPalm(finger), false);
  tracker.update(pen('pointerdown'));
  tracker.update(pen('pointerdown', 2));
  tracker.update(pen('pointerup'));
  assert.equal(tracker.isPalm(finger), true);
  tracker.update(pen('pointercancel', 2));
  assert.equal(tracker.isPenDown(), false);
  time = 349;
  assert.equal(tracker.isPalm(finger), true);
  assert.equal(tracker.isPalm({ touchType: 'stylus' }), false);
  time = 350;
  assert.equal(tracker.isPalm(finger), false);
  const custom = createStylusPalmRejection({ now: () => time, graceMs: 10 });
  custom.update(pen('pointerdown'));
  custom.update(pen('pointerup'));
  time += 10;
  assert.equal(custom.isPalm(finger), false);
});

test('checks both contact axes and converts touch radii to diameters', () => {
  const tracker = createStylusPalmRejection();
  for (const size of [31, 44, 50, PALM_CONTACT_MIN_PX - 1, PALM_CONTACT_MIN_PX, PALM_CONTACT_MIN_PX + 1]) {
    for (const contact of [{ ...finger, width: size }, { ...finger, height: size }, { radiusY: size / 2 }]) {
      assert.equal(tracker.isPalm(contact), size >= PALM_CONTACT_MIN_PX);
      assert.equal(tracker.isPalm(contact), isPalmContact(contact));
    }
  }
  assert.equal(tracker.isPalm({ ...finger, pointerType: 'pen', height: 200 }), false);
});

test('stylus-only mode routes one finger to pan and two fingers to pinch', () => {
  assert.equal(pointerMayUseTool('touch', 'pen'), false);
  assert.equal(pointerMayUseTool('pen', 'pen'), true);
  assert.equal(pointerMayUseTool('mouse', 'pen'), true);
  assert.equal(resolveTouchStartRoute({ drawMode: 'pen', touches: [finger] }), 'pan');
  assert.equal(resolveTouchStartRoute({ drawMode: 'pen', touches: [finger, finger] }), 'pinch');
});

test('uses coalesced samples in order and falls back for an empty or missing API', () => {
  const samples = [{ pressure: 0.2, tiltX: 22 }, { pressure: 0.9, tiltY: 15 }];
  assert.deepEqual(pointerSamples({ getCoalescedEvents: () => samples }), samples);
  const emptyBatch = { getCoalescedEvents: () => [] };
  assert.deepEqual(pointerSamples(emptyBatch), [emptyBatch]);
  assert.deepEqual(pointerSamples(samples[0]), [samples[0]]);
});

test('uses real pen pressure, skips placeholder values and preserves tilt', () => {
  const points = [0.2, 0.5, 0.9, 0].map((pressure, i) => ({
    x: i * 10, y: 0, ...penSampleFields({ pressure, tiltX: 30, tiltY: 12, timeStamp: i * 10 }, 'pen'),
  }));
  assert.deepEqual(points.map((p) => p.p), [0.2, undefined, 0.9, undefined]);
  assert.equal(points[0].tiltX, 30);
  assert.equal(points[0].tiltY, 12);
  assert.equal(penSampleFields({ pressure: 0.2, tiltX: 20 }, 'mouse').p, undefined);
  const widths = penWidthFactors(points, 'pro', 2);
  assert.ok(widths[0] < widths[2]);
  assert.ok(Math.abs(widths[0] - widths[1]) < 0.001);
  assert.ok(Math.abs(widths[2] - widths[3]) < 0.001);
  assert.notDeepEqual(penWidthFactors(points, 'calligraphy', 2),
    penWidthFactors(points.map((p) => ({ ...p, tiltX: 0, tiltY: 0 })), 'calligraphy', 2));
});
