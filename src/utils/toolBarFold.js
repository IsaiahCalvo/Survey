/**
 * The tool bar folds away and back (Nightly 'toolbar-settings', KAL-863).
 *
 * Hiding or showing it from the Toolbars card used to happen in one frame:
 * the bar vanished, both rails jumped 36px and the page dipped for a frame
 * (Dec 3 sweep). Owner rule: nothing jumps or shoves; a layout change moves
 * in one glide (--motion-panel, ease out).
 *
 * Hiding: the work area under the bar (the rails, an open panel, the page)
 * takes the bar's room at once, while the bar, still drawn over that room,
 * slides up under the tab strip (with the settings row under it). Everything
 * in the work area that moved up is drawn from where it was and glides up
 * with the bar. The page stays where it is (holdPagesThroughEdgeChange).
 * Showing is the same film backwards: the bar slides down over the work
 * area, which keeps its size while the things the bar will push down glide
 * down with it; only when the bar covers its row does the work area give the
 * room up. Either way the work area's top edge only changes while the bar
 * covers it, and the rail feet, pinned to the bottom, never move.
 *
 * In between, the bar is drawn but takes no room (a negative bottom margin of
 * its own height). Transforms, clip and opacity only; under reduced motion it
 * all lands at once, the page still held.
 */
import { MOTION_MS, prefersReducedMotion } from './motion.js';
import { holdPagesThroughEdgeChange } from './viewerMotion.js';

export const TOOL_BAR_FOLD_MS = MOTION_MS.panel;
export const TOOL_BAR_FOLD_EASE = 'cubic-bezier(0.33, 1, 0.68, 1)';
const FOLD_ID = 'tool-bar-fold';
// What a fold measures in the work area: deep enough for a panel's rows,
// bounded for a long page list.
const MAX_DEPTH = 14;
const MAX_NODES = 4000;
// Not measured: the page (its viewer holds it), the settings row (it slides
// with the bar) and anything drawn rather than laid out.
const SKIP = '[data-touch-pdf-surface], #chrome-sub-toolbar-host, [data-viewer-top-reserve]';
const LEAF = 'svg, canvas, img, video';

/**
 * Pure: keyframes for a row that slides from `from` to `to` px and is never
 * drawn above its own layout top (where the bar's row starts, just under the
 * tab strip): the clip's top inset is whatever has slid above that line.
 */
export function foldRowFrames(from, to) {
  const stops = [{ offset: 0, y: from }];
  if ((from < 0 && to > 0) || (from > 0 && to < 0)) stops.push({ offset: from / (from - to), y: 0 });
  stops.push({ offset: 1, y: to });
  return stops.map(({ offset, y }) => ({
    offset,
    translate: `0 ${y}px`,
    clipPath: `inset(${Math.max(0, -y)}px 0px 0px 0px)`,
  }));
}

/**
 * Pure: what the fold does with one element of the work area, given its box
 * before and after the bar's room changes hands. `move` glides it by `dy`
 * (it moved whole: a rail's buttons, a panel's header, the centred pinned
 * dock); `descend` looks inside (it grew or shrank at the top: a rail, a
 * panel, a list); `still` leaves it and everything in it (a rail's foot).
 */
export function flipDecision(before, after) {
  if (!before || !after) return { kind: 'still' };
  const dh = after.height - before.height;
  if (Math.abs(dh) > 0.5) return { kind: 'descend' };
  const dy = before.top - after.top;
  if (Math.abs(dy) < 0.5) {
    const empty = before.width === 0 && before.height === 0;
    return { kind: empty ? 'empty' : 'still' };
  }
  return { kind: 'move', dy };
}

function snapshot(area) {
  const boxes = new Map();
  const walk = (node, depth) => {
    for (const child of node.children) {
      if (boxes.size >= MAX_NODES) return;
      if (child.matches(SKIP)) continue;
      boxes.set(child, child.getBoundingClientRect());
      if (depth < MAX_DEPTH && !child.matches(LEAF)) walk(child, depth + 1);
    }
  };
  walk(area, 0);
  return boxes;
}

