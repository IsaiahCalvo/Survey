/*
 * The phone's View drawer (KAL-1064, owner 2026-12-30: "the plus and minus are
 * way too far away from the percentage. I feel like it probably should [be a
 * slider], with an input field as well ... how easy is it to be used with one
 * thumb"). What is used most sits lowest, by the thumb of either hand: the
 * switches on top, then Fit, then the zoom.
 */
import { useEffect, useRef, useState } from 'react';
import Icon from '../Icons';
import { ZOOM_MODES } from '../utils/zoomController';
import { ZOOM_MODE_OPTIONS } from '../viewerShared';
import PhoneSheet from './PhoneSheet.jsx';
import { SheetRow, SheetScaleSlider, SheetSection, SheetSegmented, SheetSizeField } from './MobileToolSheetControls.jsx';

const FIT_ICONS = { [ZOOM_MODES.FIT_PAGE]: 'fitPage', [ZOOM_MODES.FIT_WIDTH]: 'fitWidth', [ZOOM_MODES.FIT_HEIGHT]: 'fitHeight' };
const FITS = ZOOM_MODE_OPTIONS.filter((option) => FIT_ICONS[option.id]).map((option) => {
  const word = option.label.replace(/^Fit\s+/i, '');
  return {
    value: option.id,
    label: word.charAt(0).toUpperCase() + word.slice(1),
    ariaLabel: option.label,
    preview: <Icon name={FIT_ICONS[option.id]} size={18} color="currentColor" />,
  };
});

export const ZOOM_STOPS = [10, 50, 100, 200, 400, 4000];
const ZOOM_MIN = 1;
const ZOOM_MAX = 4000;

function ZoomRow({ api, percent }) {
  // The finger leads; the page glides after it (zoomGlide.js), one new goal a
  // frame.
  const [held, setHeld] = useState(null);
  const frame = useRef(0);
  const next = useRef(null);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const follow = (value) => {
    setHeld(value);
    next.current = value;
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (next.current !== null) api.setZoomPercent?.(next.current, { animate: true });
    });
  };
  const settle = (value) => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    next.current = null;
    setHeld(null);
    api.setZoomPercent?.(value, { animate: true });
  };
  const shown = held ?? percent;
  return (
    <SheetRow label="Zoom" className="is-marked">
      <SheetScaleSlider ariaLabel="Zoom" stops={ZOOM_STOPS} value={shown} unit="%" onSlide={follow} onRelease={(value) => settle(value)} />
      <SheetSizeField
        label="Zoom percent"
        value={shown}
        min={ZOOM_MIN}
        max={ZOOM_MAX}
        unit="%"
        onCommit={(value) => { if (Number(value) !== percent) settle(Number(value)); }}
      />
    </SheetRow>
  );
}

export default function ViewSheet({ open, onClose, api, percent, toggles }) {
  return (
    <PhoneSheet open={open} onClose={onClose} title="View" className="view-sheet" data-view-sheet="true">
      <div role="toolbar" aria-label="View options" className="view-sheet__toggles">{toggles}</div>
      {api && (
        <SheetSection>
          <SheetRow label="Fit">
            <SheetSegmented className="is-fit" ariaLabel="Fit" value={api.zoomMode} options={FITS} onChange={(mode) => api.handleZoomModeSelect?.(mode)} />
          </SheetRow>
          <ZoomRow api={api} percent={percent} />
        </SheetSection>
      )}
    </PhoneSheet>
  );
}
