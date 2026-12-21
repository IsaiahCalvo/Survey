// KAL-968 (owner 2026-12-21, Drawboard): the rotate grabber hangs below the
// picked frame. When the view's own chrome covers that spot (the sheet bar
// floating over the view's foot, a phone's foot bars) or it falls outside
// the view, the grabber flips above the frame instead, so it can always be
// seen and grabbed. It flips back as soon as the spot below is free again.

/**
 * Is a screen spot free for the grabber? Free means inside the view and
 * either nothing or the view's own content (pages, marks, this grabber) is
 * on top there. The selection quick bar and the degree box move out of the
 * grabber's way by themselves, so they never count as covering it.
 */
export function grabberSpotFree(doc, viewer, x, y, radius = 0) {
  if (!doc || !viewer) return true;
  const vr = viewer.getBoundingClientRect();
  if (y + radius > vr.bottom || y - radius < vr.top || x < vr.left || x > vr.right) return false;
  const el = typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(x, y) : null;
  if (!el) return true;
  if (viewer.contains(el)) return true;
  return Boolean(el.closest?.('[data-selection-quick-bar],[data-rotation-input-field]'));
}

/**
 * Which side the grabber goes: below unless that spot is taken and the spot
 * above (the grabber mirrored through the turning centre) is free. When
 * neither is free it stays where it is, so it never flickers.
 */
export function resolveRotateAbove({ isAbove, current, centre, radius = 0, spotFree }) {
  const mirror = { x: 2 * centre.x - current.x, y: 2 * centre.y - current.y };
  const below = isAbove ? mirror : current;
  const above = isAbove ? current : mirror;
  if (spotFree(below.x, below.y, radius)) return false;
  if (spotFree(above.x, above.y, radius)) return true;
  return isAbove;
}
