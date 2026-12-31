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
