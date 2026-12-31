// KAL-995: a dash is stored at the size a 2 pt line takes and grows with the
// line when it is drawn: the page, the canvas (thumbnails, eraser), print and
// the exported PDF. What is saved never changes.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { PDFDocument, PDFName, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import {
  dashCap, dashForLineStyle, describedDashArray, drawnDashArray, growDash, lineStyleForDash, pickedLineStyleData,
} from '../src/utils/lineStyleOptions.js';
import { applyRestyleChange, readRestyleStyle } from '../src/utils/selectionRestyle.js';
import { calloutLineStyleFromDash } from '../src/components/Callout/types.js';
import { drawAnnotationObject } from '../src/utils/annotationCanvasPainter.js';
import {
  savePDFWithAnnotationsPdfLib,
  savePDFWithFlattenedRegularAnnotationsForPrint,
} from '../src/utils/pdfAnnotationsPdfLib.js';

let server;
let svg;
before(async () => {
  server = await createServer({ logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' });
  svg = await server.ssrLoadModule('/src/utils/svgAnnotationRenderers.jsx');
});
after(() => server?.close());

const PAGE = { width: 400, height: 400 };
const POINTS = [{ x: 40, y: 40 }, { x: 240, y: 60 }, { x: 200, y: 220 }];
const mark = (type, strokeWidth, style) => ({
  type, id: `${type}-1`, left: 40, top: 40, width: 200, height: 160, stroke: '#ff0000', strokeWidth,
  strokeDashArray: dashForLineStyle(style), fill: 'transparent', scaleX: 1, scaleY: 1, data: { id: `${type}-1` },
  ...(type === 'line' ? { x1: -100, y1: -80, x2: 100, y2: 80 } : {}),
  ...(type === 'ellipse' ? { rx: 100, ry: 80 } : {}),
  ...(type === 'polygon' || type === 'polyline'
    ? { points: POINTS, pathOffset: { x: 140, y: 130 }, left: 140, top: 130, originX: 'center', originY: 'center' } : {}),
  ...(type === 'textbox' ? { text: 'Note', fontSize: 14, fontFamily: 'Helvetica', fill: '#000000' } : {}),
});
const RENDERERS = {
  rect: 'renderRect', ellipse: 'renderEllipse', line: 'renderLine', polygon: 'renderPolygon',
  polyline: 'renderPolyline', textbox: 'renderText',
};

const markupOf = (obj) => renderToStaticMarkup(React.createElement('svg', null, svg[RENDERERS[obj.type]](obj, 0)));

const canvasDashes = (obj) => {
  const dashes = [];
  const context = new Proxy({ globalAlpha: 1 }, {
    get: (target, key) => {
      if (key in target) return target[key];
      if (key === 'setLineDash') return (dash) => dashes.push([...dash]);
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      return () => {};
    },
    set: (target, key, value) => { target[key] = value; return true; },
  });
  drawAnnotationObject(context, obj);
  return dashes.filter((dash) => dash.length);
};

const pdfFile = async () => {
  const doc = await PDFDocument.create();
  doc.addPage([PAGE.width, PAGE.height]);
  const bytes = await doc.save();
  return { name: 'a.pdf', arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
};
const textOf = (stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
const printed = async (obj) => {
  const bytes = await savePDFWithFlattenedRegularAnnotationsForPrint(await pdfFile(), { 1: { objects: [obj] } }, { 1: PAGE }, { returnBytes: true });
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPage(0).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
  return streams.filter((stream) => stream instanceof PDFRawStream).map(textOf).join('\n');
};
const exportedAppearance = async (obj) => {
  const bytes = await savePDFWithAnnotationsPdfLib(await pdfFile(), { 1: { objects: [obj] } }, { 1: PAGE }, null, { returnBytes: true });
  const doc = await PDFDocument.load(bytes);
  const annot = doc.context.lookup(doc.getPage(0).node.lookup(PDFName.of('Annots')).asArray()[0]);
  return textOf(annot.lookup(PDFName.of('AP')).lookup(PDFName.of('N')));
};

test('a dash keeps its stored size up to 2 pt and grows in proportion past it', () => {
  for (const width of [0, 0.5, 1, 2]) assert.deepEqual(growDash([6, 4], width), [6, 4]);
  assert.deepEqual(growDash([6, 4], 3), [9, 6]);
  assert.deepEqual(growDash([6, 4], 8), [24, 16]);
  assert.deepEqual(growDash([13, 6], 8), [52, 24]);
  assert.deepEqual(growDash([11, 4, 2, 4], 8), [44, 16, 8, 16]);
  assert.deepEqual(growDash([5, 5], 8), [5, 5], 'not a line style: a marker that needs an Entity');
  assert.equal(growDash(null, 8), null);
  assert.equal(growDash([], 8), null);
});

test("a mark from another maker's PDF keeps its own dash until a line style is picked", () => {
  const foreign = { ...mark('rect', 8, 'dashed'), isPdfImported: true, pdfAnnotationId: '12R' };
  assert.deepEqual(drawnDashArray(foreign), [6, 4]);
  assert.deepEqual(drawnDashArray({ ...foreign, appAnnotationId: 'rect-1' }), [24, 16], "Survey's own export, opened again");
  assert.deepEqual(drawnDashArray({ ...foreign, data: { appAnnotationMetadata: { id: 'rect-1' } } }), [24, 16]);
  const picked = applyRestyleChange(foreign, { kind: 'lineStyle', style: 'dotted' });
  assert.deepEqual(picked.strokeDashArray, [2, 4]);
  assert.deepEqual(drawnDashArray({ ...foreign, strokeDashArray: [2, 4] }), [2, 4], 'its own dash, not our dots');
  assert.deepEqual(drawnDashArray(picked), [0, 17.28]);
  assert.deepEqual(pickedLineStyleData(mark('rect', 8)), {}, 'a mark made here needs no note');
});

test('a dash grown for its width reads back as its style', () => {
  for (const style of ['dashed', 'dotted', 'longDash', 'dashDot']) {
    assert.equal(lineStyleForDash(growDash(dashForLineStyle(style), 8), 8), style);
  }
  assert.equal(lineStyleForDash([24, 16]), 'solid');
  assert.equal(readRestyleStyle({ ...mark('rect', 8), strokeDashArray: [24, 16] }).lineStyle, 'dashed');
  assert.equal(calloutLineStyleFromDash([8, 16], 8), 'dotted');
  assert.equal(calloutLineStyleFromDash([6, 4]), 'dashed');
});

for (const type of Object.keys(RENDERERS)) {
  test(`${type}: page, canvas, print and exported PDF draw the same dash, and the mark is untouched`, async () => {
    for (const [width, svgDash, runs] of [[2, '6 4', [6, 4]], [8, '24 16', [24, 16]]]) {
      const obj = mark(type, width, 'dashed');
      const saved = structuredClone(obj);
      assert.match(markupOf(obj), new RegExp(`stroke-dasharray="${svgDash}"`));
      assert.deepEqual(canvasDashes(obj)[0], runs);
      assert.match(await printed(obj), new RegExp(`\\[${svgDash}\\] 0 d`));
      assert.match(await exportedAppearance(obj), new RegExp(`\\[${svgDash}\\] 0 d`));
      assert.deepEqual(obj, saved);
    }
  });
}

test('Dotted is round dots, on every surface, and a PDF describes it with a dash another app can redraw', () => {
  assert.deepEqual(growDash([2, 4], 1), [0, 4.32]);
  assert.deepEqual(growDash([2, 4], 8), [0, 17.28]);
  assert.equal(dashCap([0, 4.32]), 'round');
  assert.equal(dashCap([6, 4]), 'butt');
  assert.deepEqual(describedDashArray(mark('rect', 8, 'dotted')), [8, 16]);
  assert.equal(lineStyleForDash([0, 17.28]), 'dotted');
});

for (const type of Object.keys(RENDERERS)) {
  test(`${type}: the dots have round ends on the page, the canvas, in print and in the exported PDF`, async () => {
    const obj = mark(type, 8, 'dotted');
    const drawn = markupOf(obj).match(/<[a-z]+ [^>]*stroke-dasharray="0 17.28"[^>]*>/g);
    assert.ok(drawn?.length);
    for (const tag of drawn) assert.match(tag, /stroke-linecap="round"/);
    assert.deepEqual(canvasDashes(obj)[0], [0, 17.28]);
    for (const content of [await printed(obj), await exportedAppearance(obj)]) {
      assert.match(content, /\[0 17\.28\] 0 d/);
      assert.match(content, /\b1 J\b/);
    }
  });
}

test('a solid polygon prints with no dash', async () => {
  assert.doesNotMatch(await printed(mark('polygon', 8, 'solid')), /\[[\d. ]+\] 0 d/);
});
