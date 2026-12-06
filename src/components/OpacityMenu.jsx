import { useEffect, useRef, useState } from 'react';
import AnnotationDropdown from './AnnotationDropdown.jsx';
import { OPACITY_LABELS, opacityPercent, opacityPillText, opacitySliderKey, opacitySliderMinimum } from '../utils/suiteOpacity.js';
import './OpacityMenu.css';

export function OpacityGlyph({ kind = 'opacity' }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false" data-opacity-glyph={kind}>
      {kind === 'opacity' ? (
        <>
          <circle cx="6" cy="6" r="4.75" fill="none" stroke="currentColor" strokeWidth="0.75" />
          <path d="M6 1.25 A4.75 4.75 0 0 0 6 10.75 Z" fill="currentColor" />
        </>
      ) : kind === 'border' ? (
        <rect x="1.75" y="1.75" width="8.5" height="8.5" rx="1.5" fill="none" stroke="currentColor" strokeWidth="0.75" />
      ) : (
        <rect x="1" y="1" width="10" height="10" rx="1.5" fill="currentColor" />
      )}
    </svg>
  );
}

export default function OpacityMenu({
  kind = 'opacity', value, mixed = false, color = 'currentColor', onChange, compact = false,
  minimum = opacitySliderMinimum(kind),
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const gestureRef = useRef(null);
  const label = OPACITY_LABELS[kind] || OPACITY_LABELS.opacity;
  const activeMinimum = gestureRef.current?.minimum ?? minimum;
  const current = Math.max(activeMinimum, opacityPercent(value) ?? 100);
  const sliderValue = draft ?? current;
  const text = opacityPillText(draft ?? value, { mixed: mixed && draft == null });

  const finish = (phase) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    gestureRef.current = null;
    if (gesture.pointerId != null && gesture.slider.hasPointerCapture(gesture.pointerId)) {
      gesture.slider.releasePointerCapture(gesture.pointerId);
    }
    setDraft(null);
    if (!gesture.changed) return;
    const cancel = phase === 'cancel' || (!gesture.mixed && gesture.value === gesture.start);
    gesture.write?.(cancel ? gesture.start : gesture.value, { phase: cancel ? 'cancel' : 'commit' });
  };

  useEffect(() => () => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (gesture?.changed) queueMicrotask(() => gesture.write?.(gesture.start, { phase: 'cancel' }));
  }, []);

  const begin = (slider, pointerId = null, key = null) => {
    gestureRef.current = {
      slider, pointerId, key, start: value, minimum, value: sliderValue, mixed, changed: false, write: onChange,
    };
  };

  const preview = (next) => {
    const gesture = gestureRef.current;
    if (next === gesture.value && (!gesture.mixed || gesture.changed)) return;
    const force = gesture.mixed && !gesture.changed;
    gesture.value = next;
    gesture.changed = true;
    setDraft(next);
    gesture.write?.(next, { phase: 'preview', force, hold: true });
  };

  const previewAtPointer = (event) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    if (!width) return;
    const min = gestureRef.current.minimum;
    const fraction = Math.max(0, Math.min(1, (event.clientX - left) / width));
    preview(Math.round(min + fraction * (100 - min)));
  };

  return (
    <AnnotationDropdown
      compact={compact}
      open={open}
      onOpenChange={(next) => {
        if (!next) finish('cancel');
        setOpen(next);
      }}
      label={label}
      dialogLabel={label}
      triggerContent={text}
      triggerProps={{ 'aria-label': `${label}: ${text}` }}
      dataMarker="data-opacity-menu"
      preview={<OpacityGlyph kind={kind} />}
      width="var(--chrome-field-w-opacity)"
      contentClassName="opacity-menu__popover"
      className={`opacity-menu opacity-menu--${kind}`}
    >
      <div className="opacity-menu__controls">
        <div
          className="opacity-menu__slider"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={activeMinimum}
          aria-valuemax={100}
          aria-valuenow={sliderValue}
          aria-valuetext={mixed && draft == null ? `Mixed, slider at ${sliderValue}%` : `${sliderValue}%`}
          style={{ '--opacity-paint': color, '--opacity-position': `${(sliderValue - activeMinimum) / (100 - activeMinimum) * 100}%` }}
          onPointerDown={(event) => {
            if (event.button !== 0 || gestureRef.current) return;
            const slider = event.currentTarget;
            slider.focus({ preventScroll: true });
            slider.setPointerCapture(event.pointerId);
            begin(slider, event.pointerId);
            previewAtPointer(event);
          }}
          onPointerMove={(event) => {
            if (gestureRef.current?.pointerId === event.pointerId) previewAtPointer(event);
          }}
          onPointerUp={(event) => {
            if (gestureRef.current?.pointerId !== event.pointerId) return;
            previewAtPointer(event);
            finish('commit');
          }}
          onPointerCancel={(event) => {
            if (gestureRef.current?.pointerId === event.pointerId) finish('cancel');
          }}
          onLostPointerCapture={(event) => {
            if (gestureRef.current?.pointerId === event.pointerId) finish('cancel');
          }}
          onKeyDown={(event) => {
            const gesture = gestureRef.current;
            if (event.key === 'Enter' && gesture?.key) {
              event.preventDefault();
              event.stopPropagation();
              finish('commit');
              return;
            }
            const next = opacitySliderKey(event.key, gesture?.value ?? sliderValue, activeMinimum, event.shiftKey);
            if (next == null) return;
            event.preventDefault();
            event.stopPropagation();
            if (gesture?.pointerId != null) return;
            if (!gesture) begin(event.currentTarget, null, event.key);
            preview(next);
          }}
          onKeyUp={(event) => {
            if (gestureRef.current?.key === event.key) finish('commit');
          }}
        >
          <span className="opacity-menu__track" aria-hidden="true" />
          <span className="opacity-menu__thumb" aria-hidden="true" />
        </div>
        <span className="opacity-menu__value" aria-hidden="true">{sliderValue}%</span>
      </div>
    </AnnotationDropdown>
  );
}
