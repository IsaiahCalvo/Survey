// Drag inside a picked mark to move it; a finger gets a move grip (Nightly
// 'box-drag-move', Drawboard PDF Pro trial audit 2026-11-10, R3-F #1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  BOX_DRAG_MOVE_FLAG,
  BOX_MOVE_GRIP_HIT_PX,
  BOX_MOVE_GRIP_ICON_PX,
  BOX_MOVE_GRIP_OFFSET_PX,
  BOX_MOVE_GRIP_PHONE_ICON_PX,
  BOX_MOVE_GRIP_PHONE_PX,
  BOX_MOVE_GRIP_PX,
  boxDragMoveKind,
  boxMoveGripPlacement,
} from '../src/utils/boxDragMove.js';
import { classifySelectionGrabTarget } from '../src/utils/toolPressRouting.js';
import { FEATURE_FLAGS } from '../src/featureFlags.js';
import { getSelectionHandleVisualMetrics } from '../src/utils/selectionHandleVisibility.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test('the flag is on for everyone; its migration seeded it off', () => {
  assert.equal(BOX_DRAG_MOVE_FLAG, 'box-drag-move');
  assert.deepEqual({ ...FEATURE_FLAGS['box-drag-move'] }, { label: 'Drag inside a picked mark to move it', stage: 'rollout', defaultOn: true });
  assert.equal(
    read('supabase/migrations/20261110129000_box_drag_move_flag.sql').trim(),
    "insert into public.feature_flags (key, mode, description) values ('box-drag-move','off','Drag inside a picked mark to move it') on conflict (key) do nothing;",
  );
});

test('a finger gets the grip; a mouse or pen gets the move zone', () => {
  assert.equal(boxDragMoveKind('touch'), 'grip');
  assert.equal(boxDragMoveKind('mouse'), 'zone');
  assert.equal(boxDragMoveKind('pen'), 'zone');
  assert.equal(boxDragMoveKind(undefined), 'zone');
});

test('the grip sits centred just under the box, sized in screen pixels', () => {
  const zone = { left: 100, top: 50, width: 80, height: 40, angle: 0, cx: 140, cy: 70 };
  const at100 = boxMoveGripPlacement(zone, { inverseScale: 1 });
  near(at100.cx, 140, 'centred');
  near(at100.r, BOX_MOVE_GRIP_PX / 2, 'radius');
  near(at100.icon, BOX_MOVE_GRIP_ICON_PX, 'glyph');
  near(at100.hit, BOX_MOVE_GRIP_HIT_PX, 'catch area');
  near(at100.anchorY, 90, 'anchored on the box bottom');
  // Its centre is the offset below the box's bottom (90).
  near(at100.cy, 90 + BOX_MOVE_GRIP_OFFSET_PX, 'offset below the box');
  // Zoomed out to 50 % (2 page units per px) the grip keeps its screen size.
  const at50 = boxMoveGripPlacement(zone, { inverseScale: 2 });
  near(at50.r, BOX_MOVE_GRIP_PX, 'radius at 50 %');
  near(at50.cy, 90 + BOX_MOVE_GRIP_OFFSET_PX * 2, 'offset at 50 %');
  // Past the grabbers' zoom-out cap the disc follows the rotate grabber; its
  // offset and catch area keep the page's scale, as the rotate grabber's
  // offset does (getAdaptiveSelectionHandleSpec gets the raw scale).
  const capped = boxMoveGripPlacement(zone, { inverseScale: 4, handleScale: 2 });
  near(capped.r, BOX_MOVE_GRIP_PX, 'disc at the cap');
  near(capped.icon, BOX_MOVE_GRIP_ICON_PX * 2, 'glyph at the cap');
  near(capped.cy, 90 + BOX_MOVE_GRIP_OFFSET_PX * 4, 'offset past the cap');
  near(capped.hit, BOX_MOVE_GRIP_HIT_PX * 4, 'catch area past the cap');
});

test('owner 2026-12-20: the grip is the rotate grabber\'s twin, not a big blue-arrow disc', () => {
  const metrics = getSelectionHandleVisualMetrics(1);
  near(BOX_MOVE_GRIP_PX / 2, metrics.rotationR, 'same disc as rotate');
  near(BOX_MOVE_GRIP_ICON_PX, metrics.rotationIconSize, 'same glyph size as rotate');
  assert.equal(BOX_MOVE_GRIP_OFFSET_PX, 36, 'as far below the box as rotate sits above it');
  // The catch area never reaches past the bottom grabbers' 44 pt pads (22 px
  // below the edge) by more than rotate's does above, and never under the disc.
  assert.ok(BOX_MOVE_GRIP_HIT_PX >= BOX_MOVE_GRIP_PX);
  assert.ok(BOX_MOVE_GRIP_HIT_PX <= BOX_MOVE_GRIP_OFFSET_PX);
  const src = read('src/components/HandlePair.jsx');
  const at = src.indexOf('data-box-move-grip="true"');
  const grip = src.slice(at, at + 2000);
  assert.match(grip, /fill=\{HANDLE_FILL\}/);
  // KAL-968 (owner 2026-12-21, "copy it everywhere"): the grip wears the
  // grabbers' soft grey edge, as the rotate grabber does, not the blue ring.
  assert.match(grip, /stroke=\{HANDLE_EDGE\}/);
  assert.match(grip, /href=\{moveIconSvg\}/);
  // One visible circle (the E2E measures it); the catch area is a rect.
  assert.equal((grip.slice(0, grip.indexOf('</g>')).match(/<circle/g) || []).length, 1);
  const icon = read('src/assets/move-icon.svg');
  assert.match(icon, /stroke="#000000"/);
  assert.match(icon, /M2 12h20/);
});

