// A clicked page thumbnail stays the pick (and the Shift-click anchor) while
// the viewer glides to it, however long the viewer takes to report its new
// current page. A short page (a landscape sheet above a tall one) can end the
// glide with the next page counted as current, and that report can come late,
// after any fixed wait (#1641: a 1.2 s hold still lost the pick for a slow
// tester). So the hold has no clock: it ends when the user moves the view
// themselves. A glide scrolls the viewer but sends no wheel, key or press, so
// only the user's own input ends it.

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'OS']);
// The document viewer's scroller (PdfjsViewerContainer always sets this).
export const VIEWER_SCROLLER = '[data-mobile-pdf-surface]';
// Trackpad coasting sends wheel events a few ms apart; a pause this long
// means the coast is over and the next wheel is the user's own (#1913).
export const WHEEL_COAST_GAP_MS = 150;

/** True when a wheel or finger scroll lands on the document viewer. */
const onViewer = (target) => {
  if (!target || typeof target.closest !== 'function') return true; // can't tell
  return Boolean(target.closest(VIEWER_SCROLLER));
};

/**
 * True when `event` is the user moving on from the clicked page: a wheel or
 * finger scroll on the viewer (not the thumbnails, a chat or a panel, and not
 * a trackpad still coasting from before the click), a key (not a lone
 * modifier, so holding Shift for a Shift-click keeps it), or a press outside
 * the pages panel.
 */
export function endsClickedPageHold(event, panelRoot = null, { coasting = false } = {}) {
  if (!event || typeof event.type !== 'string') return false;
  if (event.type === 'wheel' || event.type === 'touchmove') {
    if (event.type === 'wheel' && coasting) return false;
    return onViewer(event.target);
  }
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

/**
 * Whether a wheel at `now` still belongs to a trackpad coast that was going
 * when the page was clicked: true while wheels keep coming with no pause of
 * WHEEL_COAST_GAP_MS. `chain` is { coasting, lastWheelAt }, kept by the caller.
 */
export function stillCoasting(chain, now) {
  if (!chain?.coasting) return false;
  return now - (chain.lastWheelAt || 0) < WHEEL_COAST_GAP_MS;
}

/**
 * The page a phone's Pages panel marks as current: the clicked one while its
 * hold lasts (a late viewer report must not move the mark, #1913), else the
 * viewer's current page. `hasKey` drops a held page that is gone.
 */
export function shownCurrentKey(heldKey, currentKey, hasKey = () => true) {
  return heldKey && hasKey(heldKey) ? heldKey : currentKey;
}
