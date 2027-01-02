/**
 * The pieces every Settings page is built from (KAL-1088). The look is the
 * suite's (home/settingsWindow.css); Walkthru and Plot draw the same classes.
 * A row says what a thing is set to before it says what it is for, and its
 * button never says the row's name again.
 */
import { createContext, useContext, useId } from 'react';
import { createPortal } from 'react-dom';
import { settingLabel } from '../home/settingsSections.js';
import { moveGroupFocus } from '../utils/radioGroupKeys.js';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import BusyLabel from './BusyLabel';
import ValueSelect from './ValueSelect.jsx';

/** What the pages share: { say, fail, ask, go, close }. */
export const SettingsContext = createContext(null);
export const useSettings = () => useContext(SettingsContext);

/** A card, with a heading only when its page has two or more. */
export function Part({ title = '', action = null, danger = false, children, card = true, ...rest }) {
  const id = useId();
  return (
    <section className={`kvset-part${danger ? ' is-danger' : ''}`} aria-labelledby={title ? id : undefined} {...rest}>
      {title && <div className="kvset-heading"><h3 id={id} style={{ font: 'inherit' }}>{title}</h3>{action}</div>}
      {card ? <div className="kvset-card">{children}</div> : children}
    </section>
  );
}

/** One setting. `id` is its name in settingsSections.js, which gives the label. */
export function Row({ id = '', name = id ? settingLabel(id) : '', nameId, line = null, bad = false, state = null, stateTone = '', logo = null, service = false, wide = false, off = false, children, ...rest }) {
  return (
    <div
      className={`kvset-row${line ? ' has-line' : ''}${service ? ' is-service' : ''}${wide ? ' is-wide' : ''}`}
      data-setting={id || undefined}
      data-off={off ? '' : undefined}
      {...rest}
    >
      {logo && <span className="kvset-logo" aria-hidden="true">{logo}</span>}
      <div className="kvset-words">
        <div className="kvset-name" id={nameId}>{name}</div>
        {line && <p className={`kvset-line${bad ? ' is-bad' : ''}`} role={bad ? 'alert' : undefined}>{line}</p>}
      </div>
      {(state !== null || children) && (
        <div className="kvset-control">
          {state !== null && <span className={`kvset-state${stateTone ? ` is-${stateTone}` : ''}`}>{state}</span>}
          {children}
        </div>
      )}
    </div>
  );
}

export function Button({ kind = '', busy = false, doing = '', className = '', children, ...rest }) {
  return (
    <button type="button" className={`kvset-btn${kind ? ` is-${kind}` : ''}${className ? ` ${className}` : ''}`} aria-busy={busy || undefined} {...rest}>
      {doing ? <BusyLabel busy={busy} doing={doing}>{children}</BusyLabel> : children}
    </button>
  );
}

/** A row whose control is a switch. */
export function SwitchRow({ id, on, onChange, disabled = false, name, ...rest }) {
  const nameId = useId();
  return (
    <Row id={id} name={name} nameId={nameId} {...rest}>
      <button type="button" className="kvset-switch" role="switch" aria-checked={on} aria-labelledby={nameId} data-pref={id} disabled={disabled} onClick={() => onChange(!on)} />
    </Row>
  );
}

/** Two or three buttons, one of them on. */
export function Segments({ value, options, onChange, disabled = false, ...rest }) {
  return (
    <div className="kvset-seg" role="radiogroup" onKeyDown={moveGroupFocus} {...rest}>
      {options.map((one) => (
        <button key={one.value} type="button" role="radio" aria-checked={one.value === value} aria-label={one.says} tabIndex={one.value === value ? 0 : -1} disabled={disabled} onClick={() => { if (one.value !== value) onChange(one.value); }}>
          {one.label}
        </button>
      ))}
    </div>
  );
}

/** A row whose control is two or three buttons, one of them on. Long words take the card's width on a phone. */
export function ChoiceRow({ id, value, options, onChange, disabled = false, name, ...rest }) {
  const nameId = useId();
  return (
    <Row id={id} name={name} nameId={nameId} wide={options.length > 2 || options.map((one) => one.label).join('').length > 15} {...rest}>
      <Segments value={value} options={options} onChange={onChange} disabled={disabled} aria-labelledby={nameId} data-pref={id} />
    </Row>
  );
}

/** One value out of a list: the app's own drop-down, the phone's own list on a phone. */
export function Pick({ label, value, options, onChange, disabled = false, width = 168 }) {
  const phone = usePhoneLayout();
  return phone ? (
    <select className="kvset-pick" aria-label={label} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      {options.map((one) => <option key={one.value} value={one.value}>{one.label}</option>)}
    </select>
  ) : <ValueSelect className="kvset-select" label={label} size="sm" width={width} value={value} options={options} onChange={onChange} disabled={disabled} />;
}

/** What just went wrong, or went well. */
export function Note({ bad = false, children }) {
  return <div className={`kvset-note${bad ? ' is-bad' : ''}`} role={bad ? 'alert' : 'status'}>{children}</div>;
}

/** A card that could not be read, with its way to try again. */
export function Failed({ children, onRetry }) {
  return <div className="kvset-row"><div className="kvset-words"><p className="kvset-line is-bad" role="alert" style={{ marginTop: 0 }}>{children}</p></div><div className="kvset-control"><Button onClick={onRetry}>Try again</Button></div></div>;
}

export const Empty = ({ children }) => <p className="kvset-empty">{children}</p>;

/** Rows still on their way, at their real size. */
export const Waiting = ({ rows = 1, label = 'Loading…' }) => (
  <div role="status" aria-label={label}>
    {Array.from({ length: rows }, (_, i) => <div key={i} className="kvset-row"><span className="kvset-wait" /></div>)}
  </div>
);

export const IntoPage = ({ page, children }) => (page ? createPortal(children, page) : null);
