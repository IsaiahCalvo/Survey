import test from 'node:test';
import assert from 'node:assert/strict';
import { turnPageMarks, turnPageObject, turnMarkerBounds, quarterTurnPoint } from '../src/utils/pageTurnMarks.js';
import { transformPageState } from '../src/utils/pageAnnotationReindex.js';
import { inversePageOperation } from '../src/utils/pageOperationHistory.js';
import { lineWorldPoints } from '../src/utils/groupResize.js';

const W = 792;
const H = 612;
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);

test('a quarter turn maps the page frame onto the sideways one', () => {
  const cw = quarterTurnPoint(90, { width: W, height: H });
  assert.deepEqual(cw({ x: 0, y: 0 }), { x: H, y: 0 });
  assert.deepEqual(cw({ x: W, y: H }), { x: 0, y: W });
  const ccw = quarterTurnPoint(-90, { width: W, height: H });
  assert.deepEqual(ccw({ x: 0, y: 0 }), { x: 0, y: W });
});

test('a box turns about its centre and takes the quarter', () => {
  const rect = { type: 'rect', left: 40, top: 60, width: 100, height: 50, angle: 0, strokeWidth: 0 };
  const turned = turnPageObject(rect, 90, { width: W, height: H });
  close(turned.angle, 90, 'angle');
  // centre (90, 85) -> (H - 85, 90)
  close(turned.left + 50, H - 85, 'centre x');
  close(turned.top + 25, 90, 'centre y');
});

