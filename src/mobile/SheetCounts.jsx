/*
 * The Counter drawer's counts (KAL-1064, owner 2026-12-30: "Say I had 10
 * different counts: would I just slide horizontally?"). The drawer shows the
 * count in use on one button. The button opens the whole list in the drawer's
 * place: a press picks a count and goes back, Edit renames and deletes. Each
 * count keeps its own colours and number, so picking one brings them with it.
 */
import { useState } from 'react';
import Icon from '../Icons';
import { COUNTER_SERIES_EDIT_ERROR, COUNTER_SERIES_RENAME_ERROR } from '../components/CounterSeriesMenu.jsx';
import { getCounterRenderGeometry } from '../utils/counterGeometry.js';
import { nextCounterSeriesLabel } from '../utils/counterNumbering.js';

const PIN = getCounterRenderGeometry(12, 12, 8, 225, 1).pathD;
const pins = (count) => `${count} ${count === 1 ? 'pin' : 'pins'}`;

const CountPin = ({ color }) => (
  <svg className="mobile-sheet-counts__pin" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={PIN} fill={color} />
  </svg>
);

/** The counts there are, and the one in use. A count with no pin yet is in no
    list, so it is shown by the name and colour its first pin will take. */
function readCounts(api) {
  const series = api.counterSeriesList || [];
  const active = series.find((item) => item.seriesId === api.activeCounterSeriesId);
  if (active) return { series, active };
  const fresh = { seriesId: null, label: nextCounterSeriesLabel(series), count: 0, color: api.fillColor || '#ef4444' };
  return { series: [...series, fresh], active: fresh };
}

export function SheetCountButton({ api, onOpen }) {
  const { active } = readCounts(api);
  return (
    <button
      type="button"
      className="mobile-sheet-counts__row is-well"
      aria-haspopup="dialog"
      aria-label={`Count: ${active.label}, ${pins(active.count)}. Change count`}
      onClick={onOpen}
    >
      <CountPin color={active.color} />
      <strong>{active.label}</strong>
      <small>{pins(active.count)}</small>
      <Icon name="chevronRight" size={16} color="currentColor" />
    </button>
  );
}

export function SheetCounts({ api, onDone }) {
  const { series, active } = readCounts(api);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const rename = (item, value) => {
    const name = value.trim();
    if (!name || name === item.label) return;
    const result = api.onRenameCounterSeries?.(item.seriesId, name);
    setError(result?.ok === false ? COUNTER_SERIES_RENAME_ERROR[result.reason] || COUNTER_SERIES_RENAME_ERROR.default : '');
  };
  const remove = (item) => {
    // The app's own "are you sure" window opens over the drawer.
    const result = api.onDeleteCounterSeries?.(item.seriesId);
    setError(result?.ok === false ? COUNTER_SERIES_EDIT_ERROR[result.reason] || COUNTER_SERIES_EDIT_ERROR.default : '');
  };
  return (
    <div className="mobile-sheet-picker mobile-sheet-counts" data-sheet-counts="true">
      <header className="mobile-sheet-picker__header">
        <strong>Counts</strong>
        {!editing && series.some((item) => item.seriesId) && (
          <button type="button" className="is-quiet" onClick={() => setEditing(true)}>Edit</button>
        )}
        <button type="button" onClick={() => (editing ? setEditing(false) : onDone())}>Done</button>
      </header>
      {error && <p className="mobile-sheet-counts__error" role="alert">{error}</p>}
      <div className="mobile-sheet-counts__list" key={editing ? 'edit' : 'pick'}>
        {series.map((item) => (editing && item.seriesId ? (
          <div className="mobile-sheet-counts__row" key={item.seriesId}>
            <CountPin color={item.color} />
            <input
              // A name the app turned down goes back to the real one.
              key={`${item.label}${error}`}
              type="text"
              aria-label={`Name of ${item.label}`}
              maxLength={80}
              autoComplete="off"
              defaultValue={item.label}
              onBlur={(event) => {
                if (!event.currentTarget.value.trim()) event.currentTarget.value = item.label;
                rename(item, event.currentTarget.value);
              }}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            />
            <button type="button" className="mobile-sheet-counts__delete" aria-label={`Delete ${item.label}`} onClick={() => remove(item)}>
              <Icon name="trash" size={18} color="currentColor" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="mobile-sheet-counts__row"
            key={item.seriesId || 'fresh'}
            disabled={editing}
            aria-pressed={item === active}
            onClick={() => {
              if (item.seriesId) api.onSwitchCounterSeries?.(item.seriesId);
              onDone();
            }}
          >
            <CountPin color={item.color} />
            <strong>{item.label}</strong>
            <small>{pins(item.count)}</small>
            <span className="mobile-sheet-counts__tick">{item === active && <Icon name="check" size={16} color="currentColor" />}</span>
          </button>
        )))}
      </div>
      <button
        type="button"
        className="mobile-sheet-counts__new"
        // The count in use has no pin yet: it is the new one.
        disabled={!active.seriesId}
        onClick={() => { api.onNewCounterSeries?.(); onDone(); }}
      >
        <Icon name="plus" size={16} color="currentColor" />
        New count
      </button>
    </div>
  );
}
