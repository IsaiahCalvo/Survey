import { useEffect, useState } from 'react';
import Icon from '../Icons';
import { LASSO_KINDS } from '../utils/lassoKinds.js';

/**
 * What the lasso's "..." opens on a phone, in Survey and Walkthru (KAL-1064):
 * add to the pick or take from it, then the three ways a lasso picks, each with
 * its own picture and an i. A press on the i shows a small bubble over the row
 * above and moves nothing (docs/TOOLTIP-RULES.md, T9).
 */
export default function LassoChoices({ operation, mode, onOperation, onMode }) {
  const [told, setTold] = useState(null);
  // Escape puts the bubble away first; the next one shuts the menu.
  useEffect(() => {
    if (!told) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setTold(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [told]);
  // Any press in the menu but on an i puts the bubble away. The row still works.
  const onClickCapture = (event) => {
    if (told && !event.target.closest?.('.mobile-pdf-lasso-controls__info')) setTold(null);
  };
  return (
    <div className="mobile-pdf-lasso-controls" role="group" aria-label="Lasso options" data-mobile-lasso-controls="true" onClickCapture={onClickCapture}>
      {[['add', 'plus', 'Add to what is picked'], ['subtract', 'minus', 'Take from what is picked']].map(([id, icon, label]) => (
        <button
          key={id}
          type="button"
          className="mobile-pdf-lasso-controls__row"
          aria-pressed={operation === id}
          onClick={() => onOperation(operation === id ? 'replace' : id)}
        >
          <Icon name={icon} size={20} color="currentColor" />
          <span>{label}</span>
        </button>
      ))}
      <div role="radiogroup" aria-label="How the lasso picks" className="mobile-pdf-lasso-controls__kinds">
        {LASSO_KINDS.map((kind) => (
          <div className="mobile-pdf-lasso-controls__kind" key={kind.id}>
            <button
              type="button"
              role="radio"
              className="mobile-pdf-lasso-controls__row"
              aria-checked={mode === kind.id}
              aria-description={kind.says}
              onClick={() => onMode(kind.id)}
            >
              <Icon name={kind.icon} size={20} color="currentColor" />
              <span>{kind.label}</span>
              <span className="mobile-pdf-lasso-controls__tick" aria-hidden="true">
                <Icon name="check" size={16} color="currentColor" />
              </span>
            </button>
            <button
              type="button"
              className="mobile-pdf-lasso-controls__info"
              aria-label={`What ${kind.label} does`}
              aria-expanded={told === kind.id}
              onClick={() => setTold((was) => (was === kind.id ? null : kind.id))}
            >
              <Icon name="infoCircle" size={18} color="currentColor" />
            </button>
            <span className="mobile-pdf-lasso-controls__says" data-open={told === kind.id ? 'true' : undefined} aria-hidden="true">{kind.says}</span>
          </div>
        ))}
      </div>
      <span className="mobile-pdf-lasso-controls__spoken" role="status">{LASSO_KINDS.find((kind) => kind.id === told)?.says}</span>
    </div>
  );
}
