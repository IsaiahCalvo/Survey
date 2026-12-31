/**
 * glyphOnlyButtons.js — marks every button that shows no text.
 *
 * UX 2026-09-23 (owner: "I hate the big square ... make sure you got rid of
 * all those"). A button that is only a glyph or a colour dot — the text
 * editor's tick and cross, X / share / delete, grips, More, colour dots, the
 * rail and header icons — must never paint a grey press box. CSS cannot tell
 * a text button from a glyph button (it cannot see text nodes), and the
 * glyph is often wrapped (a disc <span> around an <svg>), so a selector list
 * kept missing new cases. This marks them instead: any button or
 * role="button" whose visible text is empty gets data-glyph-only, and
 * src/styles/states.css gives that attribute a glyph-tighten press and no
 * plate. It re-checks on DOM changes, batched to one pass per frame.
 */
const SELECTOR = 'button, [role="button"]';

const SVG_NS = 'http://www.w3.org/2000/svg';

// A row that is itself a button (a Templates entity row: grip, colour dot,
// name, More) has no text of its own when its name sits in a rename field,
// so it used to count as a glyph button: on hover every part of the row grew
// 12% and the name ran into the dot. A control that holds a field or another
// control is a row, not a glyph.
const HOLDS_CONTROLS = 'input, textarea, select, button, [role="button"]';

export const isGlyphOnly = (el) => {
  // A role="button" drawn inside an svg (a polygon's "add point" grabber) is
  // left alone: the 88% press shrinks its shapes toward the svg's top-left
  // corner, not their own centre, so the grabber jumped away under the finger.
  if (el.namespaceURI === SVG_NS) return false;
  if ((el.textContent || '').trim() !== '') return false;
  return !el.querySelector(HOLDS_CONTROLS);
};

const mark = (el) => {
  const glyphOnly = isGlyphOnly(el);
  if (glyphOnly) {
    if (!el.hasAttribute('data-glyph-only')) el.setAttribute('data-glyph-only', '');
  } else if (el.hasAttribute('data-glyph-only')) {
    el.removeAttribute('data-glyph-only');
  }
};

export function installGlyphOnlyButtons(root = typeof document !== 'undefined' ? document.body : null) {
  if (!root || typeof MutationObserver === 'undefined') return () => {};
  let frame = 0;
  const pending = new Set();
  const flush = () => {
    frame = 0;
    pending.forEach((node) => {
      if (!(node instanceof Element) || !node.isConnected) return;
      if (node.matches(SELECTOR)) mark(node);
      node.querySelectorAll?.(SELECTOR).forEach(mark);
      const owner = node.closest?.(SELECTOR);
      if (owner) mark(owner);
    });
    pending.clear();
  };
  const queue = (node) => {
    const el = node instanceof Element ? node : node?.parentElement;
    if (!el) return;
    pending.add(el);
    if (!frame) frame = requestAnimationFrame(flush);
  };
  root.querySelectorAll(SELECTOR).forEach(mark);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') queue(record.target);
      else {
        record.addedNodes.forEach(queue);
        if (record.removedNodes.length) queue(record.target);
      }
    }
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  // iOS WebKit (Safari and the app's WKWebView) only applies :active to a
  // touched element when a touchstart listener exists on it or an ancestor.
  // The icon press (states.css section 5: the glyph tightens to 92%) is pure
  // :active, so without this a tap on the phone gave no press at all whenever
  // no other screen happened to have registered one. Passive and empty: it
  // never delays or blocks a scroll.
  const enableActive = () => {};
  const doc = root.ownerDocument || (typeof document !== 'undefined' ? document : null);
  doc?.addEventListener?.('touchstart', enableActive, { passive: true });
  const stopPress = installFingerPress(doc);
  return () => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    doc?.removeEventListener?.('touchstart', enableActive, { passive: true });
    stopPress();
  };
}

const PRESSABLE = 'button, [role="button"], [role="tab"], [role="option"], .mobile-doc-card, .mobile-project-card';

/**
 * #1983 phone: a finger press shows at once (SUITE-RULES, Pressed: "at
 * once"). Browsers set :active on a touched button late (Chrome waits for
 * its tap gesture) or not at all, so the phone's buttons skipped the pressed
 * step. This marks the control under a finger or pen with data-press on
 * pointerdown and clears it on pointerup or pointercancel (a touch that
 * turns into a scroll cancels). states.css and mobilePdfViewer.css repeat
 * their press rules for the mark. A mouse keeps using :active.
 */
export function installFingerPress(doc) {
  if (!doc?.addEventListener) return () => {};
  let pressed = null;
  const clear = () => {
    pressed?.removeAttribute?.('data-press');
    pressed = null;
  };
  const down = (event) => {
    if (event.pointerType === 'mouse') return;
    const target = event.target;
    const el = target && typeof target.closest === 'function' ? target.closest(PRESSABLE) : null;
    clear();
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    pressed = el;
    el.setAttribute('data-press', '');
  };
  const opts = { passive: true, capture: true };
  // The lift is heard on the window, first. A press that opened a menu (a held
  // row) has its lift swallowed there (dismissRules.js), and the control would
  // stay dark until the next press.
  const lifts = doc.defaultView || doc;
  doc.addEventListener('pointerdown', down, opts);
  lifts.addEventListener('pointerup', clear, opts);
  lifts.addEventListener('pointercancel', clear, opts);
  return () => {
    clear();
    doc.removeEventListener('pointerdown', down, opts);
    lifts.removeEventListener('pointerup', clear, opts);
    lifts.removeEventListener('pointercancel', clear, opts);
  };
}
