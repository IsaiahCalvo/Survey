// w53 (2026-09-28) — Survey Markers join the annotation family on the canvas.
// Source assertions (the repo's pattern for JSX / hooks that need a DOM):
// each shared path hands markers to the shared rule in surveyMarkerFamily.js
// instead of skipping them. The pure rules are pinned in
// tests/surveyMarkerFamily.test.mjs; the browser run is in the w53 report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const hook = read('../src/hooks/useSVGInteraction.js');
const layer = read('../src/components/SVGAnnotationLayer.jsx');
const viewer = read('../src/PDFViewer.jsx');
const menu = read('../src/hooks/useAnnotationContextMenu.jsx');
const dispatch = read('../src/utils/contextMenuDiagnostics.js');

test('marquee and lasso pick Survey Markers with the same modifiers as marks', () => {
  assert.match(hook, /resolveSurveyMarkerMarqueeHits\(getSurveyMarkerMembers\?\.\(\) \|\| \[\], marqueeRect, direction\)/);
  assert.match(hook, /updateSelectedMarkers\(marqueeMarkerHits, mq\.altHeld \? 'subtract' : \(mq\.shiftHeld \? 'add' : 'replace'\)\)/);
  assert.match(hook, /resolveSurveyMarkerLassoHits\(getSurveyMarkerMembers\?\.\(\) \|\| \[\], polygon, mode\)/);
});

test('group move and nudge carry the selected markers in the same save', () => {
  // markers move by the same delta, held on the page as one group
  assert.match(hook, /surveyMarkerFamily: \{ move: \{ ids: groupMarkerIds, dx: markerDelta\.dx, dy: markerDelta\.dy \} \}/);
  assert.match(hook, /const markerDelta = clampMarkerGroupDelta\(groupMarkerIds, dx, dy\);/);
  // a Delete of marks carries the selected markers in the same save
  assert.match(hook, /surveyMarkerFamily: \{ deletes: markerIdsToDelete \}/);
  assert.match(hook, /surveyMarkerFamily: \{ move: \{ ids: markerIds, dx: burst\.dx, dy: burst\.dy \} \}/);
  // RULED 2026-09-28 owner: open editing + lock — group moves carry only movable (not user-locked) markers.
  assert.match(hook, /groupMarkerIds: getGroupMarkerIds\(\{ movableOnly: true \}\)/);
  // a drag that starts on a selected marker moves the whole family
  assert.match(layer, /startFamilyGroupMove\(e\);/);
});

test('the viewer writes marker changes to their own store as one undo step', () => {
  const entry = viewer.slice(viewer.indexOf('const handleSaveAnnotations = useCallback'), viewer.indexOf('const handleSaveAnnotations = useCallback') + 1400);
  assert.match(entry, /saveContext\.surveyMarkerFamily/);
  assert.match(entry, /withSurveyMarkerFamily\(saveContext, \(pageSaveContext\) => handleSaveAnnotations\(pageNumber, json, pageSaveContext\)\)/);
  // A delete that also takes a highlight saves through its own path: the
  // markers picked with it must go there too (KAL-1053).
  const withHighlight = viewer.slice(viewer.indexOf('const handleSaveAnnotationsWithTextMarkupAtomicity = useCallback'), viewer.indexOf('const handleSaveAnnotationsWithTextMarkupAtomicity = useCallback') + 2600);
  assert.match(withHighlight, /withSurveyMarkerFamily\(saveContext, save\)/);
  assert.match(withHighlight, /withoutCoDeletedCallouts\(pageNumber, json\)/);
  const family = viewer.slice(viewer.indexOf('const withSurveyMarkerFamily = useCallback'), viewer.indexOf('const withSurveyMarkerFamily = useCallback') + 1400);
  assert.match(family, /commitSurveyMarkerFamilyPatchRef\.current\?\.\(surveyMarkerFamily\)/);
  assert.match(viewer, /\{ type: 'fabric:document-batch', actions: \[ownerScopedAction, familyCompanion\] \}/);
  assert.match(viewer, /collectSurveyMarkerHistoryActions\(scopedAction\)/);
});

test('markers draw in their place in the one stack, not in a loop on top', () => {
  assert.match(layer, /markerIdsByGap\(/);
  assert.doesNotMatch(layer, /<g className="survey-markers"/);
});

test('right-click on a marker opens the normal menu (not swallowed)', () => {
  assert.doesNotMatch(dispatch, /suppressed — on survey marker/);
  assert.match(dispatch, /kind: 'surveyMarker', surveyMarkerId/);
  assert.match(menu, /ctx\.kind === 'surveyMarker' && ctx\.surveyMarkerId/);
  assert.match(menu, /handleReorderFamily\(ctx\.pageNumber, \{ markerIds: \[ctx\.surveyMarkerId\], direction \}\)/);
});

test('mark restacks on a page with markers go through the family planner', () => {
  const reorder = viewer.slice(viewer.indexOf('const handleReorderAnnotation = useCallback'), viewer.indexOf('const handleReorderAnnotation = useCallback') + 3600);
  assert.match(reorder, /handleReorderFamily\(pageNumber, isCallout/);
});

test('one clipboard: Cmd+C / X / D for any selection, Cmd+V pastes it, menus have Duplicate', () => {
  assert.match(layer, /onCopyFamily\(pageNumber, selection, key === 'x' \? 'cut' : 'copy'\)/);
  assert.match(layer, /onDuplicateFamily\(pageNumber, selection\)/);
  assert.match(viewer, /if \(familyClipboardRef\.current && pasteFamilyAtRef\.current\) \{/);
  // RULED 2026-09-28 owner: open editing + lock — paste of a cut marker places the same record back (places) beside copies (creates).
  assert.match(viewer, /\.\.\.\(plan\.markers\.length > 0 \? \{ creates: plan\.markers \} : \{\}\)/);
  assert.match(viewer, /\.\.\.\(plan\.placedMarkers\.length > 0 \? \{ places: plan\.placedMarkers \} : \{\}\)/);
  assert.match(viewer, /surveyMarkerFamily: familyPatch/);
  // RULED 2026-09-28 owner: open editing + lock — Survey Marker Cut unplaces (record/answers/Excel stay) instead of deleting.
  assert.match(viewer, /surveyMarkerFamily: \{ unplaces: markers\.map\(\(m\) => m\.id\) \}/);
  assert.match(menu, /duplicateItem\(\{ markerIds: \[ctx\.surveyMarkerId\] \}\)/);
  assert.match(menu, /duplicateItem\(\{ calloutIds: \[ctx\.calloutId\] \}\)/);
  assert.match(menu, /duplicateItem\(\{ indices: \[ctx\.annotationIndex\] \}\)/);
  assert.match(menu, /duplicateItem\(familySelection\)/);
  // a single copy clears the family clipboard (one logical clipboard)
  const single = viewer.slice(viewer.indexOf('const handleCopyAnnotation = useCallback'), viewer.indexOf('const handleCopyAnnotation = useCallback') + 900);
  assert.match(single, /setFamilyClipboard\(null\);/);
});