function planMoves(area, before, after) {
  const moves = [];
  const visit = (node) => {
    for (const child of node.children) {
      const decision = flipDecision(before.get(child), after.get(child));
      if (decision.kind === 'move') moves.push({ node: child, dy: decision.dy });
      else if (decision.kind === 'descend') visit(child);
      // A box with no size may be display: contents (its children are laid
      // out); one that is display: none has nothing to move.
      else if (decision.kind === 'empty' && getComputedStyle(child).display === 'contents') visit(child);
    }
  };
  visit(area);
  return moves;
}

let running = null;

function animate(node, frames, extra = {}) {
  if (typeof node?.animate !== 'function') return null;
  const animation = node.animate(frames, { duration: TOOL_BAR_FOLD_MS, easing: TOOL_BAR_FOLD_EASE, fill: 'both', ...extra });
  animation.id = FOLD_ID;
  return animation;
}

function endFold(fold, { hold = true } = {}) {
  if (running !== fold) return;
  running = null;
  const land = () => {
    fold.apply();
    fold.bar.style.marginBottom = '';
  };
  if (hold) holdPagesThroughEdgeChange(land);
  else land();
  fold.animations.forEach((animation) => animation.cancel());
}

/** Stops a fold where it is meant to end, at once (a phone-width change). */
export function cancelToolBarFold() {
  if (running) endFold(running, { hold: false });
}

/**
 * Folds the tool bar to `hidden`. `apply()` sets the final state on <html>
 * (applyToolBarHidden); it runs when the bar's row is fully covered or fully
 * gone. A press that turns the fold back mid-way plays it back from where it
 * is drawn. Call it outside a React render or effect (it holds the page,
 * which flushes the viewer's render).
 */
export function foldToolBar({ hidden, apply, doc = typeof document !== 'undefined' ? document : null }) {
  if (running) {
    if (running.hidden !== hidden) {
      running.hidden = hidden;
      running.apply = apply;
      running.animations.forEach((animation) => animation.reverse());
    }
    return;
  }
  const bar = doc?.getElementById?.('chrome-top-host');
  const area = doc?.querySelector?.('[data-chrome-work-area="true"]');
  const sub = doc?.getElementById?.('chrome-sub-toolbar-host');
  if (!bar || !area || prefersReducedMotion() || typeof bar.animate !== 'function') {
    holdPagesThroughEdgeChange(apply);
    return;
  }
  let before;
  let after;
  let barH;
  if (hidden) {
    barH = bar.getBoundingClientRect().height;
    if (!(barH > 0)) { holdPagesThroughEdgeChange(apply); return; }
    before = snapshot(area);
    // The work area takes the room now; the bar stays drawn over it.
    holdPagesThroughEdgeChange(() => { bar.style.marginBottom = `${-barH}px`; });
    after = snapshot(area);
  } else {
    before = snapshot(area);
    apply();
    barH = bar.getBoundingClientRect().height;
    if (!(barH > 0)) return;
    // Where everything will rest once the bar has its row, read now; then the
    // work area keeps its size until the bar covers that row.
    after = snapshot(area);
    bar.style.marginBottom = `${-barH}px`;
  }
  const subH = sub ? sub.getBoundingClientRect().height : 0;
  const travel = barH + subH;
  const animations = [];
  // Hiding: from where it rests to above the line. Showing: the reverse.
  const barFrames = hidden ? foldRowFrames(0, -travel) : foldRowFrames(-travel, 0);
  const driver = animate(bar, barFrames);
  animations.push(driver);
  if (subH > 0) {
    // The settings row stays butted under the bar. Its layout top is the work
    // area's top, which is where the bar's row starts while folding.
    const subFrames = hidden ? foldRowFrames(barH, -subH) : foldRowFrames(-subH, barH);
    animations.push(animate(sub, subFrames));
  }
  planMoves(area, before, after).forEach(({ node, dy }) => {
    // Hiding: drawn where it was, eased to where it now rests. Showing: eased
    // from where it is to where the bar will push it, held there until the
    // row changes hands.
    const frames = hidden
      ? [{ translate: `0 ${dy}px` }, { translate: '0 0' }]
      : [{ translate: '0 0' }, { translate: `0 ${-dy}px` }];
    animations.push(animate(node, frames, { composite: 'add' }));
  });
  const fold = { hidden, apply, bar, animations: animations.filter(Boolean) };
  running = fold;
  driver.onfinish = () => endFold(fold);
}
