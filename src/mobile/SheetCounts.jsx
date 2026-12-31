/*
 * The Counter drawer's counts (KAL-1064, owner 2026-12-30: "Say I had 10
 * different counts: would I just slide horizontally?"). The drawer shows the
 * count in use on one button. The button opens the whole list in the drawer's
 * place: a press picks a count and goes back; the grip at the left moves it,
 * and Rename, Duplicate and Delete sit at the right of every row. Each count
 * keeps its own colours and number, so picking one brings them with it.
 */
import { useEffect, useRef, useState } from 'react';
import Icon from '../Icons';
import { COUNTER_SERIES_EDIT_ERROR, COUNTER_SERIES_RENAME_ERROR } from '../components/CounterSeriesMenu.jsx';
import { getCounterRenderGeometry } from '../utils/counterGeometry.js';
import { nextCounterSeriesLabel } from '../utils/counterNumbering.js';
import { SortableRearrangeList, SortableRearrangeRow } from '../reorder/SortableRearrangeList.jsx';
import DragRearrangeHandle from '../reorder/DragRearrangeHandle.jsx';
import { moveItem } from '../reorder/flatReorderUtils.js';
import { prefersReducedMotion } from '../utils/motion.js';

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
  const fresh = { seriesId: null, label: api.newCounterSeriesName || nextCounterSeriesLabel(series), count: 0, color: api.fillColor || '#ef4444' };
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

/** One count: the grip, its pin and name (a press picks it), then Rename,
    Duplicate and Delete, always there (owner 2026-12-31: no Edit button). */
function CountRow({ item, active, renaming, canReorder, drag, onPick, onStartRename, onRename, onDuplicate, onDelete }) {
  const fresh = !item.seriesId;
  const [name, setName] = useState(item.label);
  const save = () => onRename(item, name);
  return (
    <div className={`mobile-sheet-counts__row is-count-row${active ? ' is-current' : ''}`} data-count-row={item.seriesId || 'fresh'}>
      {canReorder && !fresh
        ? <DragRearrangeHandle {...drag.attributes} {...drag.listeners} isDragging={drag.isDragging} aria-label={`Move ${item.label}`} className="mobile-sheet-counts__grip" />
        : <span className="mobile-sheet-counts__grip" aria-hidden="true" />}
      {renaming ? (
        <>
          <CountPin color={item.color} />
          <input
            autoFocus
            type="text"
            aria-label={`Name of ${item.label}`}
            maxLength={80}
            autoComplete="off"
            enterKeyHint="done"
            data-own-escape=""
            value={name}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.target.value)}
            onBlur={save}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); save(); }
              if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onRename(item, item.label); }
            }}
          />
        </>
      ) : (
        <button type="button" className="mobile-sheet-counts__pick" aria-pressed={active} aria-label={`${item.label}, ${pins(item.count)}`} onClick={onPick}>
          <CountPin color={item.color} />
          <span>
            <strong>{item.label}</strong>
            <small>
              {active && <Icon name="check" size={12} color="currentColor" />}
              {fresh ? 'No pins yet' : pins(item.count)}
            </small>
          </span>
        </button>
      )}
      {!fresh && (
        <span className="mobile-sheet-counts__acts">
          <button
            type="button"
            aria-label={`Rename ${item.label}`}
            // A press here ends the typing, which saves it: it must not start again.
            onPointerDown={(event) => { if (renaming) event.preventDefault(); }}
            onClick={() => { if (renaming) save(); else { setName(item.label); onStartRename(); } }}
          >
            <Icon name={renaming ? 'check' : 'edit'} size={17} color="currentColor" />
          </button>
          {onDuplicate && (
            <button type="button" aria-label={`Duplicate ${item.label}`} onClick={() => onDuplicate(item)}>
              <Icon name="copy" size={17} color="currentColor" />
            </button>
          )}
          <button type="button" className="is-delete" aria-label={`Delete ${item.label}`} onClick={() => onDelete(item)}>
            <Icon name="trash" size={17} color="currentColor" />
          </button>
        </span>
      )}
    </div>
  );
}

export function SheetCounts({ api, onDone }) {
  const { series, active } = readCounts(api);
  const [renaming, setRenaming] = useState(null);
  const [error, setError] = useState('');
  // A dropped row stays where it was dropped until the document catches up.
  const [dropped, setDropped] = useState(null);
  const saved = series.filter((item) => item.seriesId);
  const liveIds = saved.map((item) => item.seriesId).join('\n');
  useEffect(() => { setDropped(null); }, [liveIds]);
  const rows = (dropped?.length === saved.length && dropped.map((id) => saved.find((item) => item.seriesId === id))) || saved;
  const ids = rows.map((item) => item.seriesId);
  const say = (result, words) => {
    setError(result?.ok === false ? words[result.reason] || words.default : '');
    return result?.ok !== false;
  };
  const rename = (item, value) => {
    setRenaming(null);
    const name = value.trim();
    if (!name || name === item.label) return;
    say(api.onRenameCounterSeries?.(item.seriesId, name), COUNTER_SERIES_RENAME_ERROR);
  };
  const reorder = (from, over) => {
    const next = moveItem(ids, ids.indexOf(from), ids.indexOf(over));
    setDropped(next);
    if (!say(api.onReorderCounterSeries?.(next), COUNTER_SERIES_EDIT_ERROR)) setDropped(null);
  };
  const canReorder = typeof api.onReorderCounterSeries === 'function' && rows.length > 1;
  // A duplicate starts at the foot of the list: bring it into sight.
  const listRef = useRef(null);
  useEffect(() => {
    const list = listRef.current;
    if (!active.seriesId && list) list.scrollTo({ top: list.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [active.seriesId]);
  const row = (item, drag) => (
    <CountRow
      item={item}
      active={item.seriesId === active.seriesId}
      renaming={Boolean(item.seriesId) && renaming === item.seriesId}
      canReorder={canReorder}
      drag={drag}
      onPick={() => {
        if (item.seriesId) api.onSwitchCounterSeries?.(item.seriesId);
        onDone();
      }}
      onStartRename={() => { setError(''); setRenaming(item.seriesId); }}
      onRename={rename}
      onDuplicate={api.onDuplicateCounterSeries ? (from) => { api.onDuplicateCounterSeries(from.seriesId); setError(''); } : null}
      // The app's own "are you sure" window opens over the drawer.
      onDelete={(from) => say(api.onDeleteCounterSeries?.(from.seriesId), COUNTER_SERIES_EDIT_ERROR)}
    />
  );
  return (
    <div className="mobile-sheet-picker mobile-sheet-counts" data-sheet-counts="true">
      <header className="mobile-sheet-picker__header">
        <strong>Counts</strong>
        <button type="button" onClick={onDone}>Done</button>
      </header>
      {error && <p className="mobile-sheet-counts__error" role="alert">{error}</p>}
      <div className="mobile-sheet-counts__list" ref={listRef}>
        <SortableRearrangeList ids={ids} onReorder={reorder} gap={0}>
          {rows.map((item) => (
            <SortableRearrangeRow key={item.seriesId} id={item.seriesId} disabled={!canReorder || renaming === item.seriesId}>
              {(drag) => row(item, drag)}
            </SortableRearrangeRow>
          ))}
        </SortableRearrangeList>
        {!active.seriesId && row(active)}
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
