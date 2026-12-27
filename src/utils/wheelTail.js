// The end of a trackpad swipe (KAL-1022; Plot's twin: src/sheet/wheel-tail.ts,
// KAL-1020). A Mac keeps sending wheel events for a second or more after the
// fingers lift. A press of Zoom to Fit in that time fitted the page, and the
// rest of the swipe then dragged it away again; with Cmd still down each of
// those events also read as a zoom. So the rest of a swipe that was running
// at the press does nothing. The next swipe, a rest, or a turn the other way
// works at once.

/** A swipe's events come every 8 to 17 ms. This long without one, and it is over. */
export const TAIL_QUIET_MS = 150;
/** No swipe runs on longer than this. */
const TAIL_MAX_MS = 3000;
/** Events in a row that each move more than the last: fingers pushing. A swipe that is running out only gets slower. */
const RISES = 3;
/** Even steps of a fair size, one after another: a mouse wheel being rolled. A swipe that is running out never holds its speed. */
const EVEN_STEPS = 4;
const EVEN_SIZE = 20;

/** Pure: feed it every wheel event as { dx, dy, at }; `press(at)` when a view command runs. */
export function createWheelTail() {
  let last = null;
  let pressed = null;
  let low = 0;
  let size = 0;
  let rises = 0;
  let evens = 0;
  const over = (tick, was) => {
    if (tick.at - pressed > TAIL_MAX_MS) return true;
    if (tick.at - was.at > TAIL_QUIET_MS) return true;
    const now = Math.hypot(tick.dx, tick.dy);
    if (now >= 4 && tick.dx * was.dx + tick.dy * was.dy < 0) return true;
    evens = now === size && now >= EVEN_SIZE ? evens + 1 : 0;
    if (evens >= EVEN_STEPS) return true;
    if (now > size) rises += 1;
    else {
      rises = 0;
      low = now;
    }
    size = now;
    return rises >= RISES && now > low * 1.5 + 4;
  };
  return {
    press(at) {
      if (!last || at - last.at > TAIL_QUIET_MS) return;
      pressed = at;
      size = low = Math.hypot(last.dx, last.dy);
      rises = evens = 0;
    },
    /** True when this event is the rest of the swipe. */
    drops(tick) {
      const was = last;
      last = tick;
      if (pressed === null || !was) return false;
      if (!over(tick, was)) return true;
      pressed = null;
      return false;
    },
    get dropping() {
      return pressed !== null;
    },
  };
}

const tail = createWheelTail();
let held = null; // { scroller, overflow }

/*
 * The clock a swipe is timed by. It stops while the page is busy: a redraw of
 * a large plan holds up the wheel events, and that gap is not a rest.
 */
const BEAT_MS = 25;
const LONGEST_BEAT_MS = 40;
let counted = 0;
let beatAt = 0;
let beat = 0;
let wheelAt = 0;

function swipeTime() {
  const now = performance.now();
  counted += beat ? Math.min(now - beatAt, LONGEST_BEAT_MS) : now - beatAt;
  beatAt = now;
  return counted;
}

/** Counts from a wheel event until the wheel has rested. */
function countOn() {
  wheelAt = swipeTime();
  beat ||= setInterval(() => {
    if (swipeTime() - wheelAt <= TAIL_QUIET_MS + 50) return;
    clearInterval(beat);
    beat = 0;
    letGo();
  }, BEAT_MS);
}

function letGo() {
  if (!held) return;
  held.scroller.style.overflow = held.overflow;
  held = null;
}

// The viewer scrolls by itself, and a browser won't stop a scroll it has
// begun: the scroller takes none until the swipe is over.
function holdScroll(scroller) {
  if (!scroller) return;
  if (held && held.scroller !== scroller) letGo();
  if (held) return;
  held = { scroller, overflow: scroller.style.overflow };
  scroller.style.overflow = 'hidden';
}

/** A view command (a fit, a zoom step) ran on this scroller: drop the rest of a swipe that is still running. */
export function dropSwipe(scroller) {
  tail.press(swipeTime());
  if (tail.dropping) holdScroll(scroller);
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // On the window, so it runs before every wheel handler on the page.
  window.addEventListener('wheel', (event) => {
    countOn();
    if (!tail.drops({ dx: event.deltaX, dy: event.deltaY, at: wheelAt })) {
      letGo();
      return;
    }
    holdScroll(held?.scroller);
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, passive: false });
}
