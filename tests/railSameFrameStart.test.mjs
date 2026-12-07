// KAL-863, Codex recheck of #2007 (Dec 3): the page and the Pages panel start
// moving on the same frame; the sync pill never starts off the window's left
// edge; a close that keeps the main thread busy still plays its slide.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { startPageGlide } from '../src/utils/pageScrollGlide.js';
import { keepFlipStartOnScreen, railFootFlipFrames } from '../src/sidebar/railFootFlip.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function scroller() {
  return {
    scrollLeft: 0, scrollTop: 0, clientWidth: 1000, clientHeight: 800, scrollWidth: 3000, scrollHeight: 800,
    addEventListener() {}, removeEventListener() {},
  };
}

function run(fromFirstFrame) {
  const el = scroller();
  const frames = [];
  let clock = 0;
  const glide = startPageGlide({
    el, to: 200, axis: 'left', reducedMotion: false, fromFirstFrame,
    raf: (fn) => { frames.push(fn); return frames.length; },
    caf: () => {},
    now: () => clock,
  });
  const seen = [];
  for (let i = 0; i < 20 && frames.length; i += 1) {
    clock += 16;
    frames.shift()();
    seen.push(Math.round(el.scrollLeft));
  }
  return { glide, seen };
}

test('a glide beside a panel shows its start on its first frame, like a CSS transition', () => {
  const late = run(true).seen;
  assert.equal(late[0], 0, 'first frame: still at the start');
  assert.ok(late[1] > 0, 'second frame: moving');
  assert.equal(late.at(-1), 200);
  // Without the option nothing changes: it moves on its first frame.
  assert.ok(run(false).seen[0] > 0);
});

test('centring and changing-size re-fits share the left rail slide clock', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /axis: 'left',\s*fromFirstFrame: true,\s*pairedAnimation: slide,/);
  assert.match(src, /a\.t0 = a\.slide\?\.startTime \?\? now - \(a\.lead \|\| 0\);/);
});

test('a paired glide stays put while the CSS animation is pending and moves on its first advancing frame', () => {
  const el = scroller();
  const animation = { pending: true, startTime: null };
  const frames = [];
  startPageGlide({
    el, to: 100, axis: 'left', reducedMotion: false, fromFirstFrame: true, pairedAnimation: animation,
    raf: (fn) => frames.push(fn),
    now: () => 1000,
  });
  frames.shift()(800);
  assert.equal(el.scrollLeft, 0, 'a busy render before the CSS start does not move the PDF');

  animation.pending = false;
  animation.startTime = 960;
  frames.shift()(960);
  assert.equal(el.scrollLeft, 0, 'both animations paint their initial position');
  frames.shift()(976);
  assert.ok(el.scrollLeft > 1 && el.scrollLeft < 100, 'the first advancing paint moves past scroll rounding');
  frames.shift()(1210);
  assert.equal(el.scrollLeft, 100);
});

test('reduced motion lands immediately even when the panel clock is pending', () => {
  const el = scroller();
  const glide = startPageGlide({
    el, to: 100, axis: 'left', reducedMotion: true, fromFirstFrame: true,
    pairedAnimation: { pending: true, startTime: null },
    raf: () => assert.fail('reduced motion must not schedule a frame'),
  });
  assert.equal(glide, null);
  assert.equal(el.scrollLeft, 100);
});

test('the sync dot growing into the pill never starts left of the window', () => {
  const dot = { left: 18, top: 818, width: 12, height: 12 };
  const pill = { left: 40, top: 868, width: 140, height: 24 };
  const free = railFootFlipFrames(dot, pill);
  assert.match(free[0].transform, /^translate\(-86px, -56px\)$/, 'centre to centre would start at x = -46');
  const kept = keepFlipStartOnScreen(free, pill, 0);
  assert.match(kept[0].transform, /^translate\(-40px, -56px\)$/);
  assert.equal(kept[0].opacity, 0);
  assert.deepEqual(kept[1], free[1]);
  // A flip that starts on screen is left as it is.
  const move = railFootFlipFrames({ left: 8, top: 747, width: 32, height: 40 }, { left: 8, top: 811, width: 32, height: 40 });
  assert.equal(keepFlipStartOnScreen(move, { left: 8, top: 811, width: 32, height: 40 }, 0), move);
  assert.match(read('../src/sidebar/RailFootFlip.jsx'), /node\.animate\(keepFlipStartOnScreen\(frames, node\.getBoundingClientRect\(\), 0\),/);
});

test('the closing panel leaves 200 ms after the frame that first draws its slide', () => {
  const sidebar = read('../src/PDFSidebar.jsx');
  assert.match(sidebar, /const frame = window\.requestAnimationFrame\(\(\) => \{\s*timer = window\.setTimeout\(\(\) => setPanelLeaving\(false\), PANEL_SLIDE_MS\);\s*\}\);/);
  assert.match(sidebar, /return \(\) => \{ window\.cancelAnimationFrame\(frame\); window\.clearTimeout\(timer\); \};/);
});

test('a side room change moves a running re-fit ease pivot with the pages (no 79 px kick at 390 wide)', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  const effect = src.slice(src.indexOf('el.scrollLeft = compensateScrollLeftForSideRoom(base, previous.left, sideRoom.left);'));
  assert.match(effect, /^[\s\S]{0,900}const ease = elasticRef\.current;\s*if \(ease && !gestureRef\.current\) \{\s*ease\.ax \+= sideRoom\.left - previous\.left;/);
  assert.match(effect, /^[\s\S]{0,1300}node\.style\.transformOrigin = `\$\{ease\.ax\}px \$\{y\}`;/);
  // Why: the page scales about ax in the content's own box. A side room change
  // of d moves the page by d in that box and scroll by d, so a pivot left
  // behind shows the page d * (1 - z) off for a frame.
  const z = 0.2126, d = -100;
  const kick = (pivotFollows) => (pivotFollows ? 0 : -d * (1 - z));
  assert.ok(Math.abs(kick(false) - 78.7) < 0.1);
  assert.equal(kick(true), 0);
});
