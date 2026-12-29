import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { drawSvgPath } from 'pdf-lib';
import { trueQuadratics } from '../src/utils/pdfTrueQuadratics.js';

const drawn = (d) => trueQuadratics(drawSvgPath(d, { x: 0, y: 0, scale: 1, rotate: { type: 'degrees', angle: 0 }, borderWidth: 1 }))
  .map((operator) => [operator.name, ...(operator.args || []).map((arg) => arg?.asNumber?.())])
  .filter(([name]) => ['m', 'l', 'c', 'v', 'h'].includes(name));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const cubicAt = ([x0, y0], [, x1, y1, x2, y2, x3, y3], t) => {
  const u = 1 - t;
  const at = (a, b, c, d) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
  return [at(x0, x1, x2, x3), at(y0, y1, y2, y3)];
};

test('a bent line goes through its middle handle in the PDF too', () => {
  // From (80, 150) to (280, 150), bent through (180, 210).
  const [, curve] = drawn('M 80 150 Q 180 270 280 150');
  assert.equal(curve[0], 'c');
  const [x, y] = cubicAt([80, 150], curve, 0.5);
  near(x, 180);
  near(y, 210);
});

test('each curve starts where the one before it ended', () => {
  const ops = drawn('M 0 0 Q 10 20 20 0 L 40 0 C 41 1 42 2 60 0 Q 70 20 80 0 Z Q 5 5 10 0');
  assert.deepEqual(ops.slice(0, 7).map(([name]) => name), ['m', 'c', 'l', 'c', 'c', 'h', 'c']);
  near(ops[4][1], 60 + 20 / 3);
  near(ops[4][2], 40 / 3);
  near(ops[6][1], 10 / 3); // back at the start after the close
});

test('no curve reaches a file as pdf-lib writes a "Q"', () => {
  const source = readFileSync(new URL('../src/utils/pdfAnnotationsPdfLib.js', import.meta.url), 'utf8');
  assert.match(source, /trueQuadratics\(buildSvgPathOperators\(/);
  assert.match(source, /return trueQuadratics\(ops\)/);
});
