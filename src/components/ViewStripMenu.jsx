import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { watchLightPopover } from './dismissRules.js';
import { useBackLayer } from '../utils/backNavigation.js';
import './RailFlyout.css';
import './ViewStripMenu.css';

// The desktop View card sits beside the zoom rail: fit, layout and the other
// page view controls. The phone's is a drawer (mobile/ViewSheet.jsx).
export default function ViewStripMenu({ renderButton, children, calm = false }) {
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
    const stopWatching = watchLightPopover({
      // #1953: a value list inside (Page grid's unit) is portalled to <body>;
      // a press in it is the drawer's. Closing here unmounted the list before
      // its click landed, so with Reduce motion the pick was never saved.
      contains: (target) => Boolean(buttonRef.current?.contains(target) || cardRef.current?.contains(target)
        || target.closest?.('.value-select__menu')),
      close: () => close(),
      escape: false,
    });
    // Bubble, not capture: an open card inside takes Escape first (its own
    // capture handler stops it), so Escape closes that card, then this one.
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      close();
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      stopWatching();
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (phase === 'closed') return undefined;
    const card = cardRef.current;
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
  }, [phase]);

  const drawer = phase === 'closed' ? null : (
    <div
      ref={cardRef}
      role="dialog"
      aria-label="View"
      aria-hidden={phase === 'closing' || undefined}
      inert={phase === 'closing'}
      data-chrome-rail="true"
      data-view-card="true"
      data-phase={phase}
      data-calm={calm ? 'true' : undefined}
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
      {drawer}
    </div>
  );
}
