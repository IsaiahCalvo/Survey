import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWalkMarkers } from '../src/suite/walkthruHandoff.js';
import {
  findNearestSurveyMarkerAt,
  isCompactPhoneViewport,
  SURVEY_MARKER_MIN_TOUCH_RADIUS_PX,
  SURVEY_MARKER_TOUCH_PAD_PX,
} from '../src/utils/surveyMarkerHitTest.js';

function makeDotMarkerTarget({
  id,
  pageNumber = 1,
  cx,
  cy,
  pathWidth = 0.5,
  pathHeight = 0,
  strokeWidth = 12,
  scale = 1,
  exactHit = false,
}) {
  const wrapper = {
    getAttribute: (name) => (name === 'data-diag-svg-wrapper' ? String(pageNumber) : null),
  };
  const carrier = {
    getAttribute: (name) => (name === 'data-survey-marker-id' ? String(id) : null),
  };
  const halfW = (pathWidth * scale) / 2;
  const halfH = (pathHeight * scale) / 2;
  return {
    ownerSVGElement: {
      createSVGPoint: () => ({
        x: 0,
        y: 0,
        matrixTransform: () => ({ x: 0, y: 0 }),
      }),
    },
    getScreenCTM: () => ({
      a: scale,
      b: 0,
      c: 0,
      d: scale,
      inverse: () => ({}),
    }),
    getBoundingClientRect: () => ({
      left: cx - halfW,
      top: cy - halfH,
      right: cx + halfW,
      bottom: cy + halfH,
      width: pathWidth * scale,
      height: pathHeight * scale,
    }),
    getAttribute: (name) => {
      if (name === 'stroke-width') return strokeWidth ? String(strokeWidth) : null;
      if (name === 'fill') return 'none';
      if (name === 'stroke') return strokeWidth ? 'rgba(0,0,0,0.001)' : 'none';
      return null;
    },
    isPointInFill: () => exactHit,
    isPointInStroke: () => exactHit,
    closest: (selector) => {
      if (selector === '[data-survey-marker-id]') return carrier;
      if (selector === '[data-diag-svg-wrapper]') return wrapper;
      return null;
    },
  };
}

test('#1850: buildWalkMarkers scales imported dot markers on 11x17 sheets (~20 pt) while keeping Letter/Legal at 12 pt', () => {
  const template = {
    modules: [{ id: 'm1', categories: [{ id: 'c1', name: 'Camera' }] }],
    entities: [{ id: 'e1', name: 'Not Started', color: '#ec4899' }],
  };
  const nodeTypes = [{ id: 'nt1', name: 'Camera' }];
  const nodes = [{ id: 'n1', page_index: 0, x_pct: 0.4, y_pct: 0.5, node_type_id: 'nt1', title: 'C-1-01' }];

  const tabloid = buildWalkMarkers({
    nodes,
    nodeTypes,
    template,
    moduleId: 'm1',
    categoryFor: { nt1: 'c1' },
    pageSize: () => ({ width: 1224, height: 792, rotation: 0 }),
    newId: () => 'mk-11x17',
  });
  assert.equal(tabloid.markers['mk-11x17'].bounds.shape.width, 20, '11x17 (792 pt short side) should scale dot to 20 pt');
  assert.ok(tabloid.markers['mk-11x17'].bounds.width >= 20);

  const archD = buildWalkMarkers({
    nodes,
    nodeTypes,
    template,
    moduleId: 'm1',
    categoryFor: { nt1: 'c1' },
    pageSize: () => ({ width: 2592, height: 1728, rotation: 0 }),
    newId: () => 'mk-archd',
  });
  assert.equal(archD.markers['mk-archd'].bounds.shape.width, 43, 'Arch D should keep 43 pt dot');

  const letter = buildWalkMarkers({
    nodes,
    nodeTypes,
    template,
    moduleId: 'm1',
    categoryFor: { nt1: 'c1' },
    pageSize: () => ({ width: 612, height: 792, rotation: 0 }),
    newId: () => 'mk-letter',
  });
  assert.equal(letter.markers['mk-letter'].bounds.shape.width, 12, 'Letter sheet keeps compact 12 pt dot');

  const legal = buildWalkMarkers({
    nodes,
    nodeTypes,
    template,
    moduleId: 'm1',
    categoryFor: { nt1: 'c1' },
    pageSize: () => ({ width: 612, height: 1008, rotation: 0 }),
    newId: () => 'mk-legal',
  });
  assert.equal(legal.markers['mk-legal'].bounds.shape.width, 12, 'Legal sheet keeps compact 12 pt dot');
});

test('#1850: findNearestSurveyMarkerAt guarantees a 44 px min touch target on 360/430 viewports even for mouse-emulated taps on existing 12 pt dots', () => {
  assert.ok(SURVEY_MARKER_TOUCH_PAD_PX >= 22);
  assert.ok(SURVEY_MARKER_MIN_TOUCH_RADIUS_PX >= 22);

  // Existing 12 pt dot marker on a sheet at 100% zoom (6 px visual radius).
  const dot = makeDotMarkerTarget({
    id: 'cam-1-03',
    cx: 200,
    cy: 300,
    strokeWidth: 12,
    scale: 1,
  });
  const root = {
    querySelectorAll: (sel) => (sel === '[data-survey-marker-hit-target="true"]' ? [dot] : []),
  };

  // At 360x740 or 430x932 in DevTools device mode, Playwright/mouse clicks may arrive
  // with pointerType === 'mouse' — they must still get the generous phone hit target.
  for (const width of [360, 390, 430]) {
    const phoneWin = { innerWidth: width, matchMedia: () => ({ matches: false }) };
    assert.equal(isCompactPhoneViewport(phoneWin), true);

    const hitOnCameraIconEdge = findNearestSurveyMarkerAt(
      { clientX: 222, clientY: 300, pointerType: 'mouse' },
      root,
      { win: phoneWin },
    );
    assert.equal(hitOnCameraIconEdge?.annotationId, 'cam-1-03', `width ${width}px must select dot 22 px away`);

    // Even in Pan mode (which passes mousePad: 0 for desktop), phone viewport taps select cleanly.
    const panHit = findNearestSurveyMarkerAt(
      { clientX: 220, clientY: 300, pointerType: 'mouse' },
      root,
      { touchPad: 16, mousePad: 0, win: phoneWin },
    );
    assert.equal(panHit?.annotationId, 'cam-1-03', `width ${width}px Pan tap must select dot within 22 px`);
  }

  // On desktop (1440px, fine pointer), a mouse click 22 px off the center misses (tight 6 px pad).
  const desktopWin = { innerWidth: 1440, matchMedia: () => ({ matches: false }) };
  assert.equal(isCompactPhoneViewport(desktopWin), false);
  const desktopMiss = findNearestSurveyMarkerAt(
    { clientX: 222, clientY: 300, pointerType: 'mouse' },
    root,
    { win: desktopWin },
  );
  assert.equal(desktopMiss, null);

  // Zero-width single-point dot path with visible stroke still resolves cleanly on phone.
  const pointDot = makeDotMarkerTarget({
    id: 'cam-point',
    cx: 150,
    cy: 180,
    pathWidth: 0,
    pathHeight: 0,
    strokeWidth: 12,
    scale: 0.24,
  });
  const pointRoot = { querySelectorAll: () => [pointDot] };
  const pointHit = findNearestSurveyMarkerAt(
    { clientX: 170, clientY: 180, pointerType: 'touch' },
    pointRoot,
  );
  assert.equal(pointHit?.annotationId, 'cam-point');
});
