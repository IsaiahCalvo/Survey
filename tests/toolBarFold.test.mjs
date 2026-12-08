// KAL-863 desktop sweep: hiding or showing the tool bar from the Toolbars
// card (Nightly 'toolbar-settings') happened in one frame. Measured at 1280
// and 1440: the bar vanished, both rails' buttons jumped 36 px, and the page
// dipped 18 px for a frame on hide; on show it dipped 36 px and settled 18 px
// lower. Now the bar folds over --motion-panel, everything in the work area
// that the bar moves glides with it, and the page stays where it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { cancelToolBarFold, flipDecision, foldRowFrames, foldToolBar, TOOL_BAR_FOLD_EASE, TOOL_BAR_FOLD_MS } from '../src/utils/toolBarFold.js';
import {
  holdPagesThroughEdgeChange,
  resolveEdgeHold,
  resolveEdgeHoldScrollTop,
  VIEWER_EDGE_HOLD_EVENT,
  VIEWER_EDGE_SETTLE_EVENT,
} from '../src/utils/viewerMotion.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the fold uses the panel motion: 200 ms, ease out', () => {
  assert.equal(TOOL_BAR_FOLD_MS, 200);
  assert.equal(TOOL_BAR_FOLD_EASE, 'cubic-bezier(0.33, 1, 0.68, 1)');
});

test('a folding row is never drawn above the line it starts on', () => {
  // The bar hiding: from its place to fully above the line, clipped as it goes.
  assert.deepEqual(foldRowFrames(0, -36), [
    { offset: 0, translate: '0 0px', clipPath: 'inset(0px 0px 0px 0px)' },
    { offset: 1, translate: '0 -36px', clipPath: 'inset(36px 0px 0px 0px)' },
  ]);
  // The settings row under it: starts below the line (where it was drawn),
  // crosses it, and the clip only starts once it does.
  const sub = foldRowFrames(36, -36);
  assert.equal(sub.length, 3);
  assert.deepEqual(sub[1], { offset: 0.5, translate: '0 0px', clipPath: 'inset(0px 0px 0px 0px)' });
  assert.equal(sub[2].clipPath, 'inset(36px 0px 0px 0px)');
  // Showing plays the same frames the other way.
  assert.deepEqual(foldRowFrames(-36, 0).map((f) => f.translate), ['0 -36px', '0 0px']);
});

test('the work area: whole moves glide, grown boxes are looked inside, still ones are left', () => {
  const box = (top, height, width = 40) => ({ top, height, width });
  // A rail's buttons: moved up 36 with the bar's room.
  assert.deepEqual(flipDecision(box(77, 40), box(41, 40)), { kind: 'move', dy: 36 });
  // The rail itself grew at its top: look inside.
  assert.equal(flipDecision(box(69, 831), box(33, 867)).kind, 'descend');
  // Its foot, pinned to the bottom, did not move.
  assert.equal(flipDecision(box(695, 40), box(695, 40)).kind, 'still');
  // A box with no size (display: contents or none).
  assert.equal(flipDecision(box(0, 0, 0), box(0, 0, 0)).kind, 'empty');
  assert.equal(flipDecision(null, box(0, 10)).kind, 'still');
});

test('the page is put back on the spot it was on, within the scroll range', () => {
  // Hiding at 1440: the viewer's top moves up 36, its centring grows 18, and
  // the browser had already clamped the scroll; the page stays at 120.9.
  const anchor = 69 + 55.5 - 19;
  assert.equal(resolveEdgeHoldScrollTop({ anchor, scrollerTop: 33, padTop: 73.5, maxScrollTop: 37 }), 1);
  // Showing: back to the old scroll, not 18 px lower.
  assert.equal(resolveEdgeHoldScrollTop({ anchor: 33 + 73.5 - 1, scrollerTop: 69, padTop: 55.5, maxScrollTop: 37 }), 19);
  assert.equal(resolveEdgeHoldScrollTop({ anchor: 500, scrollerTop: 0, padTop: 0, maxScrollTop: 10 }), 0);
  assert.equal(resolveEdgeHoldScrollTop({ anchor: -500, scrollerTop: 0, padTop: 0, maxScrollTop: 10 }), 10);
});

