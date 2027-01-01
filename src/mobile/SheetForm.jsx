/*
 * What a phone drawer that asks for something is made of (KAL-1064): a line of
 * plain words, a field, a switch, a grid of choices, and the button at its foot
 * that finishes the job. The tool settings' own rows are in
 * MobileToolSheetControls.jsx.
 */
import { useContext, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import MotionPresence from '../components/MotionPresence.jsx';
import { useMoreBelow } from '../hooks/useMoreBelow.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { PhoneSheetSlot } from './phoneSheetSlot.js';
import '../components/PageGridSettings.css';
import './SheetForm.css';

/** Plain words. `big` for what the person has to know before they press. */
export function SheetSay({ big = false, children, ...rest }) {
  return <p className={`sheet-say${big ? ' is-big' : ''}`} {...rest}>{children}</p>;
}

/** What went wrong, folded shut while there is nothing to say. */
export function SheetProblem({ children }) {
  return (
    <div className="sheet-problem" data-on={children ? '' : undefined}>
      <div role="alert">{children || null}</div>
    </div>
  );
}

/** The buttons at the drawer's foot. */
export function SheetActions({ children }) {
  return <div className="sheet-actions">{children}</div>;
}

export function SheetButton({ kind = '', className = '', children, ...rest }) {
  return <button type="button" className={`sheet-button${kind ? ` is-${kind}` : ''}${className ? ` ${className}` : ''}`} {...rest}>{children}</button>;
}

/** A line to type in. `unit` sits at its right end. */
export function SheetInput({ unit = '', className = '', ...rest }) {
  return (
    <label className={`sheet-input${className ? ` ${className}` : ''}`}>
      <input type="text" autoComplete="off" {...rest} />
      {unit && <span aria-hidden="true">{unit}</span>}
    </label>
  );
}

export function SheetSwitch({ checked, onChange, children, ...rest }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="page-grid-settings__switch sheet-switch" onClick={() => onChange(!checked)} {...rest}>
      <span>{children}</span>
      <span className="page-grid-settings__knob" aria-hidden="true" />
    </button>
  );
}

/** Many short choices, `across` to a line. An option may carry its own `props`. */
export function SheetCells({ ariaLabel, value, options, across = 4, onPick, ...rest }) {
  return (
    <div className="sheet-cells" role="radiogroup" aria-label={ariaLabel} style={{ '--sheet-cells': across }} {...rest}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          aria-label={option.ariaLabel}
          onClick={() => onPick(option.value)}
          {...option.props}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Takeover({ children, ...closing }) {
  const ref = useRef(null);
  useMoreBelow(ref, true);
  return <div ref={ref} className="mobile-tool-sheet__takeover" {...closing}>{children}</div>;
}

/** Choices of one setting, in the drawer's own place until Done (PhoneSheet).
    Android's Back is that Done (`onBack`), never the whole drawer. */
export function SheetTakeover({ open, onBack, children }) {
  useBackLayer(open, onBack);
  const slot = useContext(PhoneSheetSlot);
  const take = slot?.take;
  useEffect(() => {
    if (!open) return undefined;
    take?.(true);
    return () => take?.(false);
  }, [open, take]);
  if (!slot?.el) return null;
  return createPortal(
    <MotionPresence open={open} kind="state">
      {open ? <Takeover>{children}</Takeover> : null}
    </MotionPresence>,
    slot.el,
  );
}
