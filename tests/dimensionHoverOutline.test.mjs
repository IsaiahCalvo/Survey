// A drawn Length sits off its measured points. Its hover outline traces the
// drawn line and its two leaders, never the bare paper between the points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const layer = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');

test('a drawn Length skips the outline between its measured points', () => {
  assert.match(layer, /annotationIsHovered && \(lineIsCurved \|\| !isDimensionMeasure\(renderObj\)\) && \(\(\) => \{/);
});

test('its outline is the drawn line and both leaders', () => {
  const at = layer.indexOf('data-hover-halo="dimension"');
  assert.ok(at > 0);
  assert.match(layer.slice(at, at + 200), /\[\[geo\.a, geo\.b\], \.\.\.geo\.extensions\]/);
});

test('letting go of a turned counter pin saves the turn', () => {
  const at = layer.indexOf('const counterRotateHandlers = {');
  const up = layer.slice(layer.indexOf('onPointerUp', at), layer.indexOf('onPointerCancel', at));
  assert.match(up, /commitCounterHandlePreview\(preview\)/);
});
