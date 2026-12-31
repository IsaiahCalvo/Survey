/**
 * MarkupsPanel - every mark in the document in one list (behind the
 * 'markup-list' flag, Nightly). Drawboard Projects + PDF Pro trial audit
 * 2026-11-09: both list a sheet's markups grouped by kind, with author,
 * search and export; Survey only had History (changes, not marks).
 *
 * Search by words (kind, text, measurement, "p3", author), narrow by kind,
 * person or layer, see the measurements' totals,
 * click a row to go to the mark and pick it, copy the list as CSV (with each
 * measurement's quantity and unit). Reads the live page lists, so it follows
 * edits as they happen. Pure rules: utils/markupList.js.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icons';
import ValueSelect from '../components/ValueSelect';
import './MarkupsPanel.css';
import { supabase } from '../supabaseClient';
import { useTooltip } from '../components/Tooltip';
import { showToast } from '../utils/toast';
import ClearSearch from '../components/ClearSearch.jsx';
import ListItemContextMenu from '../components/ListItemContextMenu.jsx';
import { listMenuPointFrom } from '../utils/listContextMenu.js';
import { useListGlide } from '../utils/listGlide.js';
import { copyText } from '../utils/appContextMenuItems.js';
import { isFeatureOn } from '../featureFlags.js';
import { swatchRingColour } from '../utils/quickStylePresets.js';
import { markKindGlyph } from '../utils/markKind.js';
import { markNotePreview } from '../utils/markNote.js';
import { listCommentPeople } from '../services/markComments.js';
import {
  authorLabel,
  buildMarkupRows,
  countSurveyMarkers,
  filterMarkupRows,
  MARKUP_GROUPINGS,
  groupMarkupRows,
  markupRowsToCsv,
  markupTotals,
} from '../utils/markupList.js';

const GROUP_BY_KEY = 'survey:markups-group-by';
// The menu wears its own words ("Group by kind"), so no label stands beside it.
const GROUP_BY_OPTIONS = MARKUP_GROUPINGS.map((g) => ({ value: g.value, label: `Group by ${g.label.toLowerCase()}` }));

function safeName(name) {
  return String(name || 'document').replace(/\.pdf$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 80) || 'document';
}

export default function MarkupsPanel({
  annotationsByPage = null,
  // Placed Survey Markers: not Annotations, so not in this list.
  surveyMarkerCount: placedSurveyMarkers = 0,
  layerState = null,
  // Survey mode and its module: the list shows what the page draws (#2313).
  showSurveyPanel = false,
  selectedModuleId = null,
  viewerId = null,
  documentId = null,
  documentName = '',
  isActive = false,
  onOpenMark = null,
  // Phone: the sheet steps down so the picked mark shows.
  onRequestSheetClose = undefined,
  // The phone shows how many marks there are while Comments is the open list.
  counting = false,
  onCount = undefined,
}) {
  // Nightly 'mark-subject': a mark's own subject shows in its row and the CSV.
  const subjectsOn = useMemo(() => isFeatureOn('mark-subject'), []);
  // Nightly 'mark-note': a mark's note shows under its row and in the CSV.
  const notesOn = useMemo(() => isFeatureOn('mark-note'), []);
  // Nightly 'markup-group-by' (KAL-724): group by kind, page (Drawboard's
  // way) or person; the pick is kept on this device.
  const groupByOn = useMemo(() => isFeatureOn('markup-group-by'), []);
  const [groupBy, setGroupByState] = useState(() => {
    if (!groupByOn) return 'kind';
    try {
      const saved = localStorage.getItem(GROUP_BY_KEY);
      return MARKUP_GROUPINGS.some((g) => g.value === saved) ? saved : 'kind';
    } catch {
      return 'kind';
    }
  });
  const setGroupBy = (value) => {
    setGroupByState(value);
    try { localStorage.setItem(GROUP_BY_KEY, value); } catch { /* kept for this visit only */ }
  };
  const tip = useTooltip();
  const [query, setQuery] = useState('');
  const [kinds, setKinds] = useState(() => new Set());
  const [author, setAuthor] = useState('');
  const [layer, setLayer] = useState('');
  const [closed, setClosed] = useState(() => new Set());
  const [people, setPeople] = useState([]);
  // Right-click on a row: its own actions, never the browser's menu.
  const [rowMenu, setRowMenu] = useState(null);

  // Names for the people on the document (best effort; ids still group).
  useEffect(() => {
    if (!isActive || !documentId) return undefined;
    let live = true;
    listCommentPeople(supabase, documentId)
      .then((list) => { if (live) setPeople(list); })
      .catch(() => { /* "Someone" stands in */ });
    return () => { live = false; };
  }, [isActive, documentId]);

  const peopleById = useMemo(() => new Map(people.map((p) => [String(p.id), p])), [people]);
  // Only build while the panel is in view: a big set has thousands of marks.
  const rows = useMemo(
    () => (isActive || counting ? buildMarkupRows(annotationsByPage, { layerState, surveyView: { showSurveyPanel, selectedModuleId }, viewerId }) : []),
    [isActive, counting, annotationsByPage, layerState, showSurveyPanel, selectedModuleId, viewerId],
  );
  useEffect(() => { if (isActive || counting) onCount?.(rows.length); }, [isActive, counting, onCount, rows.length]);
  // An empty list in Survey mode may only mean that the mode hides them.
  const hiddenBySurveyMode = useMemo(
    () => (isActive && showSurveyPanel && rows.length === 0 ? buildMarkupRows(annotationsByPage, { layerState, surveyView: { showSurveyPanel: false, selectedModuleId: null }, viewerId }).length : 0),
    [isActive, annotationsByPage, layerState, showSurveyPanel, viewerId, rows.length],
  );
  const labelFor = useMemo(() => {
    const pdfNames = new Map(rows.filter((r) => r.authorId && r.pdfAuthorName).map((r) => [String(r.authorId), r.pdfAuthorName]));
    return (id) => authorLabel(id, { viewerId, peopleById, pdfName: pdfNames.get(String(id)) });
  }, [rows, viewerId, peopleById]);
  const surveyMarkerCount = useMemo(
    () => (isActive ? Math.max(Number(placedSurveyMarkers) || 0, countSurveyMarkers(annotationsByPage)) : 0),
    [isActive, annotationsByPage, placedSurveyMarkers],
  );
  const kindCounts = useMemo(() => groupMarkupRows(rows).map((g) => ({ kind: g.kind, label: g.label, count: g.rows.length })), [rows]);
  const authors = useMemo(() => {
    const ids = [...new Set(rows.map((r) => r.authorId || ''))];
    const list = ids.map((id) => ({ id, label: labelFor(id || null) }));
    // Your marks from before and after you signed in are one "You".
    const you = list.find((a) => a.label === 'You');
    return list.filter((a) => a === you || a.label !== 'You').sort((a, b) => a.label.localeCompare(b.label));
  }, [rows, labelFor]);
  // Layers (Layers beta): only offered when the marks sit on more than one.
  const layers = useMemo(() => {
    const seen = new Map();
    for (const row of rows) if (row.layerId && !seen.has(row.layerId)) seen.set(row.layerId, row.layerName || 'Layer');
    return [...seen.entries()].map(([id, label]) => ({ id, label }));
  }, [rows]);
  const manyLayers = layers.length > 1;
  const shown = useMemo(() => filterMarkupRows(rows, {
    query,
    kinds,
    authors: author ? new Set(labelFor(author) === 'You' ? rows.map((r) => r.authorId || '').filter((id) => labelFor(id || null) === 'You') : [author]) : null,
    layers: layer ? new Set([layer]) : null,
    labelFor,
  }), [rows, query, kinds, author, layer, labelFor]);
  const groups = useMemo(() => groupMarkupRows(shown, { by: groupBy, labelFor }), [shown, groupBy, labelFor]);
  const totals = useMemo(() => markupTotals(shown), [shown]);

  // Somebody else's mark, or your own, makes room in the list in one glide.
  const panelRef = useRef(null);
  useListGlide(panelRef, groups, `${isActive} ${query} ${[...kinds]} ${author} ${layer} ${groupBy}`);

  const toggleKind = (kind) => setKinds((prev) => {
    const next = new Set(prev);
    if (next.has(kind)) next.delete(kind); else next.add(kind);
    return next;
  });
  const toggleGroup = (kind) => setClosed((prev) => {
    const next = new Set(prev);
    if (next.has(kind)) next.delete(kind); else next.add(kind);
    return next;
  });

  const downloadCsv = () => {
    if (!shown.length) return;
    try {
      // A shared file names people, never "You" (round 3 audit, r3b #7).
      const csvAuthor = (id) => (id && peopleById.has(String(id)) ? authorLabel(id, { peopleById }) : labelFor(id));
      // The byte-order mark makes Excel read the names and notes as UTF-8.
      const blob = new Blob(['\ufeff', markupRowsToCsv(shown, { labelFor: csvAuthor, subjects: subjectsOn, notes: notesOn })], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${safeName(documentName)}_annotations.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`${shown.length} ${shown.length === 1 ? 'annotation' : 'annotations'} saved as CSV`, 'success');
    } catch {
      showToast('Could not save the list', 'error');
    }
  };

  const narrowed = kinds.size > 0 || author || layer;
  const filtered = query || narrowed;
  // A search with no hit says so in words, under the count.
  const noMatch = Boolean(query.trim()) && rows.length > 0 && shown.length === 0;
  const clearFilters = () => { setQuery(''); setKinds(new Set()); setAuthor(''); setLayer(''); };
  // The kinds stand on one line; a mouse wheel over them moves them sideways.
  const slideChips = (event) => {
    if (!event.deltaX && event.deltaY) event.currentTarget.scrollLeft += event.deltaY;
  };
  const csvTip = tip('Save this list as CSV', 'below');

  return (
    <div className="markups-panel" data-testid="markups-panel" ref={panelRef}>
      {/* Nothing drawn yet: no search box or CSV button over an empty list,
          the same bare empty line as Bookmarks, Search and Comments. */}
      {rows.length > 0 && (
      <div className="markups-panel__head">
        <div className="markups-panel__search">
          <Icon name="search" size={14} color="currentColor" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search annotations"
            aria-label="Search annotations"
          />
          {query && (
            <button type="button" className="markups-panel__search-clear" onClick={(e) => { setQuery(''); e.currentTarget.parentElement.querySelector('input')?.focus(); }} aria-label="Clear search" {...tip('Clear search', 'below')}>
              <Icon name="close" size={14} color="var(--text-3)" />
            </button>
          )}
        </div>
        <button
          type="button"
          className="markups-panel__icon-btn"
          aria-label="Save this list as CSV"
          disabled={!shown.length}
          onClick={downloadCsv}
          {...csvTip}
        >
          <Icon name="download" size={16} color="currentColor" />
        </button>
      </div>
      )}

      {rows.length > 0 && (groupByOn || authors.length > 1 || manyLayers) && (
        <div className="markups-panel__menus" data-glide="menus">
          {groupByOn && (
            <div data-markups-group-by="true">
              <ValueSelect label="Group by" size="sm" value={groupBy} options={GROUP_BY_OPTIONS} onChange={setGroupBy} />
            </div>
          )}
          {authors.length > 1 && (
            <div>
              <ValueSelect
                label="Made by"
                size="sm"
                value={author}
                options={[{ value: '', label: 'Everyone' }, ...authors.map((a) => ({ value: a.id, label: a.label }))]}
                onChange={setAuthor}
              />
            </div>
          )}
          {manyLayers && (
            <div data-markups-more-filters="true">
              <ValueSelect
                label="Layer"
                size="sm"
                value={layer}
                options={[{ value: '', label: 'All layers' }, ...layers.map((l) => ({ value: l.id, label: l.label }))]}
                onChange={setLayer}
              />
            </div>
          )}
        </div>
      )}

      {kindCounts.length > 1 && (
        <div className="markups-panel__chips" role="group" aria-label="Show kinds" onWheel={slideChips}>
          {kindCounts.map((k) => (
            <button
              key={k.kind}
              type="button"
              className={`markups-panel__chip${kinds.has(k.kind) ? ' is-on' : ''}`}
              aria-pressed={kinds.has(k.kind) ? 'true' : 'false'}
              data-markup-kind-chip={k.kind}
              data-glide={`chip ${k.kind}`}
              onClick={() => toggleKind(k.kind)}
            >
              {k.label} <span className="markups-panel__count">{k.count.toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}

      <div data-glide="summary" className={`markups-panel__summary${rows.length === 0 ? ' is-empty' : ''}`} aria-live="polite">
        {rows.length === 0
          ? hiddenBySurveyMode > 0
            ? `Survey mode hides ${hiddenBySurveyMode === 1 ? '1 annotation' : `${hiddenBySurveyMode} annotations`}. Exit Survey mode to see ${hiddenBySurveyMode === 1 ? 'it' : 'them'}.`
            : (surveyMarkerCount > 0
            ? `No annotations yet. The ${surveyMarkerCount} Survey ${surveyMarkerCount === 1 ? 'Marker is' : 'Markers are'} listed in the Survey panel.`
            : 'No annotations yet. Marks you draw show up here.')
          : filtered
            ? (noMatch ? 'No annotations match your search.' : `${shown.length.toLocaleString()} of ${rows.length.toLocaleString()} annotations`)
            : `${rows.length.toLocaleString()} ${rows.length === 1 ? 'annotation' : 'annotations'}`}
        {filtered && rows.length > 0 && (!noMatch || narrowed) && (
          <button type="button" className="markups-panel__clear" onClick={clearFilters}>
            Clear
          </button>
        )}
      </div>

      {noMatch && (
        <div className="markups-panel__no-match">
          <ClearSearch query={query} onClear={() => setQuery('')} />
        </div>
      )}

      {totals.length > 0 && (
        <div className="markups-panel__totals" data-glide="totals" data-markups-totals="true" aria-label="Measurement totals">
          {totals.map((t) => (
            <span key={`${t.kind}|${t.unit}`} className="markups-panel__total" data-markups-total={t.kind}>
              <span className="markups-panel__total-name">{t.name}</span>
              <span className="markups-panel__total-value">{t.quantity.toLocaleString()} {t.unit}</span>
            </span>
          ))}
        </div>
      )}

      <div className="markups-panel__list" role="list">
        {groups.map((group) => {
          const open = !closed.has(group.kind);
          return (
            <div key={group.kind} className="markups-panel__group" role="listitem">
              <button
                type="button"
                className="markups-panel__group-head"
                data-glide={`head ${group.kind}`}
                aria-expanded={open ? 'true' : 'false'}
                onClick={() => toggleGroup(group.kind)}
              >
                <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} color="currentColor" />
                <span>{group.label}</span>
                <span className="markups-panel__count">{group.rows.length}</span>
              </button>
              {open && group.rows.map((row) => (
                <button
                  key={`${row.pageNumber}:${row.id}`}
                  type="button"
                  className="markups-panel__row"
                  data-glide={`${row.pageNumber}:${row.id}`}
                  data-markup-row={row.id}
                  onClick={(event) => {
                    // Shift adds the row's mark to the pick; Ctrl / Cmd adds
                    // or takes it out, as in a file list (tester #1624).
                    const toggle = Boolean(event.metaKey || event.ctrlKey);
                    const add = toggle || event.shiftKey;
                    if (!add) onRequestSheetClose?.();
                    onOpenMark?.(row, add ? { add: true, toggle } : undefined);
                  }}
                  data-held-menu=""
                  onContextMenu={(event) => {
                    const point = listMenuPointFrom(event);
                    if (point) setRowMenu({ row, ...point });
                  }}
                >
                  {/* What the mark is, in its own colour, as in Drawboard's list. */}
                  <span className="markups-panel__glyph" style={{ color: row.color ? swatchRingColour(row.color) : 'var(--text-3)' }} aria-hidden="true">
                    <Icon name={markKindGlyph(row.kind)} size={16} color="currentColor" />
                  </span>
                  <span className="markups-panel__main">
                    <span className="markups-panel__title">
                      {/* A caption that already holds the reading ("Room 101 · 17' 0\"")
                          reads as it is, not with the reading a second time in front. */}
                      {row.measure?.text && !String(row.text || '').includes(row.measure.text)
                        ? <><strong>{row.measure.text}</strong> {row.text}</>
                        : (row.text || (subjectsOn && row.subject) || row.kindLabel)}
                    </span>
                    <span className="markups-panel__meta">
                      {[subjectsOn && row.text ? row.subject : null, row.measure ? row.measure.name : null, labelFor(row.authorId), manyLayers ? row.layerName : null].filter(Boolean).join(' · ')}
                    </span>
                    {notesOn && row.note && (
                      <span className="markups-panel__note" data-markup-note>{markNotePreview(row.note)}</span>
                    )}
                  </span>
                  {groupBy !== 'page' && <span className="markups-panel__page">p. {row.pageNumber}</span>}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {rowMenu && (
        <ListItemContextMenu
          point={rowMenu}
          onClose={() => setRowMenu(null)}
          items={[
            { label: 'Go to mark', icon: 'arrowRight', onClick: () => { onRequestSheetClose?.(); onOpenMark?.(rowMenu.row); } },
            (rowMenu.row.text || rowMenu.row.measure?.text) && {
              label: 'Copy text',
              icon: 'copy',
              onClick: () => {
                const { text, measure } = rowMenu.row;
                const value = measure?.text && !String(text || '').includes(measure.text) ? [measure.text, text].filter(Boolean).join(' ') : (text || measure?.text);
                copyText(value).then((ok) => { if (ok) showToast('Copied', 'success'); });
              },
            },
          ]}
        />
      )}
    </div>
  );
}
