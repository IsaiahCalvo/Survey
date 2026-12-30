import { useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { focusMovedElsewhere } from './AnnotationDropdown';
import {
  getAnnotationSizePreviewThickness,
  normalizeAnnotationSize,
  sanitizeAnnotationSizeDraft,
  sizeSliderFractionOf,
  sizeSliderValueAt,
} from '../utils/annotationSize';
import Icon from '../Icons';
import { useTooltip } from './Tooltip';
import './AnnotationSizeControl.css';
import { useBackLayer } from '../utils/backNavigation.js';

export const ANNOTATION_SIZE_PRESETS = Object.freeze({
  width: [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 32, 50],
  counter: [5, 8, 12, 16, 24, 32, 48, 64],
  eraser: [1, 4, 8, 12, 16, 24, 32, 48, 64, 80, 100],
  // Tape (beta 'tape-tool'): Drawboard's list, 10 to 100 pt.
  tape: [10, 20, 30, 40, 50, 80, 90, 100],
});

/**
 * Shared size field with a Radix Popover preset menu.
 *
 * The visible input remains fast for custom sizes while the adjacent chevron
 * exposes battle-tested, keyboard-accessible preset selection. Callers own the
 * draft/commit state so the same control can drive drawing, erasing, and edits.
 *
 * UX 2026-09-09: `decimals` is how many decimal places the field keeps (0 =
 * whole numbers, the default for Counter Size / Eraser Size). The line Width
 * field passes ANNOTATION_WIDTH_DECIMALS (1) so the Cloud style's approved
 * 2.5-unit default reads back as "2.5" and stays 2.5 when committed, instead
 * of rounding to 3 at the display boundary.
 */
export default function AnnotationSizeControl({
  value,
  label = 'Size',
  min = 1,
  max = 100,
  decimals = 0,
  presets = ANNOTATION_SIZE_PRESETS.width,
  onValueChange,
  onValueCommit,
  onFocusChange,
  disabled = false,
  className = '',
  open: controlledOpen,
  onOpenChange,
  // PASS 7 (owner ruling, boards 8-15): on the desktop chrome a size is a
  // DROPDOWN ONLY — a pill showing what it will draw, the value with its unit,
  // and a chevron. `variant="pill"` is that presentation; the default keeps the
  // typed field for callers that still need one (the phone strip owns its own).
  variant = 'field',
  unit = '',
  width,
  preview,
  // w41: several picked marks with different widths. The pill reads "Mixed"
  // and no preset is ticked until one is chosen (then every picked mark takes
  // it). Reference: Bluebeam / Acrobat show a blank or "Mixed" field.
  mixed = false,
  // w42 (2026-09-26): the narrow-window look — "2 pt" reads "2" and the pill
  // hugs it. The stroke drawn beside it and the accessible name ("Width: 2 pt")
  // still say what the number is; the menu's rows keep the unit.
  compact = false,
  // 2026-10-22 (owner: "the stroke width selector ... looks like shit"): the
  // pill's menu is a card (see SizeCard). `previewShape` is 'stroke' for a
  // line width, 'dot' for a round size (eraser rubber, counter pin).
  previewShape = 'stroke',
}) {
  const tip = useTooltip();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const [focusedPresetIndex, setFocusedPresetIndex] = useState(0);
  const presetOptionRefs = useRef([]);
  const rawValueText = value == null ? '' : String(value).trim();
  // Normalize legacy/persisted values at the display boundary too: the field
  // never presents more decimal places than it keeps, even before its first
  // edit.
  const valueText = rawValueText === ''
    ? ''
    : String(normalizeAnnotationSize(rawValueText, min, max, decimals));
  // A mixed width shows an empty field ("Mixed" placeholder) until typed in.
  const [customValue, setCustomValue] = useState(mixed ? '' : valueText);
  // While a mixed field is being typed in, the draft is the user's: the
  // parent's value moves with each keystroke, and resetting to empty then
  // would throw the typing away (review 2026-09-25).
  const fieldFocusedRef = useRef(false);

  useEffect(() => {
    if (mixed && fieldFocusedRef.current) return;
    setCustomValue(mixed ? '' : valueText);
  }, [valueText, mixed]);

  const availablePresets = useMemo(() => (
    [...new Set(presets)]
      .map((preset) => normalizeAnnotationSize(preset, min, max))
      .filter((preset, index, list) => list.indexOf(preset) === index)
      .sort((a, b) => a - b)
  ), [max, min, presets]);
  const previewScaleMin = availablePresets[0] ?? min;
  const previewScaleMax = availablePresets[availablePresets.length - 1] ?? max;
  const selectedPresetIndex = mixed
    ? -1
    : availablePresets.findIndex((preset) => Number(valueText) === preset);

  const handleOpenChange = (nextOpen) => {
    if (nextOpen) {
      setFocusedPresetIndex(selectedPresetIndex >= 0 ? selectedPresetIndex : 0);
    }
    if (controlledOpen === undefined) setUncontrolledOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };
  useBackLayer(Boolean(open), () => handleOpenChange(false));

  const updateDraft = (next) => {
    const raw = sanitizeAnnotationSizeDraft(next, decimals);
    if (raw !== null) {
      setCustomValue(raw);
      onValueChange?.(raw);
    }
  };

  const commit = (next, { close = false } = {}) => {
    const normalized = String(normalizeAnnotationSize(next, min, max, decimals));
    setCustomValue(normalized);
    onValueChange?.(normalized);
    onValueCommit?.(normalized);
    if (close) handleOpenChange(false);
  };

  const movePresetFocus = (event, currentIndex) => {
    const lastIndex = availablePresets.length - 1;
    let nextIndex = currentIndex;

    if (event.key === 'ArrowDown') nextIndex = currentIndex === lastIndex ? 0 : currentIndex + 1;
    else if (event.key === 'ArrowUp') nextIndex = currentIndex === 0 ? lastIndex : currentIndex - 1;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = lastIndex;
    else return;

    event.preventDefault();
    setFocusedPresetIndex(nextIndex);
    presetOptionRefs.current[nextIndex]?.focus();
  };

  const allowsDecimals = decimals > 0;
  const inputProps = {
    type: 'text',
    // UX 2026-09-10 (round 4, defect 3): this is a numeric CHROME field, not a
    // text-editing surface. While a click-to-place draft (polygon / polyline)
    // is in flight it yields Enter and Escape to that draft — Enter commits
    // this value (the draft handler blurs, and blur commits) and finishes the
    // shape, Escape cancels it. Without the opt-out, nudging Width mid-draft
    // left the draft impossible to finish or cancel from the keyboard.
    'data-draft-yields-keys': 'true',
    inputMode: allowsDecimals ? 'decimal' : 'numeric',
    pattern: allowsDecimals ? '[0-9.]*' : '[0-9]*',
    disabled,
    value: customValue,
    onChange: (event) => updateDraft(event.target.value),
    onFocus: () => { fieldFocusedRef.current = true; onFocusChange?.(true); },
    placeholder: mixed ? 'Mixed' : undefined,
    // Leaving a mixed field untouched keeps every picked mark's own width.
    onBlur: (event) => {
      onFocusChange?.(false); fieldFocusedRef.current = false;
      if (mixed && !event.currentTarget.value.trim()) return;
      commit(event.currentTarget.value);
    },
    onKeyDown: (event) => {
      if (event.key === 'Enter') event.currentTarget.blur();
      if ((event.key === '.' && !allowsDecimals) || event.key === ',' || event.key === '-' || event.key === '+' || event.key === 'e') {
        event.preventDefault();
      }
    },
  };

  const isPill = variant === 'pill';
  const valueLabel = mixed ? 'Mixed' : `${valueText}${unit ? ` ${unit}` : ''}`;
  const isCompact = compact && !mixed;
  const shownLabel = isCompact ? valueText : valueLabel;

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      {isPill ? (
        <div className={`annotation-size-control annotation-size-control--pill ${className}`.trim()} data-annotation-size-control="true">
          <Popover.Trigger asChild>
            <button
              type="button"
              className={`chrome-pill annotation-size-control__pill${isCompact ? ' chrome-pill--compact' : ''}`}
              aria-label={`${label}: ${valueLabel}`}
              {...tip(label, 'below')}
              aria-haspopup="listbox"
              disabled={disabled}
              style={width ? { '--chrome-pill-w': width } : undefined}
            >
              {/* A mixed width has no one stroke to preview. */}
              {preview && !mixed ? <span className="chrome-pill__preview" aria-hidden="true">{preview}</span> : null}
              <span className="chrome-pill__label">{shownLabel}</span>
              <span className="chrome-pill__chevron" aria-hidden="true">
                <Icon name="chevronDown" size={9} color="currentColor" />
              </span>
            </button>
          </Popover.Trigger>
        </div>
      ) : (
      <div className={`annotation-size-control ${className}`.trim()} data-annotation-size-control="true">
        <input {...inputProps} maxLength={allowsDecimals ? 4 + decimals : 3} aria-label={label} />
        <Popover.Trigger asChild>
          <button
            type="button"
            className="annotation-size-control__trigger"
            aria-label={`${label} presets`}
            {...tip(`${label} presets`, 'below')}
            disabled={disabled}
          >
            {/* UX 2026-09-16: this control sits beside Style / Arrowhead /
                Edit text, which all disclose with the shared 10x10 chevron.
                A bespoke 10x6 chevron here made the width control read as a
                different kind of control in the same row, so reuse the shared
                one. */}
            <Icon name="chevronDown" size={10} color="currentColor" />
          </button>
        </Popover.Trigger>
      </div>
      )}
      <Popover.Portal>
        <Popover.Content
          className="annotation-size-control__popover"
          data-annotation-size-popover="true"
          // Dismiss rules R1/R6: see AnnotationDropdown — never pull focus back
          // to this pill once the press that closed it focused another control.
          onCloseAutoFocus={(event) => {
            if (focusMovedElsewhere(event)) event.preventDefault();
          }}
          // The card opens on its quick picks, not in the typed field: a
          // focused field would raise a tablet's keyboard on every open.
          onOpenAutoFocus={isPill ? (event) => {
            event.preventDefault();
            const card = event.currentTarget;
            (card?.querySelector?.('.annotation-size-card__chip[tabindex="0"]'))?.focus({ preventScroll: true });
          } : undefined}
          align={isPill ? 'start' : 'center'}
          sideOffset={6}
          collisionPadding={8}
          style={isPill && width ? { '--chrome-menu-field-w': width } : undefined}
          data-size-card={isPill ? 'true' : undefined}
        >
          {isPill ? (
            <SizeCard
              label={label}
              unit={unit}
              min={min}
              max={max}
              decimals={decimals}
              presets={availablePresets}
              valueText={valueText}
              mixed={mixed}
              previewShape={previewShape}
              inputProps={inputProps}
              allowsDecimals={allowsDecimals}
              onDraft={(next) => updateDraft(String(next))}
              onCommit={commit}
            />
          ) : (
          // PASS 7 (board 15): rows only — the pill above already names the
          // control, so a title row inside the menu was a second thing to read
          // in a 36px chrome.
          <div className="annotation-size-control__presets" role="listbox" aria-label={`${label} presets`}>
            {availablePresets.map((preset, index) => {
              const active = !mixed && Number(valueText) === preset;
              return (
                <button
                  key={preset}
                  ref={(element) => { presetOptionRefs.current[index] = element; }}
                  type="button"
                  role="option"
                  aria-selected={active}
                  tabIndex={focusedPresetIndex === index ? 0 : -1}
                  className={active ? 'is-active' : ''}
                  onFocus={() => setFocusedPresetIndex(index)}
                  onKeyDown={(event) => movePresetFocus(event, index)}
                  onClick={() => commit(preset, { close: true })}
                >
                  <span className="annotation-size-control__preset-preview" aria-hidden="true">
                    <span
                      className="annotation-size-control__preset-stroke"
                      style={{
                        '--annotation-size-preview': `${getAnnotationSizePreviewThickness(
                          preset,
                          previewScaleMin,
                          previewScaleMax,
                        )}px`,
                      }}
                    />
                  </span>
                  <span className="annotation-size-control__preset-value">
                    {preset}{unit ? ` ${unit}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The pill's menu (owner 2026-10-22: the old 12-row list "looks like shit";
 * keep the dropdown and the typed number). Owner 2026-10-28: "a little
 * simpler" - the paper sample is gone. Owner 2026-12-21: "we only have toggle
 * options, but we should be able to use a slider" - so the card is the typed
 * number, a slider under it (any size, not only the picks), then the quick
 * picks.
 */
function SizeCard({
  label,
  unit,
  min,
  max,
  decimals,
  presets,
  valueText,
  mixed,
  previewShape,
  inputProps,
  allowsDecimals,
  onDraft,
  onCommit,
}) {
  const [focusedChip, setFocusedChip] = useState(() => Math.max(0, presets.findIndex((p) => p === Number(valueText))));
  const chipRefs = useRef([]);
  const perRow = 6;

  const moveChipFocus = (event, index) => {
    const last = presets.length - 1;
    let next = index;
    if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
    else if (event.key === 'ArrowDown') next = Math.min(last, index + perRow);
    else if (event.key === 'ArrowUp') next = Math.max(0, index - perRow);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    else return;
    event.preventDefault();
    setFocusedChip(next);
    chipRefs.current[next]?.focus();
  };

  return (
    <div className="annotation-size-card">
      <label className="annotation-size-card__field">
        <input
          {...inputProps}
          maxLength={allowsDecimals ? 4 + decimals : 3}
          aria-label={label}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              const typed = event.currentTarget.value;
              const base = Number.isFinite(Number(typed)) && typed !== '' ? Number(typed) : Number(valueText) || min;
              const step = allowsDecimals && base < 10 ? 0.5 : 1;
              const next = normalizeAnnotationSize(base + (event.key === 'ArrowUp' ? step : -step), min, max, decimals);
              onCommit(String(next));
              return;
            }
            inputProps.onKeyDown(event);
          }}
        />
        {unit ? <span className="annotation-size-card__unit" aria-hidden="true">{unit}</span> : null}
      </label>

      <SizeSlider
        label={label}
        unit={unit}
        min={Math.max(min, presets[0] ?? min)}
        max={Math.min(max, presets[presets.length - 1] ?? max)}
        decimals={decimals}
        value={mixed ? null : valueText}
        onSlide={onDraft}
        onRelease={(next) => onCommit(String(next))}
      />

      <div className="annotation-size-card__chips" role="listbox" aria-label={`${label} presets`}>
        {presets.map((preset, index) => {
          const active = !mixed && Number(valueText) === preset;
          // Marks grow by rank, not by value: a 10 and a 12 pt line drawn to
          // scale look the same at this size, and the number says the rest.
          // A line width shows a short LINE of that weight (owner 2026-10-26,
          // #11: a dot said nothing about a stroke); a round size (eraser,
          // counter pin) keeps its dot.
          const rank = presets.length > 1 ? index / (presets.length - 1) : 0;
          const size = Math.round(2 + rank * 18);
          const lineWeight = Math.round((1 + rank * 7) * 2) / 2;
          return (
            <button
              key={preset}
              ref={(element) => { chipRefs.current[index] = element; }}
              type="button"
              role="option"
              aria-selected={active}
              aria-label={`${preset}${unit ? ` ${unit}` : ''}`}
              tabIndex={focusedChip === index ? 0 : -1}
              className={`annotation-size-card__chip${active ? ' is-active' : ''}`}
              onFocus={() => setFocusedChip(index)}
              onKeyDown={(event) => moveChipFocus(event, index)}
              onClick={() => onCommit(preset, { close: true })}
            >
              <span className="annotation-size-card__chip-dot" aria-hidden="true">
                {previewShape === 'dot'
                  ? <span style={{ width: `${size}px`, height: `${size}px` }} />
                  : <span className="annotation-size-card__chip-line" style={{ height: `${lineWeight}px` }} />}
              </span>
              <span className="annotation-size-card__chip-value" aria-hidden="true">{preset}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The size card's slider: a wedge that grows left to right, filled to the
 * thumb (the phone sheet's look), on the shared size scale
 * (utils/annotationSize.js sizeSliderValueAt). Each move previews (`onSlide`, a draft); letting go
 * commits once (`onRelease`), so one drag is one undo step.
 */
function SizeSlider({ label, unit, min, max, decimals, value, onSlide, onRelease }) {
  const ref = useRef(null);
  const drag = useRef({ id: null, last: null });
  const [local, setLocal] = useState(null);
  const shown = local ?? value;
  const fraction = sizeSliderFractionOf(shown, min, max);
  const valueAt = (clientX) => {
    const rect = ref.current.getBoundingClientRect();
    const inset = 9;
    const t = (clientX - rect.left - inset) / Math.max(1, rect.width - 2 * inset);
    return sizeSliderValueAt(t, min, max, decimals);
  };
  const end = (event) => {
    if (drag.current.id === null || (event && event.pointerId !== drag.current.id)) return;
    const { last } = drag.current;
    drag.current = { id: null, last: null };
    setLocal(null);
    if (last !== null) onRelease?.(last);
  };
  const stepBy = (direction) => {
    const current = Number(value);
    const base = Number.isFinite(current) ? current : min;
    const step = decimals > 0 && (direction > 0 ? base : base - 0.5) < 10 ? 0.5 : 1;
    const next = normalizeAnnotationSize(base + direction * step, min, max, decimals);
    onSlide?.(next);
    onRelease?.(next);
  };
  return (
    <div
      ref={ref}
      className="annotation-size-card__slider"
      role="slider"
      tabIndex={0}
      aria-label={`${label} slider`}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={fraction === null ? undefined : Number(shown)}
      aria-valuetext={fraction === null ? 'Mixed' : `${shown}${unit ? ` ${unit}` : ''}`}
      data-size-slider="true"
      onKeyDown={(event) => {
        const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
        if (direction) { event.preventDefault(); stepBy(direction); }
        else if (event.key === 'Home') { event.preventDefault(); onSlide?.(min); onRelease?.(min); }
        else if (event.key === 'End') { event.preventDefault(); onSlide?.(max); onRelease?.(max); }
      }}
      onPointerDown={(event) => {
        if (event.button !== undefined && event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        const next = valueAt(event.clientX);
        drag.current = { id: event.pointerId, last: next };
        setLocal(next);
        onSlide?.(next);
      }}
      onPointerMove={(event) => {
        if (drag.current.id !== event.pointerId) return;
        const next = valueAt(event.clientX);
        if (next === drag.current.last) return;
        drag.current.last = next;
        setLocal(next);
        onSlide?.(next);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span
        className="annotation-size-card__track"
        style={{ '--size-slider-at': fraction === null ? '0%' : `calc(9px + (100% - 18px) * ${fraction})` }}
      >
        <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
          <path className="annotation-size-card__wedge" d="M0 5.3 L100 0 L100 12 L0 6.7 Z" />
        </svg>
        <svg className="annotation-size-card__wedge-fill" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 5.3 L100 0 L100 12 L0 6.7 Z" />
        </svg>
        {fraction !== null && (
          <span className="annotation-size-card__thumb" style={{ left: `calc(9px + (100% - 18px) * ${fraction})` }} />
        )}
      </span>
    </div>
  );
}
