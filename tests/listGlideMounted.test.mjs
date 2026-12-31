// A list read again in the middle of a glide (a save is answered) goes on with
// that glide: no line starts over, and a new row's fade is not cut off, also
// when its element is made anew under the same name (KAL-1053).
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useListGlide } from '../src/utils/listGlide.js';

const ROW = 38;

/** A page whose rows stand one under the other and whose motions run on a clock the test turns. */
function makePage() {
  const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>');
  const { window } = dom;
  let clock = 0;
  const made = [];
  const proto = window.Element.prototype;
  proto.getClientRects = () => [1];
  proto.getBoundingClientRect = function rect() {
    const i = [...window.document.querySelectorAll('[data-glide]')].indexOf(this);
    return { top: Math.max(i, 0) * ROW, left: 0, height: ROW };
  };
  proto.animate = function animate(frames) {
    const node = this;
    const motion = { id: 'list-glide', node, frames, start: clock, gone: false,
      get currentTime() { return Math.min(clock - this.start, 200); }, set currentTime(t) { this.start = clock - t; },
      get playState() { if (this.gone) return 'idle'; return this.currentTime >= 200 ? 'finished' : 'running'; },
      cancel() { this.gone = true; } };
    made.push(motion);
    return motion;
  };
  proto.getAnimations = function running() { return made.filter((m) => m.node === this && m.playState === 'running'); };
  window.getComputedStyle = (node) => {
    const m = node.getAnimations?.()[0];
    return { overflowY: 'visible', clipPath: 'none', opacity: m && m.frames[0].opacity !== undefined ? String(m.currentTime / 200) : '1' };
  };
  Object.assign(globalThis, { window, document: window.document, getComputedStyle: window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(window.document.getElementById('host'));
  function List({ names, madeAnew }) {
    const box = React.useRef(null);
    useListGlide(box, names);
    return React.createElement('div', { ref: box }, names.map((n) => React.createElement('p', { key: madeAnew === n ? `${n} again` : n, 'data-glide': n }, n)));
  }
  const show = (names, madeAnew) => act(async () => root.render(React.createElement(List, { names, madeAnew })));
  const of = (name) => made.filter((m) => m.node.dataset.glide === name && m.playState === 'running');
  return { show, of, wait: (ms) => { clock += ms; }, end: () => act(async () => root.unmount()) };
}

for (const anew of [false, true]) {
  test(`a list read again in the middle of a glide goes on with it${anew ? ', its new row made anew' : ''}`, async () => {
    const page = makePage();
    await page.show(['a', 'b']);
    await page.show(['new', 'a', 'b']);
    assert.equal(page.of('new').length, 1, 'the new row fades in');
    assert.equal(page.of('a').length, 1, 'the row under it makes room');
    page.wait(70);
    await page.show(['new', 'a', 'b'], anew ? 'new' : undefined);
    for (const name of ['new', 'a', 'b']) {
      assert.equal(page.of(name).length, 1, `${name} has one motion`);
      assert.equal(page.of(name)[0].currentTime, 70, `${name} goes on from the same moment`);
    }
    assert.deepEqual(page.of('new')[0].frames, [{ opacity: 0 }, { opacity: 1 }]);
    page.wait(60);
    await page.show(['newer', 'new', 'a', 'b']);
    assert.equal(page.of('newer').length, 1);
    assert.equal(page.of('a')[0].currentTime, 0, 'a line that must go further starts a new glide');
    assert.equal(page.of('new')[0].frames[0].opacity, 0.65, 'from what is still see-through');
    await page.end();
  });
}
