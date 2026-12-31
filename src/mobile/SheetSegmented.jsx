import { useSlidingChoice } from './useSlidingChoice.js';

/**
 * A choice of a few, all on show: equal segments, the chosen one raised on the
 * field surface. `kind="tab"` makes it a tablist (Shape / Text, Fill / Border).
 */
export function SheetSegmented({ ariaLabel, value, options, onChange, kind = 'radio', className = '' }) {
  const isTab = kind === 'tab';
  const group = useSlidingChoice(value);
  return (
    <div
      ref={group}
      className={`mobile-tool-sheet__seg${className ? ` ${className}` : ''}`}
      role={isTab ? 'tablist' : 'radiogroup'}
      aria-label={ariaLabel}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role={isTab ? 'tab' : 'radio'}
            aria-selected={isTab ? on : undefined}
            aria-checked={isTab ? undefined : on}
            aria-label={option.ariaLabel}
            className={on ? 'is-active' : ''}
            style={option.style}
            onClick={() => onChange(option.value)}
          >
            {option.preview}
            {option.label ? <span>{option.label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
