import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../utils/backNavigation.js';
import './RailFlyout.css';
import './ViewStripMenu.css';

// The desktop View card sits beside the zoom rail. On phones it drops
// below the top bar. Both hold fit, layout and other page view controls.
export default function ViewStripMenu({ renderButton, children, calm = false, phone = false }) {
  // Keep the card mounted through its exit fade.
  const [phase, setPhase] = useState('closed');
  const open = phase === 'open';
  const buttonRef = useRef(null);
  const cardRef = useRef(null);

  const close = () => setPhase((p) => {
    if (p !== 'open') return p;
    // Reduced motion skips the animation and unmounts the card at once.
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return still ? 'closed' : 'closing';
  });

  // #1985: Back closes the card before it leaves the document.
  useBackLayer(open, close);

  useEffect(() => {
    if (!open) return undefined;
    // Capture, as the cards inside do; a click in one of their cards is
    // inside this drawer too (they render inside it), so it stays open.
    const onPointerDown = (event) => {
      if (buttonRef.current?.contains(event.target) || cardRef.current?.contains(event.target)) return;
      // #1953: a value list inside (Page grid's unit) is portalled to <body>;
      // a press in it is the drawer's. Closing here unmounted the list before
      // its click landed, so with Reduce motion the pick was never saved.
      if (event.target?.closest?.('.value-select__menu')) return;
      close();
    };
    // Bubble, not capture: an open card inside takes Escape first (its own
    // capture handler stops it), so Escape closes that card, then this one.
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      close();
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // On the phone the card hangs off <body>, far from its button in reading
  // order: a screen reader stayed on the button and never came to the card.
  useEffect(() => {
    if (!open || !phone) return undefined;
    const card = cardRef.current;
    card?.focus({ preventScroll: true });
    return () => {
      const at = document.activeElement;
      if (!at || at === document.body || card?.contains(at)) buttonRef.current?.focus({ preventScroll: true });
    };
  }, [open, phone]);

  useLayoutEffect(() => {
    if (phase === 'closed') return undefined;
    const card = cardRef.current;
    if (phone) {
      const bar = buttonRef.current?.closest('header') || buttonRef.current;
      if (!card || !bar) return undefined;
      // Owner 2026-12-08 ("when it expands, it's super wide"): the card is
      // no longer the width of the screen. It hangs under the page pill that
      // opened it, centred on it, and slides sideways only to stay on screen.
      const pill = buttonRef.current?.closest('.mobile-pdf-header__page-pill') || buttonRef.current;
      const placeUnder = () => {
        card.style.top = `${Math.round(bar.getBoundingClientRect().bottom + 6)}px`;
        const pillRect = pill?.getBoundingClientRect();
        const width = card.offsetWidth;
        if (!pillRect || !width) return;
        const centre = pillRect.left + pillRect.width / 2;
        const left = Math.min(Math.max(8, centre - width / 2), window.innerWidth - width - 8);
        card.style.left = `${Math.round(left)}px`;
        card.style.setProperty('--menu-origin', `${Math.round(centre - left)}px top`);
      };
      placeUnder();
      window.addEventListener('resize', placeUnder);
      return () => window.removeEventListener('resize', placeUnder);
    }
    const host = card?.offsetParent;
    if (!card || !host) return undefined;
    const rail = host.closest('[data-chrome-rail="true"]') || host;
    const place = () => {
      const hostRect = host.getBoundingClientRect();
      const railRect = rail.getBoundingClientRect();
      const gap = 8;
      card.style.right = `${Math.round(hostRect.right - railRect.left + gap)}px`;
      card.style.bottom = `${Math.round(hostRect.bottom - railRect.bottom + gap)}px`;
    };
    place();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    ro?.observe(rail);
    window.addEventListener('resize', place);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [phase, phone]);

  const drawer = phase === 'closed' ? null : (
    <div
      ref={cardRef}
      role="dialog"
      aria-label="View"
      tabIndex={phone ? -1 : undefined}
      aria-hidden={phase === 'closing' || undefined}
      inert={phase === 'closing'}
      data-chrome-rail="true"
      data-view-card="true"
      data-phase={phase}
      data-calm={calm ? 'true' : undefined}
      data-phone={phone ? 'true' : undefined}
      className="view-drawer"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && phase === 'closing') setPhase('closed');
      }}
    >
      <div className="view-drawer__head">
        <span className="view-drawer__title">View</span>
      </div>
      {children}
    </div>
  );

  return (
    <div className="page-grid-menu">
      {renderButton({
        open,
        ref: buttonRef,
        onClick: () => (open ? close() : setPhase('open')),
      })}
      {phone && drawer ? createPortal(drawer, document.body) : drawer}
    </div>
  );
}
