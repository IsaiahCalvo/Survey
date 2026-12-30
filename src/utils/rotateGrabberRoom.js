// KAL-968 (owner 2026-12-21, Drawboard): the rotate grabber hangs below the
// picked frame. When the view's own chrome covers that spot (the sheet bar
// floating over the view's foot, a phone's foot bars) or it falls outside
// the view, the grabber flips above the frame instead, so it can always be
// seen and grabbed. It flips back as soon as the spot below is free again.
// With a finger's Move grip beside it, the two move as one (moveGripRoom.js).

/**
 * Is a screen spot free for the grabber? Free means inside the view and
 * either nothing or the view's own content (pages, marks, this grabber) is
 * on top there. The selection quick bar and the degree box move out of the
 * grabber's way by themselves, so they never count as covering it.
 */
export function grabberSpotFree(doc, viewer, x, y, radius = 0) {
  if (!doc || !viewer) return true;
  const vr = viewer.getBoundingClientRect();
  if (y + radius > vr.bottom || y - radius < vr.top || x - radius < vr.left || x + radius > vr.right) return false;
  // The whole disc counts, not its middle: a settings row over the top half
  // left a handle cut in two (KAL-1063).
  const r = radius * 0.9;
  return [[0, 0], [0, -r], [0, r], [-r, 0], [r, 0]]
    .slice(0, radius > 0 ? 5 : 1)
    .every(([dx, dy]) => pointFree(doc, viewer, x + dx, y + dy));
}

const MOVES_ASIDE = '[data-selection-quick-bar],[data-rotation-input-field]';

function pointFree(doc, viewer, x, y) {
  // What the quick bar or the degree box covers decides (KAL-975): the bar
  // moves to the side the grabber left, so a chrome bar under it read "free"
  // on every other look and the grabber flipped for ever (React #185).
  // The one on top nearly always settles it. The whole stack takes in every
  // mark under the point, and a drag asks ten times a frame (KAL-1053).
  const top = typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(x, y) : null;
  if (top && !top.closest?.(MOVES_ASIDE)) return viewer.contains(top);
  const stack = typeof doc.elementsFromPoint === 'function' ? doc.elementsFromPoint(x, y) : [top];
  const el = stack.find((node) => node && !node.closest?.(MOVES_ASIDE));
  return !el || viewer.contains(el);
}

// A flip changes what lies around the mark (the quick bar moves), so two looks
// can disagree for ever. One place gets this many flips, then the grabber
// stays put until the mark, the zoom or the scroll changes.
export const MAX_FLIPS_PER_PLACE = 2;

/** The place to use now (a side, or a place's index); `guard` ({ key, flips }) is kept between looks. */
export function guardRotateFlip(guard, key, isAbove, next) {
  if (guard.key !== key) { guard.key = key; guard.flips = 0; }
  if (next === isAbove) return isAbove;
  if (guard.flips >= MAX_FLIPS_PER_PLACE) return isAbove;
  guard.flips += 1;
  return next;
}
