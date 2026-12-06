// Nightly 'suite-match' (owner 2026-11-29): what the opacity menus write.
// A new highlighter stroke at the highlighter's default opacity is byte for
// byte what it was; a picked highlighter stroke or shape changes only the
// one paint the menu names, as one change (one undo step); marks drawn before
// keep the colour they were saved with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBoundaryShapeCommitJSON, buildFreehandCommitJSON, composeAnnotationColor } from '../src/utils/annotationCreationCommit.js';
import {
  applyRestyleChange,
  applyRestyleChangeToPage,
  readRestyleStyle,
  resolveGroupPaintWrite,
} from '../src/utils/selectionRestyle.js';
import { highlighterInkOpacity } from '../src/utils/suiteOpacity.js';

const wave = () => Array.from({ length: 24 }, (_, i) => ({ x: 20 + i * 3, y: 40 + Math.sin(i / 3) * 6 }));

// The colour SVGAnnotationLayer hands buildFreehandCommitJSON for a new
// highlighter stroke (quick colours on), before and with the flag.
const todayColour = (hex, opacity) => composeAnnotationColor(hex, Math.min(Number(opacity) || 50, 60));
const suiteColour = (hex, opacity) => composeAnnotationColor(hex, highlighterInkOpacity(opacity, true));

const highlighter = (highlightColor, id = 'hl') => buildFreehandCommitJSON({
  tool: 'highlighter', id, points: wave(), strokeColor: '#ffff00', strokeOpacity: 50, highlightColor, strokeWidth: 20,
});

test('a new highlighter stroke at its default opacity is identical with the flag on', () => {
  for (const opacity of [undefined, 50, 60]) {
    assert.deepEqual(highlighter(suiteColour('#ffff00', opacity)), highlighter(todayColour('#ffff00', opacity)), `opacity ${opacity}`);
  }
  assert.equal(highlighter(suiteColour('#ffff00', 0)).fill, 'rgba(255, 255, 0, 0)');
  assert.equal(highlighter(suiteColour('#ffff00', 50)).fill, 'rgba(255, 255, 0, 0.5)');
  // The menu's 75% is now drawn as 75% (it was capped at 60%).
  assert.equal(highlighter(suiteColour('#ffff00', 75)).fill, 'rgba(255, 255, 0, 0.75)');
  assert.equal(highlighter(todayColour('#ffff00', 75)).fill, 'rgba(255, 255, 0, 0.6)');
});

test('a picked highlighter stroke shows its own opacity and the menu changes only that', () => {
  const mark = highlighter('rgba(255, 193, 7, 0.3)');
  assert.equal(readRestyleStyle(mark).strokeOpacity, 30, 'the old fixed amber reads 30% in the slider');
  const next = applyRestyleChange(mark, { kind: 'strokeOpacity', opacity: 75 });
  assert.equal(next.fill, 'rgba(255, 193, 7, 0.75)');
  assert.deepEqual({ ...next, fill: mark.fill }, mark, 'nothing else on the stroke changes');
  // Picking the opacity it already has is no change (no undo step).
  assert.equal(applyRestyleChange(mark, { kind: 'strokeOpacity', opacity: 30 }), null);
});

test('a menu pick on a group is one write; an unchanged value is skipped', () => {
  assert.deepEqual(resolveGroupPaintWrite('strokeOpacity', 25, 50, null), {
    action: 'apply', change: { kind: 'strokeOpacity', opacity: 25 },
  });
  assert.deepEqual(resolveGroupPaintWrite('fillOpacity', 10, 40, null), {
    action: 'apply', change: { kind: 'fillOpacity', opacity: 10 },
  });
  assert.deepEqual(resolveGroupPaintWrite('fillOpacity', 40, 40, null), { action: 'skip' });
  const page = { objects: [highlighter('rgba(255, 255, 0, 0.5)', 'a'), highlighter('rgba(0, 255, 0, 0.4)', 'b')] };
  const next = applyRestyleChangeToPage(page, [{ index: 0 }, { index: 1 }], { kind: 'strokeOpacity', opacity: 25 });
  assert.deepEqual(next.objects.map((object) => object.fill), ['rgba(255, 255, 0, 0.25)', 'rgba(0, 255, 0, 0.25)']);
});

const rect = (patch = {}) => buildBoundaryShapeCommitJSON({
  tool: 'rect', id: 'r1', start: { x: 10, y: 10 }, end: { x: 90, y: 60 },
  strokeColor: '#ff0000', strokeOpacity: 100, fillColor: '#00ff00', fillOpacity: 40, strokeWidth: 2,
  lineBorderStyle: 'solid', ...patch,
});

test('a new shape takes the Fill opacity and the Border opacity it is drawn with', () => {
  const shape = rect({ strokeOpacity: 75, fillOpacity: 25 });
  assert.equal(shape.fill, 'rgba(0, 255, 0, 0.25)');
  assert.equal(shape.stroke, 'rgba(255, 0, 0, 0.75)');
  // A shape with no fill (the tool's default: white at 0%) has none to show.
  assert.equal(readRestyleStyle(rect({ fillColor: '#ffffff', fillOpacity: 0 })).fillOpacity, 0);
});

test('Fill opacity on a picked shape changes only its fill; Border opacity only its border', () => {
  const shape = rect();
  assert.equal(readRestyleStyle(shape).fillOpacity, 40);
  const filled = applyRestyleChange(shape, { kind: 'fillOpacity', opacity: 10 });
  assert.equal(filled.fill, 'rgba(0, 255, 0, 0.1)');
  assert.equal(filled.stroke, shape.stroke);
  const bordered = applyRestyleChange(shape, { kind: 'strokeOpacity', opacity: 50 });
  assert.equal(bordered.stroke, 'rgba(255, 0, 0, 0.5)');
  assert.equal(bordered.fill, shape.fill);
  assert.equal(applyRestyleChange(shape, { kind: 'fillOpacity', opacity: 40 }), null);
});

test('stroke at zero and fill at 1% keep the exact RGB through a custom 37% edit', () => {
  const original = rect({ strokeColor: '#123456', fillColor: '#654321' });
  const lowStroke = applyRestyleChange(original, { kind: 'strokeOpacity', opacity: 0 });
  const lowFill = applyRestyleChange(lowStroke, { kind: 'fillOpacity', opacity: 1 });
  assert.equal(lowFill.stroke, 'rgba(18, 52, 86, 0)');
  assert.equal(lowFill.fill, 'rgba(101, 67, 33, 0.01)');
  assert.equal(readRestyleStyle(lowFill).strokeOpacity, 0);
  assert.equal(readRestyleStyle(lowFill).fillOpacity, 1);
  assert.equal(applyRestyleChange(lowFill, { kind: 'strokeOpacity', opacity: 37 }).stroke, 'rgba(18, 52, 86, 0.37)');
  assert.equal(applyRestyleChange(lowFill, { kind: 'fillOpacity', opacity: 37 }).fill, 'rgba(101, 67, 33, 0.37)');
});
