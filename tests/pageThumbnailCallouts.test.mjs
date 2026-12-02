// Tester #1924: Pages panel thumbnails paint callouts (boxes, text, and leaders).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageMarksPaintPlan, selectPageThumbnailMarkup } from '../src/sidebar/pageMarksPaintPlan.js';
import { paintAnnotationCanvas } from '../src/utils/annotationCanvasPainter.js';
import { applyCalloutListToByPage } from '../src/utils/calloutAnnotationBridge.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = { width: 612, height: 792 };

/**
 * Minimal rasterizing 2D canvas context for verifying that paintAnnotationCanvas
 * actually marks pixels in the thumbnail backing store (leader lines, box,
 * arrowhead, and text) rather than skipping callout slots.
 */
function createRasterContext(width, height) {
  const pixels = new Uint8Array(width * height);
  const strokes = [];
  const texts = [];
  let transform = [1, 0, 0, 1, 0, 0];
  let pathOps = [];
  const stateStack = [];
  let state = {
    strokeStyle: '#000000',
    fillStyle: '#000000',
    globalAlpha: 1,
    lineWidth: 1,
    font: '12px Arial',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
  };

  const toDevice = (x, y) => [
    transform[0] * x + transform[2] * y + transform[4],
    transform[1] * x + transform[3] * y + transform[5],
  ];

  const markPixel = (px, py) => {
    const ix = Math.round(px);
    const iy = Math.round(py);
    if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
      pixels[iy * width + ix] = 255;
    }
  };

  const rasterLine = (x1, y1, x2, y2) => {
    const [dx1, dy1] = toDevice(x1, y1);
    const [dx2, dy2] = toDevice(x2, y2);
    const steps = Math.max(1, Math.ceil(Math.hypot(dx2 - dx1, dy2 - dy1)));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      markPixel(dx1 + (dx2 - dx1) * t, dy1 + (dy2 - dy1) * t);
    }
  };

  const rasterRectEdge = (x, y, w, h) => {
    rasterLine(x, y, x + w, y);
    rasterLine(x + w, y, x + w, y + h);
    rasterLine(x + w, y + h, x, y + h);
    rasterLine(x, y + h, x, y);
  };

  const rasterRectFill = (x, y, w, h) => {
    const [x1, y1] = toDevice(x, y);
    const [x2, y2] = toDevice(x + w, y + h);
    const minX = Math.max(0, Math.floor(Math.min(x1, x2)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y1, y2)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(y1, y2)));
    for (let iy = minY; iy <= maxY; iy += 1) {
      for (let ix = minX; ix <= maxX; ix += 1) {
        pixels[iy * width + ix] = 255;
      }
    }
  };

  const context = {
    canvas: { width, height },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v) { state.fillStyle = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v) { state.globalAlpha = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v) { state.lineWidth = v; },
    get font() { return state.font; },
    set font(v) { state.font = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v) { state.textBaseline = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; },
    set lineJoin(v) { state.lineJoin = v; },
    save() {
      stateStack.push({ state: { ...state }, transform: [...transform] });
    },
    restore() {
      const prev = stateStack.pop();
      if (prev) {
        state = prev.state;
        transform = prev.transform;
      }
    },
    setTransform(a, b, c, d, e, f) {
      transform = [a, b, c, d, e, f];
    },
    getTransform() {
      const [a, b, c, d, e, f] = transform;
      return { a, b, c, d, e, f };
    },
    translate(tx, ty) {
      transform[4] += transform[0] * tx + transform[2] * ty;
      transform[5] += transform[1] * tx + transform[3] * ty;
    },
    scale(sx, sy) {
      transform[0] *= sx;
      transform[1] *= sx;
      transform[2] *= sy;
      transform[3] *= sy;
    },
    rotate() {},
    setLineDash() {},
    getLineDash() { return []; },
    clearRect() {
      pixels.fill(0);
    },
    beginPath() {
      pathOps = [];
    },
    moveTo(x, y) {
      pathOps.push({ op: 'moveTo', x, y });
    },
    lineTo(x, y) {
      pathOps.push({ op: 'lineTo', x, y });
    },
    closePath() {
      pathOps.push({ op: 'closePath' });
    },
    rect(x, y, w, h) {
      pathOps.push({ op: 'rect', x, y, w, h });
    },
    arc(x, y) {
      pathOps.push({ op: 'point', x, y });
    },
    stroke() {
      if (state.globalAlpha <= 0) return;
      strokes.push(String(state.strokeStyle).toLowerCase());
      let cur = null;
      let start = null;
      for (const item of pathOps) {
        if (item.op === 'moveTo') {
          cur = item;
          start = item;
        } else if (item.op === 'lineTo' && cur) {
          rasterLine(cur.x, cur.y, item.x, item.y);
          cur = item;
        } else if (item.op === 'closePath' && cur && start) {
          rasterLine(cur.x, cur.y, start.x, start.y);
          cur = start;
        } else if (item.op === 'rect') {
          rasterRectEdge(item.x, item.y, item.w, item.h);
        } else if (item.op === 'point') {
          const [dx, dy] = toDevice(item.x, item.y);
          markPixel(dx, dy);
        }
      }
    },
    fill() {
      if (state.globalAlpha <= 0) return;
      let cur = null;
      for (const item of pathOps) {
        if (item.op === 'moveTo') {
          cur = item;
          const [dx, dy] = toDevice(item.x, item.y);
          markPixel(dx, dy);
        } else if (item.op === 'lineTo' && cur) {
          rasterLine(cur.x, cur.y, item.x, item.y);
          cur = item;
        } else if (item.op === 'rect') {
          rasterRectFill(item.x, item.y, item.w, item.h);
        } else if (item.op === 'point') {
          const [dx, dy] = toDevice(item.x, item.y);
          markPixel(dx, dy);
        }
      }
    },
    strokeRect(x, y, w, h) {
      if (state.globalAlpha <= 0) return;
      strokes.push(String(state.strokeStyle).toLowerCase());
      rasterRectEdge(x, y, w, h);
    },
    fillRect(x, y, w, h) {
      if (state.globalAlpha <= 0) return;
      rasterRectFill(x, y, w, h);
    },
    measureText(str) {
      return {
        width: String(str || '').length * 7,
        actualBoundingBoxAscent: 9,
        actualBoundingBoxDescent: 3,
      };
    },
    fillText(str, x, y) {
      if (state.globalAlpha <= 0 || !str) return;
      texts.push(String(str));
      const [dx, dy] = toDevice(x, y);
      markPixel(dx, dy);
    },
  };

  const countPaintedPixels = () => pixels.reduce((sum, v) => sum + (v > 0 ? 1 : 0), 0);
  const countPaintedPixelsInRect = (x0, y0, x1, y1) => {
    const minX = Math.max(0, Math.floor(Math.min(x0, x1)));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1)));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1)));
    let count = 0;
    for (let iy = minY; iy <= maxY; iy += 1) {
      for (let ix = minX; ix <= maxX; ix += 1) {
        if (pixels[iy * width + ix] > 0) count += 1;
      }
    }
    return count;
  };

  return { context, strokes, texts, countPaintedPixels, countPaintedPixelsInRect };
}

