import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformWithOxc } from 'vite';
import { composeColorForPatch } from '../src/utils/annotationData.js';
import { planMeasureGroupArm, shouldCloseToolRow } from '../src/utils/toolSetupStep.js';
import { resolveToolBarGroup } from '../src/utils/toolbarRows.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const viewer = read('../src/PDFViewer.jsx');

function capture(source, pattern) {
  const match = source.match(pattern);
  assert.ok(match, `Missing viewer code for ${pattern}`);
  return match[1];
}

test('#2067: the orphan sweep keeps formatted rectangles and still removes orphan markers', () => {
  const sweep = capture(viewer, /Cleanup orphaned canvas surveyMarkers[^\n]*\n\s*useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[surveyMarkers, newSurveyMarkersByPage, scale\]\);/);
  const runSweep = new Function('surveyMarkers', 'newSurveyMarkersByPage', 'scale', 'setAnnotationsByPage', sweep);
  const fill = composeColorForPatch('#bd2020', 35);
  const rectangle = { type: 'rect', fill, left: 20, top: 30, width: 50, height: 40 };
  const formatted = { ...rectangle, id: 'plain', data: { id: 'plain' } };
  const scoped = { ...rectangle, moduleId: 'module' };
  const orphan = { ...rectangle, annotationId: 'orphan' };
  const needsEntity = { ...rectangle, needsEntity: true };
  const imported = { ...rectangle, annotationId: 'imported', isPdfImported: true };
  const saved = { ...rectangle, annotationId: 'saved', left: 100 };
  const pending = { ...rectangle, annotationId: 'pending', left: 180 };
  const initial = { 1: { objects: [formatted, scoped, orphan, needsEntity, imported, saved, pending] } };
  let cleaned;

  runSweep(
    { saved: { pageNumber: 1, bounds: { x: 100, y: 30, width: 50, height: 40 } } },
    { 1: [{ annotationId: 'pending', x: 180, y: 30, width: 50, height: 40 }] },
    1,
    (update) => { cleaned = update(initial); },
  );

  assert.equal(fill, 'rgba(189, 32, 32, 0.35)');
  assert.deepEqual(cleaned[1].objects, [formatted, scoped, imported, saved, pending]);
});

