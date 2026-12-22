// The tab strip's glide (src/tabs/tabStripGlide.js), shared with Walkthru
// (KAL-966), run on Survey's own strip markup.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html><body></body>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.Element = window.Element;
let reduce = false;
window.matchMedia = () => ({ matches: reduce, addEventListener() {}, removeEventListener() {} });

const boxes = new WeakMap();
let played = [];
window.Element.prototype.getBoundingClientRect = function box() {
  const { left = 0, width = 0 } = boxes.get(this) ?? {};
  return { left, width, top: 0, height: 32, right: left + width, bottom: 32 };
};
window.Element.prototype.getAnimations = () => [];
window.Element.prototype.animate = function animate(keyframes, options) {
  const anim = { id: '', cancel() {}, onfinish: null, oncancel: null };
  played.push({ node: this, keyframes, options, anim });
  return anim;
};

const { cancelTabFlip, playTabFlip, snapshotTabs } = await import('../src/tabs/tabStripFlip.js');

function tab(id, left, width) {
  const node = document.createElement('div');
  node.dataset.pdfTabId = id;
  node.append(document.createElement('span'), document.createElement('button'));
  boxes.set(node, { left, width });
  return node;
}

function strip(...tabs) {
  document.body.innerHTML = '';
  played = [];
  reduce = false;
  const layer = document.createElement('div');
  const scroller = document.createElement('div');
  boxes.set(scroller, { left: 0, width: 800 });
  const home = document.createElement('div');
  home.setAttribute('data-home-tab', '');
  boxes.set(home, { left: 0, width: 168 });
  scroller.append(home, ...tabs);
  layer.append(scroller);
  document.body.append(layer);
  return { layer, scroller };
}

const of = (node) => played.find((one) => one.node === node);

test('a staying tab slides from where it was drawn, and no width is ever animated', () => {
  const [a, b, c] = [tab('a', 168, 220), tab('b', 388, 220), tab('c', 608, 220)];
  const { scroller } = strip(a, b, c);
  const before = snapshotTabs(scroller);
  b.remove();
  boxes.set(c, { left: 388, width: 220 });
  playTabFlip(scroller, before);
  assert.deepEqual(of(c).keyframes, [{ translate: '220px 0' }, { translate: '0 0' }]);
  assert.equal(of(c).options.duration, 200);
  for (const one of played) {
    for (const frame of one.keyframes) assert.ok(!('width' in frame) && !('left' in frame));
  }
});

test('a scroll in the same change is part of the one glide', () => {
  const a = tab('a', 168, 220);
  const { scroller } = strip(a);
  const before = snapshotTabs(scroller);
  // The strip scrolled by 60 to show another tab: this one is drawn 60 left.
  boxes.set(a, { left: 108, width: 220 });
  playTabFlip(scroller, before);
  assert.deepEqual(of(a).keyframes[0], { translate: '60px 0' });
});

test('a closed tab leaves as a lifeless copy outside the scroller, then its frame goes', () => {
  const [a, b] = [tab('a', 168, 220), tab('b', 388, 220)];
  const { layer, scroller } = strip(a, b);
  const before = snapshotTabs(scroller);
  b.remove();
  playTabFlip(scroller, before);
  const ghost = layer.querySelector('[data-tab-ghost]');
  assert.ok(ghost.hasAttribute('inert'));
  assert.equal(ghost.hasAttribute('data-pdf-tab-id'), false);
  assert.equal(ghost.style.left, '388px');
  assert.equal(scroller.contains(ghost), false);
  of(ghost).anim.onfinish();
  assert.equal(layer.querySelector('[data-tab-ghost-frame]'), null);
});

test('a narrowed tab keeps the room it lost until the fold ends', () => {
  const a = tab('a', 168, 220);
  const { scroller } = strip(a);
  const before = snapshotTabs(scroller);
  boxes.set(a, { left: 168, width: 150 });
  playTabFlip(scroller, before);
  assert.equal(a.style.getPropertyValue('--tab-flip-fill'), '70px');
  const fold = played.find((one) => one.node === a && one.options.pseudoElement === '::after');
  assert.deepEqual(of(a.querySelector('button')).keyframes[0], { translate: '70px 0' });
  fold.anim.onfinish();
  assert.equal(a.hasAttribute('data-tab-filling'), false);
});

test('a drag clears the fold, and reduced motion plays nothing', () => {
  const a = tab('a', 168, 220);
  const { scroller } = strip(a);
  const before = snapshotTabs(scroller);
  boxes.set(a, { left: 168, width: 150 });
  playTabFlip(scroller, before);
  cancelTabFlip(scroller);
  assert.equal(a.hasAttribute('data-tab-filling'), false);
  played = [];
  reduce = true;
  playTabFlip(scroller, before);
  assert.equal(played.length, 0);
});
