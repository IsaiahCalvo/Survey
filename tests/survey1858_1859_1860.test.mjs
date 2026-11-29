import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { planMarkupVisibilityReveal } from '../src/utils/markupVisibilityReveal.js';
import { renderPathToSvgAttrs } from '../src/utils/svgPathAttrs.js';
import { shouldWrapTopBar } from '../src/utils/responsiveToolbar.js';
import {
  LEFT_PANEL_MIN_WIDTH,
  LEFT_RAIL_WIDTH,
  leftPanelWidth,
  resolveNarrowPanelYield,
} from '../src/sidebar/panelLayoutStore.js';

const read = (relPath) => readFileSync(new URL(relPath, import.meta.url), 'utf8');

// ============================================================================
// #1858 — Pen stroke in Annotations list must draw visible ink when selected
// ============================================================================

test('#1858: planMarkupVisibilityReveal enters Survey mode and selects module when clicking a Survey-scoped pen stroke with Survey mode off', () => {
  const tplA = { id: 'tpl-a', name: 'Alpine Template', modules: [{ id: 'mod-b01', name: 'B01' }] };
  const tplB = { id: 'tpl-b', name: 'Other', modules: [{ id: 'mod-other', name: 'Other' }] };
  const penStroke = {
    type: 'path',
    tool: 'pen',
    moduleId: 'mod-b01',
    fill: '#ef4444',
    paperInkGeometry: 'v1',
  };

  const plan = planMarkupVisibilityReveal(penStroke, {
    showSurveyPanel: false,
    selectedModuleId: null,
    templates: [tplB, tplA],
    selectedTemplate: null,
  });

  assert.equal(plan.surveyAction, 'enter');
  assert.equal(plan.moduleId, 'mod-b01');
  assert.equal(plan.template, tplA);
  assert.equal(plan.unhideLayerId, null);
  assert.equal(plan.activateSpaceId, null);
});

test('#1858: planMarkupVisibilityReveal still enters Survey mode with moduleId when template is missing', () => {
  const penStroke = { type: 'path', tool: 'pen', moduleId: 'deleted-mod' };
  const plan = planMarkupVisibilityReveal(penStroke, {
    showSurveyPanel: false,
    selectedModuleId: null,
    templates: [],
  });
  assert.equal(plan.surveyAction, 'enter');
  assert.equal(plan.moduleId, 'deleted-mod');
  assert.equal(plan.template, null);
});

test('#1858: planMarkupVisibilityReveal exits Survey mode when clicking a canvas mark while Survey mode is on', () => {
  const canvasEllipse = { type: 'ellipse', stroke: '#ef4444' };
  const plan = planMarkupVisibilityReveal(canvasEllipse, {
    showSurveyPanel: true,
    selectedModuleId: 'mod-b01',
  });
  assert.equal(plan.surveyAction, 'exit');
  assert.equal(plan.moduleId, null);
});

test('#1858: planMarkupVisibilityReveal unhides hidden layer and activates space for region-scoped marks', () => {
  const mark = {
    type: 'path',
    layerId: 'layer-2',
    regionId: 'reg-1',
  };
  const layerState = {
    layers: [
      { id: 'default', name: 'Default layer', visible: true },
      { id: 'layer-2', name: 'Redlines', visible: false },
    ],
  };
  const spaces = [
    { id: 'space-1', assignedPages: [{ pageId: 1, regions: [{ regionId: 'reg-1' }] }] },
  ];

  const plan = planMarkupVisibilityReveal(mark, {
    showSurveyPanel: false,
    selectedModuleId: null,
    layersEnabled: true,
    layerState,
    spaces,
    activeSpaceId: null,
  });

  assert.equal(plan.surveyAction, null);
  assert.equal(plan.unhideLayerId, 'layer-2');
  assert.equal(plan.activateSpaceId, 'space-1');
});

test('#1858: planMarkupVisibilityReveal is a no-op when mark is already visible in current context', () => {
  const penStroke = { type: 'path', tool: 'pen', moduleId: 'mod-b01' };
  const plan = planMarkupVisibilityReveal(penStroke, {
    showSurveyPanel: true,
    selectedModuleId: 'mod-b01',
  });
  assert.deepEqual(plan, {
    surveyAction: null,
    moduleId: null,
    template: null,
    unhideLayerId: null,
    activateSpaceId: null,
  });
});

test('#1858: renderPathToSvgAttrs renders paperInkGeometry v1 pen strokes as filled outlines even without fillRule', () => {
  const strippedPaperPen = {
    type: 'path',
    tool: 'pen',
    paperInkGeometry: 'v1',
    fill: '#ef4444',
    stroke: 'transparent',
    strokeWidth: 0,
    sourceWidth: 3,
    path: [['M', 491, 403], ['L', 612, 435], ['Z']],
  };
  const attrs = renderPathToSvgAttrs(strippedPaperPen);
  assert.equal(attrs.filledOutline, true);
  assert.equal(attrs.fill, '#ef4444');
  assert.equal(attrs.fillRule, 'evenodd');
  assert.equal(attrs.stroke, 'none');
  assert.equal(attrs.strokeWidth, 0);
});

