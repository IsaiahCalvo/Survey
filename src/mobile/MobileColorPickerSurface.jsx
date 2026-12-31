import { createPortal } from 'react-dom';
import SheetColorPicker from './SheetColorPicker.jsx';
import { useMobileSheetMotion } from './useMobileSheetMotion';
import { useSheetFocus } from './useSheetFocus';

/**
 * MobileColorPickerSurface — mobile takeover host for the app's ONE shared
 * CompactColorPicker (project rule: every colour control reuses it, never the
 * OS <input type=color>). Mirrors the demo's in-panel gradient/HSV picker
 * (AnnotationEditPanel/styles.ts:1631-1783): SB square + hue + opacity + hex.
 * Rendered as a near-invisible-backdrop popover above the edit sheet, matching
 * the demo's never-dim overlay convention.
 */
export default function MobileColorPickerSurface({ color, opacity, showOpacity = true, firstPreset, minOpacity, onChange, onClose, title, tabs = null, trapFocus = true, zIndex }) {
  // Owner 2026-09-30: the colour sheet moves like every other phone sheet -
  // it slides up, follows a swipe down from anywhere on it (the gradient and
  // sliders keep their own drags), and slides off on a tap outside or Done.
  const {
    motionStyle,
    backdropStyle,
    sheetProps,
    requestClose,
  } = useMobileSheetMotion(onClose);
  // KAL-460: the sheet is modal, so focus goes in, Tab stays in, Escape closes
  // and focus goes back to the colour button. Not over live text editing
  // (`trapFocus={false}`): moving focus off the text being typed would end the
  // edit and drop the keyboard.
  const sheetFocusRef = useSheetFocus(trapFocus, requestClose, sheetProps.ref);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <>
      {/* data-rich-text-toolbar (2026-09-23, owner: tapping the rainbow in the
          Font color sheet closed the whole sheet): this sheet portals to
          document.body, outside the text strip that opened it, so without
          TextEditOverlay's opt-out the FIRST touch anywhere in it - the rainbow,
          a swatch, the hex field, even the title - landed on the editor's
          document-level pointerdown listener, which commits and closes the text
          box. Closing the editor takes its strip and this sheet down with it,
          so the tap never reached the picker. The backdrop carries it too: a
          tap there closes only the sheet and leaves the text box open, the
          same as the text settings panel's backdrop. In every other colour
          sheet no text box is open, so the attribute changes nothing there. */}
      <button
        type="button"
        className="mobile-pdf-colorpicker-backdrop"
        data-rich-text-toolbar
        aria-label={`Close ${title || 'color'} picker`}
        onClick={() => requestClose()}
        style={zIndex ? { ...backdropStyle, zIndex } : backdropStyle}
      />
      {/* PASS 7 (boards 17 & 18): the picker is a bottom sheet in the shared
          sheet frame, not a floating panel in the middle of the screen. It
          opened at the Standard panel height until 2026-09-22; it is a SETTINGS
          sheet, so its CSS sizes it to its content now. Same handle row, same title, same gold Done as every
          other phone panel, so it arrives from the same edge and closes the same
          way. The panel inside it is the app's ONE shared CompactColorPicker
          (project rule) — its presets, grid, gradient and opacity row belong to
          the picker pass, and this only gives them the sheet to sit in. */}
      <div
        className="mobile-pdf-colorpicker-surface"
        data-rich-text-toolbar
        data-over-dialog={zIndex ? '' : undefined}
        role="dialog"
        aria-modal={trapFocus ? 'true' : undefined}
        aria-label={`${title || 'Color'} picker`}
        {...sheetProps}
        ref={sheetFocusRef}
        tabIndex={-1}
        style={zIndex ? { ...motionStyle, zIndex } : motionStyle}
      >
        <div className="mobile-pdf-sheet__handle" />
        <SheetColorPicker
          insideSelector=".mobile-pdf-colorpicker-surface"
          config={{ title: title || 'Color', color, opacity, showOpacity, firstPreset, minOpacity, tabs, onChange }}
          onDone={() => requestClose()}
        />
      </div>
    </>,
    document.body,
  );
}
