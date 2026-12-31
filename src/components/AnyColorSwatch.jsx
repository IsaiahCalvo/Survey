/* The way to any color in a card or a dialog on the computer (KAL-1064, owner
   2026-12-31: "Anywhere where the user is allowed to select a color, they should
   have a color picker"). It stands at the right of the set colors: the rainbow
   ring with a plus, always, a color of your own filling its middle. A press
   opens the app's one picker under it. The phone's is CustomSwatch
   (src/mobile/MobileToolSheetControls.jsx). */
import { useCallback, useRef, useState } from 'react';
import Icon from '../Icons';
import AnchoredPopover from './AnchoredPopover.jsx';
import CompactColorPicker from './CompactColorPicker';
import { useTooltip } from './Tooltip';
import { consumeEvent, swallowRestOfPress } from './dismissRules.js';
import { swatchCheckInk } from '../utils/quickStylePresets.js';
import './AnyColorSwatch.css';

/** A press in the picker belongs to the card that opened it. */
export const ANY_COLOR_PICKER = '[data-any-color-picker]';

/**
 * @param {string} color the color in force
 * @param {boolean} [own] it is none of the row's set colors
 * @param {(hex: string) => void} onColor live, as the picker's own
 * @param {number} [size=24] as wide as the row's other swatches
 */
export default function AnyColorSwatch({ color, own = false, onColor, size = 24, label = 'Any color' }) {
  const tip = useTooltip();
  const buttonRef = useRef(null);
  const [open, setOpen] = useState(false);
  const anchor = useCallback(() => buttonRef.current, []);
  const close = (event) => {
    // A press on the scrim shuts the picker, never the card under it too: a
    // drawn signature or a typed note went with it.
    if (event?.type === 'pointerdown' && event.target?.hasAttribute?.('data-dialog-overlay')) {
      consumeEvent(event);
      swallowRestOfPress(event);
    }
    setOpen(false);
  };
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`any-color${own ? ' is-own' : ''}`}
        style={{ width: size, height: size }}
        aria-label={label}
        aria-pressed={own}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-any-color=""
        data-ink-swatch=""
        {...tip(label, 'below')}
        onClick={() => setOpen((on) => !on)}
      >
        <span className="any-color__middle" style={own ? { background: color, color: swatchCheckInk(color) } : undefined} aria-hidden="true">
          <Icon name="plus" size={Math.round(size / 2)} color="currentColor" />
        </span>
      </button>
      {open && (
        <AnchoredPopover getAnchor={anchor} zIndex={30500}>
          <div className="any-color__card" data-any-color-picker="" role="dialog" aria-label={label}>
            <CompactColorPicker color={color} showOpacity={false} firstPreset="none" onChange={(hex) => onColor(hex)} onClose={close} />
          </div>
        </AnchoredPopover>
      )}
    </>
  );
}
