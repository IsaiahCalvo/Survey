/*
 * One phone drawer (KAL-1064): the handle, its title, the body, the dimmed
 * page behind it, and the slide, swipe, Back and focus every drawer has.
 *
 * A setting inside it that has choices of its own (Paper, Page grid...) never
 * opens a card over the drawer: it takes the drawer's place and Done goes back
 * (owner 2026-12-30: "It shouldn't be a drawer on top of a drawer"). RailFlyout
 * finds that place through PhoneSheetSlot.
 *
 * `children` may be a function: it is handed the drawer's own close, which
 * slides it away. A button that finishes the job (Add note, Use) just does it:
 * the owner takes the drawer away at once, and a lifeless copy slides down in
 * its place, so the job never waits for the slide.
 *
 * `locked`: the drawer is working on something and nothing closes it. A function
 * is what a tap beside it (or Back) does in place of closing: a recording stops
 * and stays in the drawer.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../utils/backNavigation.js';
import { PhoneSheetSlot } from './phoneSheetSlot.js';
import { useMobileSheetMotion } from './useMobileSheetMotion';
import { SHEET_CLOSE_EASING, SHEET_CLOSE_MS } from './sheetMotionMath.js';
import { prefersReducedMotion } from '../utils/motion.js';
import { useSheetFocus } from './useSheetFocus.js';

const stay = () => {};

/** Slides a copy of a drawer that was taken away without its own slide. */
function slideAway(sheet, backdrop) {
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
      : [{ opacity: 1 }, { opacity: 0 }];
    el.animate(slide, timing);
    setTimeout(() => el.remove(), SHEET_CLOSE_MS);
  }
}

export default function PhoneSheet({ open, onClose, title, label = title, className = '', headerEnd = null, locked = false, children, ...rest }) {
  // The drawer slid away on its own (a tap beside it, a swipe, Back, Done).
  const slid = useRef(false);
  const { motionStyle, backdropStyle, sheetProps, requestClose } = useMobileSheetMotion((...args) => {
    slid.current = true;
    onClose?.(...args);
  }, { open, canStartDrag: () => !locked });
  const leave = typeof locked === 'function' ? locked : locked ? stay : requestClose;
  const sheetEl = useRef(null);
  const backdropEl = useRef(null);
  const focusRef = useSheetFocus(open, leave, sheetProps.ref);
  useBackLayer(open, leave);
  useLayoutEffect(() => {
    if (!open) return undefined;
    slid.current = false;
    const [sheet, backdrop] = [sheetEl.current, backdropEl.current];
    // Once React has taken it out of the page, and before the next paint.
    return () => queueMicrotask(() => { if (!slid.current && !sheet?.isConnected) slideAway(sheet, backdrop); });
  }, [open]);
  const setSheet = useCallback((el) => { if (el) sheetEl.current = el; focusRef(el); }, [focusRef]);
  const [slotEl, setSlotEl] = useState(null);
  const [taken, setTaken] = useState(false);
  const slot = useMemo(() => ({ el: slotEl, take: setTaken }), [slotEl]);
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <>
      <button
        ref={backdropEl}
        type="button"
        className="mobile-pdf-sheet-backdrop"
        aria-label={`Close ${label}`}
        onClick={() => leave()}
        style={backdropStyle}
      />
      <section
        className={`mobile-pdf-text-defaults mobile-tool-sheet${taken ? ' is-picking' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        {...rest}
        {...sheetProps}
        ref={setSheet}
        tabIndex={-1}
        style={locked === true ? { ...motionStyle, pointerEvents: 'none' } : motionStyle}
      >
        <div className="mobile-pdf-sheet__handle" />
        <header className="mobile-tool-sheet__header">
          <strong>{title}</strong>
          {headerEnd}
        </header>
        <PhoneSheetSlot.Provider value={slot}>
          <div className="mobile-pdf-text-defaults__scroll">{typeof children === 'function' ? children(requestClose) : children}</div>
        </PhoneSheetSlot.Provider>
        <div ref={setSlotEl} className="mobile-tool-sheet__slot" />
      </section>
    </>,
    document.body,
  );
}