test('KAL-968: the grip can stand above the box, and is larger on a phone', () => {
  const phone = getSelectionHandleVisualMetrics(1, { phone: true });
  near(BOX_MOVE_GRIP_PHONE_PX / 2, phone.rotationR, 'same disc as the phone rotate');
  near(BOX_MOVE_GRIP_PHONE_ICON_PX, phone.rotationIconSize, 'same glyph as the phone rotate');
  const zone = { left: 100, top: 50, width: 80, height: 40 };
  const grip = boxMoveGripPlacement(zone, { inverseScale: 1, above: true, sizePx: BOX_MOVE_GRIP_PHONE_PX });
  near(grip.anchorY, 50, 'anchored on the top edge');
  near(grip.cy, 50 - BOX_MOVE_GRIP_OFFSET_PX, 'above the box');
  near(grip.r, BOX_MOVE_GRIP_PHONE_PX / 2, 'phone disc');
  const src = read('src/components/SVGAnnotationLayer.jsx');
  assert.match(src, /\.\.\.\(phoneLook \? \{ sizePx: BOX_MOVE_GRIP_PHONE_PX, iconPx: BOX_MOVE_GRIP_PHONE_ICON_PX \} : null\)/);
});

test('a turned box puts the grip under its lowest corner', () => {
  // 80 x 40 turned 90 degrees: it now reaches 40 below its centre.
  const zone = { left: 100, top: 50, width: 80, height: 40, angle: 90, cx: 140, cy: 70 };
  const grip = boxMoveGripPlacement(zone, { inverseScale: 1 });
  near(grip.cy, 70 + 40 + BOX_MOVE_GRIP_OFFSET_PX, 'below the turned box');
  // 45 degrees: half of (80 + 40) / sqrt(2).
  const tilted = boxMoveGripPlacement({ ...zone, angle: 45 }, { inverseScale: 1 });
  near(tilted.cy, 70 + (120 / Math.SQRT2) / 2 + BOX_MOVE_GRIP_OFFSET_PX, 'below the tilted box');
});

test('no zone, no grip; a bad scale falls back to 1', () => {
  assert.equal(boxMoveGripPlacement(null), null);
  assert.equal(boxMoveGripPlacement({ left: 'x', top: 0, width: 1, height: 1 }), null);
  const grip = boxMoveGripPlacement({ left: 0, top: 0, width: 10, height: 10 }, { inverseScale: -3 });
  near(grip.cx, 5, 'centre from the box when cx is missing');
  near(grip.r, BOX_MOVE_GRIP_PX / 2, 'scale 1');
});

test('the zone and the grip count as the selection for the grab hand-off', () => {
  const el = (attrs) => ({
    attrs,
    getAttribute(name) { return this.attrs[name] ?? null; },
    closest(selector) {
      const names = selector.split(',').map((part) => part.trim().replace(/^\[|\]$/g, '').split('=')[0]);
      return names.some((name) => name in this.attrs) ? this : null;
    },
  });
  const svg = { contains: () => true };
  assert.equal(classifySelectionGrabTarget(el({ 'data-box-drag-move-zone': 'true' }), svg, {}).key, 'handle');
  assert.equal(classifySelectionGrabTarget(el({ 'data-box-move-grip': 'true' }), svg, {}).key, 'handle');
  assert.equal(classifySelectionGrabTarget(el({}), svg, {}), null);
});

test('the layer gates both behind the flag and draws the zone under the marks', () => {
  const src = read('src/components/SVGAnnotationLayer.jsx');
  assert.match(src, /const boxDragMoveOn = \(\) => isFeatureOn\(BOX_DRAG_MOVE_FLAG\);/);
  assert.match(src, /if \(!boxDragMoveOn\(\) \|\| modifierMoveActive/);
  // The zone comes before the marks group, so a press on any mark wins.
  const zoneAt = src.indexOf('data-box-drag-move-zone="true"');
  const marksAt = src.indexOf('<g data-page-clip="marks"');
  assert.ok(zoneAt > 0 && zoneAt < marksAt, 'the zone is drawn under the marks');
  // The Cmd / Ctrl zone still draws only while its key is held.
  assert.match(src, /\{modifierMoveZone && modifierMoveActive && \(/);
  // No native tooltip on the grip.
  const pair = read('src/components/HandlePair.jsx');
  const grip = pair.slice(pair.indexOf('data-box-move-grip="true"'), pair.indexOf('data-box-move-grip="true"') + 400);
  assert.doesNotMatch(grip, /title=/);
});
