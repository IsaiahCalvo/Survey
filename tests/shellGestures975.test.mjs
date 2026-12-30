// KAL-975: gestures on a picked mark - the rotate grabber never flips for
// ever, and a pinch ends wherever its fingers came down.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { grabberSpotFree, guardRotateFlip, MAX_FLIPS_PER_PLACE } from '../src/utils/rotateGrabberRoom.js';
import { pickHandlePairPlace } from '../src/utils/moveGripRoom.js';
import { isPressOnOverhangingGrip } from '../src/utils/toolPressRouting.js';
import { createToolKeyBurst } from '../src/utils/toolKeyBurst.js';
import { SHAPE_KEY_TOOLS } from '../src/utils/cloudShapeTool.js';
import { resolveToolPress } from '../src/utils/selectModes.js';
import { isPickLocked, pickTakesPaint } from '../src/utils/selectionProperties.js';
import { resolveToolAfterPaste } from '../src/utils/toolbarCalloutTarget.js';
import { resolveFitPageLanding } from '../src/utils/pageNavigationMath.js';
import { resolveVerticalPlacement } from '../src/utils/viewerTopOverlay.js';
import { hasPolyDraftUndo, setPolyDraftUndo, stepBackPolyDraftForUndo, touchPolyDraftUndo } from '../src/utils/polyDraft.js';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('a bar under the quick bar still counts as covering the spot', () => {
  const viewer = { contains: (el) => el === page, getBoundingClientRect: () => ({ top: 0, bottom: 500, left: 0, right: 800 }) };
  const page = { closest: () => null };
  const sheetBar = { closest: () => null };
  const quickBar = { closest: (sel) => (sel.includes('data-selection-quick-bar') ? {} : null) };
  const docWith = (...stack) => ({ elementsFromPoint: () => stack });
  assert.equal(grabberSpotFree(docWith(quickBar, page), viewer, 100, 100, 10), true);
  assert.equal(grabberSpotFree(docWith(quickBar, sheetBar, page), viewer, 100, 100, 10), false);
});

test('the rotate grabber settles even when every flip changes the answer', () => {
  const guard = { key: null, flips: 0 };
  let isAbove = false;
  let flips = 0;
  for (let look = 0; look < 60; look += 1) {
    // Below reads taken while the grabber is there and free once it left.
    const places = [{ rotate: { x: 100, y: 160 } }, { rotate: { x: 100, y: 40 } }];
    const spotFree = (_x, y) => (y > 100 ? isAbove : true);
    const wanted = pickHandlePairPlace({ places, current: isAbove ? 1 : 0, spotFree }) === 1;
    assert.notEqual(wanted, isAbove, 'the two looks disagree for ever');
    const next = guardRotateFlip(guard, 'same place', isAbove, wanted);
    if (next !== isAbove) flips += 1;
    isAbove = next;
  }
  assert.equal(flips, MAX_FLIPS_PER_PLACE);
  // The mark moved, or the page scrolled: it may choose again.
  assert.equal(guardRotateFlip(guard, 'another place', isAbove, !isAbove), !isAbove);
});

