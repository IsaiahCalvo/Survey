import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import DismissBarrier from './DismissBarrier';
import { useBackLayer } from '../utils/backNavigation.js';

// Measure is a menu, not an armed tool until a kind is chosen. Escape and
// Back must leave the current tool in place and only close the menu.
export default function MeasureToolMenu({ anchor, onDismiss, phone = false, width = 180, children }) {
  const menuRef = useRef(null);
  useBackLayer(true, onDismiss);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const place = () => {
      const button = anchor.getBoundingClientRect();
      const x = phone ? button.right + 6 : button.left;
      const y = phone ? button.top : button.bottom + 6;
      menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - (phone ? 42 : 8))) + 'px';
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, phone]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Measure"
      data-measure-menu="true"
      onFocus={(event) => event.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}
      style={{
        position: 'fixed', zIndex: 999998, boxSizing: 'border-box', width,
        maxWidth: 'calc(100vw - 16px)', maxHeight: phone ? 'calc(100dvh - 50px)' : 'calc(100dvh - 16px)',
        overflowY: 'auto', overscrollBehavior: 'contain',
        background: 'var(--surface-2)', border: '1px solid var(--border)',
        borderRadius: phone ? 8 : 6, boxShadow: 'var(--shadow-popover)',
        padding: 4, display: 'flex', flexDirection: 'column', color: 'var(--text-2)',
      }}
    >
      <DismissBarrier menu insideRefs={[menuRef]} onDismiss={onDismiss} />
      {children}
    </div>,
    document.body,
  );
}
