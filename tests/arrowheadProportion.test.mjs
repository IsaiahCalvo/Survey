// KAL-1060 (owner 2026-12-30): "the arrow head is proportional to the arrow
// line as it gets resized". A head takes its size from the line's width, but
// never more than 3/8 of the line's own length, on every surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import {
  ARROWHEAD_STYLES,
  HEAD_LENGTH_SHARE,
  LINE_ENDING_SET_DRAWBOARD,
  buildArrowheadRenderSpec,
  buildLineRenderSpec,
  classicHeadSize,
  curvedLineLength,
  groupArrowHeadSize,
  lineEndingBodyInset,
  pathLength,
} from '../src/utils/lineRenderHelpers.js';
import { drawAnnotationObject } from '../src/utils/annotationCanvasPainter.js';
import { arrowheadBounds } from '../src/utils/arrowheadEdge.js';
import { arrowHead as photoArrowHead } from '../src/projectPhotos/projectPhotos.js';
import { savePDFWithFlattenedRegularAnnotationsForPrint } from '../src/utils/pdfAnnotationsPdfLib.js';

const drawboard = LINE_ENDING_SET_DRAWBOARD;
const STYLES = Object.values(ARROWHEAD_STYLES).filter((style) => style !== ARROWHEAD_STYLES.NONE);
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

const line = (length, { sw = 1, style = 'vShape', start = 'none', set = drawboard, midpoint } = {}) => ({
  type: 'Line', tool: 'arrow', left: 20, top: 100, width: length, height: 0,
  x1: -length / 2, y1: 0, x2: length / 2, y2: 0, stroke: '#e5202e', strokeWidth: sw,
  data: { arrowheadStyle: style, startArrowheadStyle: start, ...(set ? { lineEndingSet: set } : {}), ...(midpoint ? { midpoint } : {}) },
});
/** How far an open arrow's arms run back along a level line. */
const openReach = (spec) => spec.shapes[0].points[1].x - spec.shapes[0].points[0].x;

test("the owner's arrow: 1 pt wide and 11 long, the head keeps to 3/8 of it", () => {
  const reach = openReach(buildLineRenderSpec(line(11)).arrowhead);
  near(reach, HEAD_LENGTH_SHARE * 11);
  assert.ok(reach < 8 * Math.cos(Math.PI / 6), 'smaller than the full head');
});

test('the head grows with the line, then holds: a normal arrow looks as it did', () => {
  const reach = [4, 8, 12, 16, 18, 20, 60, 400].map((length) => openReach(buildLineRenderSpec(line(length)).arrowhead));
  reach.forEach((value, i) => assert.ok(i === 0 || value >= reach[i - 1] - 1e-9));
  const full = 8 * Math.cos(Math.PI / 6);
  near(reach[5], full);
  near(reach[7], full);
  for (const style of STYLES) {
    for (const geometry of [drawboard, null]) {
      assert.deepEqual(
        buildArrowheadRenderSpec(style, 100, 50, 30, '#f00', 3, { geometry, length: 200 }),
        buildArrowheadRenderSpec(style, 100, 50, 30, '#f00', 3, { geometry }),
      );
      assert.equal(lineEndingBodyInset(style, 3, geometry, 200), lineEndingBodyInset(style, 3, geometry));
    }
  }
});

test('the outline keeps the width of the line, so head and shaft match', () => {
  const { arrowhead } = buildLineRenderSpec(line(20, { sw: 4 }));
  assert.equal(arrowhead.shapes[0].strokeWidth, 4);
});

test('two heads on a short line leave shaft between them, in every style and both size sets', () => {
  for (const set of [drawboard, null]) {
    for (const style of STYLES) {
      for (const length of [6, 10, 20, 50]) {
        const { line: body } = buildLineRenderSpec(line(length, { style, start: style, set }));
        assert.ok(body.x2 >= body.x1 - 1e-9, `${style} ${set} ${length}: the shaft never turns round`);
        const box = arrowheadBounds(style, 0, 0, 0, 1, set, length);
        // Classic heads sit part past the end; only the part over the line counts.
        assert.ok(-box.minX < length / 2 + 2, `${style} ${set} ${length}: ${-box.minX}`);
      }
    }
  }
});

