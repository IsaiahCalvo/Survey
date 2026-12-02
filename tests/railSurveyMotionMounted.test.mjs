// useRailSurveyMotion (owner 2026-12-02: nothing is shoved): the rail's survey
// chips fade in and out and the chips they move glide (a FLIP on the column's
// children). Review fixes: a second toggle inside the glide time
//   - takes the running glide off a chip BEFORE reading its new place, so the
//     old offset is not counted twice (it used to send the tools past their
//     spot in landscape), and hands over from where the chip is drawn;
//   - never measures the copies of chips still leaving, and removes them, so
//     they are not left painted over the chips arriving in their place.
// JSDOM has no layout or Web Animations: both are stubbed below (each child of
// the column is 40px tall, stacked; a running glide adds its offset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { default: React, act, useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { default: useRailSurveyMotion } = await import('../src/mobile/useRailSurveyMotion.js');

const animationsOf = new WeakMap();
const Element = dom.window.Element;
Element.prototype.animate = function animate(keyframes, options) {
  const listeners = { finish: [], cancel: [] };
  const list = animationsOf.get(this) || [];
  const first = keyframes[0] || {};
  const anim = {
    id: '',
    playState: 'running',
    offsetY: typeof first.translate === 'string' ? parseFloat(first.translate.split(' ')[1]) : 0,
    options,
    addEventListener: (type, fn) => listeners[type]?.push(fn),
    cancel() {
      if (this.playState !== 'running') return;
      this.playState = 'idle';
      listeners.cancel.forEach((fn) => fn());
    },
  };
  list.push(anim);
  animationsOf.set(this, list);
  return anim;
};
Element.prototype.getAnimations = function getAnimations() {
  return (animationsOf.get(this) || []).filter((anim) => anim.playState === 'running');
};
Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
  const parent = this.parentElement;
  let top = 0;
  if (this.style.position === 'fixed') top = parseFloat(this.style.top) || 0;
  else if (parent) {
    const flow = Array.from(parent.children).filter((el) => el.style.position !== 'fixed');
    top = Math.max(0, flow.indexOf(this)) * 40;
  }
  // A glide in its first frame draws the chip at its full offset.
  const glide = (animationsOf.get(this) || []).find((anim) => anim.playState === 'running' && anim.offsetY);
  if (glide) top += glide.offsetY;
  return { top, bottom: top + 40, left: 0, right: 36, width: 36, height: 40 };
};

// The landscape order: the survey column above the tools.
function Rail({ on }) {
  const [main, setMain] = useState(null);
  useRailSurveyMotion(main, on);
  return React.createElement('div', { ref: setMain, className: 'rail-main' },
    on ? React.createElement('div', { className: 'survey' }, React.createElement('button', null, 'C')) : null,
    React.createElement('button', { className: 'tool' }, 'Pan'));
}

test('a quick second toggle hands over from where the chip is drawn and drops the leaving copies', async () => {
  const root = createRoot(document.getElementById('root'));
  const show = (on) => act(async () => root.render(React.createElement(Rail, { on })));
  const tool = () => document.querySelector('.tool');
  const ghosts = () => document.querySelectorAll('.rail-main > [data-rail-survey-ghost]');
  const runningGlides = (el) => el.getAnimations().filter((anim) => anim.id === 'rail-survey-glide');
  try {
    await show(false);
    await show(false); // the column element is in state now
    await show(true);
    // Pan was at 0, is now at 40: it glides down from 0.
    const firstGlides = runningGlides(tool());
    assert.equal(firstGlides.length, 1);
    assert.equal(firstGlides[0].offsetY, -40);
    assert.equal(document.querySelector('.survey') !== null, true);

    // Toggle off at once: Pan is drawn at 0 (40 - 40), and its place is 0
    // again, so it needs no new glide; the old one is taken off first.
    await show(false);
    assert.equal(firstGlides[0].playState, 'idle', 'the running glide was cancelled');
    assert.equal(runningGlides(tool()).length, 0, 'no glide past its spot');
    assert.equal(ghosts().length, 1, 'the survey chip leaves as a copy');

    // And back on at once: the leaving copy is not measured and is removed.
    await show(true);
    assert.equal(ghosts().length, 0, 'no copy left over the arriving chips');
    assert.equal(document.querySelectorAll('.rail-main > .survey').length, 1);
    const glides = runningGlides(tool());
    assert.equal(glides.length, 1);
    assert.equal(glides[0].offsetY, -40);
  } finally {
    await act(async () => root.unmount());
  }
});