test('#1924: a page with only a callout paints callout box, leader, and text pixels in its thumbnail', () => {
  const callout = {
    id: 'callout-thumb-1',
    pageNumber: 9,
    text: 'Check beam',
    arrowTip: { x: 0.75, y: 0.55 },
    knee: { x: 0.55, y: 0.35 },
    textBoxPosition: { x: 0.12, y: 0.15 },
    textBoxWidth: 0.28,
    textBoxHeight: 0.08,
    style: {
      borderColor: '#be123c',
      lineColor: '#be123c',
      lineThickness: 3,
      fontColor: '#881337',
      fontSize: 16,
      bold: true,
    },
  };
  const byPage = applyCalloutListToByPage({}, [callout], { 9: PAGE });
  const markup = selectPageThumbnailMarkup(byPage[9], 9);

  assert.equal(markup.callouts.length, 1);
  assert.equal(markup.callouts[0].id, 'callout-thumb-1');

  const plan = pageMarksPaintPlan({
    pageWidth: PAGE.width,
    pageHeight: PAGE.height,
    boxWidth: 120,
    dpr: 2,
    markup,
  });
  assert.ok(plan, 'callout-only page produces a paint plan');
  assert.equal(plan.options.callouts.length, 1);

  const surface = createRasterContext(plan.width, plan.height);
  const result = paintAnnotationCanvas(surface.context, plan.options);

  assert.equal(result.calloutCount, 1);
  assert.ok(surface.countPaintedPixels() > 50, `expected callout pixels in thumbnail, got ${surface.countPaintedPixels()}`);
  assert.ok(surface.texts.includes('Check beam'), 'callout text painted into thumbnail');

  // Leader region around the knee -> arrowTip segment must have painted pixels.
  const leaderPixels = surface.countPaintedPixelsInRect(
    plan.width * 0.5,
    plan.height * 0.3,
    plan.width * 0.8,
    plan.height * 0.6,
  );
  assert.ok(leaderPixels > 10, `expected leader/arrowhead pixels, got ${leaderPixels}`);

  // Text box region must have painted pixels.
  const boxPixels = surface.countPaintedPixelsInRect(
    plan.width * 0.1,
    plan.height * 0.12,
    plan.width * 0.42,
    plan.height * 0.28,
  );
  assert.ok(boxPixels > 20, `expected callout box pixels, got ${boxPixels}`);
});