test('at the top of a file, hiding the bar leaves the page to glide 36 px with it, not jump', () => {
  // Tester, 1280 wide, a landscape PDF at scrollTop 0: the work area's top
  // goes 69 -> 33 and the page sat at y = 119.
  const anchor = 69 + 50 - 0;
  assert.deepEqual(resolveEdgeHold({ anchor, scrollerTop: 33, padTop: 50, maxScrollTop: 400 }), { scrollTop: 0, leftover: 36 });
  // Room above: the scroll holds it all, nothing left to glide.
  assert.deepEqual(resolveEdgeHold({ anchor: 69 + 50 - 40, scrollerTop: 33, padTop: 50, maxScrollTop: 400 }), { scrollTop: 4, leftover: 0 });
  // Showing at the very bottom: the page is drawn higher and glides down.
  assert.deepEqual(resolveEdgeHold({ anchor: 33 - 400, scrollerTop: 69, padTop: 0, maxScrollTop: 400 }), { scrollTop: 400, leftover: -36 });
  // Under half a pixel is no glide.
  assert.equal(resolveEdgeHold({ anchor: 100.3, scrollerTop: 100, padTop: 0, maxScrollTop: 0 }).leftover, 0);
});

test('the viewer glides the leftover home on its content, with the bar, added to any zoom transform', () => {
  const src = read('src/components/PdfjsViewerContainer.jsx');
  const settle = src.slice(src.indexOf('const onSettle = () => {'), src.indexOf('document.addEventListener(VIEWER_EDGE_HOLD_EVENT'));
  assert.match(settle, /resolveEdgeHold\(/);
  assert.match(settle, /contentRef\.current/);
  assert.match(settle, /translateY\(\$\{leftover\}px\)/);
  assert.match(settle, /duration: TOOL_BAR_FOLD_MS, easing: TOOL_BAR_FOLD_EASE, composite: 'add'/);
  assert.match(settle, /!prefersReducedMotion\(\)/);
  assert.doesNotMatch(settle, /style\.(top|height|marginTop)\s*=/);
});

test('viewers note the page before the change and settle right after it', () => {
  const previous = globalThis.document;
  const log = [];
  globalThis.document = new EventTarget();
  try {
    document.addEventListener(VIEWER_EDGE_HOLD_EVENT, () => log.push('hold'));
    document.addEventListener(VIEWER_EDGE_SETTLE_EVENT, () => log.push('settle'));
    holdPagesThroughEdgeChange(() => log.push('change'));
    assert.deepEqual(log, ['hold', 'change', 'settle']);
    assert.throws(() => holdPagesThroughEdgeChange(() => { throw new Error('boom'); }));
    assert.deepEqual(log.slice(3), ['hold', 'settle']);
  } finally {
    globalThis.document = previous;
  }
});

// A small stand-in for the shell: the bar, and a work area holding one rail
// with buttons at its top and a foot at its bottom. The work area starts
// under the bar unless the bar takes no room (hidden, or folding).
function fakeShell({ hidden = false } = {}) {
  const html = { hidden };
  const animations = [];
  const node = (name, rect, children = []) => ({
    name,
    children,
    style: {},
    matches: () => false,
    getBoundingClientRect: rect,
    animate(frames, options) {
      const a = {
        node: name, frames, options, reversed: false, cancelled: false, onfinish: null,
        reverse() { this.reversed = !this.reversed; },
        cancel() { this.cancelled = true; },
      };
      animations.push(a);
      return a;
    },
  });
  let bar;
  const takesRoom = () => !html.hidden && bar.style.marginBottom !== '-36px';
  const areaTop = () => (takesRoom() ? 69 : 33);
  bar = node('bar', () => (html.hidden ? { top: 0, height: 0, width: 0 } : { top: 33, height: 36, width: 1440 }));
  const buttons = node('buttons', () => ({ top: areaTop() + 8, height: 120, width: 48 }));
  const foot = node('foot', () => ({ top: 695, height: 40, width: 48 }));
  const rail = node('rail', () => ({ top: areaTop(), height: 900 - areaTop(), width: 48 }), [buttons, foot]);
  const area = node('area', () => ({ top: areaTop(), height: 900 - areaTop(), width: 1440 }), [rail]);
  const sub = node('sub', () => ({ top: areaTop(), height: 0, width: 1344 }));
  const doc = {
    getElementById: (id) => (id === 'chrome-top-host' ? bar : id === 'chrome-sub-toolbar-host' ? sub : null),
    querySelector: (sel) => (sel === '[data-chrome-work-area="true"]' ? area : null),
  };
  return { html, bar, doc, animations, areaTop };
}

test('hiding: the work area takes the room at once, the bar slides off over it, the buttons glide up', () => {
  const shell = fakeShell();
  const applied = [];
  foldToolBar({ hidden: true, apply: () => { applied.push(true); shell.html.hidden = true; }, doc: shell.doc });
  assert.equal(shell.bar.style.marginBottom, '-36px', 'the bar is drawn but takes no room');
  assert.equal(shell.areaTop(), 33);
  assert.deepEqual(applied, [], 'the bar is only hidden once it has slid away');
  const byNode = Object.fromEntries(shell.animations.map((a) => [a.node, a]));
  assert.deepEqual(Object.keys(byNode).sort(), ['bar', 'buttons'], 'the foot does not move');
  assert.equal(byNode.bar.frames.at(-1).translate, '0 -36px');
  assert.deepEqual(byNode.buttons.frames, [{ translate: '0 36px' }, { translate: '0 0' }]);
  assert.equal(byNode.buttons.options.composite, 'add');
  for (const a of shell.animations) {
    assert.equal(a.options.duration, 200);
    assert.equal(a.options.easing, 'cubic-bezier(0.33, 1, 0.68, 1)');
  }
  byNode.bar.onfinish();
  assert.deepEqual(applied, [true]);
  assert.equal(shell.bar.style.marginBottom, '');
  assert.ok(shell.animations.every((a) => a.cancelled));
});

test('showing: the bar slides down over the work area, which gives the room up only at the end', () => {
  const shell = fakeShell({ hidden: true });
  foldToolBar({ hidden: false, apply: () => { shell.html.hidden = false; }, doc: shell.doc });
  assert.equal(shell.html.hidden, false);
  assert.equal(shell.bar.style.marginBottom, '-36px');
  assert.equal(shell.areaTop(), 33, 'the work area keeps its size while the bar comes');
  const byNode = Object.fromEntries(shell.animations.map((a) => [a.node, a]));
  assert.deepEqual(byNode.buttons.frames, [{ translate: '0 0' }, { translate: '0 36px' }]);
  assert.equal(byNode.bar.frames[0].translate, '0 -36px');
  byNode.bar.onfinish();
  assert.equal(shell.bar.style.marginBottom, '');
  assert.equal(shell.areaTop(), 69);
  assert.ok(shell.animations.every((a) => a.cancelled));
});

test('pressed again mid-fold, it plays back from where it is', () => {
  const shell = fakeShell();
  foldToolBar({ hidden: true, apply: () => { shell.html.hidden = true; }, doc: shell.doc });
  foldToolBar({ hidden: false, apply: () => { shell.html.hidden = false; }, doc: shell.doc });
  assert.ok(shell.animations.every((a) => a.reversed));
  shell.animations.find((a) => a.node === 'bar').onfinish();
  assert.equal(shell.html.hidden, false);
  assert.equal(shell.areaTop(), 69);
  // A phone-width change ends a fold at once.
  foldToolBar({ hidden: true, apply: () => { shell.html.hidden = true; }, doc: shell.doc });
  cancelToolBarFold();
  assert.equal(shell.html.hidden, true);
  assert.equal(shell.bar.style.marginBottom, '');
});

test('wired in the shell and the viewer', () => {
  const shell = read('src/AppShell.jsx');
  assert.match(shell, /queueMicrotask\(\(\) => foldToolBar\(\{ hidden: toolBarHidden, apply \}\)\)/);
  assert.match(shell, /data-chrome-work-area="true"/);
  const viewer = read('src/components/PdfjsViewerContainer.jsx');
  assert.match(viewer, /document\.addEventListener\(VIEWER_EDGE_HOLD_EVENT, onHold\)/);
  assert.match(viewer, /flushSync\(\(\) => setContainerH\(h\)\)/);
});
