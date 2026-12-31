import { useContext, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './RailFlyout.css';
import { PhoneSheetSlot } from '../mobile/phoneSheetSlot.js';
import { prefersReducedMotion } from '../utils/motion.js';
import { phoneFlyoutTop } from '../utils/phoneFlyoutTop.js';

/**
 * A pop-up that flies out of the desktop right rail: Page fit, Page grid
 * (owner 2026-11-10: the rail's pop-ups "don't look integrated or
 * professional"). Both used to float on their own terms: the fit list hung
 * off its button with no title, and the grid card was centred on its button,
 * so half of it covered the rail it came from.
 *
 * Intended UX, like Drawboard's View settings card: one card look for every
 * rail pop-up, a short title, standing a fixed gap left of the rail's edge
 * (never over the rail), its bottom level with the button that opened it, and
 * growing out of that corner. Put it inside a positioned wrapper that also
 * holds the button.
 */
export default function RailFlyout({ onDone = null, ...props }) {
  const slot = useContext(PhoneSheetSlot);
  return slot?.el
    ? createPortal(<SheetPlace slot={slot} onDone={onDone} {...props} />, slot.el)
    : <RailCard {...props} />;
}

const give = (ref, node) => {
  if (typeof ref === 'function') ref(node);
  else if (ref) ref.current = node;
};

/** In a phone drawer (PhoneSheet.jsx) the card takes the drawer's place, with
    its title and Done on one line, and both fade (KAL-1064). */
function SheetPlace({ slot, onDone, title, headerEnd = null, cardRef = null, className = '', gap, children, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const node = ref.current;
    slot.take(true);
    return () => {
      slot.take(false);
      if (prefersReducedMotion() || !node?.animate) return;
      // The card is gone at once for the app; a still copy of it fades out.
      const ghost = node.cloneNode(true);
      ghost.inert = true;
      ghost.setAttribute('aria-hidden', 'true');
      slot.el.appendChild(ghost);
      const fade = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'forwards' });
      const drop = () => ghost.remove();
      fade.onfinish = drop;
      fade.oncancel = drop;
    };
  }, [slot]);
  return (
    <div
      ref={(node) => { ref.current = node; give(cardRef, node); }}
      className={`mobile-tool-sheet__takeover rail-flyout--sheet${className ? ` ${className}` : ''}`}
      {...rest}
    >
      <div className="mobile-sheet-picker">
        <header className="mobile-sheet-picker__header">
          <strong>{title}</strong>
          {headerEnd}
          <button type="button" onClick={() => onDone?.()}>Done</button>
        </header>
        <div className="rail-flyout__sheet-body">{children}</div>
      </div>
    </div>
  );
}

function RailCard({ title, headerEnd = null, cardRef = null, className = '', gap = 8, children, ...rest }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const card = ref.current;
    const host = card?.offsetParent;
    if (!card || !host) return;
    // The rail column's left edge, not the button's: every rail pop-up then
    // stands the same distance off the rail, whatever the button's width.
    const rail = host.closest('[data-chrome-rail="true"]') || host;
    const hostRect = host.getBoundingClientRect();
    const railRect = rail.getBoundingClientRect();
    // #1985: on the phone the "rail" is the View card, which fills the
    // screen's width, so there is no room left of it. Then the card centres
    // in the window, at the height phoneFlyoutTop picks.
    const width = card.offsetWidth;
    if (railRect.left - gap - width < 8) {
      // Fixed to the window, so the View card's scrolling body doesn't clip
      // it (wave 1 recheck: Paper, Grid, Lines and Snap were cut off).
      // It stops above the phone's bottom dock, so no tile sits under the
      // dock's buttons (wave 1 recheck: Paper ran under Pages).
      const dockRect = document.querySelector('.mobile-pdf-dock')?.getBoundingClientRect();
      const floor = dockRect && dockRect.height > 0 ? Math.min(window.innerHeight, dockRect.top) : window.innerHeight;
      // Below the top bar, so Back and undo stay in reach.
      const bar = document.querySelector('.mobile-pdf-header')?.getBoundingClientRect();
      const ceiling = bar && bar.height > 0 ? Math.max(0, bar.bottom) : 0;
      const room = Math.max(0, floor - ceiling - 16);
      card.style.maxHeight = card.scrollHeight > room ? `${Math.round(room)}px` : '';
      card.style.overflowY = card.scrollHeight > room ? 'auto' : '';
      const height = Math.min(card.offsetHeight, room);
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, (window.innerWidth - width) / 2));
      const top = phoneFlyoutTop({ host: hostRect, card: railRect, height, gap, ceiling, floor });
      card.style.position = 'fixed';
      card.style.zIndex = '6101';
      card.style.left = `${Math.round(left)}px`;
      card.style.top = `${Math.round(top)}px`;
      card.style.right = 'auto';
      card.style.bottom = 'auto';
      return;
    }
    card.style.position = '';
    card.style.zIndex = '';
    card.style.maxHeight = '';
    card.style.overflowY = '';
    card.style.left = '';
    card.style.top = '';
    card.style.right = `${Math.round(hostRect.right - railRect.left + gap)}px`;
    // Bottom level with the button; slid down only if the top would leave
    // the window.
    const top = hostRect.bottom - card.offsetHeight;
    card.style.bottom = top < 8 ? `${Math.round(top - 8)}px` : '0px';
  });

  const setRef = (node) => {
    ref.current = node;
    give(cardRef, node);
  };

  return (
    <div ref={setRef} className={`rail-flyout${className ? ` ${className}` : ''}`} {...rest}>
      {title && (
        <div className="rail-flyout__head">
          <span className="rail-flyout__title">{title}</span>
          {headerEnd}
        </div>
      )}
      {children}
    </div>
  );
}
