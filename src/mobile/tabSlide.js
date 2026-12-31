/**
 * A press on a tab: what was there slides away and what comes slides in from
 * the pressed side (owner 2026-12-31, KAL-1064). Call it in the press itself,
 * before the state changes: it takes a picture of the old content, lays it over
 * the box and lets the new content move in under it. `box` keeps its size.
 * The line under the tab is `.phone-tab-line` in phoneDrawers.css.
 */
import { prefersReducedMotion } from '../utils/motion.js';

const AWAY_MS = 120;
const IN_MS = 240;
const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';
const EASE_IN = 'cubic-bezier(0.32, 0, 0.67, 0)';

/** -1 when the pressed tab is to the left, 1 to the right, 0 when nothing moves. */
export function tabDirection(ids, from, to) {
  const a = ids.indexOf(from);
  const b = ids.indexOf(to);
  return a < 0 || b < 0 ? 0 : Math.sign(b - a);
}

/** A still copy of `box`: no names a screen reader, a form or a test could find. */
function stillOf(box) {
  const still = box.cloneNode(true);
  const from = box.querySelectorAll('*');
  const to = still.querySelectorAll('*');
  const scrolls = [[box, still]];
  from.forEach((node, i) => {
    const copy = to[i];
    if (node.scrollTop || node.scrollLeft) scrolls.push([node, copy]);
    if (node.tagName === 'CANVAS' && node.width && node.height) {
      copy.getContext('2d')?.drawImage(node, 0, 0);
    } else if (node.tagName === 'TEXTAREA' || (node.tagName === 'INPUT' && node.type !== 'file')) {
      copy.value = node.value;
    }
  });
  [still, ...to].forEach((node) => {
    ['id', 'name', 'for', 'data-testid', 'autofocus', 'autoplay'].forEach((name) => node.removeAttribute(name));
  });
  still.querySelectorAll('iframe, audio, video').forEach((node) => node.removeAttribute('src'));
  still.setAttribute('aria-hidden', 'true');
  still.setAttribute('inert', '');
  still.setAttribute('data-tab-still', '');
  return { still, scrolls };
}

/**
 * Takes the picture now; the function it gives back plays the slide. For a tab
 * that swaps one box for another (Plot's left panels): hold the old box, swap,
 * then play with the new content. `dress` changes the picture first.
 */
export function holdTab(box, dress) {
  const frame = box?.parentElement;
  if (!box?.animate || !frame || prefersReducedMotion()) return () => {};
  const { still, scrolls } = stillOf(box);
  dress?.(still);
  Object.assign(still.style, {
    position: 'absolute',
    left: `${box.offsetLeft}px`,
    top: `${box.offsetTop}px`,
    width: `${box.offsetWidth}px`,
    height: `${box.offsetHeight}px`,
    margin: '0',
    pointerEvents: 'none',
    zIndex: '1',
  });
  const spots = scrolls.map(([node, copy]) => [copy, node.scrollTop, node.scrollLeft]);
  return (direction, next = [box], before = box) => {
    if (!direction || !frame.isConnected) return;
    // A second press before the first has settled: the older picture goes.
    frame.querySelectorAll(':scope > [data-tab-still]').forEach((node) => node.remove());
    if (getComputedStyle(frame).position === 'static') frame.style.position = 'relative';
    frame.insertBefore(still, before);
    spots.forEach(([copy, top, left]) => {
      copy.scrollTop = top;
      copy.scrollLeft = left;
    });
    const away = still.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-24 * direction}px)` }],
      { duration: AWAY_MS, easing: EASE_IN, fill: 'forwards' },
    );
    away.finished.catch(() => {}).then(() => still.remove());
    next.forEach((node) => node.animate(
      [
        { opacity: 0, transform: `translateX(${32 * direction}px)` },
        { opacity: 0, transform: `translateX(${24 * direction}px)`, offset: 0.2 },
        { opacity: 1, transform: 'none' },
      ],
      { duration: IN_MS, easing: EASE_OUT },
    ));
  };
}

export function slideTab(box, direction) {
  if (direction) holdTab(box)(direction);
}
