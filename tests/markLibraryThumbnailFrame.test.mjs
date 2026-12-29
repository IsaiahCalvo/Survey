import assert from 'node:assert/strict';
import test from 'node:test';
import { thumbnailFrame } from '../src/markLibrary/markLibraryThumbnail.js';

const extent = { left: 100, top: 200, width: 100, height: 60 };
const rect = (more) => ({ kind: 'mark', object: { type: 'rect', ...extent, scaleX: 1, scaleY: 1, angle: 0, strokeWidth: 1, ...more } });
const holds = (frame, box) => frame.left <= box.left && frame.top <= box.top
  && frame.left + frame.width >= box.right && frame.top + frame.height >= box.bottom;

test('an upright mark keeps a small edge round it', () => {
  const frame = thumbnailFrame({ extent, items: [rect()] });
  assert.ok(holds(frame, { left: 99.5, top: 199.5, right: 200.5, bottom: 260.5 }));
  assert.ok(frame.width < 120, `too much room: ${frame.width}`);
});

test('a turned mark with a thick line fits inside its picture, its middle still in the middle', () => {
  const frame = thumbnailFrame({ extent, items: [rect({ angle: 330, strokeWidth: 6 })] });
  // 100 by 60 turned 30 degrees reaches 116.6 by 102.
  assert.ok(holds(frame, { left: 150 - 58.3 - 3, top: 230 - 51 - 3, right: 150 + 58.3 + 3, bottom: 230 + 51 + 3 }));
  assert.ok(Math.abs(frame.left + frame.width / 2 - 150) < 1e-9);
  assert.ok(Math.abs(frame.top + frame.height / 2 - 230) < 1e-9);
});

test('a turned Survey Marker fits too, and an item with no marks keeps its box', () => {
  const marker = { kind: 'marker', entry: { bounds: { x: 100, y: 200, width: 100, height: 60, angle: 90 } } };
  assert.ok(holds(thumbnailFrame({ extent, items: [marker] }), { left: 120, top: 180, right: 180, bottom: 280 }));
  assert.deepEqual(thumbnailFrame({ extent, items: [] }), { left: 92, top: 192, width: 116, height: 76 });
});
