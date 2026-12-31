/* Screens for the Home extras (homeLibrary.js). Copied from Drawboard PDF's
   Home (trial 2026-11-09): the Add tag popover, tag chips on a row, the side
   bar's views and Tags list (the phone's Show menu, KAL-926), the list-size menu and
   Tiles. Styles: homeLibrary.css. */
import MenuGlide from '../components/MenuGlide.jsx';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Expander from '../components/Expander.jsx';
import MotionPresence from '../components/MotionPresence.jsx';
import { createPortal } from 'react-dom';
import { Icon } from './HubShell';
import DismissBarrier from '../components/DismissBarrier';
import { useTooltip } from '../components/Tooltip';
import PdfPageThumb from './PdfPageThumb';
import { PdfThumb } from './HubShell';
import { EDITED_RANGES, HOME_FILTER_TEXT, LIST_DENSITIES, allTags, hasTag, limitTagInput, parseTagInput } from './homeLibrary.js';
import { RowsInTurn } from './rowsInTurn.js';
import './homeLibrary.css';

export const HOME_VIEW_LABEL = Object.freeze({ all: 'All files', 'shared-by-me': 'Shared by me', 'shared-with-me': 'Shared with me' });
const VIEW_LABEL = HOME_VIEW_LABEL;

/* Drawboard's Add tag popover: the document's name, a field ("Separate tags
   with commas") with a + button, then every tag you have as a chip you press
   to put on or take off. It stays open after each change so you can add
   several, and closes on Escape or a press outside. `docs` = the documents it
   acts on (one, or a selection). */