test('#1924: print-fidelity page 9 callout paints non-zero pixels in its thumbnail', () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'debug', 'fixtures', 'print-fidelity.manifest.json'), 'utf8'),
  );
  const page9Callouts = (manifest.callouts || []).filter((c) => Number(c.pageNumber) === 9);
  assert.ok(page9Callouts.length > 0, 'print-fidelity fixture has a callout on page 9');

  const byPage = applyCalloutListToByPage({}, page9Callouts, { 9: PAGE });
  const markup = selectPageThumbnailMarkup(byPage[9], 9);
  const plan = pageMarksPaintPlan({
    pageWidth: PAGE.width,
    pageHeight: PAGE.height,
    boxWidth: 140,
    dpr: 2,
    markup,
  });
  assert.ok(plan);

  const surface = createRasterContext(plan.width, plan.height);
  paintAnnotationCanvas(surface.context, plan.options);

  assert.ok(surface.countPaintedPixels() > 50, 'print-fidelity page 9 callout paints pixels');
  assert.ok(surface.texts.includes('Callout text'), 'print-fidelity page 9 callout text paints');
});

test('#1924: callouts keep z-order with shapes and survey-scoped callouts stay hidden in regular thumbnails', () => {
  const regularCallout = {
    id: 'c-regular',
    pageNumber: 2,
    text: 'Note',
    arrowTip: { x: 0.7, y: 0.5 },
    knee: { x: 0.5, y: 0.4 },
    textBoxPosition: { x: 0.1, y: 0.1 },
    textBoxWidth: 0.25,
    textBoxHeight: 0.08,
    style: { borderColor: '#00ff00', lineColor: '#00ff00', lineThickness: 2 },
  };
  const surveyCallout = {
    ...regularCallout,
    id: 'c-survey',
    moduleId: 'mod-1',
    style: { borderColor: '#0000ff', lineColor: '#0000ff', lineThickness: 2 },
  };
  let byPage = applyCalloutListToByPage({}, [regularCallout, surveyCallout], { 2: PAGE });
  byPage = {
    2: {
      objects: [
        ...byPage[2].objects,
        { type: 'rect', id: 'r-top', left: 50, top: 50, width: 100, height: 100, stroke: '#ff0000', strokeWidth: 2, fill: 'transparent' },
      ],
    },
  };

  const markup = selectPageThumbnailMarkup(byPage[2], 2);
  assert.deepEqual(markup.callouts.map((c) => c.id), ['c-regular']);

  const plan = pageMarksPaintPlan({
    pageWidth: PAGE.width,
    pageHeight: PAGE.height,
    boxWidth: 120,
    dpr: 1,
    markup,
  });
  const surface = createRasterContext(plan.width, plan.height);
  paintAnnotationCanvas(surface.context, plan.options);

  const firstCalloutStroke = surface.strokes.findIndex((s) => s.includes('#00ff00'));
  const firstRectStroke = surface.strokes.findIndex((s) => s.includes('#ff0000'));
  assert.ok(firstCalloutStroke >= 0 && firstRectStroke >= 0, 'both callout and rect painted');
  assert.ok(firstCalloutStroke < firstRectStroke, 'callout paints in its z-order slot before the top rect');
});

test('#1924: PageMarksOverlay derives callouts instead of passing an empty list', () => {
  const overlay = fs.readFileSync(path.join(root, 'src', 'sidebar', 'PageMarksOverlay.jsx'), 'utf8');
  assert.match(overlay, /selectPageThumbnailMarkup\(pageAnnotations,\s*pageNumber\)/);
  assert.doesNotMatch(overlay, /selectPageMarkup\(pageAnnotations,\s*\[\]/);
});