test('#2064: Camera alone enables the placement host and the armed-item effect', async () => {
  const gate = capture(viewer, /const libraryPlacementEnabled = ([^;]+);/);
  const flags = ['markLibraryEnabled', 'stampToolEnabled', 'insertImageEnabled', 'imageCameraEnabled', 'signatureToolEnabled'];
  const placementEnabled = new Function(...flags, `return ${gate};`);
  assert.equal(placementEnabled(false, false, false, true, false), true);
  assert.equal(placementEnabled(false, false, false, false, false), false);
  const mount = capture(viewer, /\n      \{([^{}]*?<MarkLibraryPlacementLayer[\s\S]*?)\}\n      \{markLibraryEnabled &&/);
  const { code } = await transformWithOxc(`const layer = ${mount};`, 'PlacementHost.jsx', {
    lang: 'jsx',
    jsx: { runtime: 'classic' },
  });
  const PlacementLayer = () => null;
  const renderLayer = new Function(
    'React', 'MarkLibraryPlacementLayer', 'isActive', 'pdfjsWrapperRef', 'placeLibraryItemAt', ...flags,
    `${code}\nreturn layer;`,
  ).bind(null, React, PlacementLayer, true, {}, () => {});
  for (const enabled of [[false, false, false, true, false], [true, false, false, true, false]]) {
    assert.equal(renderLayer(...enabled).type, PlacementLayer);
  }
  assert.equal(renderLayer(false, false, false, false, false), false);
  assert.match(viewer, /if \(isActive === false \|\| !libraryPlacementEnabled\) return undefined;[\s\S]*?return subscribeLibraryPlacement\(sync\);\s*\}, \[isActive, libraryPlacementEnabled\]\);/);
  assert.match(viewer, /\{imageCameraEnabled && \(\s*<ImageCameraHost\b/);
});

test('#2065: Camera-only Insert stays open over Pan from either Pan or Measure', () => {
  const callback = capture(viewer, /const handleArmToolGroup = useCallback\((\(group\) => \{[\s\S]*?\n  \}), \[/);
  const selectGroup = (state, flags) => {
    const bindings = {
      planMeasureGroupArm,
      closeInsertCards: () => {},
      canRestoreFromHistory: true,
      imageCameraEnabled: true,
      noteToolEnabled: false,
      pinsDocOn: false,
      linkToolOn: false,
      snapshotToolEnabled: false,
      insertImageEnabled: false,
      stampToolEnabled: false,
      signatureToolEnabled: false,
      equationToolEnabled: false,
      audioNoteEnabled: false,
      lastInsertTool: 'sticky-note',
      ...flags,
      setActiveCategoryDropdown: (group) => { state.activeCategoryDropdown = group; },
      setMeasureMode: (mode) => { state.measureMode = mode; },
      setActiveTool: (tool) => { state.activeTool = tool; },
      setToolRowHold: (group) => { state.toolRowHold = group; },
    };
    new Function(...Object.keys(bindings), `return ${callback};`)(...Object.values(bindings))('insert');
  };

  for (const [activeTool, measureMode] of [['pan', null], ['line', 'length']]) {
    const state = { activeTool, measureMode, toolRowHold: null };
    selectGroup(state);
    assert.deepEqual(state, { activeTool: 'pan', measureMode: null, activeCategoryDropdown: 'insert', toolRowHold: 'insert' });
    assert.equal(shouldCloseToolRow(state), false);
    assert.equal(resolveToolBarGroup({ ...state, toolGroupsFive: true }), 'insert');
  }

  const withNote = { activeTool: 'pan', toolRowHold: 'measure' };
  selectGroup(withNote, { noteToolEnabled: true });
  assert.equal(withNote.activeTool, 'sticky-note');
  assert.equal(withNote.toolRowHold, null);

  // Where Page comment shows, the row has no Note, so Insert never arms it (KAL-1073).
  const withPin = { activeTool: 'pan', toolRowHold: null };
  selectGroup(withPin, { noteToolEnabled: true, pinsDocOn: true });
  assert.equal(withPin.activeTool, 'pin');

  const noTools = { activeTool: 'pan' };
  selectGroup(noTools, { imageCameraEnabled: false });
  assert.equal(shouldCloseToolRow(noTools), true);
});

test('#2066: phone Survey placement and the active Draw settings can render together', async () => {
  const chrome = read('../src/mobile/MobilePdfViewerChrome.jsx');
  const strips = capture(chrome, /(export function MobileToolProperties\([\s\S]*?)\nfunction MobileActiveToolProperties\(/);
  const { code } = await transformWithOxc(strips.replace('export function', 'function'), 'MobileToolProperties.jsx', {
    lang: 'jsx',
    jsx: { runtime: 'classic' },
  });
  const MobileToolProperties = new Function(
    'React', 'useViewerTopOverlayRef', 'MobileStripPresence', 'MobileStyledSelect', 'Icon', 'MobileActiveToolProperties',
    `${code}\nreturn MobileToolProperties;`,
  )(
    React,
    () => undefined,
    ({ children }) => children,
    ({ ariaLabel }) => React.createElement('button', { 'aria-label': ariaLabel }),
    () => null,
    ({ api, showSurveyPlacement }) => api?.activeTool === 'pen' && !showSurveyPlacement
      ? React.createElement('div', { 'aria-label': 'pen settings' })
      : null,
  );
  const render = (api) => renderToStaticMarkup(React.createElement(MobileToolProperties, { api }));
  const surveyToolbar = { templateName: 'Plan set' };
  const drawing = { activeTool: 'pen', showSurveyPanel: true, surveyToolbar };

  const markup = render(drawing);
  assert.match(markup, /aria-label="Survey template"/);
  assert.match(markup, /aria-label="Exit Survey mode">Exit</);
  assert.match(markup, /aria-label="pen settings"/);
  assert.match(render({ ...drawing, activeTool: 'pan' }), /aria-label="Exit Survey mode">Exit</);
  // The exit control itself, by its class, whatever its words (#2334).
  assert.doesNotMatch(render({ ...drawing, regionEditing: true }), /mobile-pdf-properties__done"/);
  assert.doesNotMatch(render({ ...drawing, showSurveyPanel: false }), /mobile-pdf-properties__done"/);
  assert.doesNotMatch(render({ ...drawing, surveyToolbar: null }), /mobile-pdf-properties__done"/);
});
