/*
 * A color choice that brings its own picker (KAL-1076).
 *
 * Owner 2026-12-31: "Anywhere where the user is allowed to select a color, they
 * should have a color picker." The tool bar and the phone drawers open the
 * picker themselves; every other row of colors (the Properties panel, a dialog,
 * a photo's marks) uses one of these two:
 *   <ColourDots>  the quick discs and the rainbow disc;
 *   <ColourDisc>  the rainbow disc alone, beside swatches the host draws.
 * It is the app's one CompactColorPicker: under the disc on a computer, a drawer
 * on a phone.
 *
 * `onPick(hex)` runs once for each choice. A host that can show a color while a
 * slider is still dragged passes `onChange(hex, alpha, meta)` too, with the
 * picker's own { phase: 'preview' | 'commit' }. `getKeepClear` is
 * AnchoredPopover's: the picked mark stays in sight while its color changes.
 *
 * Inside a dialog the picker stands over that dialog, and Escape closes the
 * picker alone.
 */
import { useCallback, useRef, useState } from 'react';
import AnchoredPopover from './AnchoredPopover.jsx';
import CompactColorPicker from './CompactColorPicker.jsx';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { CustomColourDisc, QuickColourDots } from './QuickStyleControls.jsx';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import MobileColorPickerSurface from '../mobile/MobileColorPickerSurface.jsx';

const CARD = { position: 'absolute', top: '100%', left: '50%', marginTop: 10, transform: 'translate(-50%, 0)' };

/** The layer of the dialog the row sits in, or 0 on the page. */
const dialogLayer = (el) => Number(getComputedStyle(el?.closest('[data-dialog-overlay]') || document.documentElement).zIndex) || 0;

function useOwnPicker({ value, title = 'Color', opacity = 1, showOpacity = false, minOpacity, getKeepClear, onPick, onChange }) {
  const [open, setOpen] = useState(false);
  const [under, setUnder] = useState(0);
  const hostRef = useRef(null);
  const cardRef = useRef(null);
  const phone = usePhoneLayout();
  const getAnchor = useCallback(() => hostRef.current?.querySelector('[data-quick-colour-custom]'), []);
  const close = useCallback(() => setOpen(false), []);
  useFocusTrap(cardRef, open && !phone && under > 0, { onEscape: close, autoFocus: false });
  const picker = {
    color: value || '#000000',
    opacity,
    showOpacity,
    minOpacity,
    firstPreset: 'none',
    onClose: close,
    onChange: (hex, alpha, meta) => {
      if (onChange) onChange(hex, alpha, meta);
      else if (meta?.phase !== 'preview') onPick?.(hex);
    },
  };
  const layer = !open ? null : phone ? (
    <MobileColorPickerSurface title={title} zIndex={under ? under + 1 : undefined} {...picker} />
  ) : (
    <AnchoredPopover getAnchor={getAnchor} getKeepClear={getKeepClear} zIndex={under ? under + 1 : undefined}>
      <div ref={cardRef} className="survey-surface-in" data-own-color-picker="true" style={CARD}>
        <CompactColorPicker outsideBoundaryRef={cardRef} {...picker} />
      </div>
    </AnchoredPopover>
  );
  return { hostRef, layer, toggle: () => { setUnder(dialogLayer(hostRef.current)); setOpen((now) => !now); } };
}

export function ColourDots({ title, opacity, showOpacity, minOpacity, getKeepClear, onChange, ...dots }) {
  const { value, onPick } = dots;
  const { hostRef, layer, toggle } = useOwnPicker({ value, title, opacity, showOpacity, minOpacity, getKeepClear, onPick, onChange });
  return (
    <span ref={hostRef} style={{ display: 'contents' }}>
      <QuickColourDots {...dots} onOpenPicker={toggle} />
      {layer}
    </span>
  );
}

export function ColourDisc({ isCurrent = false, className, ...own }) {
  const { hostRef, layer, toggle } = useOwnPicker(own);
  return (
    <span ref={hostRef} style={{ display: 'contents' }}>
      <CustomColourDisc value={own.value} isCurrent={isCurrent} onOpen={toggle} className={className} />
      {layer}
    </span>
  );
}