export function TagPopover({ anchorRect, docs, tagsByDoc, onAdd, onRemove, onClose, ...motion }) {
  // MotionPresence keeps the popover a moment after it closes, to fade out
  // (#2396); the leaving copy takes no clicks and has no dismiss layer.
  const closing = motion['data-motion-state'] === 'closing';
  const ref = useRef(null);
  const inputRef = useRef(null);
  const [text, setText] = useState('');
  const [pos, setPos] = useState(null);
  const ids = docs.map((d) => d.id);
  // A tag taken off its last document stays in the popover until it closes,
  // so a mistaken press can be put right with a second one.
  const [kept, setKept] = useState(() => allTags(tagsByDoc));
  const fresh = allTags(tagsByDoc);
  const known = [...kept, ...fresh.filter((t) => !hasTag(kept, t))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
  useEffect(() => {
    if (fresh.some((t) => !hasTag(kept, t))) setKept(known);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh.join('\u0000')]);
  const onAll = (tag) => ids.length > 0 && ids.every((id) => hasTag(tagsByDoc.get(id), tag));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchorRect) return;
    const w = el.offsetWidth || 300;
    const h = el.offsetHeight || 200;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let top = anchorRect.bottom + 6;
    if (top + h > vh - 8) top = Math.max(8, anchorRect.top - h - 6);
    const left = Math.max(8, Math.min(anchorRect.left, vw - w - 8));
    setPos({ top, left });
  }, [anchorRect, known.length]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);

  const submit = () => {
    // A label you already have keeps its own spelling: typing "electrical"
    // puts "Electrical" on, never a second one beside it.
    const tags = parseTagInput(text).map((tag) => known.find((name) => name.toLowerCase() === tag.toLowerCase()) || tag);
    if (!tags.length) return;
    onAdd(ids, tags);
    setText('');
  };

  const title = docs.length === 1 ? docs[0].name : `${docs.length} documents`;
  return createPortal(
    <>
      {closing ? null : <DismissBarrier insideRefs={[ref]} onDismiss={onClose} blurFieldOnEscape={false} />}
      <div
        {...motion}
        ref={ref}
        role="dialog"
        aria-label={`Labels for ${title}`}
        className="home-tag-popover"
        data-home-tag-popover=""
        style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
      >
        <div className="home-tag-popover__title">{title}</div>
        <form
          className="home-tag-popover__field"
          onSubmit={(event) => { event.preventDefault(); submit(); }}
        >
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(limitTagInput(event.target.value))}
            placeholder="Separate labels with commas"
            aria-label="New labels"
            maxLength={400}
          />
          <button type="submit" className="hub-icon-btn" aria-label="Add labels" disabled={!parseTagInput(text).length}>
            <Icon name="plus" size={14} />
          </button>
        </form>
        {known.length > 0 ? (
          <div className="home-tag-popover__chips" role="group" aria-label="Your labels">
            {known.map((tag) => {
              const on = onAll(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={on}
                  className={`home-tag-chip is-toggle${on ? ' is-on' : ''}`}
                  onClick={() => (on ? onRemove(ids, tag) : onAdd(ids, [tag]))}
                >
                  <span className="home-tag-chip__text">{tag}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="home-tag-popover__empty">Labels you add show here, ready to reuse.</div>
        )}
      </div>
    </>,
    document.body,
  );
}

/* A row's Tags cell: up to two chips, then "+N", or "Add tag" when it has
   none (Drawboard's row chip). Pressing it opens the popover. */
export function TagCell({ tags, onOpen, compact = false }) {
  const shown = (tags || []).slice(0, compact ? 1 : 2);
  const more = (tags || []).length - shown.length;
  return (
    <button
      type="button"
      className={`home-tag-cell${tags?.length ? '' : ' is-empty'}`}
      data-home-tag-cell=""
      onClick={(event) => { event.stopPropagation(); onOpen(event.currentTarget.getBoundingClientRect(), event.currentTarget); }}
      onDoubleClick={(event) => event.stopPropagation()}
      aria-label={tags?.length ? `Labels: ${tags.join(', ')}. Edit labels` : 'Add label'}
    >
      {tags?.length ? (
        <>
          {shown.map((tag) => <span key={tag} className="home-tag-chip"><span className="home-tag-chip__text">{tag}</span></span>)}
          {more > 0 ? <span className="home-tag-chip is-more">+{more}</span> : null}
        </>
      ) : (
        <><Icon name="tag" size={12} color="currentColor" />Add label</>
      )}
    </button>
  );
}

/* The side bar under Documents (desktop and tablet): All files, Shared by
   me, Shared with me with their counts, then the Tags group that folds
   like Drawboard's. */
export function HomeNavSection({ views, view, counts, tags, tagsKnown = true, tag, onView, onTag }) {
  const [tagsOpen, setTagsOpen] = useState(true);
  // `tag`: the picked label, or (KAL-907 round 4) the list of picked labels
  // when the Filter popover picked several.
  const picked = Array.isArray(tag) ? tag : (tag ? [tag] : []);
  const isPicked = (name) => picked.some((t) => t.toLowerCase() === String(name).toLowerCase());
  const anyPicked = picked.length > 0;
  return (
    <div className="home-nav-section" data-home-nav="">
      {views.map((key) => (
        <button
          key={key}
          type="button"
          className={`home-nav-item${view === key && !anyPicked ? ' active' : ''}`}
          aria-current={view === key && !anyPicked ? 'true' : undefined}
          onClick={() => onView(key)}
        >
          <span className="home-nav-item__label">{VIEW_LABEL[key]}</span>
          <ViewCount className="home-nav-item__count" value={counts[key]} />
        </button>
      ))}
      {tags ? (
        <>
          <button
            type="button"
            className="home-nav-group"
            aria-expanded={tagsOpen}
            onClick={() => setTagsOpen((open) => !open)}
          >
            {/* "Labels", as the column, the chips and "No labels yet" say:
                Tag is a device's name across the suite (CONTEXT.md). */}
            <Icon name={tagsOpen ? 'chevronDown' : 'chevronRight'} size={12} color="currentColor" />Labels
          </button>
          {/* #2398: the list folds with --motion-collapse (Expander). */}
          <Expander open={tagsOpen} className="home-nav-tags">
          {tags.length ? tags.map((row) => (
            <button
              key={row.tag}
              type="button"
              className={`home-nav-item is-tag${isPicked(row.tag) ? ' active' : ''}`}
              aria-current={isPicked(row.tag) ? 'true' : undefined}
              onClick={() => onTag(row.tag)}
            >
              <Icon name="tag" size={11} color="currentColor" />
              <span className="home-nav-item__label">{row.tag}</span>
              <span className="home-nav-item__count">{row.count}</span>
            </button>
          )) : tagsKnown
            ? <div className="home-nav-empty">No labels yet</div>
            // #2416: the labels are still loading: grey rows of a label row's
            // size, never "No labels yet" that real rows then push down.
            : (
              <div role="status" aria-label="Loading labels…" data-home-nav-tags-pending="">
                {[0, 1].map((i) => (
                  // A button, as the real rows are, so it takes their size
                  // (29px); never focusable, never clickable.
                  <button key={i} type="button" tabIndex={-1} className="home-nav-item is-tag is-pending" aria-hidden="true">
                    <Icon name="tag" size={11} color="currentColor" />
                    <span className="home-nav-item__label"><span className="home-nav-pending-bar" style={{ width: i ? '48%' : '64%' }} />{'\u00a0'}</span>
                  </button>
                ))}
              </div>
            )}
          </Expander>
        </>
      ) : null}
    </div>
  );
}

/* A view's count; while it is still loading (null) a grey placeholder of a
   digit's size stands in, never a 0 that turns into the real count (#2399). */
export function ViewCount({ className, value }) {
  if (value == null) return <span className={`${className} is-pending`} aria-hidden="true" data-count-pending="" />;
  return <span className={className}>{value}</span>;
}

/* The list-size button at the right of the header (Drawboard's view menu):
   Large list, Medium list, Compact list, Tiles. */
export function ListViewButton({ density, onChange, phone = false }) {
  const tip = useTooltip();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  return (
    <span className="home-view-button" ref={rootRef}>
      <DismissBarrier active={open} insideRefs={[rootRef]} onDismiss={() => setOpen(false)} menu />
      <button
        type="button"
        className={phone ? 'btn documents-mobile-filter home-view-button__trigger' : 'hub-icon-btn home-view-button__trigger'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="List view"
        data-home-view-button=""
        {...tip('List view')}
        onClick={() => setOpen((v) => !v)}
      >
        {/* Round 5 (audit S7): its own list glyph, not Select's listChecks. */}
        <Icon name={density === 'tiles' ? 'pages' : 'listRows'} size={14} color="currentColor" />
      </button>
      {/* Round 5 (audit S1): the menu fades out over the menu exit time
          (80 ms) as every Home menu does, where it used to vanish at once. */}
      <MotionPresence open={open} kind="menu">
      {open ? (
        <div className="hub-menu home-view-menu" role="menu" aria-label="List view">
          <MenuGlide />
          {LIST_DENSITIES.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="menuitemradio"
              aria-checked={density === key}
              className={`hub-menu__item${density === key ? ' active' : ''}`}
              onClick={() => { onChange(key); setOpen(false); }}
            >
              <span style={{ width: 14, display: 'inline-flex' }}>{density === key ? <Icon name="check" size={12} color="currentColor" /> : null}</span>
              {label}
            </button>
          ))}
        </div>
      ) : null}
      </MotionPresence>
    </span>
  );
}

/* Tiles: a card per document with its first page, the name and a line of
   detail. Click previews, double-click (or a tap) opens, right-click and ⋮
   give the row menu, like the list. */
export function HomeTiles({ docs, selectedIds, previewId, downloadDocument, metaFor, onClick, onDoubleClick, onContextMenu, onMore, tagsByDoc, onTags }) {
  const tip = useTooltip();
  return (
    <div className="home-tiles" data-home-tiles="">
      <RowsInTurn items={docs} render={(d) => {
        const selected = selectedIds.has(d.id) || d.id === previewId;
        const tags = tagsByDoc?.get(d.id) || [];
        return (
          <div
            key={d.id}
            data-document-id={d.id}
            data-glide={d.id}
            className={`home-tile${selected ? ' is-selected' : ''}`}
            data-held-menu=""
            onContextMenu={(event) => onContextMenu(event, d)}
          >
            <button
              type="button"
              className="home-tile__trigger"
              data-keyboard-control=""
              aria-label={d.name}
              aria-pressed={selected}
              onClick={(event) => onClick(event, d)}
              onDoubleClick={(event) => onDoubleClick(event, d)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); onDoubleClick(event, d); } }}
            >
              <span className="home-tile__thumb">
                <PdfPageThumb doc={d.raw} downloadDocument={downloadDocument} variant="preview" fill fallback={<PdfThumb height="100%" stamp="" />} />
              </span>
              <span className="home-tile__foot">
                <span className="home-tile__text">
                  <span className="home-tile__name">{d.name}</span>
                  <span className="home-tile__meta">{metaFor(d)}</span>
                  {onTags && tags.length ? (
                    <span className="home-tile__tags">{tags.slice(0, 3).map((tag) => <span key={tag} className="home-tag-chip"><span className="home-tag-chip__text">{tag}</span></span>)}</span>
                  ) : null}
                </span>
              </span>
            </button>
            <button
              type="button"
              aria-haspopup="menu"
              className="hub-icon-btn home-tile__more"
              aria-label="More" aria-description={d.name}
              {...tip('More')}
              onClick={(event) => onMore(event, d)}
              onDoubleClick={(event) => event.stopPropagation()}
            ><Icon name="more" size={14} /></button>
          </div>
        );
      }} />
    </div>
  );
}

