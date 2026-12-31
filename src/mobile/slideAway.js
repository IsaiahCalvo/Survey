import { SHEET_CLOSE_EASING, SHEET_CLOSE_MS } from './sheetMotionMath.js';
import { prefersReducedMotion } from '../utils/motion.js';

/** The drawer's height and its dim: read while it is still in the page. */
export function drawerRoom(sheet, backdrop) {
  return { height: sheet?.offsetHeight || 0, shade: backdrop?.ownerDocument.defaultView?.getComputedStyle(backdrop).opacity || 1 };
}

/** Slides a copy of a drawer that was taken away without its own slide. */
export function slideAway(sheet, backdrop, { height, shade }) {
  if (!sheet || !document.body || prefersReducedMotion() || typeof sheet.animate !== 'function') return;
  const fields = 'input, textarea, select';
  const typed = [...sheet.querySelectorAll(fields)];
  const copy = sheet.cloneNode(true);
  copy.querySelectorAll(fields).forEach((field, i) => { if (field.type !== 'file') field.value = typed[i].value; });
  // Nothing may find or use the copy in the real one's place.
  for (const el of [copy, ...copy.querySelectorAll('*')]) {
    for (const { name } of [...el.attributes]) {
      if (name === 'id' || name === 'data-testid' || (el === copy && (name === 'role' || name.startsWith('data-')))) el.removeAttribute(name);
    }
  }
  if (height) {
    copy.style.height = `${height}px`;
    copy.style.maxHeight = 'none';
  }
  const dim = backdrop?.cloneNode(false);
  const timing = { duration: SHEET_CLOSE_MS, easing: SHEET_CLOSE_EASING, fill: 'forwards' };
  for (const el of [dim, copy]) {
    if (!el) continue;
    el.setAttribute('aria-hidden', 'true');
    el.setAttribute('inert', '');
    el.style.pointerEvents = 'none';
    el.style.transition = 'none';
    document.body.appendChild(el);
    const slide = el === copy
      ? [{ transform: 'translateY(0)' }, { transform: 'translateY(100%)' }]
      : [{ opacity: shade }, { opacity: 0 }];
    el.animate(slide, timing);
    setTimeout(() => el.remove(), SHEET_CLOSE_MS);
  }
}
