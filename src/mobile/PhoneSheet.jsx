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
 * slides it away.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../utils/backNavigation.js';
import { PhoneSheetSlot } from './phoneSheetSlot.js';
import { useMobileSheetMotion } from './useMobileSheetMotion';
import { useSheetFocus } from './useSheetFocus.js';

export default function PhoneSheet({ open, onClose, title, label = title, className = '', headerEnd = null, children, ...rest }) {
  const { motionStyle, backdropStyle, sheetProps, requestClose } = useMobileSheetMotion(onClose, { open });
  const focusRef = useSheetFocus(open, requestClose, sheetProps.ref);
  useBackLayer(open, requestClose);
  const [slotEl, setSlotEl] = useState(null);
  const [taken, setTaken] = useState(false);
  const slot = useMemo(() => ({ el: slotEl, take: setTaken }), [slotEl]);
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <>
      <button
        type="button"
        className="mobile-pdf-sheet-backdrop"
        aria-label={`Close ${label}`}
        onClick={() => requestClose()}
        style={backdropStyle}
      />
      <section
        className={`mobile-pdf-text-defaults mobile-tool-sheet${taken ? ' is-picking' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        {...rest}
        {...sheetProps}
        ref={focusRef}
        tabIndex={-1}
        style={motionStyle}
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
