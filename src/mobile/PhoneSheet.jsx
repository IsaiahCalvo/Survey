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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMoreBelow } from '../hooks/useMoreBelow.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { PhoneSheetSlot } from './phoneSheetSlot.js';
import { useMobileSheetMotion } from './useMobileSheetMotion';
import { drawerRoom, slideAway } from './slideAway.js';
import { useSheetFocus } from './useSheetFocus.js';

const stay = () => {};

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
  const scrollEl = useRef(null);
  const focusRef = useSheetFocus(open, leave, sheetProps.ref);
  useBackLayer(open, leave);
  useMoreBelow(scrollEl, open);
  // The bar under the drawer stays lit. A press on it opens that button's own
  // panel, so this drawer goes: never two at once. A locked one stays, alone.
  const leaveRef = useRef(null);
  leaveRef.current = { leave, locked };
  useEffect(() => {
    if (!open) return undefined;
    const onPress = (event) => {
      if (!event.target.closest?.('.mobile-pdf-dock button')) return;
      if (leaveRef.current.locked) event.stopPropagation();
      leaveRef.current.leave();
    };
    document.addEventListener('click', onPress, true);
    return () => document.removeEventListener('click', onPress, true);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return undefined;
    slid.current = false;
    const [sheet, backdrop] = [sheetEl.current, backdropEl.current];
    // Once React has taken it out of the page, and before the next paint.
    return () => {
      const room = drawerRoom(sheet, backdrop);
      queueMicrotask(() => { if (!slid.current && !sheet?.isConnected) slideAway(sheet, backdrop, room); });
    };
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
          <div ref={scrollEl} className="mobile-pdf-text-defaults__scroll">{typeof children === 'function' ? children(requestClose) : children}</div>
        </PhoneSheetSlot.Provider>
        <div ref={setSlotEl} className="mobile-tool-sheet__slot" />
      </section>
    </>,
    document.body,
  );
}