/* KAL-907 round 4 (Dec 16): the Filter button and its popover. It sits on
   the count row between "N files" and Select, a 24 x 24 icon button with
   the 16 px filter glyph in --text-2 (Select's size and ink, round 5); with
   a filter on, the glyph turns --text-1
   and a 14 px pill beside it gives how many are on. The popover hangs under
   it, 300 px wide, in Survey's popover look (surface-2, 1 px border, radius
   8, the popover shadow, 12 px padding); Escape or a press outside closes
   it. Walkthru and Plot copy it size for size.

   sections: Show, Project, Labels, Edited, then `extra` (Survey's Review
   status and Sheet details where their flags are on), then Columns, then
   Clear filters. A section the app cannot fill is left out. */
function FilterSection({ id, title, hint, children }) {
  return (
    <section className="home-filter__section" data-home-filter-section={id} aria-labelledby={`home-filter-${id}`}>
      <h3 className="home-filter__heading" id={`home-filter-${id}`}>{title}</h3>
      {hint ? <p className="home-filter__hint">{hint}</p> : null}
      <div className="home-filter__body">{children}</div>
    </section>
  );
}

function FilterOption({ type, checked, disabled = false, label, hint, onChange, data }) {
  return (
    <label className={`home-filter__option${disabled ? ' is-disabled' : ''}`} {...data}>
      <input type={type} checked={checked} disabled={disabled} onChange={onChange} />
      <span className="home-filter__mark" aria-hidden="true">
        {checked ? (type === 'radio' ? <span className="home-filter__dot" /> : <Icon name="check" size={10} color="currentColor" />) : null}
      </span>
      <span className="home-filter__option-text">
        <span className="home-filter__option-label">{label}</span>
        {hint ? <span className="home-filter__option-hint">{hint}</span> : null}
      </span>
    </label>
  );
}