test('older marks (classic sizes) and the oldest grouped arrows follow the same share', () => {
  assert.equal(classicHeadSize(2), 8);
  assert.equal(classicHeadSize(2, 200), 8);
  assert.equal(classicHeadSize(2, 10), 3.75);
  assert.equal(classicHeadSize(10, 200), 30);
  assert.equal(groupArrowHeadSize(1, 200), 6);
  assert.equal(groupArrowHeadSize(1, 8), 3);
  const short = buildLineRenderSpec(line(10, { style: 'openTriangle', set: null })).arrowhead;
  assert.equal(short.headSize, 3.75);
  assert.ok(short.polygon.strokeWidth < 2 && short.polygon.strokeWidth >= 1);
});

test('a bend counts along the bend, a polyline along its whole run', () => {
  const from = { x: 0, y: 0 };
  const to = { x: 10, y: 0 };
  near(curvedLineLength(from, to, { x: 5, y: 0 }), 10);
  assert.ok(curvedLineLength(from, to, { x: 5, y: 20 }) > 40);
  near(pathLength([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 10 }]), 11);
  const bent = buildLineRenderSpec(line(10, { midpoint: { x: 25, y: 130 } }));
  assert.equal(bent.kind, 'curved');
  const { points } = bent.arrowhead.shapes[0];
  near(Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y), 8);
});

test('a line with no length, or a bad one, never gives a broken number', () => {
  for (const geometry of [drawboard, null]) {
    for (const length of [0, NaN, Infinity, undefined, null]) {
      const text = JSON.stringify(buildArrowheadRenderSpec('openTriangle', 5, 5, 0, '#000', 2, { geometry, length }));
      assert.doesNotMatch(text, /null|NaN/);
    }
  }
});

test('a photo arrow holds its head to the same share', () => {
  assert.equal(100 - photoArrowHead(0, 0, 100, 0, 4)[1][0], 16);
  assert.equal(20 - photoArrowHead(0, 0, 20, 0, 4)[1][0], 20 * HEAD_LENGTH_SHARE);
});

/** A canvas stand-in that keeps every point it is given, in page space. */
function recordingContext() {
  const points = [];
  let m = { x: 0, y: 0, cos: 1, sin: 0 };
  const saved = [];
  const add = (x, y) => points.push({ x: m.x + x * m.cos - y * m.sin, y: m.y + x * m.sin + y * m.cos });
  const known = {
    points, moveTo: add, lineTo: add,
    save: () => saved.push(m), restore: () => { m = saved.pop() || m; },
    translate: (x, y) => { m = { ...m, x: m.x + x * m.cos - y * m.sin, y: m.y + x * m.sin + y * m.cos }; },
    rotate: (a) => { m = { ...m, cos: m.cos * Math.cos(a) - m.sin * Math.sin(a), sin: m.sin * Math.cos(a) + m.cos * Math.sin(a) }; },
  };
  return new Proxy(known, { get: (t, key) => (key in t ? t[key] : () => {}), set: (t, key, value) => { t[key] = value; return true; } });
}

test('the fast canvas draws the same small head the page does', () => {
  const context = recordingContext();
  drawAnnotationObject(context, line(12, { style: 'solidTriangle', set: null }));
  const halfHeight = Math.max(...context.points.map((p) => Math.abs(p.y - 100)));
  near(halfHeight, classicHeadSize(1, 12) / 2);
});

test('the exported PDF draws the same small head', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const source = await doc.save();
  const file = { name: 'a.pdf', arrayBuffer: async () => source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) };
  const reach = async (length) => {
    const bytes = await savePDFWithFlattenedRegularAnnotationsForPrint(
      file, { 1: { objects: [line(length, { style: 'solidTriangle' })] } }, { 1: { width: 200, height: 200 } }, null, { returnBytes: true },
    );
    const out = await PDFDocument.load(bytes);
    const text = out.context.enumerateIndirectObjects()
      .filter(([, object]) => object instanceof PDFRawStream)
      .map(([, object]) => { try { return Buffer.from(decodePDFRawStream(object).decode()).toString('latin1'); } catch { return ''; } })
      .join('\n');
    // The filled triangle's half height is 3.6 units of the head either side.
    const ys = [...text.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g)].map((hit) => Number(hit[2]));
    return Math.max(...ys) - Math.min(...ys);
  };
  const unit = (HEAD_LENGTH_SHARE * 10) / (8 * Math.cos(Math.PI / 6));
  near(await reach(100), 7.2, 0.01);
  near(await reach(10), 7.2 * unit, 0.01);
});
