// KAL-863 (Codex recheck, finding 6): with Fit page on desktop, the page's
// glide started three frames after the left panel's slide, a beat behind.
// A side panel's occluder flip is measured at once (no frame wait), the side
// room lands in the same task, and the band re-fit starts right away.
// The centring glide starts right away too when no re-fit is under way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');

test('the occluder observer measures at once, not next frame', () => {
  assert.match(src, /const measureNow = \(\) => \{\s*if \(raf\) cancelAnimationFrame\(raf\);\s*measure\(true\);\s*\};/);
  assert.match(src, /new MutationObserver\(measureNow\)/);
});

test('a measure taken at once applies the side room and re-fits in the same task', () => {
  assert.match(src, /if \(now\) \{[\s\S]{0,900}?flushSync\(\(\) => syncSideRoom\(\)\);\s*refitForBand\(\{ leftRailChanged, slide \}\);\s*centreNow\(slide\);\s*\} else \{\s*syncSideRoom\(\);\s*requestAnimationFrame\(\(\) => \{ refitForBand\(\); requestCentre\(\); \}\);/);
});

// Codex browser run (Dec 2): with Fit page on a wide window the page keeps its
// size when a panel opens, so only the centring glide moves it, and that
// waited two still frames: 3 frames behind the panel on every open. With the
// side room already applied and no re-fit under way it starts at once.
test('the centring glide starts at once after a flip when no re-fit is under way', () => {
  assert.match(src, /const centreNow = \(slide\) => \{\s*if \(centreRaf\) cancelAnimationFrame\(centreRaf\);\s*centreRaf = 0;\s*centreTries = 0;\s*quietFrames = 1;\s*centreInBand\(slide\);\s*\};/);
  // centreInBand still waits while anything is busy (a re-fit's anchor, a
  // zoom glide, a gesture or an unapplied side room).
  assert.match(src, /const busy = gestureRef\.current \|\| pendingAnchorRef\.current \|\| zoomGlideRef\.current\s*\|\| appliedSideRoomRef\.current !== sideRoomRef\.current;\s*quietFrames = busy \? 0 : quietFrames \+ 1;\s*if \(quietFrames < 2\) \{/);
});

// Codex browser run (Dec 2): 390 wide, the scroll bars showed from ~480 ms
// after a close and stayed past 1 s: the re-fit's commit landed after the
// close's hold had run out.
test('the viewer keeps its scroll bars hidden for a panel-driven re-fit, however late it lands', () => {
  // The band re-fit holds the scroll bars and marks its anchor ...
  assert.match(src, /autoFitModeRef\.current = lastFit\.mode;\s*holdViewersForLayoutMotion\(\);\s*const refit = \(\) => \{\s*zoomToScaleRef\.current\?\.\(lastFit\.mode, \{\s*auto: true,\s*band: true,\s*bandRefitGlides: leftRailChanged \|\| bandRefitGlides,\s*slide,\s*\}\);/);
  assert.match(src, /if \(pendingAnchorRef\.current\) pendingAnchorRef\.current\.layoutMotion = true;/);
  // ... which holds again when that commit lands, before its scroll writes.
  assert.match(src, /if \(p\.layoutMotion\) holdViewersForLayoutMotion\(\);\s*const maxLeft = getHorizontalScrollMax\(scale\);/);
  // A side panel's flip measured at once holds them too, before the side room moves the page.
  assert.match(src, /if \(now\) \{[\s\S]{0,900}?holdViewersForLayoutMotion\(\);\s*flushSync\(\(\) => syncSideRoom\(\)\);/);
});

test('a band re-fit at the same zoom leaves the sideways move to the centring glide', () => {
  assert.match(src, /if \(!band\) el\.scrollLeft = landLeft;/);
  assert.doesNotMatch(src, /\n\s*el\.scrollLeft = landLeft;/);
});

test('a collapsed left rail releases the PDF band during its slide in both looks', () => {
  assert.match(src, /node\.matches\('\.left-rail\.is-collapsed'\)/);
  assert.match(src, /const leftRailChanged = Boolean\(leftRail && next.left !== prev.left\)/);
  assert.match(src, /bandRefitGlides: leftRailChanged \|\| bandRefitGlides,/);
  assert.match(src, /const flipFromNode = band && bandRefitGlides && !prefersReducedMotion\(\)/);
});
