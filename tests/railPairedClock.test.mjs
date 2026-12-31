// Codex on #2007 (Dec 8): on a Pages panel close the PDF moved 1 px on the
// panel's first moving frame and only crossed the next frame, and every PDF x
// was a whole pixel. Beside a panel's slide the page now rides that slide:
// the scroll lands at once and a translate on the pages returns to 0 on the
// panel's own clock (start time) and curve (duration, keyframe easing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { startPageGlide, pairedTiming, readShift, pairedLeft, cssEasing, refitKeyframes } from '../src/utils/pageScrollGlide.js';

import { resolveRefitLift } from '../src/utils/viewerSideOverlay.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

function scroller(left = 300) {
  const listeners = [];
  return {
    scrollLeft: left, scrollTop: 0, clientWidth: 1000, clientHeight: 800, scrollWidth: 3000, scrollHeight: 800,
    addEventListener: (type, fn) => listeners.push([type, fn]),
    removeEventListener: (type, fn) => {
      const i = listeners.findIndex(([t, f]) => t === type && f === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    fire: (type, event) => listeners.filter(([t]) => t === type).forEach(([, fn]) => fn(event)),
    listeners,
  };
}

// A CSS animation as Chrome reports it: the curve sits on the keyframes.
function panelSlide({ pending = true, startTime = null } = {}) {
  let resolve;
  const slide = {
    pending,
    startTime,
    ready: new Promise((r) => { resolve = r; }),
    effect: {
      getTiming: () => ({ duration: 200, delay: 0, easing: 'linear' }),
      getKeyframes: () => [
        { offset: 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', transform: 'none' },
        { offset: 1, easing: 'linear', transform: 'translateX(-100%)' },
      ],
    },
  };
  slide.start = (time) => { slide.pending = false; slide.startTime = time; resolve(slide); };
  return slide;
}

function pagesNode() {
  const node = { calls: [], shown: 0 };
  node.animate = (keyframes, options) => {
    const shift = { keyframes, options, startTime: null, cancelled: false, onfinish: null };
    shift.cancel = () => { shift.cancelled = true; node.shown = 0; };
    node.calls.push(shift);
    return shift;
  };
  return node;
}

function withShown(node, fn) {
  const before = globalThis.getComputedStyle;
  globalThis.getComputedStyle = (n) => ({ translate: n === node && node.shown ? `${node.shown}px 0px` : 'none' });
  try { return fn(); } finally { globalThis.getComputedStyle = before; }
}

const ride = (overrides = {}) => {
  const el = overrides.el || scroller();
  const node = pagesNode();
  const slide = overrides.slide || panelSlide();
  const ends = [];
  const frames = [];
  const glide = startPageGlide({
    el, to: 420, axis: 'left', reducedMotion: false, fromFirstFrame: true,
    pairedAnimation: slide, shiftNode: node, fromExact: overrides.fromExact ?? null,
    onEnd: (reason) => ends.push(reason),
    raf: (fn) => { frames.push(fn); return frames.length; },
    caf: () => {},
    now: () => 0,
    shouldStop: overrides.shouldStop,
  });
  return { el, node, slide, ends, frames, glide };
};

test('the panel\'s curve is read from its keyframes, as CSS animations keep it', () => {
  const timing = pairedTiming(panelSlide());
  assert.equal(timing.duration, 200);
  assert.equal(timing.keyEasing, 'cubic-bezier(0.4, 0, 0.2, 1)');
  assert.equal(timing.easing, 'linear');
  // No animation to copy: the page glide's own length.
  assert.equal(pairedTiming(null).duration, 250);
});

test('beside a panel slide the scroll lands at once and the pages are drawn back where they were', () => {
  const { el, node } = ride();
  assert.equal(el.scrollLeft, 420, 'the scroll position is the target from the start');
  assert.equal(node.calls.length, 1);
  const [shift] = node.calls;
  assert.deepEqual(shift.keyframes, [
    { translate: '120px 0px', easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    { translate: '0px 0px' },
  ], 'starts 120 px back (exactly where the page was shown) and returns on the panel\'s curve');
  assert.equal(shift.options.duration, 200, 'the panel\'s length, not the 250 ms page glide');
  assert.equal(shift.options.fill, 'backwards');
});

test('the page takes the panel\'s start time, whether the panel is running or still pending', async () => {
  const running = panelSlide({ pending: false, startTime: 960 });
  assert.equal(ride({ slide: running }).node.calls[0].startTime, 960);

  const pending = panelSlide();
  const { node } = ride({ slide: pending });
  assert.equal(node.calls[0].startTime, null, 'both pending: they start in the same frame');
  pending.start(1016);
  await pending.ready;
  await Promise.resolve();
  assert.equal(node.calls[0].startTime, 1016);
});

test('a side room commit that rounded the scroll: the page starts from where it really was', () => {
  const el = scroller(300);
  const { node } = ride({ el, fromExact: 300.6 });
  assert.ok(Math.abs(parseFloat(node.calls[0].keyframes[0].translate) - 119.4) < 1e-9);
  // Too far off to be rounding: ignored.
  const far = ride({ el: scroller(300), fromExact: 310 });
  assert.equal(far.node.calls[0].keyframes[0].translate, '120px 0px');
});

test('stopping part-way keeps the page where it is shown', () => {
  const { el, node, ends, glide } = ride();
  node.shown = 48.5; // the translate still drawn at that moment
  withShown(node, () => glide.cancel());
  assert.equal(el.scrollLeft, 420 - 48.5, 'the leftover shift goes into the scroll position');
  assert.equal(node.calls[0].cancelled, true);
  assert.deepEqual(ends, ['cancel']);
});

test('a wheel, a press, a zoom or another scroll writer stops it the same way', () => {
  for (const [act, reason] of [['wheel', 'wheel'], ['pointerdown', 'pointer'], ['touchstart', 'touch']]) {
    const { el, node, ends } = ride();
    node.shown = 30;
    withShown(node, () => el.fire(act, act === 'wheel' ? { deltaX: -40, deltaY: 0 } : undefined));
    assert.equal(el.scrollLeft, 390);
    assert.deepEqual(ends, [reason]);
    assert.equal(el.listeners.length, 0, 'listeners removed');
  }
  const zoom = ride({ shouldStop: () => true });
  zoom.node.shown = 10;
  withShown(zoom.node, () => zoom.frames.shift()());
  assert.deepEqual(zoom.ends, ['zoom']);
  assert.equal(zoom.el.scrollLeft, 410);

  const other = ride();
  other.el.scrollLeft = 500;
  withShown(other.node, () => other.frames.shift()());
  assert.deepEqual(other.ends, ['external']);
});

test('the end is quiet: the shift is already 0, nothing moves', () => {
  const { el, node, ends } = ride();
  node.calls[0].onfinish();
  assert.equal(el.scrollLeft, 420);
  assert.equal(node.calls[0].cancelled, true);
  assert.deepEqual(ends, ['done']);
});

test('a new target while riding carries on from where the page is shown', () => {
  const { el, node, glide, frames } = ride();
  node.shown = 60;
  withShown(node, () => glide.retarget(600));
  assert.equal(el.scrollLeft, 360, 'settled first');
  assert.equal(glide.target, 600);
  assert.ok(glide.isRunning());
  assert.ok(frames.length >= 1);
});

test('readShift reads the axis it was asked for', () => {
  const node = {};
  const before = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({ translate: '12.5px -4px' });
  try {
    assert.equal(readShift(node, true), 12.5);
    assert.equal(readShift(node, false), -4);
  } finally { globalThis.getComputedStyle = before; }
});

test('without a node to shift, a paired glide is the frame-clock glide as before', () => {
  const el = scroller(0);
  const frames = [];
  startPageGlide({
    el, to: 100, axis: 'left', reducedMotion: false, fromFirstFrame: true,
    pairedAnimation: panelSlide({ pending: false, startTime: 0 }),
    raf: (fn) => frames.push(fn), now: () => 0,
  });
  assert.equal(el.scrollLeft, 0, 'nothing jumps to the target');
});

test('the viewer rides the left rail slide with the pages node and the unrounded side room scroll', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /pairedAnimation: slide,[\s\S]{0,400}shiftNode: slide \? contentRef\.current : null,\s*fromExact: slide \? exactSideScroll : null,/);
  assert.match(src, /const exactNote = \{ exact: compensateScrollLeftForSideRoom\(base, previous\.left, sideRoom\.left\) \};\s*sideScrollExactRef\.current = exactNote;\s*queueMicrotask\(/);
});

test('cssEasing follows the CSS curves the panels use', () => {
  const panel = cssEasing('cubic-bezier(0.4, 0, 0.2, 1)');
  assert.equal(panel(0), 0);
  assert.equal(panel(1), 1);
  assert.ok(Math.abs(panel(0.5) - 0.7742) < 0.01, 'the standard curve is about 77% through at half time');
  const ease = cssEasing('ease');
  assert.ok(Math.abs(ease(0.5) - 0.8024) < 0.01);
  assert.equal(cssEasing('linear')(0.3), 0.3);
  assert.equal(cssEasing('nonsense')(0.3), 0.3);
});

test('a re-fit riding a slide is at the slide\'s progress on every frame and ends with it', () => {
  const slide = panelSlide({ pending: false, startTime: 1000 });
  slide.playState = 'running';
  const curve = cssEasing('cubic-bezier(0.4, 0, 0.2, 1)');
  assert.deepEqual(pairedLeft(slide, 1000), { left: 1, done: false });
  const mid = pairedLeft(slide, 1050);
  assert.ok(Math.abs(mid.left - (1 - curve(0.25))) < 1e-9);
  assert.deepEqual(pairedLeft(slide, 1200), { left: 0, done: true });
  // Not started yet: nothing moves. Gone: the caller hands over to its spring.
  assert.deepEqual(pairedLeft(panelSlide(), 1000), { left: 1, done: false });
  assert.equal(pairedLeft({ ...slide, playState: 'idle' }, 1100), null);
  assert.equal(pairedLeft({ pending: false, startTime: null }, 1100), null);
  // A held-up page measures from its own start, so a stall never skips ahead.
  const held = pairedLeft(slide, 1050, 1050 - 1000 / 60);
  assert.ok(held.left > mid.left && held.left < 1, 'a later start leaves more of the move to go');
  assert.deepEqual(pairedLeft(slide, 1050, undefined), mid);
});

test('the band re-fit ease rides the slide, and the Survey panel\'s slide is found as well as the Pages panel\'s', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  // On the animation's own start once it plays, else the slide's (or one frame in after a stall).
  assert.match(src, /pairedLeft\(a\.slide, now, waapiStart \?\? \(a\.pairStarted \? a\.t0 : undefined\)\)/);
  // A late first paired frame starts one frame in, not caught up in one jump.
  // Not in Safari: the slide has waited for its own first frame there.
  assert.match(src, /if \(!isWebKit\(\) && now - a\.t0 > 2 \* FRAME_MS\) a\.t0 = now - FRAME_MS;/);
  // Linear in scale, as the Web Animation interpolates it.
  assert.match(src, /e\.z = paired\.done \? 1 : 1 \+ \(z0 - 1\) \* paired\.left;/);
  assert.match(src, /const RIGHT_PANEL_SLIDES = new Set\(\['surveyRailExpand', 'surveyRailCollapse'\]\);/);
  assert.match(src, /: \(next\.right !== prev\.right \? rightPanelSlide\(registered\) : undefined\);/);
  // The Survey panel's slide is the one those names point at.
  assert.match(read('../src/SurveySpacesRail.jsx'), /railPanelLeaving \? `surveyRailCollapse 0\.2s \$\{PANEL_EASE\} forwards` : `surveyRailExpand 0\.2s \$\{PANEL_EASE\}`/);
});

// Codex recheck3 on #2007: a -1 px wheel 100 ms into the Pages close snapped
// the page 36 px (the shift went into a scroll position that could not take it).
test('a wheel along the other axis leaves the ride alone, and one at the end of the scroll range never snaps', () => {
  const up = ride();
  up.node.shown = 36;
  withShown(up.node, () => up.el.fire('wheel', { deltaX: 0, deltaY: -1 }));
  assert.equal(up.el.scrollLeft, 420, 'the scroll position is untouched');
  assert.equal(up.node.calls[0].cancelled, false, 'the shift keeps riding the panel');
  assert.deepEqual(up.ends, []);

  // A scroller already at its right end: it cannot take the shift's 36 px.
  const el = scroller();
  let left = 300;
  Object.defineProperty(el, 'scrollLeft', { get: () => left, set: (v) => { left = Math.max(0, Math.min(420, v)); } });
  const end = ride({ el });
  end.node.shown = -36;
  withShown(end.node, () => end.el.fire('wheel', { deltaX: 40, deltaY: 0 }));
  assert.equal(end.el.scrollLeft, 420);
  assert.equal(end.node.calls[0].cancelled, false, 'it keeps riding rather than snapping 36 px');
  assert.deepEqual(end.ends, []);

  // Shift + wheel scrolls across, so it counts as along the move.
  const shifted = ride();
  shifted.node.shown = 30;
  withShown(shifted.node, () => shifted.el.fire('wheel', { deltaX: 0, deltaY: 40, shiftKey: true }));
  assert.equal(shifted.el.scrollLeft, 390);
  assert.deepEqual(shifted.ends, ['wheel']);
});

// Codex recheck3 on #2007: the re-fit was drawn from a rAF callback, so a
// reader earlier in the frame saw the panel move without the page. It is now
// a Web Animation started with the slide, on the slide's clock and curve.
test('the band re-fit beside a slide is a Web Animation started with the slide, on its clock', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  const start = src.slice(src.indexOf('const startRefitAnim = useCallback'), src.indexOf('const stopElastic = useCallback'));
  assert.match(start, /const \{ duration, delay, keyEasing, easing \} = pairedTiming\(a\.slide\);/);
  assert.match(start, /refitKeyframes\(\{ z0: a\.z0, tx0: a\.tx0, ty0: a\.ty0, easing: keyEasing \}\),/);
  assert.match(start, /\{ duration, delay, easing, fill: 'backwards' \}/);
  // Held on its first frame until the slide's clock starts, then the same start time.
  assert.match(start, /if \(a\.slide\?\.startTime != null\) anim\.startTime = a\.slide\.startTime;\s*else anim\.pause\(\);/);
  assert.match(start, /if \(e\.waapi === anim && a\.slide\?\.startTime != null\) anim\.startTime = a\.slide\.startTime;/);
  assert.match(start, /prefers-reduced-motion: reduce/);
  // Started in releaseElastic, the task that changed the layout.
  assert.match(src, /if \(zoomed && e\.slide\) startRefitAnim\(e, e\.anim\);/);
  // While it plays the inline transform stays still (same origin).
  assert.match(src, /if \(!elastic\.waapi\) \{\s*renderedLiveZoom = elastic\.z;/);
  // A gesture, a new elastic state or the end drops it.
  assert.match(src, /if \(held && \(gestureRef\.current \|\| elasticRef\.current !== held\.owner \|\| held\.owner\.anim !== held\.a\)\) dropRefitAnim\(\);/);
  assert.match(src, /const stopElastic = useCallback\(\(render = true\) => \{\s*if \(elasticRafRef\.current\) cancelAnimationFrame\(elasticRafRef\.current\);\s*elasticRafRef\.current = 0;\s*dropRefitAnim\(\);/);
});

// Codex recheck4 on #2007: a +1 px sideways wheel ~117 ms into the Pages close
// settled the centring glide's room, then the wheel's own scroll event gave
// the rest back against a scrollLeft the pending commit had not moved yet:
// a 12 to 22 px snap. The room is judged against the scroll it will leave.
test('side room: a room change waiting for its commit is judged against the scroll it will leave', () => {
  const viewer = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');
  assert.match(viewer, /const applied = appliedSideRoomRef\.current;\s*const next = resolveSideRoom\(\{\s*room,\s*inset: sideInsetRef\.current,\s*scrollLeft: compensateScrollLeftForSideRoom\(el\.scrollLeft, applied\.left, room\.left\),/);
});

test('a key or a press on a button stops the ride and says so, so the page can still be brought to its place (KAL-1001)', () => {
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /if \(reason === 'key' \|\| reason === 'press'\) requestCentre\(\);/);
  for (const [type, inPage, reason] of [['keydown', false, 'key'], ['pointerdown', false, 'press'], ['pointerdown', true, 'pointer']]) {
    const el = scroller();
    const doc = [];
    el.ownerDocument = { addEventListener: (name, fn) => doc.push([name, fn]), removeEventListener: () => {} };
    el.contains = () => inPage;
    const { node, ends } = ride({ el });
    node.shown = 30;
    withShown(node, () => doc.find(([name]) => name === type)[1]({ target: {} }));
    assert.deepEqual(ends, [reason]);
    assert.equal(el.scrollLeft, 390, 'the page stays where it is shown');
  }
});

// KAL-1054: one landscape sheet, Fit page, a left panel opened. The page got
// smaller than the view, so the scroll the re-fit asked for was clamped to 0.
// The clamp went into the leftover but not into the animation that was
// already riding the panel: the page leapt 48 px up and came back.
test('a scroll clamp after the re-fit began goes into the animation that is riding', () => {
  assert.deepEqual(refitKeyframes({ z0: 1.2, tx0: 0, ty0: 64, easing: 'ease-out' }), [
    { scale: '1.2', translate: '0px 64px', easing: 'ease-out' },
    { scale: '1', translate: '0px 0px' },
  ]);
  assert.equal(refitKeyframes()[0].scale, '1');
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /elastic\.anim\.ty0 \+= shiftY; \}[\s\S]{0,400}elastic\.waapi\.effect\?\.setKeyframes\?\.\(refitKeyframes\(/);
});

// KAL-1054: closing the panel puts the page back where it stood before it
// opened (bandReturn), not about the middle of the view. The ride pivoted on
// the middle and showed the page 60 px too low on its first frame.
test('the ride starts at the height the page was drawn at, wherever it lands', () => {
  const pivotY = 408;
  const drawnTop = (toTop, z, lift) => pivotY + (toTop - pivotY) * z + lift;
  const z = 984 / 1181;
  const lift = resolveRefitLift({ fromTop: 34, toTop: 36, pivotY, z });
  assert.ok(Math.abs(drawnTop(36, z, lift) - 34) < 1e-9);
  // A page that grows about the middle needs no lift at all.
  assert.equal(resolveRefitLift({ fromTop: pivotY + (36 - pivotY) * z, toTop: 36, pivotY, z }), 0);
  const src = read('../src/components/PdfjsViewerContainer.jsx');
  assert.match(src, /toTop: topAt\(pageIndex, s\) - anchor\.top,/);
});

test('a slide that waits for its first frame in Safari keeps the page waiting beside it (KAL-1053)', () => {
  const slide = { startTime: null, pending: false, playState: 'paused' };
  assert.deepEqual(pairedLeft(slide, 1000), { left: 1, done: false }, 'it is not gone, so the page does not leave without it');
  assert.equal(pairedLeft({ ...slide, playState: 'idle' }, 1000), null, 'one that was called off is gone');
});
