import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  isAnnotationVisibleInContext,
  isAnnotationVisibleInSurveyMode,
  isPenStrokeAnnotation,
} from '../src/utils/annotationVisibilityRules.js';
import { planMarkupVisibilityReveal } from '../src/utils/markupVisibilityReveal.js';
import { renderPathToSvgAttrs } from '../src/utils/svgPathAttrs.js';
import { leastSubtoolsWidth, shouldWrapTopBar } from '../src/utils/responsiveToolbar.js';
import {
  LEFT_PANEL_MIN_WIDTH,
  LEFT_RAIL_WIDTH,
  leftPanelWidth,
  resolveNarrowPanelYield,
} from '../src/sidebar/panelLayoutStore.js';

const read = (relPath) => readFileSync(new URL(relPath, import.meta.url), 'utf8');

// ============================================================================
// #1858 — Pen stroke in Annotations list must draw visible ink when unselected
//         AND when selected (without forcing Survey mode on)
// ============================================================================

test('#1858: pre-existing moduleId-stamped Pen stroke stays visible when Survey mode is off (unselected & selected)', () => {
  const penStroke = {
    type: 'path',
    tool: 'pen',
    moduleId: 'mod-b01',
    fill: '#ef4444',
    paperInkGeometry: 'v1',
    path: [['M', 491, 403], ['L', 612, 435], ['Z']],
  };
  const legacyInkPath = {
    type: 'path',
    moduleId: 'mod-b01',
    stroke: '#ef4444',
    path: [['M', 10, 10], ['L', 40, 20]],
  };
  const partiallyErasedPen = {
    type: 'path',
    moduleId: 'mod-b01',
    fill: '#ef4444',
    paperEraserGeometry: 'v1',
    path: [['M', 10, 10], ['L', 40, 20], ['Z']],
  };

  for (const stroke of [penStroke, legacyInkPath, partiallyErasedPen]) {
    assert.equal(isPenStrokeAnnotation(stroke), true);
    assert.equal(
      isAnnotationVisibleInSurveyMode({
        moduleId: stroke.moduleId,
        regionId: null,
        showSurveyPanel: false,
        selectedModuleId: null,
        annotation: stroke,
      }),
      true,
    );
    assert.equal(
      isAnnotationVisibleInContext({
        annotation: stroke,
        pageNumber: 1,
        showSurveyPanel: false,
        selectedModuleId: null,
      }),
      true,
    );
    // Clicking the Pen row in Annotations with Survey mode off must NOT force Survey mode on.
    assert.deepEqual(
      planMarkupVisibilityReveal(stroke, {
        showSurveyPanel: false,
        selectedModuleId: null,
        templates: [{ id: 'tpl-a', name: 'QA Template', modules: [{ id: 'mod-b01', name: 'Security' }] }],
      }),
      {
        surveyAction: null,
        moduleId: null,
        template: null,
        unhideLayerId: null,
        activateSpaceId: null,
      },
    );
  }

  // Inside Survey mode, module isolation still applies: visible in its own module, hidden in another module.
  assert.equal(
    isAnnotationVisibleInSurveyMode({
      moduleId: 'mod-b01',
      showSurveyPanel: true,
      selectedModuleId: 'mod-b01',
      annotation: penStroke,
    }),
    true,
  );
  assert.equal(
    isAnnotationVisibleInSurveyMode({
      moduleId: 'mod-b01',
      showSurveyPanel: true,
      selectedModuleId: 'mod-other',
      annotation: penStroke,
    }),
    false,
  );
  // While Survey mode is open on a different module, clicking the pen row reveals its matching module.
  const crossModulePlan = planMarkupVisibilityReveal(penStroke, {
    showSurveyPanel: true,
    selectedModuleId: 'mod-other',
    templates: [{ id: 'tpl-a', name: 'QA Template', modules: [{ id: 'mod-b01', name: 'Security' }] }],
  });
  assert.equal(crossModulePlan.surveyAction, 'enter');
  assert.equal(crossModulePlan.moduleId, 'mod-b01');
});

