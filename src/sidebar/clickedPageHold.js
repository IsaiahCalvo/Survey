// A clicked page thumbnail stays the pick (and the Shift-click anchor) while
// the viewer glides to it, however long the viewer takes to report its new
// current page. A short page (a landscape sheet above a tall one) can end the
// glide with the next page counted as current, and that report can come late,
// after any fixed wait (#1641: a 1.2 s hold still lost the pick for a slow
// tester). So the hold has no clock: it ends when the user moves the view
// themselves. A glide scrolls the viewer but sends no wheel, key or press, so
// only the user's own input ends it.

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'OS']);

/**
 * True when `event` is the user moving on from the clicked page: a wheel or
 * finger scroll anywhere, a key (not a lone modifier, so holding Shift for a
 * Shift-click keeps it), or a press outside the pages panel.
 */
export function endsClickedPageHold(event, panelRoot = null) {
  if (!event || typeof event.type !== 'string') return false;
  if (event.type === 'wheel' || event.type === 'touchmove') return true;
  if (event.type === 'keydown') return !MODIFIER_KEYS.has(event.key);
  if (event.type === 'pointerdown') {
    const target = event.target;
    return !(panelRoot && target && typeof panelRoot.contains === 'function' && panelRoot.contains(target));
  }
  return false;
}

/** While a clicked pick holds, a current-page change that is not it leaves the pick alone. */
export function holdsClickedPick(clicked, currentKey) {
  return Boolean(clicked && clicked.key && currentKey !== clicked.key);
}
