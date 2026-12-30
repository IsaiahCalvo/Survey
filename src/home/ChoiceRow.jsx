// One pick of a few short words, as a row of buttons: which way up a page is,
// or where it goes. New from template and the page menu's Blank page share it.

import { DIALOG_LABEL_STYLE } from '../components/DialogCard.jsx';
import './paperTemplates.css';

export const ORIENTATIONS = [
  { id: 'portrait', label: 'Portrait' },
  { id: 'landscape', label: 'Landscape' },
];

export function ChoiceRow({ label, options, value, onChange, disabled }) {
  return (
    <div>
      <span style={DIALOG_LABEL_STYLE} aria-hidden="true">{label}</span>
      <div role="radiogroup" aria-label={label} style={{ display: 'flex', gap: 6 }}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            disabled={disabled}
            className={`dialog-touch-pad paper-template-choice${value === o.id ? ' is-picked' : ''}`}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
