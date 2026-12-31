// A phone turned on its side while you are zoomed in: the spot in the middle of
// the view stays in the middle, and turning back puts the page where it was. The
// browser alone keeps the scroll numbers, which the wider view cuts short: a
// page looked at in its middle came back showing its left edge (KAL-1018).
// A page shown at a fit is fitted again instead (utils/bandReturn.js).

/** A width change this big is a turn or a new window size, not a bar or a rail. */
const TURN_PX = 80;

export const isTurn = (fromWidth, toWidth) => fromWidth > 0 && toWidth > 0 && Math.abs(toWidth - fromWidth) >= TURN_PX;

/** Where the middle of the view falls on a page, as shares of the page. */
export function spotInMiddle({ scrollLeft, scrollTop, viewWidth, viewHeight, inset = 0, page }) {
  return {
    x: (scrollLeft + viewWidth / 2 - page.left) / page.width,
    y: (scrollTop + inset + (viewHeight - inset) / 2 - page.top) / page.height,
  };
}

/** The scroll that puts that spot back in the middle of the view. */
export function scrollToSpot(spot, { viewWidth, viewHeight, inset = 0, page, maxLeft = Infinity, maxTop = Infinity }) {
  const clamp = (value, max) => Math.min(Math.max(0, value), Math.max(0, max));
  return {
    left: clamp(page.left + spot.x * page.width - viewWidth / 2, maxLeft),
    top: clamp(page.top + spot.y * page.height - inset - (viewHeight - inset) / 2, maxTop),
  };
}

/**
 * A phone can hand over its new edges (the camera's strip moves to the side) a
 * moment before or after it turns, with no resize of the window. The page's
 * room changed all the same, so everything that measures on a resize is told.
 * One watch for the whole window, however many documents are open.
 */
let edgeWatch = null;
export function watchPhoneEdges(win = globalThis.window) {
  const doc = win?.document;
  if (!doc?.body || typeof win.ResizeObserver !== 'function') return () => {};
  if (!edgeWatch) {
    const node = doc.createElement('div');
    node.setAttribute('aria-hidden', 'true');
    node.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;'
      + 'width:env(safe-area-inset-left,0px);height:env(safe-area-inset-top,0px)';
    let was = null;
    const observer = new win.ResizeObserver(() => {
      const now = `${node.offsetWidth}x${node.offsetHeight}`;
      if (was !== null && was !== now) win.dispatchEvent(new win.Event('resize'));
      was = now;
    });
    doc.body.append(node);
    observer.observe(node);
    edgeWatch = { users: 0, stop: () => { observer.disconnect(); node.remove(); } };
  }
  const watch = edgeWatch;
  watch.users += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    watch.users -= 1;
    if (watch.users > 0) return;
    watch.stop();
    if (edgeWatch === watch) edgeWatch = null;
  };
}
