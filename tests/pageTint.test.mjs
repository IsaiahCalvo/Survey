// KAL-1042: on screen a highlight tints the words under it. The marks' own
// layer can't mix with the PDF, so the highlights are painted in a box of the
// page that can (utils/pageTint.js, components/PageTint.jsx).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  hidesPage, liesOnCover, planPageTint, pointsBox, splitPageTint, tintsPage,
} from '../src/utils/pageTint.js';
import { getAnnotationWorldAABB } from '../src/utils/svgBoundingBox.js';

const box = (left, top, more = {}) => ({ type: 'rect', left, top, width: 40, height: 40, scaleX: 1, scaleY: 1, strokeWidth: 0, fill: '#f00', ...more });
const ink = (left, top) => box(left, top, { fill: '#ff0', globalCompositeOperation: 'multiply' });
const words = (overlapMode, markupType = 'highlight') => box(0, 0, { data: { type: 'text-markup', markupType, overlapMode } });
const plan = (...objects) => planPageTint(objects.map((obj, index) => ({ index, obj })), getAnnotationWorldAABB);

test('highlighter ink and See-through text highlights tint the page, and no other mark', () => {
  assert.equal(tintsPage(ink(0, 0)), true);
  assert.equal(tintsPage(words('layered')), true);
  assert.equal(tintsPage(words('uniform')), false, 'Solid ones are painted together');
  assert.equal(tintsPage(words('layered', 'underline')), false);
  assert.equal(tintsPage(box(0, 0)), false);
});

test('a picture, a stamp and a filled shape hide the page; a see-through or empty one does not', () => {
  assert.equal(hidesPage(box(0, 0)), true);
  assert.equal(hidesPage({ type: 'image', src: 'data:image/png;base64,' }), true);
  assert.equal(hidesPage({ type: 'textbox', fill: '#000', backgroundColor: '#fff' }), true);
  assert.equal(hidesPage({ type: 'textbox', fill: '#000' }), false);
  assert.equal(hidesPage(box(0, 0, { fill: 'transparent' })), false);
  assert.equal(hidesPage(box(0, 0, { fill: 'rgba(255,0,0,0.2)' })), false);
  assert.equal(hidesPage(box(0, 0, { opacity: 0.3 })), false);
  assert.equal(hidesPage(words('uniform')), false);
  assert.equal(hidesPage(ink(0, 0)), false);
});

test('a highlight on a filled shape stays with the marks, one under it or beside it tints the page', () => {
  assert.deepEqual([...plan(box(0, 0), ink(20, 20), ink(100, 0)).indices], [2]);
  assert.deepEqual([...plan(ink(20, 20), box(0, 0)).indices], [0]);
  const { covers } = plan(box(0, 0));
  assert.equal(liesOnCover(pointsBox([{ x: 10, y: 10 }, { x: 90, y: 20 }]), covers), true);
  assert.equal(liesOnCover(pointsBox([{ x: 60, y: 10 }, { x: 90, y: 20 }]), covers), false);
  assert.equal(liesOnCover(pointsBox([]), covers), false);
});

test('a small page picture gets the highlights first, then the rest', () => {
  const marks = [box(0, 0), ink(100, 0), words('uniform')];
  const { tint, rest } = splitPageTint(marks, getAnnotationWorldAABB);
  assert.deepEqual(tint, [marks[1], marks[2]]);
  assert.deepEqual(rest, [marks[0]]);
  const plain = [box(0, 0)];
  assert.equal(splitPageTint(plain, getAnnotationWorldAABB).rest, plain);
});

test('the box itself mixes with the page, and lies over the ink on a dark page', () => {
  const css = readFileSync(new URL('../src/styles/pageTint.css', import.meta.url), 'utf8');
  assert.match(css, /\n\[data-page-tint\] \{[^}]*mix-blend-mode: multiply/);
  assert.match(css, /html\[data-dark-pages="on"\] \[data-page-tint\] \{\s*mix-blend-mode: normal/);
  assert.match(css, /\[data-tint-source\] \{\s*opacity: 0/);
});
