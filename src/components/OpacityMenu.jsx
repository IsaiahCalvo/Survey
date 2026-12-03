// Nightly 'suite-match' (owner 2026-11-29): the opacity pill and its menu,
// as Walkthru draws them (markup-style-controls.tsx OpacityPill). A 12px mark
// (a half-filled circle for the pen and highlighter, a hollow square for a
// shape's border, a filled one for its fill), the percent and a chevron. The
// menu lists 100, 75, 50, 25 and 10%, each with the colour at that opacity
// over a checkerboard; a value set with the colour picker's slider shows as
// its own checked row at the top (utils/suiteOpacity.js). The outlines are
// the house weight (1.5 on the 24 grid, so 0.75 on this 12 grid; Walkthru
// draws them at 1.5 on 12).
import { useState } from 'react';
import AnnotationDropdown from './AnnotationDropdown.jsx';
import { OPACITY_LABELS, opacityMenuRows, opacityPercent, opacityPillText } from '../utils/suiteOpacity.js';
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

/** The mark's colour at one opacity, over a small checkerboard. */
export function OpacitySwatch({ color, opacity }) {
  return (
    <span className="opacity-swatch" aria-hidden="true">
      <span style={{ background: color, opacity: Math.max(0, Math.min(1, opacity / 100)) }} />
    </span>
  );
}

/**
 * `value` is 0-100. `onChange(next)` runs only when a different value is
 * picked, so picking the value already set adds no undo step.
 */
export default function OpacityMenu({ kind = 'opacity', value, mixed = false, color = 'currentColor', onChange, compact = false }) {
  const [open, setOpen] = useState(false);
  const label = OPACITY_LABELS[kind] || OPACITY_LABELS.opacity;
  const current = mixed ? null : (opacityPercent(value) ?? 100);
  const text = opacityPillText(value, { mixed });
  const rows = opacityMenuRows(value, { mixed });
  return (
    <AnnotationDropdown
      compact={compact}
      open={open}
      onOpenChange={setOpen}
      label={label}
      value={current ?? 'mixed'}
      triggerContent={text}
      triggerProps={{ 'aria-label': `${label}: ${text}` }}
      dataMarker="data-opacity-menu"
      preview={<OpacityGlyph kind={kind} />}
      width="var(--chrome-field-w-opacity)"
      contentWidth="var(--chrome-field-w-opacity)"
      contentClassName="opacity-menu__popover"
      options={rows}
      onSelect={(next) => {
        if (next !== current) onChange?.(next);
      }}
      renderOption={(option) => (
        <>
          <span className="annotation-dropdown__sample" aria-hidden="true">
            <OpacitySwatch color={color} opacity={option.value} />
          </span>
          <span>{option.label}</span>
        </>
      )}
      className={`opacity-menu opacity-menu--${kind}`}
    />
  );
}