test('#1858: Survey markers, highlighters, tape strips, and non-pen Survey-scoped marks stay hidden when Survey mode is off', () => {
  const nonPenMarks = [
    { annotationId: 'marker-1', categoryId: 'cam', moduleId: 'mod-b01', type: 'rect' },
    { type: 'path', tool: 'highlighter', globalCompositeOperation: 'multiply', moduleId: 'mod-b01', path: [['M', 0, 0]] },
    { type: 'path', tool: 'pen', data: { id: 'tape-1', tape: true }, moduleId: 'mod-b01', path: [['M', 0, 0]] },
    { type: 'path', data: { pdfCloudIntensity: 2 }, moduleId: 'mod-b01', path: [['M', 0, 0]] },
    { type: 'rect', moduleId: 'mod-b01', stroke: '#f59e0b' },
    { id: 'callout-1', data: { type: 'callout' }, moduleId: 'mod-b01' },
  ];

  for (const mark of nonPenMarks) {
    assert.equal(isPenStrokeAnnotation(mark), false);
    assert.equal(
      isAnnotationVisibleInSurveyMode({
        moduleId: mark.moduleId,
        regionId: null,
        showSurveyPanel: false,
        selectedModuleId: null,
        annotation: mark,
      }),
      false,
    );
  }
});

test('#1858: planMarkupVisibilityReveal enters Survey mode and selects module when clicking a Survey-scoped non-pen mark with Survey mode off', () => {
  const tplA = { id: 'tpl-a', name: 'Alpine Template', modules: [{ id: 'mod-b01', name: 'B01' }] };
  const tplB = { id: 'tpl-b', name: 'Other', modules: [{ id: 'mod-other', name: 'Other' }] };
  const scopedRect = {
    type: 'rect',
    moduleId: 'mod-b01',
    stroke: '#ef4444',
  };

  const plan = planMarkupVisibilityReveal(scopedRect, {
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

test('#1858: planMarkupVisibilityReveal still enters Survey mode with moduleId when template is missing for Survey-scoped non-pen mark', () => {
  const scopedRect = { type: 'rect', moduleId: 'deleted-mod' };
  const plan = planMarkupVisibilityReveal(scopedRect, {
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

test('#1858: wiring prevents stale moduleId stamping, passes annotation into Survey visibility checks, and hides phantom handles', () => {
  const viewer = read('../src/PDFViewer.jsx');
  const svgLayer = read('../src/components/SVGAnnotationLayer.jsx');
  const eraser = read('../src/components/FabricEraserCanvas.jsx');
  const reveal = read('../src/utils/markupVisibilityReveal.js');
  assert.match(viewer, /planMarkupVisibilityReveal\(obj,/);
  assert.match(viewer, /hasSwitchedToSurveyMarkerRef\.current = true;/);
  assert.match(viewer, /isAnnotationVisibleInSurveyMode\(\{\s*moduleId: obj\?\.moduleId \?\? null,\s*regionId: obj\?\.regionId \?\? null,\s*showSurveyPanel,\s*selectedModuleId,\s*annotation: obj,/);
  assert.match(svgLayer, /const selectedModuleId = isSurveyVisibilityContext\(\{ showSurveyPanel, selectedModuleId: rawSelectedModuleId \}\)/);
  assert.match(svgLayer, /isAnnotationVisibleInSurveyMode\(\{\s*moduleId: obj\.moduleId,\s*regionId: obj\.regionId,\s*showSurveyPanel,\s*selectedModuleId,\s*annotation: obj,/);
  assert.match(svgLayer, /!visibleAnnotationIndices\.has\(selectedIndex\)/);
  assert.match(eraser, /isAnnotationVisibleInSurveyMode\(\{\s*moduleId: object\?\.moduleId \?\? null,\s*regionId: object\?\.regionId \?\? null,\s*showSurveyPanel: showSurveyPanelRef\.current,\s*selectedModuleId: selectedModuleIdRef\.current,\s*annotation: object,/);
  assert.match(reveal, /annotation: obj,/);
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

test('#2448: the bar wraps before the chosen group\'s tools run under Pin and Share', () => {
  // Survey mode, measured: chip 400, Pan / Select 79, six groups 228, Pin +
  // Share + picture 108.
  const survey = { startWidth: 400, leftBlockWidth: 79, clusterWidth: 228, exportWidth: 108, loadoutWidth: leastSubtoolsWidth(12) };
  for (const barWidth of [768, 834, 900, 975]) assert.equal(shouldWrapTopBar({ barWidth, ...survey }), true, `${barWidth}px`);
  for (const barWidth of [1024, 1440]) assert.equal(shouldWrapTopBar({ barWidth, ...survey }), false, `${barWidth}px`);
  assert.match(read('../src/hooks/useResponsiveToolbar.js'), /loadoutWidth: surveyRoom \+ leastSubtoolsWidth\(toolGap\)/);
  // The pinned row keeps its 10px at the right edge over the inline padding.
  assert.match(read('../src/styles.css'), /\[data-toolbar-wrapped="true"\] > \[data-toolbar-export-cluster="true"\] \{[^}]*padding-right: 10px !important;/);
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
