import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MEASURE_UNITS, measureDepthText, readMeasureDepthText } from '../utils/measure/measureScale.js';
import { lengthHint } from '../utils/measure/realLength.js';
import { Icon } from '../home/HubShell';
import { useFocusTrap } from '../hooks/useFocusTrap';
import MotionPresence from './MotionPresence.jsx';
import { useDialogExit } from '../hooks/useMenuExit.js';
import { useTooltip } from './Tooltip';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import MeasureDepthSheet from '../mobile/MeasureDepthSheet.jsx';
import './MeasureScaleDialog.css';

// Depth for Wall area (perimeter x depth) and Volume (area x depth), asked
// when one of those tools is picked (Nightly flag 'measure-depth', Drawboard
// Projects trial audit 2026-11-09). Same card as Set page scale. The depth is
// in the page scale's unit, so 8 on a 1/4" = 1' page means 8 feet.
const KIND_LABEL = { wallArea: 'Wall area', volume: 'Volume' };

export default function MeasureDepthDialog({ kind, initialDepth = 1, scale = null, onApply, onCancel }) {
  const tip = useTooltip();
  const phone = usePhoneLayout();
  const cardRef = useRef(null);
  // #2409: its caller unmounts it, so MotionPresence never plays the exit.
  const scrimRef = useRef(null);
  useDialogExit(scrimRef);
  const [value, setValue] = useState(measureDepthText(initialDepth));
  const unitLabel = scale?.unit && MEASURE_UNITS[scale.unit] ? MEASURE_UNITS[scale.unit].label : 'in';
  const depth = readMeasureDepthText(value, scale, initialDepth);
  const hint = depth ? null : lengthHint(value, unitLabel);
  useFocusTrap(cardRef, !phone, { onEscape: onCancel });
  const submit = (e) => {
    e.preventDefault();
    if (depth) onApply(depth);
  };
  const title = KIND_LABEL[kind] || 'Depth';
  if (phone) {
    return (
      <MeasureDepthSheet
        kind={kind}
        title={title}
        value={value}
        onType={setValue}
        unit={unitLabel}
        scale={scale}
        hint={hint}
        ready={Boolean(depth)}
        onUse={() => onApply(depth)}
        onClose={onCancel}
      />
    );
  }
  return createPortal(
    <MotionPresence open>
      <div
        ref={scrimRef}
        className="measure-scale__scrim"
        data-measure-depth-dialog="true"
        // A press beside the card keeps it open (tester report #1638: a page
        // click closed it and the press went on to draw a measure with the old
        // depth). Only Use, Cancel, Close or Esc end it.
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          e.stopPropagation();
          cardRef.current?.querySelector('[data-measure-depth]')?.focus();
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <form
          ref={cardRef}
          role="dialog"
          aria-modal="true"
          aria-label={`${title} depth`}
          className="measure-scale__card"
          onSubmit={submit}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="measure-scale__head">
            <div style={{ minWidth: 0 }}>
              <div className="measure-scale__title">{title}</div>
              <div className="measure-scale__sub">
                {kind === 'wallArea' ? 'Outline length × height' : 'Area × depth'}
                {scale ? ` · page scale ${scale.label}` : ' · no page scale yet'}
              </div>
            </div>
            <button type="button" onClick={onCancel} aria-label="Close" {...tip('Close')} className="hub-icon-btn dialog-close-touch-pad">
              <Icon name="close" size={13} />
            </button>
          </div>
          <div className="measure-scale__body">
            <label className="measure-scale__label" htmlFor="measure-depth">
              {kind === 'wallArea' ? 'Wall height' : 'Depth'} ({unitLabel})
            </label>
            <input
              id="measure-depth"
              autoFocus
              data-autofocus
              data-measure-depth="true"
              className="measure-scale__field"
              // Not a number field: it turned 8,5 into 85 (KAL-975).
              type="text"
              inputMode="decimal"
              autoComplete="off"
              aria-invalid={Boolean(hint)}
              aria-describedby="measure-depth-hint"
              placeholder="0"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              style={{ fontSize: 16 }}
            />
            <div id="measure-depth-hint" role="status" className="measure-scale__hint" data-measure-hint="true">{hint}</div>
          </div>
          <div className="measure-scale__foot">
            <button type="button" className="hub-btn measure-scale__btn" onClick={onCancel}>Cancel</button>
            <button type="submit" className="hub-btn hub-btn--primary measure-scale__btn" data-measure-depth-apply="true" disabled={!depth}>Use</button>
          </div>
        </form>
      </div>
    </MotionPresence>,
    document.body,
  );
}