const rotatedCorners = (obj) => {
  const w = Math.abs((obj.width || 0) * (obj.scaleX ?? 1));
  const h = Math.abs((obj.height || 0) * (obj.scaleY ?? 1));
  const cx = (obj.left || 0) + w / 2;
  const cy = (obj.top || 0) + h / 2;
  const rad = ((obj.angle || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ].map(([dx, dy]) => ({
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  }));
};

test('text boxes rotate with the page across 90, 180, 270 and 360 degrees with zero drift (#1731)', () => {
  // Wide text box placed near the bottom edge of a landscape sheet (repro of #1731).
  const text = { type: 'textbox', left: 370, top: 530, width: 160, height: 48, scaleX: 1, scaleY: 1, angle: 0, text: 'here we see the eraser test' };
  const origCorners = rotatedCorners(text);

  let cur = text;
  let frame = { width: W, height: H };
  let expectedCorners = origCorners;
  for (const expectedAngle of [90, 180, 270, 0]) {
    const mapPoint = quarterTurnPoint(90, frame);
    expectedCorners = expectedCorners.map(mapPoint);
    cur = turnPageObject(cur, 90, frame);
    close(cur.angle, expectedAngle, `angle after ${expectedAngle}`);
    const actualCorners = rotatedCorners(cur);
    actualCorners.forEach((p, idx) => {
      close(p.x, expectedCorners[idx].x, `corner ${idx} x at ${expectedAngle}`);
      close(p.y, expectedCorners[idx].y, `corner ${idx} y at ${expectedAngle}`);
    });
    // At 90 deg CW, every corner stays inside [0, H] x [0, W] instead of drifting off the left edge.
    if (expectedAngle === 90) {
      actualCorners.forEach((p, idx) => {
        assert.ok(p.x >= 0 && p.x <= H, `corner ${idx} x inside rotated page: ${p.x}`);
        assert.ok(p.y >= 0 && p.y <= W, `corner ${idx} y inside rotated page: ${p.y}`);
      });
    }
    frame = { width: frame.height, height: frame.width };
  }
  close(cur.left, text.left, '360 roundtrip left');
  close(cur.top, text.top, '360 roundtrip top');
  close(cur.angle, 0, '360 roundtrip angle');

  // Counter-clockwise (-90) turn and i-text/text variants also rotate cleanly.
  const ccw = turnPageObject(text, -90, { width: W, height: H });
  close(ccw.angle, 270, 'ccw angle');
  const ccwExpected = origCorners.map(quarterTurnPoint(-90, { width: W, height: H }));
  rotatedCorners(ccw).forEach((p, idx) => {
    close(p.x, ccwExpected[idx].x, `ccw corner ${idx} x`);
    close(p.y, ccwExpected[idx].y, `ccw corner ${idx} y`);
  });

  const iText = { type: 'i-text', left: 100, top: 200, width: 120, height: 30, scaleX: 1, scaleY: 1, angle: 15, text: 'note' };
  const turnedIText = turnPageObject(iText, 90, { width: W, height: H });
  close(turnedIText.angle, 105, 'i-text preserves initial angle + 90');
  const iTextExpected = rotatedCorners(iText).map(quarterTurnPoint(90, { width: W, height: H }));
  rotatedCorners(turnedIText).forEach((p, idx) => {
    close(p.x, iTextExpected[idx].x, `i-text corner ${idx} x`);
    close(p.y, iTextExpected[idx].y, `i-text corner ${idx} y`);
  });
});

test('signatures and image stamps rotate with the page across 90, 180, 270 and 360 degrees (#1731)', () => {
  const sig = {
    id: 'sig-1',
    type: 'image',
    src: 'data:image/png;base64,iVBORw0KGgo=',
    pdfAnnotationType: 'Stamp',
    left: 120,
    top: 500,
    width: 140,
    height: 44,
    scaleX: 1,
    scaleY: 1,
    angle: 0,
    data: { id: 'sig-1', insertedImage: true, signature: true },
  };
  const origCorners = rotatedCorners(sig);
  let cur = sig;
  let frame = { width: W, height: H };
  let expectedCorners = origCorners;
  for (const expectedAngle of [90, 180, 270, 0]) {
    const mapPoint = quarterTurnPoint(90, frame);
    expectedCorners = expectedCorners.map(mapPoint);
    cur = turnPageObject(cur, 90, frame);
    close(cur.angle, expectedAngle, `signature angle at ${expectedAngle}`);
    rotatedCorners(cur).forEach((p, idx) => {
      close(p.x, expectedCorners[idx].x, `signature corner ${idx} x at ${expectedAngle}`);
      close(p.y, expectedCorners[idx].y, `signature corner ${idx} y at ${expectedAngle}`);
    });
    frame = { width: frame.height, height: frame.width };
  }
  close(cur.left, sig.left, 'signature 360 roundtrip left');
  close(cur.top, sig.top, 'signature 360 roundtrip top');
  close(cur.angle, 0, 'signature 360 roundtrip angle');

  // Imported PDF stamp whose initial rotation was baked into its PNG turns by
  // delta from 0 and clears the baked flag so SVG/canvas/export apply angle.
  const bakedStamp = {
    type: 'image',
    src: 'data:image/png;base64,iVBORw0KGgo=',
    pdfAnnotationType: 'Stamp',
    left: 50,
    top: 80,
    width: 100,
    height: 40,
    scaleX: 1,
    scaleY: 1,
    angle: 30,
    data: { pdfStampAppearanceRotationBaked: true },
  };
  const turnedBaked = turnPageObject(bakedStamp, 90, { width: W, height: H });
  close(turnedBaked.angle, 90, 'baked stamp turns by delta from visual 0');
  assert.equal(turnedBaked.data.pdfStampAppearanceRotationBaked, false);
});

test('a line turns its drawn ends', () => {
  const line = { type: 'line', left: 100, top: 100, width: 100, height: 0, x1: -50, y1: 0, x2: 50, y2: 0, angle: 0 };
  const turned = turnPageObject(line, 90, { width: W, height: H });
  const { p1, p2 } = lineWorldPoints(turned);
  close(p1.x, H - 100, 'p1 x'); close(p1.y, 100, 'p1 y');
  close(p2.x, H - 100, 'p2 x'); close(p2.y, 200, 'p2 y');
});

test('a counter keeps its number upright and swings its pointer', () => {
  const counter = { type: 'group', left: 0, top: 0, radius: 10, data: { type: 'counter', pointerAngle: 225 } };
  const turned = turnPageObject(counter, 90, { width: W, height: H });
  assert.equal(turned.data.pointerAngle, 315);
  close(turned.left + 10, H - 10, 'centre x');
});

test('marker bounds turn about their centre', () => {
  const b = turnMarkerBounds({ x: 0, y: 0, width: 20, height: 10 }, -90, { width: W, height: H });
  close(b.x + 10, 5, 'centre x');
  close(b.y + 5, W - 10, 'centre y');
  assert.equal(b.angle, -90);
});

test('four turns bring every mark home; marks on other pages stay put', () => {
  const state = {
    annotationsByPage: {
      1: {
        objects: [
          { type: 'rect', left: 40, top: 60, width: 100, height: 50, angle: 0, strokeWidth: 0 },
          { type: 'textbox', left: 200, top: 480, width: 150, height: 42, scaleX: 1, scaleY: 1, angle: 0, text: 'Conference 104' },
          { type: 'image', src: 'data:image/png;base64,iVBORw0KGgo=', pdfAnnotationType: 'Stamp', left: 110, top: 520, width: 130, height: 38, scaleX: 1, scaleY: 1, angle: 0, data: { insertedImage: true, signature: true } },
        ],
      },
      2: { objects: [{ type: 'rect', left: 5, top: 5, width: 10, height: 10, angle: 0, strokeWidth: 0 }] },
    },
    surveyMarkers: { m1: { pageNumber: 1, bounds: { x: 10, y: 20, width: 30, height: 40 } } },
    spaces: [{ id: 's', assignedPages: [{ pageId: 1, regions: [{ shapeType: 'rectangular', coordinates: [10, 10, 50, 10, 50, 30, 10, 30] }] }] }],
  };
  let s = state;
  let size = { width: W, height: H };
  for (let i = 0; i < 4; i += 1) {
    s = turnPageMarks(s, 1, 90, size);
    size = { width: size.height, height: size.width };
  }
  const [r, tb, sig] = s.annotationsByPage[1].objects;
  close(r.left, 40, 'rect left'); close(r.top, 60, 'rect top'); close(r.angle, 0, 'rect angle');
  close(tb.left, 200, 'textbox left'); close(tb.top, 480, 'textbox top'); close(tb.angle, 0, 'textbox angle');
  close(sig.left, 110, 'sig left'); close(sig.top, 520, 'sig top'); close(sig.angle, 0, 'sig angle');
  assert.deepEqual(s.annotationsByPage[2], state.annotationsByPage[2]);
  const m = s.surveyMarkers.m1.bounds;
  close(m.x, 10, 'marker x'); close(m.y, 20, 'marker y');
  s.spaces[0].assignedPages[0].regions[0].coordinates.forEach((v, i) => close(v, state.spaces[0].assignedPages[0].regions[0].coordinates[i], `region ${i}`));
});

test('the page step turns marks (including text boxes and signatures) and its Undo turns them back', () => {
  const state = {
    annotationsByPage: {
      1: {
        objects: [
          { type: 'rect', left: 40, top: 60, width: 100, height: 50, angle: 0, strokeWidth: 0 },
          { type: 'textbox', left: 180, top: 440, width: 140, height: 40, scaleX: 1, scaleY: 1, angle: 0, text: 'Room 104' },
          { type: 'image', src: 'data:image/png;base64,iVBORw0KGgo=', pdfAnnotationType: 'Stamp', left: 90, top: 510, width: 120, height: 36, scaleX: 1, scaleY: 1, angle: 0, data: { insertedImage: true, signature: true } },
        ],
      },
    },
    surveyMarkers: {}, annotations: {}, pageNames: {}, pageTransformations: {}, bookmarks: [], spaces: [],
  };
  const op = { type: 'rotate', page: 1, delta: 90, pageSize: { width: W, height: H } };
  const turned = transformPageState(state, op);
  close(turned.annotationsByPage[1].objects[0].angle, 90, 'rect turned');
  close(turned.annotationsByPage[1].objects[1].angle, 90, 'textbox turned');
  close(turned.annotationsByPage[1].objects[2].angle, 90, 'signature turned');
  const { stateOperation } = inversePageOperation(op, { stateBefore: state, pageTransformBefore: null });
  assert.deepEqual(stateOperation.pageSize, { width: H, height: W });
  const back = transformPageState(turned, stateOperation);
  const [r, tb, sig] = back.annotationsByPage[1].objects;
  close(r.left, 40, 'rect left'); close(r.top, 60, 'rect top'); close(r.angle, 0, 'rect angle');
  close(tb.left, 180, 'tb left'); close(tb.top, 440, 'tb top'); close(tb.angle, 0, 'tb angle');
  close(sig.left, 90, 'sig left'); close(sig.top, 510, 'sig top'); close(sig.angle, 0, 'sig angle');
});

test('without a page size the step leaves marks alone (older recorded steps)', () => {
  const state = { annotationsByPage: { 1: { objects: [{ type: 'rect', left: 1, top: 2, width: 3, height: 4 }] } } };
  const next = transformPageState(state, { type: 'rotate', page: 1, delta: 90 });
  assert.equal(next.annotationsByPage[1].objects[0].left, 1);
});

test('a callout turns its leader and keeps its card upright', async () => {
  const { calloutToAnnotationObject, annotationObjectToCallout } = await import('../src/utils/calloutAnnotationBridge.js');
  const callout = {
    id: 'c1', pageNumber: 1, text: 'note',
    arrowTip: { x: 0.1, y: 0.2 }, knee: { x: 0.2, y: 0.2 },
    textBoxPosition: { x: 0.3, y: 0.15 }, textBoxWidth: 0.2, textBoxHeight: 0.1,
    style: {},
  };
  const obj = calloutToAnnotationObject(callout, { width: W, height: H });
  const turned = turnPageObject(obj, 90, { width: W, height: H });
  const read = annotationObjectToCallout(turned, { width: H, height: W });
  // tip (0.1W, 0.2H) -> (H - 0.2H, 0.1W) in the H x W frame
  close(read.arrowTip.x * H, H - 0.2 * H, 'tip x');
  close(read.arrowTip.y * W, 0.1 * W, 'tip y');
  // The card keeps its size on the page.
  close(read.textBoxWidth * H, 0.2 * W, 'card width');
  close(read.textBoxHeight * W, 0.1 * H, 'card height');
  assert.equal(read.text, 'note');
});

test('a text highlight turns its quads with the words (R3-X bug 2)', () => {
  const quad = { x1: 100, y1: 50, x2: 300, y2: 50, x3: 100, y3: 70, x4: 300, y4: 70 };
  const obj = { type: 'group', left: 100, top: 50, width: 200, height: 20, angle: 0, data: { type: 'text-markup', markupType: 'underline', quads: [quad] } };
  const turned = turnPageObject(obj, 90, { width: W, height: H });
  const q = turned.data.quads[0];
  // Clockwise: (x, y) -> (H - y, x). The baseline (3 -> 4) is still the words' bottom edge.
  close(q.x1, H - 50, 'x1'); close(q.y1, 100, 'y1');
  close(q.x3, H - 70, 'x3'); close(q.y3, 100, 'y3');
  close(q.x4, H - 70, 'x4'); close(q.y4, 300, 'y4');
  close(turned.left, H - 70, 'left'); close(turned.top, 100, 'top');
  close(turned.width, 20, 'width'); close(turned.height, 200, 'height');
  assert.equal(turned.angle, 0, 'quads carry the turn, not the angle');
  let back = obj;
  for (let i = 0; i < 4; i += 1) {
    const size = i % 2 === 0 ? { width: W, height: H } : { width: H, height: W };
    back = turnPageObject(back, 90, size);
  }
  for (const k of Object.keys(quad)) close(back.data.quads[0][k], quad[k], `four turns ${k}`);
});

test('a merged Spaces area turns its parts and centre, so Unmerge lands right', () => {
  const part = { shapeType: 'rectangular', coordinates: [10, 10, 50, 10, 50, 30, 10, 30] };
  const state = {
    annotationsByPage: {},
    spaces: [{ id: 's', assignedPages: [{ pageId: 1, regions: [{ shapeType: 'polygon', coordinates: [10, 10, 50, 10, 50, 30, 10, 30], sourceRegions: [part], originCenter: { x: 30, y: 20 } }] }] }],
  };
  const next = turnPageMarks(state, 1, 90, { width: W, height: H });
  const region = next.spaces[0].assignedPages[0].regions[0];
  close(region.originCenter.x, H - 20, 'centre x'); close(region.originCenter.y, 30, 'centre y');
  assert.deepEqual(region.sourceRegions[0].coordinates.map((v) => Math.round(v)), [H - 30, 10, H - 10, 10, H - 10, 50, H - 30, 50]);
});
