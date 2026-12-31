// KAL-393: the caret beside the top bar's Export button. The download button
// itself still exports the annotated PDF in one click; this caret opens the
// list of every export, so new formats (XFDF now, a review bundle later) have
// one place to live without crowding the bar.

import { useCallback, useEffect, useRef, useState } from 'react';
import AnchoredPopover from './AnchoredPopover';
import Icon from '../Icons';
import MenuGlide from './MenuGlide.jsx';
import { useTooltip } from './Tooltip';
import { exitMs } from '../utils/motion.js';
import { afterExit } from '../utils/safariFirstFrames.js';
import { useMenuFocus } from '../hooks/useMenuFocus.js';
import { watchLightPopover } from './dismissRules.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { activateOrExplain } from '../utils/disabledReasonToast.js';

// Nightly 'share-export-one': with `triggerIcon`, the trigger is the top
// bar's one Share button (a full-size glyph, its own label) instead of the
// caret, and an item with `separatorBefore` starts a new group. With
// `triggerClassName` (the phone header, #1961) the trigger wears that bar's
// own button class and none of the desktop inline look.
export default function ExportMenu({ items = [], tooltip = {}, glyphSize = 10, triggerIcon = null, triggerLabel = 'More export options', triggerProps = {}, triggerClassName = null }) {
  const tip = useTooltip();
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const getAnchor = useCallback(() => buttonRef.current, []);
  // #1984: the card stays a moment after it closes so it can fade out
  // (motion.css, --motion-menu-exit), as MotionPresence does for a menu whose
  // root is its own element; here the root is the popover's portal.
  const [presence, setPresence] = useState('closed');
  if (open && presence !== 'open') setPresence('open');
  else if (!open && presence === 'open') setPresence(exitMs('menu') > 0 ? 'closing' : 'closed');
  useEffect(() => {
    if (presence !== 'closing') return undefined;
    return afterExit(() => setPresence('closed'), exitMs('menu'));
  }, [presence]);
  const closing = !open && presence === 'closing';
  // #2349: opened from the keyboard, focus goes to the first row, the arrows
  // move between rows, and focus comes back to the button when it closes
  // (useMenuFocus, as the account menu and the row More menus do). The card
  // mounts a frame late (AnchoredPopover measures first); the hook retries.
  useMenuFocus(menuRef, open);

  useEffect(() => {
    if (!open) return undefined;
    const stopWatching = watchLightPopover({
      contains: (target) => Boolean(buttonRef.current?.contains(target) || menuRef.current?.contains(target)),
      close: () => setOpen(false),
      escape: false,
    });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
        return;
      }
      // Tab out of the menu closes it; focus moves on from the button, so the
      // menu never stays open behind the next control (#2349).
      if (event.key === 'Tab' && menuRef.current?.contains(event.target)) {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      stopWatching();
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const visibleItems = items.filter((item) => typeof item?.onSelect === 'function');
  if (!visibleItems.length) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={triggerClassName || 'chrome-control'}
        aria-label={triggerLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        data-export-menu-trigger="true"
        onClick={() => setOpen((value) => !value)}
        {...tooltip}
        {...triggerProps}
        style={triggerClassName ? undefined : triggerIcon
          ? { border: 'none', background: 'transparent', color: 'var(--text-2)', cursor: 'pointer' }
          : { border: 'none', background: 'transparent', color: 'var(--text-2)', cursor: 'pointer', width: 'auto', minWidth: 16, padding: '0 2px' }}
      >
        <Icon name={triggerIcon || 'chevronDown'} size={glyphSize} />
      </button>
      {(open || closing) && (
        <AnchoredPopover getAnchor={getAnchor} gap={6}>
          <div
            ref={menuRef}
            role="menu"
            {...(closing ? { 'data-motion-state': 'closing', 'data-motion-kind': 'menu', 'aria-hidden': 'true', inert: true } : {})}
            aria-label="Export"
            data-export-menu="true"
            // Design review 2026-10-27: an action menu, so it wears the shared
            // action menu (hub.css .hub-menu / .hub-menu__item, an icon on
            // each row) like the home row menus and the right-click menus.
            className="hub-menu"
            // AnchoredPopover clamps a centred card, so the menu stays centred
            // on its zero-width wrapper.
            style={{ position: 'absolute', top: '100%', left: '50%', marginTop: 6, minWidth: 220, transform: 'translate(-50%, 0)', '--menu-origin': 'top center' }}
          >
            <MenuGlide />
            {visibleItems.map((item, index) => [
              item.separatorBefore && index > 0
                ? <div key={`${item.label}-rule`} role="separator" className="hub-menu__separator" />
                : null,
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className="hub-menu__item"
                style={{ '--menu-row': index }}
                aria-disabled={item.offReason ? true : undefined}
                {...tip(item.offReason || item.title, 'left')}
                onClick={() => {
                  if (!item.offReason) setOpen(false);
                  activateOrExplain(item.offReason, item.onSelect);
                }}
              >
                {item.icon ? <Icon name={item.icon} size={14} color="currentColor" /> : null}
                {item.label}
              </button>,
            ])}
          </div>
        </AnchoredPopover>
      )}
    </>
  );
}