test('a pinch also ends on the elements its fingers landed on', () => {
  const src = read('src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /if \(!touches \|\| touches\.length < 2\) return;\s*watchPinchFingers\(touches\);/);
  assert.match(src, /function hearLostPinchEnd\(event\) \{\s*if \(heardEnds\.has\(event\) \|\| !isPinching\(\)\) return;/);
  assert.match(src, /releasePinchFingers\(\);\s*window\.removeEventListener\('blur', abortTouch\);/);
});

test('a grip hanging over the next page still takes the press; a bar over it does not', () => {
  const nextPage = {};
  const bar = {};
  const viewer = { contains: (el) => el === nextPage };
  const grip = { getBoundingClientRect: () => ({ left: 90, right: 134, top: 500, bottom: 544, width: 44, height: 44 }) };
  const svg = { closest: () => viewer, querySelectorAll: () => [grip] };
  assert.equal(isPressOnOverhangingGrip(svg, nextPage, 110, 520), true);
  assert.equal(isPressOnOverhangingGrip(svg, nextPage, 200, 520), false);
  assert.equal(isPressOnOverhangingGrip(svg, bar, 110, 520), false);
});

test('a fast run of tool letters picks only its first and last tool', () => {
  const picks = [];
  let timer = null;
  const burst = createToolKeyBurst({ setTimer: (fn) => { timer = fn; return 1; }, clearTimer: () => { timer = null; } });
  burst.press(() => picks.push('t'), 1000);
  assert.deepEqual(picks, ['t']);
  burst.press(() => picks.push('h'), 1090);
  burst.press(() => picks.push('e'), 1180);
  assert.deepEqual(picks, ['t']);
  timer();
  assert.deepEqual(picks, ['t', 'e']);
  burst.press(() => picks.push('v'), 2000);
  assert.deepEqual(picks, ['t', 'e', 'v']);
  burst.press(() => picks.push('r'), 2100);
  burst.flush();
  burst.flush();
  assert.deepEqual(picks, ['t', 'e', 'v', 'r']);
  // A click between two letters ends the run: Shift+E right after it is not held back.
  burst.press(() => picks.push('m'), 3000);
  burst.end();
  burst.press(() => picks.push('E'), 3100);
  assert.deepEqual(picks.slice(-2), ['m', 'E']);
});

test('the shape letters pick their tool the way the Shape row does', () => {
  assert.deepEqual([...SHAPE_KEY_TOOLS].sort(), ['arrow', 'ellipse', 'line', 'polygon', 'polyline', 'rect']);
  const src = read('src/PDFViewer.jsx');
  assert.match(src, /if \(SHAPE_KEY_TOOLS\.has\(tool\)\) \{\s*const pick = resolveShapeToolPick\(tool, lineBorderStyleRef\.current, activeToolRef\.current\);/);
});

test('two pages with a draft each: Undo takes from the one touched last, then the other', () => {
  const owner = {};
  const took = [];
  const pageOne = () => { took.push(1); };
  const pageTwo = () => { took.push(2); };
  const releaseOne = setPolyDraftUndo(pageOne, owner);
  const releaseTwo = setPolyDraftUndo(pageTwo, owner);
  stepBackPolyDraftForUndo(owner);
  touchPolyDraftUndo(pageOne, owner);
  stepBackPolyDraftForUndo(owner);
  releaseOne();
  stepBackPolyDraftForUndo(owner);
  assert.deepEqual(took, [2, 1, 2]);
  releaseTwo();
  assert.equal(hasPolyDraftUndo(owner), false);
  assert.equal(stepBackPolyDraftForUndo(owner), false);
});

test('a half-placed run is dropped when the tool or the kind of measure changes', () => {
  const src = read('src/components/SVGAnnotationLayer.jsx');
  assert.match(src, /polyDraftRef\.current = null;\s*setPolyDraft\(null\);\s*setDrawSnapEndpoint\(null\);\s*\}, \[activeTool, measureMode\]\);/);
});

test('a paste ends on Select when the armed tool may not hold what it pasted', () => {
  assert.equal(resolveToolAfterPaste({ activeTool: 'pen', pastedGroups: ['shape'] }), 'select');
  assert.equal(resolveToolAfterPaste({ activeTool: 'eraser', pastedGroups: ['draw'] }), 'select');
  assert.equal(resolveToolAfterPaste({ activeTool: 'rect', pastedGroups: ['shape', 'draw'] }), 'select');
  assert.equal(resolveToolAfterPaste({ activeTool: 'rect', pastedGroups: ['shape'] }), 'rect');
  assert.equal(resolveToolAfterPaste({ activeTool: 'pan', pastedGroups: ['draw'] }), 'pan');
  assert.equal(resolveToolAfterPaste({ activeTool: 'survey-marker', pastedGroups: [] }), 'survey-marker');
});

test('the Properties panel: images offer no paint, an all-locked pick is off', () => {
  assert.equal(pickTakesPaint(['image', 'audioNote']), false);
  assert.equal(pickTakesPaint(['image', 'rect']), true);
  assert.equal(pickTakesPaint(['stamp']), true);
  const lockedRect = { type: 'rect', data: { id: 'a', lockedBy: 'u1' } };
  assert.equal(isPickLocked([lockedRect]), true);
  assert.equal(isPickLocked([lockedRect, { type: 'rect', data: { id: 'b' } }]), false);
  assert.equal(isPickLocked([lockedRect, undefined]), false);
  assert.equal(isPickLocked([]), false);
});

test('a locked line, polygon or counter falls to the frame with the lock badge', () => {
  const src = read('src/components/SVGAnnotationLayer.jsx');
  assert.match(src, /const pickLocked = isUserLocked\(obj\);/);
  assert.match(src, /if \(editIsCounter && !counterInBboxMode && !pickLocked\)/);
  assert.match(src, /const isLineType = !pickLocked && /);
  assert.match(src, /const isPolyShape = !pickLocked && /);
});

test('a measure tool pressed on a mark end starts there; the rest of the mark still picks', () => {
  const on = { target: 'mark', markGroup: 'shape' };
  assert.equal(resolveToolPress({ tool: 'polyline', ...on }).click, 'select');
  assert.equal(resolveToolPress({ tool: 'polyline', ...on, measuresFromEnd: true }).click, 'tool');
  assert.equal(resolveToolPress({ tool: 'line', ...on, measuresFromEnd: true }).click, 'tool');
  assert.equal(resolveToolPress({ tool: 'polyline', ...on, measuresFromEnd: true, shiftKey: true }).click, 'add');
});

test('closing Survey puts down only the Survey Marker tool', () => {
  const src = read('src/PDFViewer.jsx');
  const close = src.slice(src.indexOf('const handleCloseSurveyMode = useCallback('));
  assert.match(close.slice(0, close.indexOf('}, []);')), /setActiveTool\(\(tool\) => \(tool === 'survey-marker' \? 'select' : tool\)\);/);
});

// ---- 19: Fit page keeps the whole page in view -----------------------------

test('the ticked fit in the View card can be picked again, and a fresh open lands the top', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /if \(\(!on \|\| again\) && !off\) onPick\(\);/);
  assert.match(shell, /again: true,\s*onPick: \(\) => api\.handleZoomModeSelect\(o\.id\)/);
  const viewer = read('src/components/PdfjsViewerContainer.jsx');
  assert.match(viewer, /const untouched = el\.scrollTop === 0 && !pendingAnchorRef\.current;/);
  assert.match(viewer, /const landsTop = \(target !== 'fitw' \|\| rowLanding\) && !band && \(!firstFit \|\| untouched\);/);
});

test('a one-page sheet fitted in a short view lands clear of the bar below it', () => {
  // Measured on a phone on its side: a 281 px view with 44 px of strip room.
  const scale = 230 / 792;
  const gap = 12 * scale;
  const place = resolveVerticalPlacement({ containerHeight: 281, rawTotalHeight: 230 + 2 * gap, topRoom: 44 });
  const { scrollTop } = resolveFitPageLanding({ pageTop: place.padTop + gap, gap, topInset: 44 });
  const top = place.padTop + gap - scrollTop;
  assert.ok(top >= 44, `the page starts below the strip room (${top})`);
  assert.ok(top + 230 <= 281, `the page's foot is in view (${top + 230})`);
});