export function HomeFilterButton({
  activeCount = 0,
  views = [], view = 'all', onView,
  projects = null, pickedProjects = [], onToggleProject,
  labels = null, pickedLabels = [], onToggleLabel,
  edited = 'any', onEdited,
  extra = [],
  columns = null, shownColumns = [], onToggleColumn,
  onClear,
  label = 'Filter documents',
}) {
  const tip = useTooltip();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const buttonRef = useRef(null);
  const popRef = useRef(null);
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));
  };
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = buttonRef.current?.getBoundingClientRect();
      if (!r) return;
      const w = Math.min(300, window.innerWidth - 16);
      const top = r.bottom + 6;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      setPos({ top, left, maxHeight: Math.max(160, window.innerHeight - top - 8) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => {
      const first = popRef.current?.querySelector('input:not(:disabled), button:not(:disabled)');
      (first || popRef.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const on = activeCount > 0;
  const name = on ? `${label}, ${activeCount} on` : label;
  return (
    <span className="home-filter" data-home-filter="">
      <button
        ref={buttonRef}
        type="button"
        // section-icon-btn: Select's own hover and press (states.css
        // section 5: ink --text-1, glyph 108 %, no plate), with or without
        // the count pill; its size and colour come from homeLibrary.css.
        className={`section-icon-btn home-filter-btn${on ? ' is-on' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={name}
        data-home-filter-button=""
        {...tip('Filter', 'below')}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon name="filter" size={16} color="currentColor" />
        {on ? <span className="home-filter-btn__count" data-home-filter-count="">{activeCount}</span> : null}
      </button>
      {/* Round 5 (audit S1): the popover fades out over the menu exit time
          (80 ms, MotionPresence) as the label popover does, where it used to
          vanish at once. */}
      {typeof document !== 'undefined' ? createPortal(
        <>
          {open ? <DismissBarrier insideRefs={[popRef, buttonRef]} onDismiss={(event) => close(event?.type === 'keydown')} blurFieldOnEscape={false} /> : null}
          <MotionPresence open={open} kind="menu" closingProps={{ 'data-home-filter-popover': undefined }}>
          {open ? (
          <div
            ref={popRef}
            role="dialog"
            aria-label={label}
            tabIndex={-1}
            className="home-filter-popover slim-scroll"
            data-home-filter-popover=""
            style={pos ? { top: pos.top, left: pos.left, maxHeight: pos.maxHeight } : { top: -9999, left: -9999 }}
            onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}
          >
            {views.length > 1 ? (
              <FilterSection id="show" title="Show" hint={HOME_FILTER_TEXT.show}>
                {views.map(([key, text]) => (
                  <FilterOption key={key} type="radio" checked={view === key} label={text} onChange={() => onView(key)} data={{ 'data-home-filter-view': key }} />
                ))}
              </FilterSection>
            ) : null}
            {projects && projects.length ? (
              <FilterSection id="project" title="Project" hint={HOME_FILTER_TEXT.project}>
                {projects.map((p) => (
                  <FilterOption key={p.key} type="checkbox" checked={pickedProjects.includes(p.key)} label={p.name} onChange={() => onToggleProject(p.key)} data={{ 'data-home-filter-project': p.key }} />
                ))}
              </FilterSection>
            ) : null}
            {labels ? (
              <FilterSection id="labels" title="Labels" hint={HOME_FILTER_TEXT.labels}>
                {labels.length ? (
                  <div className="home-filter__chips" role="group" aria-label="Labels">
                    {labels.map((tag) => {
                      const picked = pickedLabels.some((t) => t.toLowerCase() === tag.toLowerCase());
                      return (
                        <button key={tag} type="button" aria-pressed={picked} className={`home-tag-chip is-toggle${picked ? ' is-on' : ''}`} data-home-filter-label={tag} onClick={() => onToggleLabel(tag)}><span className="home-tag-chip__text">{tag}</span></button>
                      );
                    })}
                  </div>
                ) : <p className="home-filter__empty">No labels yet</p>}
              </FilterSection>
            ) : null}
            {onEdited ? (
              <FilterSection id="edited" title="Edited" hint={HOME_FILTER_TEXT.edited}>
                {EDITED_RANGES.map(([key, text]) => (
                  <FilterOption key={key} type="radio" checked={edited === key} label={text} onChange={() => onEdited(key)} data={{ 'data-home-filter-edited': key }} />
                ))}
              </FilterSection>
            ) : null}
            {extra.map((section) => (
              <FilterSection key={section.id} id={section.id} title={section.title} hint={section.hint}>{section.node}</FilterSection>
            ))}
            {columns ? (
              <FilterSection id="columns" title="Columns" hint={HOME_FILTER_TEXT.columns}>
                {columns.map((c) => (
                  <FilterOption
                    key={c.key}
                    type="checkbox"
                    checked={c.always || shownColumns.includes(c.key)}
                    disabled={Boolean(c.always)}
                    label={c.label}
                    hint={c.hint}
                    onChange={() => onToggleColumn(c.key)}
                    data={{ 'data-home-filter-column': c.key }}
                  />
                ))}
              </FilterSection>
            ) : null}
            <div className="home-filter__foot">
              <button type="button" className="hub-btn hub-btn--tertiary home-filter__clear" disabled={!on} data-home-filter-clear="" onClick={onClear}>Clear filters</button>
            </div>
          </div>
          ) : null}
          </MotionPresence>
        </>,
        document.body,
      ) : null}
    </span>
  );
}
