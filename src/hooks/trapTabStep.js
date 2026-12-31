// #2402: the focus traps used to step in only at a dialog's two ends and let
// the browser move focus everywhere else. Safari's default Tab skips buttons
// (unless "Press Tab to highlight each item" is on), so from a text field the
// browser jumped straight past every button, out of the dialog, onto the page.
// The traps now move focus themselves on every Tab, in tabbable order, so the
// step is the same in every browser. Plot fixed the same thing in #853.

// Tab order: positive tabindex first (lowest first, DOM order on a tie), then
// everything else in DOM order. tabindex -1 is never a stop: a roving group
// (ButtonGroup's "Export as", size and grid pickers) keeps only its chosen
// button at 0, so the group is one stop, as the browser does it (2408 tester
// pass). A native radio group is one stop, on its checked radio (or its
// first, when none is checked), as the browser does it.
export function tabbableOrder(elements) {
  const focusable = elements.filter((el) => !(el.tabIndex < 0));
  const radioStop = new Map();
  for (const el of focusable) {
    if (el.tagName !== 'INPUT' || el.type !== 'radio' || !el.name) continue;
    const current = radioStop.get(el.name);
    if (!current || (el.checked && !current.checked)) radioStop.set(el.name, el);
  }
  const stops = focusable.filter((el) => (
    el.tagName !== 'INPUT' || el.type !== 'radio' || !el.name || radioStop.get(el.name) === el
  ));
  const positive = stops
    .map((el, index) => ({ el, index, tab: el.tabIndex }))
    .filter((s) => s.tab > 0)
    .sort((a, b) => (a.tab - b.tab) || (a.index - b.index))
    .map((s) => s.el);
  return [...positive, ...stops.filter((el) => !(el.tabIndex > 0))];
}

// The stop Tab (or Shift+Tab) should land on from `active`, wrapping at both
// ends. Focus inside the dialog but not on a stop (the container itself, a
// radio that is not its group's stop) goes to the nearest stop after it, or
// before it going back. Focus outside the dialog goes to the first stop (the
// last, going back).
export function nextTabStop(order, active, backwards, container) {
  const n = order.length;
  if (!n) return null;
  const index = order.indexOf(active);
  if (index !== -1) return order[(index + (backwards ? -1 : 1) + n) % n];
  if (active && container?.contains(active)) {
    const after = order.findIndex((el) => (
      // eslint-disable-next-line no-bitwise
      active.compareDocumentPosition(el) & 4 // DOCUMENT_POSITION_FOLLOWING
    ));
    if (backwards) {
      const before = (after === -1 ? n : after) - 1;
      return order[before >= 0 ? before : n - 1];
    }
    return order[after === -1 ? 0 : after];
  }
  return backwards ? order[n - 1] : order[0];
}

/**
 * Cloudflare's "I'm human" check is another site's page inside the dialog. No
 * script here can put focus in it; only the browser's own Tab gets there. True
 * when the step from `active` to `next` passes one (marked data-tab-inside), so
 * the trap must leave this one key to the browser. Should the browser step out
 * of the dialog instead (Safari skips buttons), focus goes to `next`.
 */
export function leaveStepToBrowser(container, active, next, backwards) {
  if (!next || !container?.contains(active)) return false;
  // eslint-disable-next-line no-bitwise
  const before = (a, b) => Boolean(a.compareDocumentPosition(b) & 4); // DOCUMENT_POSITION_FOLLOWING
  const passes = [...container.querySelectorAll('[data-tab-inside]')].some((box) => {
    if (box.contains(active) || !box.getClientRects().length) return false;
    const [from, to] = backwards ? [next, active] : [active, next];
    // Between the two, or past the last one when the step wraps round.
    if (before(from, to)) return before(from, box) && before(box, to);
    return backwards ? before(box, active) : before(active, box);
  });
  if (!passes) return false;
  setTimeout(() => {
    if (!container.contains(document.activeElement)) next.focus({ preventScroll: true });
  }, 0);
  return true;
}
