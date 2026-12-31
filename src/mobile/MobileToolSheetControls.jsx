/*
 * The phone "<Tool>" settings sheet's building blocks (owner 2026-10-02, Test 19:
 * "it looks like people just pushed it together ... have it be intentional").
 *
 * ONE layout for every tool that opens the sheet (pen, highlighter, the shapes,
 * counter, text box, callout, eraser):
 *   - sections with no card around them, split by one hairline;
 *   - a section label, or a row label, at 13/500 sentence case, always left;
 *   - every control row is 40px and its hit area a full finger, every control
 *     sits on the sheet's one 16px gutter, and a row's value is a slim field in
 *     one right-hand column (KAL-1064: every drawer about the same height, and
 *     none of them scrolls);
 *   - nothing opens a list outside the sheet: a choice of a few is a segmented
 *     row, a number is a slider with its value field beside it.
 * The rows change nothing about WHAT is written - each one calls the same
 * handler the old card did (see MobileToolProperties).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from '../Icons';
import { HATCH_PATTERNS } from '../utils/hatchFill.js';
import { OFFERED_PEN_TYPES, setPenType, usePenType } from '../utils/penTypes.js';
import { SheetSegmented } from './SheetSegmented.jsx';
import useRecentColors from '../hooks/useRecentColors.js';
import { useEdgeFade } from '../hooks/useEdgeFade.js';
import { prefersReducedMotion } from '../utils/motion.js';
import { ChosenCheck } from '../components/QuickStyleControls';
import {
  needsSwatchHairline,
  normaliseQuickColour,
  swatchCheckInk,
  swatchRingColour,
  whiteSwatchEdge,
} from '../utils/quickStylePresets';
import {
  normalizeAnnotationSize,
  sanitizeAnnotationSizeDraft,
  sizeSliderFractionOf,
  sizeSliderMarks,
  sizeSliderValueAt,
} from '../utils/annotationSize';

export { SheetSegmented };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const sameSwatch = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();

/** A labelled group of rows. `aside` sits at the right of the label line. */
export function SheetSection({ label, aside = null, className = '', children }) {
  return (
    <section className={`mobile-tool-sheet__section${className ? ` ${className}` : ''}`}>
      {(label || aside) && (
        <div className="mobile-tool-sheet__head">
          {label ? <strong>{label}</strong> : <span />}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** One 40px row: its label on the left, its control filling the rest. */
export function SheetRow({ label, className = '', idle = false, children }) {
  return (
    <div className={`mobile-tool-sheet__row${className ? ` ${className}` : ''}`} inert={idle || undefined} data-idle={idle || undefined}>
      <strong>{label}</strong>
      {children}
    </div>
  );
}

/** One colour circle - the HeroUI swatch (src/styles/swatches.css): chosen =
    its own colour as the ring, and a check. Never gold. */
function SheetSwatch({ color, chosen, label, onPick, glyph = null, ...rest }) {
  return (
    <button
      type="button"
      className="hero-swatch mobile-tool-sheet__swatch"
      data-selected={chosen ? 'true' : 'false'}
      data-ink-swatch="true"
      aria-label={label}
      aria-pressed={chosen}
      style={{ borderRadius: '50%', '--hero-swatch-ring': swatchRingColour(color) }}
      onClick={onPick}
      {...rest}
    >
      <span
        className={`hero-swatch__fill${needsSwatchHairline(color) ? ' has-hairline' : ''}${whiteSwatchEdge(color)}`}
        style={{ background: glyph ? 'var(--tool-sheet-well)' : color }}
      >
        {glyph}
        {chosen && !glyph && (
          <span className="hero-swatch__check" style={{ color: swatchCheckInk(color) }} aria-hidden="true">
            <ChosenCheck size={12} />
          </span>
        )}
      </span>
    </button>
  );
}

/** The way into the colour picker, the last cell of every colour row: a rainbow
    ring with a plus, always, so it never gets lost. A colour in force that is
    none of the row's own fills the middle, under the plus (owner 2026-12-31). */
function CustomSwatch({ label, color = null, chosen = Boolean(color), onOpen }) {
  return (
    <button
      type="button"
      className={`hero-swatch mobile-tool-sheet__swatch mobile-tool-sheet__custom${color ? ' is-custom' : ''}`}
      data-selected={chosen ? 'true' : 'false'}
      aria-label={label}
      aria-pressed={chosen}
      style={{ borderRadius: '50%', '--hero-swatch-ring': 'transparent' }}
      onClick={onOpen}
    >
      <span className="mobile-tool-sheet__rainbow" aria-hidden="true" />
      {/* The app's own plus (src/Icons.jsx), not a redrawn one. */}
      <span
        className="mobile-tool-sheet__plus"
        style={color ? { background: color, color: swatchCheckInk(color) } : undefined}
        aria-hidden="true"
      >
        <Icon name="plus" size={14} color="currentColor" />
      </span>
    </button>
  );
}

/** A few set colours beside a row's label (a note's five), and with `onCustom`
    the way to any other at their right (owner 2026-12-31: "anywhere where the
    user is allowed to select a color, they should have a color picker").
    `even` spreads them over the whole row. One that is no plain colour (none,
    same as the line) has a `value` of its own and a `glyph` in the circle. */
export function SheetPlainSwatches({ colors, value, ariaLabel, onPick, customLabel = 'Any color', onCustom = null, even = false }) {
  const own = colors.some((entry) => sameSwatch(entry.value ?? entry.color, value));
  return (
    <div className={`mobile-tool-sheet__swatches${even ? '' : ' is-few'}`} role="group" aria-label={ariaLabel}>
      {colors.map(({ color, value: key = color, label, glyph, props }) => (
        <SheetSwatch key={key} color={color} chosen={sameSwatch(key, value)} label={label} glyph={glyph} onPick={() => onPick(key)} {...props} />
      ))}
      {onCustom && <CustomSwatch label={customLabel} color={value && !own ? value : null} onOpen={onCustom} />}
    </div>
  );
}

/**
 * The colour row (owner 2026-12-31): the presets, always in the same places,
 * then the colours you picked yourself, newest first, a swipe away; and at the
 * right end, never moving, the custom colour. Your own colours are one list for
 * every tool and every drawer (utils/recentColors.js). With none yet the row is
 * eight presets and the custom colour, nine equal cells.
 */
export function SheetSwatchRow({ colors, value, ariaLabel, swatchLabel, customLabel, onPick, onCustom }) {
  const current = value ? normaliseQuickColour(value) : null;
  const isPreset = (color) => colors.some((preset) => normaliseQuickColour(preset) === normaliseQuickColour(color));
  const recents = useRecentColors().filter((color) => !isPreset(color));
  const inStrip = [...colors, ...recents].some((color) => normaliseQuickColour(color) === current);
  const stripRef = useRef(null);
  const landed = useRef(false);
  useEdgeFade(stripRef);
  // The colour in force is always in sight.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const cell = strip?.querySelector('[data-selected="true"]')?.parentElement;
    const first = !landed.current;
    landed.current = true;
    if (!cell) return;
    // Half a cell past it too, so its neighbour shows and the fade never dims it.
    const half = cell.offsetWidth / 2;
    const most = strip.scrollWidth - strip.clientWidth;
    const from = Math.min(most, cell.offsetLeft + 3 * half - strip.clientWidth);
    const upTo = Math.max(0, cell.offsetLeft - half);
    const left = Math.min(upTo, Math.max(from, strip.scrollLeft));
    if (Math.abs(left - strip.scrollLeft) < 1) return;
    strip.scrollTo({ left, behavior: first || prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [current, recents.length]);
  return (
    <div className="mobile-tool-sheet__swatches is-strip" role="group" aria-label={ariaLabel}>
      <div ref={stripRef} className="mobile-tool-sheet__strip" data-edge-fade="" data-more={recents.length ? '' : undefined}>
        {[...colors, ...recents].map((color, at) => (
          <span key={color} className={`mobile-tool-sheet__cell${at === colors.length ? ' is-first-own' : ''}`}>
            <SheetSwatch
              color={color}
              chosen={normaliseQuickColour(color) === current}
              label={at < colors.length ? swatchLabel(color) : `${swatchLabel(color)}, yours`}
              onPick={() => onPick(color)}
            />
          </span>
        ))}
      </div>
      <CustomSwatch label={customLabel} color={current && !isPreset(value) ? value : null} chosen={Boolean(current) && !inStrip} onOpen={onCustom} />
    </div>
  );
}

/**
 * The drag part of a slider: pointer capture, a preview on every move and ONE
 * commit on release - the shared colour picker's drag contract
 * ({ phase: 'preview' } ... { phase: 'commit' }), so a drag is one undo step.
 * The sheet's swipe-to-close ignores a touch that starts on role="slider"
 * (useMobileSheetMotion FOREIGN_GESTURE_SELECTOR).
 */
function useSliderDrag({ fractionToValue, onMove, onRelease }) {
  const ref = useRef(null);
  const drag = useRef({ id: null, last: null });
  const valueAt = (clientX) => {
    const rect = ref.current.getBoundingClientRect();
    const inset = THUMB_INSET;
    return fractionToValue(clamp((clientX - rect.left - inset) / Math.max(1, rect.width - 2 * inset), 0, 1));
  };
  const end = (event) => {
    if (drag.current.id === null || (event && event.pointerId !== drag.current.id)) return;
    const { last } = drag.current;
    drag.current = { id: null, last: null };
    if (ref.current) delete ref.current.dataset.dragging;
    if (last !== null) onRelease(last);
  };
  return {
    ref,
    handlers: {
      onPointerDown: (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const next = valueAt(event.clientX);
        drag.current = { id: event.pointerId, last: next };
        // A dragged thumb stays under the finger; any other change glides.
        event.currentTarget.dataset.dragging = '';
        onMove(next);
      },
      onPointerMove: (event) => {
        if (drag.current.id !== event.pointerId) return;
        const next = valueAt(event.clientX);
        if (next === drag.current.last) return;
        drag.current.last = next;
        onMove(next);
      },
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
    },
  };
}

/** Where a 0..1 fraction puts the thumb: half a thumb in, so it never pokes past
    the track's round ends. */
const THUMB_INSET = 9;
const thumbLeft = (fraction) => `calc(${THUMB_INSET}px + (100% - ${2 * THUMB_INSET}px) * ${clamp(fraction, 0, 1)})`;

/**
 * Opacity - the SAME slider the shared colour picker draws (a chequer under a
 * ramp to the live colour, a thumb filled with that colour), with its value
 * in percent in a field beside it, as every size has. `onChange(percent, meta)`.
 */
export function SheetOpacitySlider({ color, value, min = 0, idle = false, onChange }) {
  const [local, setLocal] = useState(value);
  const dragging = useRef(false);
  useEffect(() => { if (!dragging.current) setLocal(value); }, [value]);
  const floor = Math.round(min * 100);
  const { ref, handlers } = useSliderDrag({
    fractionToValue: (t) => clamp(Math.round(t * 100), floor, 100),
    onMove: (next) => { dragging.current = true; setLocal(next); onChange(next, { phase: 'preview' }); },
    onRelease: (next) => { dragging.current = false; setLocal(next); onChange(next, { phase: 'commit' }); },
  });
  const step = (next) => { const v = clamp(next, floor, 100); setLocal(v); onChange(v); };
  const shown = Math.round(local ?? 100);
  return (
    <SheetRow label="Opacity" idle={idle}>
      <div
        ref={ref}
        className="mobile-tool-sheet__slider"
        role="slider"
        tabIndex={0}
        aria-label="Opacity"
        aria-valuemin={floor}
        aria-valuemax={100}
        aria-valuenow={shown}
        aria-valuetext={`${shown} percent`}
        onKeyDown={(event) => {
          const delta = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[event.key];
          if (delta) { event.preventDefault(); step(shown + delta); }
          else if (event.key === 'Home') { event.preventDefault(); step(floor); }
          else if (event.key === 'End') { event.preventDefault(); step(100); }
        }}
        {...handlers}
      >
        <span className="mobile-tool-sheet__track mobile-tool-sheet__track--alpha" style={{ '--sheet-slider-ink': color }}>
          <span className="mobile-tool-sheet__thumb" style={{ left: thumbLeft(shown / 100), background: color }} />
        </span>
      </div>
      <SheetSizeField label="Opacity" value={shown} min={floor} max={100} unit="%" onCommit={(next) => { if (Number(next) !== shown) step(Number(next)); }} />
    </SheetRow>
  );
}

/**
 * A size slider: one even track (owner 2026-12-30: "I prefer the slider that is
 * an even height"), its numbers at even gaps under it, `onSlide(value)` on every
 * step and `onRelease(value)` once at the end. `stops` are the numbers it stands
 * on, first and last included; between two of them it slides to any size
 * (utils/annotationSize.js, the desktop size card's scale). `value` null = mixed
 * (picked marks of different sizes): no thumb until one is chosen.
 */
export function SheetScaleSlider({ ariaLabel, stops, value, unit = '', decimals = 0, showMarks = true, onSlide, onRelease }) {
  const lo = stops[0];
  const hi = stops[stops.length - 1];
  const fraction = sizeSliderFractionOf(value, lo, hi, stops);
  const { ref, handlers } = useSliderDrag({
    fractionToValue: (t) => sizeSliderValueAt(t, lo, hi, decimals, stops),
    onMove: (next) => onSlide?.(next),
    onRelease: (next) => onRelease?.(next),
  });
  const settle = (next) => { onSlide?.(next); onRelease?.(next); };
  // The keys step by the slider's own unit: half a point under 10 when the
  // width keeps a decimal, else one.
  const stepBy = (direction) => {
    const base = fraction === null ? lo : Number(value);
    const step = decimals > 0 && (direction > 0 ? base : base - 0.5) < 10 ? 0.5 : 1;
    settle(normalizeAnnotationSize(base + direction * step, lo, hi, decimals));
  };
  return (
    <div
      ref={ref}
      className={`mobile-tool-sheet__slider${showMarks ? ' has-marks' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={lo}
      aria-valuemax={hi}
      aria-valuenow={fraction === null ? undefined : Number(value)}
      aria-valuetext={fraction === null ? 'Mixed' : `${value}${unit ? ` ${unit}` : ''}`}
      onKeyDown={(event) => {
        const delta = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
        if (delta) { event.preventDefault(); stepBy(delta); }
        else if (event.key === 'Home') { event.preventDefault(); settle(lo); }
        else if (event.key === 'End') { event.preventDefault(); settle(hi); }
      }}
      {...handlers}
    >
      <span
        className="mobile-tool-sheet__track mobile-tool-sheet__track--size"
        style={{ '--sheet-slider-at': fraction === null ? '0%' : thumbLeft(fraction) }}
      >
        {fraction !== null && <span className="mobile-tool-sheet__thumb" style={{ left: thumbLeft(fraction) }} />}
        {showMarks && (
          <span className="mobile-tool-sheet__marks" aria-hidden="true">
            {sizeSliderMarks(lo, hi, stops).map((mark) => (
              <span key={mark.value} style={{ left: thumbLeft(mark.fraction) }}>{mark.value}</span>
            ))}
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * The typed value beside a size slider - the old field's contract kept as it
 * was (src/components/AnnotationSizeControl.jsx): every keystroke is a draft
 * (`onDraft`), leaving the field or Enter commits the clamped value
 * (`onCommit`), and a mixed field left empty changes nothing.
 */
export function SheetSizeField({ label, value, min, max, decimals = 0, unit = '', mixed = false, onDraft, onCommit, onFocusChange }) {
  const valueText = value === null || value === undefined || String(value).trim() === ''
    ? ''
    : String(normalizeAnnotationSize(value, min, max, decimals));
  const [draft, setDraft] = useState(mixed ? '' : valueText);
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current) return;
    setDraft(mixed ? '' : valueText);
  }, [valueText, mixed]);
  const allowsDecimals = decimals > 0;
  return (
    <label className="mobile-tool-sheet__field">
      <input
        type="text"
        inputMode={allowsDecimals ? 'decimal' : 'numeric'}
        pattern={allowsDecimals ? '[0-9.]*' : '[0-9]*'}
        // UX 2026-09-10: a numeric chrome field yields Enter / Escape to a
        // click-to-place draft (polygon / polyline).
        data-draft-yields-keys="true"
        aria-label={label}
        maxLength={allowsDecimals ? 4 + decimals : 3}
        placeholder={mixed ? 'Mixed' : undefined}
        value={draft}
        onFocus={() => { focused.current = true; onFocusChange?.(true); }}
        onChange={(event) => {
          const raw = sanitizeAnnotationSizeDraft(event.target.value, decimals);
          if (raw === null) return;
          setDraft(raw);
          onDraft?.(raw);
        }}
        onBlur={(event) => {
          focused.current = false;
          onFocusChange?.(false);
          if (mixed && !event.currentTarget.value.trim()) return;
          const next = String(normalizeAnnotationSize(event.currentTarget.value, min, max, decimals));
          setDraft(next);
          onDraft?.(next);
          onCommit?.(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if ((event.key === '.' && !allowsDecimals) || event.key === ',' || event.key === '-' || event.key === '+' || event.key === 'e') {
            event.preventDefault();
          }
        }}
      />
      {unit ? <span aria-hidden="true">{unit}</span> : null}
    </label>
  );
}

/** Basic or Pressure: plain words, no pictures (owner 2026-12-30). */
export function PenTypeSegments({ value, onPick = setPenType }) {
  const own = usePenType();
  // Picked pens that differ show none picked (null).
  const current = value === undefined ? own : value;
  return (
    <SheetSegmented
      ariaLabel="Pen type"
      value={current}
      options={OFFERED_PEN_TYPES.map((type) => ({ value: type.id, label: type.label }))}
      onChange={onPick}
    />
  );
}

/** The hatch a shape carries: none, then the six patterns, each drawn as a small
    box filled the way the shape will be. */
export function SheetHatchRow({ value, onPick }) {
  return (
    <SheetSegmented
      className="is-hatch"
      ariaLabel="Hatch"
      value={value}
      options={[
        {
          value: 'none',
          ariaLabel: 'No hatch',
          preview: (
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <rect x="4" y="4" width="16" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ),
        },
        ...HATCH_PATTERNS.map((pattern) => ({
          value: pattern.id,
          ariaLabel: pattern.label,
          preview: <Icon name={pattern.icon} size={22} color="currentColor" />,
        })),
      ]}
      onChange={onPick}
    />
  );
}

export { SheetPreview, cloudPreviewPath } from './ToolSheetSample.jsx';
