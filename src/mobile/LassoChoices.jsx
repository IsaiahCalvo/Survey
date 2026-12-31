import { Fragment, useState } from 'react';
import Icon from '../Icons';
import Expander from '../components/Expander.jsx';
import { LASSO_KINDS } from '../utils/lassoKinds.js';

/**
 * What the lasso's "..." opens on a phone, in Survey and Walkthru (KAL-1064):
 * add to the pick or take from it, then the three ways a lasso picks, each with
 * its own picture and an i that folds open what it does.
 */
export default function LassoChoices({ operation, mode, onOperation, onMode }) {
  const [told, setTold] = useState(null);
  return (
    <div className="mobile-pdf-lasso-controls" role="group" aria-label="Lasso options" data-mobile-lasso-controls="true">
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
      <div role="radiogroup" aria-label="What the lasso picks" className="mobile-pdf-lasso-controls__kinds">
        {LASSO_KINDS.map((kind) => (
          <Fragment key={kind.id}>
            <div className="mobile-pdf-lasso-controls__kind">
              <button
                type="button"
                role="radio"
                className="mobile-pdf-lasso-controls__row"
                aria-checked={mode === kind.id}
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
            </div>
            <Expander open={told === kind.id}><p>{kind.says}</p></Expander>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