test('#1858: wiring prevents stale moduleId stamping, reveals hidden marks on Annotations click, and hides phantom handles', () => {
  const viewer = read('../src/PDFViewer.jsx');
  const svgLayer = read('../src/components/SVGAnnotationLayer.jsx');
  assert.match(viewer, /planMarkupVisibilityReveal\(obj,/);
  assert.match(viewer, /hasSwitchedToSurveyMarkerRef\.current = true;/);
  assert.match(svgLayer, /const selectedModuleId = isSurveyVisibilityContext\(\{ showSurveyPanel, selectedModuleId: rawSelectedModuleId \}\)/);
  assert.match(svgLayer, /!visibleAnnotationIndices\.has\(selectedIndex\)/);
});

// ============================================================================
// #1859 — Narrow desktop top toolbar must wrap/scroll locally without panning app
// ============================================================================

test('#1859: shouldWrapTopBar stays false on normal desktop and turns true on narrow desktop with Survey chip', () => {
  // Normal desktop widths (Survey off or on): never wraps
  assert.equal(shouldWrapTopBar({ barWidth: 1440, startWidth: 62, leftBlockWidth: 79, clusterWidth: 164, exportWidth: 64 }), false);
  assert.equal(shouldWrapTopBar({ barWidth: 1440, startWidth: 382, leftBlockWidth: 79, clusterWidth: 164, exportWidth: 64 }), false);
  assert.equal(shouldWrapTopBar({ barWidth: 1024, startWidth: 382, leftBlockWidth: 79, clusterWidth: 164, exportWidth: 64 }), false);
  assert.equal(shouldWrapTopBar({ barWidth: 840, startWidth: 382, leftBlockWidth: 79, clusterWidth: 164, exportWidth: 64 }), false);
  assert.equal(shouldWrapTopBar({ barWidth: 588, startWidth: 62, leftBlockWidth: 79, clusterWidth: 164, exportWidth: 64 }), false);

  // Narrow desktop ~505px with Survey mode chip on: wraps cleanly
  assert.equal(shouldWrapTopBar({ barWidth: 505, startWidth: 382, leftBlockWidth: 79, clusterWidth: 164, exportWidth: 64 }), true);
  assert.equal(shouldWrapTopBar({ barWidth: 490, startWidth: 320, leftBlockWidth: 79, clusterWidth: 164, exportWidth: 64 }), true);
});

test('#1859: AppShell and styles.css clip horizontal root overflow and isolate top-toolbar scrolling', () => {
  const shell = read('../src/AppShell.jsx');
  const css = read('../src/styles.css');
  assert.match(shell, /overflowX:\s*'clip'/);
  assert.match(shell, /data-toolbar-wrapped=/);
  assert.match(shell, /overscrollBehaviorX:\s*'contain'/);
  assert.match(css, /html\.survey-viewer-open,\s*html\.survey-viewer-open body,\s*html\.survey-viewer-open #root\s*\{\s*overflow-x:\s*clip;/);
  assert.match(css, /#chrome-top-host\[data-toolbar-wrapped="true"\] > \[data-tool-toolbar="true"\][\s\S]*overflow-x:\s*auto;[\s\S]*overscroll-behavior-x:\s*contain;/);
});

// ============================================================================
// #1860 — Narrow desktop (< 696px) left-rail panels stay open with Survey off
// ============================================================================

test('#1860: narrow desktop (< 696px) keeps Annotations/Pages open when only the right rail is showing', () => {
  const RAIL_ONLY = { rightCover: LEFT_RAIL_WIDTH };
  for (const vw of [490, 505, 600, 695]) {
    assert.equal(
      resolveNarrowPanelYield({ viewportWidth: vw, room: RAIL_ONLY, leftOpen: true, leftJustOpened: true }),
      null,
      `opening left panel at ${vw}px with Survey off should stay open`,
    );
    assert.equal(
      resolveNarrowPanelYield({ viewportWidth: vw, room: RAIL_ONLY, leftOpen: true, leftJustOpened: false }),
      null,
      `open left panel at ${vw}px with Survey off should remain open`,
    );
    assert.equal(leftPanelWidth(vw, RAIL_ONLY), LEFT_PANEL_MIN_WIDTH);
  }
});

test('#1860: opening left panel beside open Survey panel at 505px closes Survey panel and keeps left panel open', () => {
  const SURVEY_OPEN = { rightCover: LEFT_RAIL_WIDTH + 320 };
  const RAIL_ONLY = { rightCover: LEFT_RAIL_WIDTH };
  // Step 1: left panel just opened beside Survey panel -> yield right (close Survey panel)
  assert.equal(
    resolveNarrowPanelYield({ viewportWidth: 505, room: SURVEY_OPEN, leftOpen: true, leftJustOpened: true }),
    'right',
  );
  // Step 2: once Survey panel closes (rightCover drops to 48), left panel stays open!
  assert.equal(
    resolveNarrowPanelYield({ viewportWidth: 505, room: RAIL_ONLY, leftOpen: true, leftJustOpened: false }),
    null,
  );
  // Wide desktop (>= 1024px) still allows both panels side-by-side
  assert.equal(
    resolveNarrowPanelYield({ viewportWidth: 1024, room: SURVEY_OPEN, leftOpen: true, leftJustOpened: true }),
    null,
  );
});
