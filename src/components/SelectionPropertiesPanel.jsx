// Nightly 'properties-panel': Drawboard PDF's "Expand menu" properties panel
// (checked live 2026-11-10, /mnt/project-files/drawboard-trial/deep/expand-panel.md).
//
//   - Opened from "Expand menu" on the selection quick bar; a 260 px card on
//     the right of the viewer, under the tool bar, that does not push the page.
//     It stays open across picks until Collapse. Desktop and tablet only:
//     Drawboard has no panel on a phone.
//   - Header: "N annotations selected", the kind (or "Mixed subjects"), and
//     who made it and when.
//   - Sections that fold: Transform (X Y / W H / R, page points from the
//     page's top-left), Selected colors, Stroke (colour, opacity, thickness;
//     pen ink has no thickness), Border styles (dash pattern, arrow ends),
//     Fill.
//   - Number boxes: Up / Down step 1 and apply at once; Enter commits and
//     hands focus back to the page; Tab and blur commit.
//   - Every change is the same write the tool bar makes (the published tool
//     bar API) or the page layer's own move / turn / resize, so it saves,
//     syncs and undoes like any other edit.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import { QuickColourDots } from './QuickStyleControls';
import { useSelectedItems, viewerBounds, watchViewerBounds } from './SelectionQuickBar.jsx';
import { isFeatureOn } from '../featureFlags.js';
import { typedFieldJustLeft } from '../utils/typingTarget.js';
import { showToast } from '../utils/toast.js';
import { getChromeInsets, publishChromeInset, subscribeChromeInsets } from '../utils/chromeInsets.js';
import { exitMs, prefersReducedMotion } from '../utils/motion.js';
import { useViewerSideOccluderRef } from '../utils/viewerSideOverlay.js';
import { holdViewersForLayoutMotion } from '../utils/viewerMotion.js';
import useStaysForExit from '../hooks/useStaysForExit.js';
import MotionPresence from './MotionPresence.jsx';
import { LINE_STYLE_SAMPLE_ICONS, lineStyleOptionsWith } from '../utils/lineStyleOptions.js';
import { ARROWHEAD_MENU_ORDER, ARROWHEAD_SHORT_LABELS } from './Callout/types.js';
import { LineEndingsPanel } from './LineEndingsPicker.jsx';
import { ARRANGE_SELECTION_EVENT } from '../utils/alignMarks.js';
import { getAnnotationRenderIdentity } from '../utils/annotationStorageIdentity.js';
import { authorLabel, markAuthorId, markCreatedAt, pdfAuthorNameOf } from '../utils/markupList.js';
import { MARK_SUBJECT_MAX, sharedMarkSubject } from '../utils/markSubject.js';
import { MARK_NOTE_MAX, sharedMarkNote } from '../utils/markNote.js';
import {
  setPropertiesDockElement,
  setPropertiesPanelOpen,
  setPropertiesPanelPinned,
  usePropertiesDockElement,
  usePropertiesPanelOpen,
  usePropertiesPanelPinned,
} from '../utils/propertiesPanelStore.js';
import { composeTextColor, splitTextColor } from '../utils/textColorOpacity.js';
import { FILL_QUICK_COLOURS, FILL_QUICK_COLOUR_NAMES, quickColoursForTool } from '../utils/quickStylePresets.js';
import { HATCH_PATTERNS } from '../utils/hatchFill.js';
import { PEN_TYPES } from '../utils/penTypes.js';
import {
  TRANSFORM_SELECTION_EVENT,
  formatPt,
  headerCountText,
  isPickLocked,
  kindLabel,
  kindOfObject,
  leaveBoxOnPressOutside,
  parseTyped,
  pickTakesPaint,
  planTypedMove,
  readTransform,
  colourKey,
  recolourableColoursOf,
  solidColour,
  shiftRead,
  wrapDegrees,
} from '../utils/selectionProperties.js';
import './SelectionPropertiesPanel.css';

// The copy that plays the exit is found by nothing: e2e and the page code
// look the panel up by these.
const LEAVING_PROPS = Object.freeze({
  'data-properties-panel': undefined,
  'data-properties-panel-docked': undefined,
});

// A box in the copy that is playing the panel's exit (MotionPresence: inert,
// data-motion-state="closing"). The panel closed under the person (the mark
// deleted elsewhere, the pick cleared), so a blur or a pending pause-save
// there must not write to a mark that is no longer picked. Before the exit
// glide the box unmounted and saved nothing; it still saves nothing.
const inLeavingPanel = (el) => Boolean(el?.closest?.('[inert], [data-motion-state="closing"]'));

const THICKNESS_TICKS = [1, 2, 3, 6, 10, 50];
const OPACITY_TICKS = [25, 50, 75, 100];
// Drawboard's Text section: Size slider ticks, as measured 2026-11-10.
const TEXT_SIZE_TICKS = [10, 12, 16, 20, 42, 64];

// The id the page layer broadcasts for a picked mark (data-annotation-id).
const objectId = (object) => String(getAnnotationRenderIdentity(object).annotationId ?? '');

function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** A Drawboard number box: commit on Enter (focus to the page), Tab, blur; Up / Down step 1 at once. */
function NumberBox({ label, value, placeholder, disabled, onCommit, step = 1, unit }) {
  const ref = useRef(null);
  const editingRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  useEffect(() => {
    if (!editingRef.current && ref.current) ref.current.value = value ?? '';
  }, [value]);
  // A typed value the mark can't take (W -5, X past the page edge) may leave
  // `value` as it was, so nothing above redraws the box: read it back.
  const readBackRef = useRef(0);
  useEffect(() => () => clearTimeout(readBackRef.current), []);
  const readBack = () => {
    clearTimeout(readBackRef.current);
    readBackRef.current = setTimeout(() => {
      if (!editingRef.current && ref.current) ref.current.value = valueRef.current ?? '';
    }, 120);
  };
  const commit = () => {
    editingRef.current = false;
    if (inLeavingPanel(ref.current)) return;
    const typed = parseTyped(ref.current?.value);
    if (typed == null) {
      if (ref.current) ref.current.value = value ?? '';
      return;
    }
    onCommit(typed);
    readBack();
  };
  return (
    <label className="props-panel__field">
      <span className="props-panel__field-label">{label}</span>
      <input
        ref={ref}
        className="props-panel__number"
        type="text"
        inputMode="decimal"
        aria-label={label}
        defaultValue={value ?? ''}
        placeholder={placeholder}
        disabled={disabled}
        data-props-field={label}
        onFocus={() => { editingRef.current = true; }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            editingRef.current = false;
            event.currentTarget.value = value ?? '';
            event.currentTarget.blur();
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const base = parseTyped(event.currentTarget.value) ?? parseTyped(value) ?? 0;
            const next = base + (event.key === 'ArrowUp' ? step : -step);
            event.currentTarget.value = formatPt(next);
            onCommit(next);
          }
        }}
      />
      {unit ? <span className="props-panel__unit" aria-hidden="true">{unit}</span> : null}
    </label>
  );
}

/**
 * Nightly 'mark-subject': the pick's own subject. Commit on Enter or blur;
 * Escape puts back what was there. Blank means "use the kind's name".
 */
function SubjectBox({ value, mixed, placeholder, disabled, onCommit }) {
  const ref = useRef(null);
  const editingRef = useRef(false);
  useEffect(() => {
    if (!editingRef.current && ref.current) ref.current.value = value ?? '';
  }, [value]);
  const commit = () => {
    if (!editingRef.current) return;
    editingRef.current = false;
    if (inLeavingPanel(ref.current)) return;
    const typed = ref.current?.value ?? '';
    // A mixed pick left blank keeps each mark's own subject.
    if (mixed && !typed.trim()) return;
    if (typed !== (value ?? '')) onCommit(typed);
  };
  return (
    <label className="props-panel__field props-panel__subject">
      <span className="props-panel__field-label">Subject</span>
      <input
        ref={ref}
        className="props-panel__number"
        type="text"
        aria-label="Subject"
        maxLength={MARK_SUBJECT_MAX}
        defaultValue={value ?? ''}
        placeholder={mixed ? 'Mixed' : placeholder}
        disabled={disabled}
        data-props-subject
        onFocus={() => { editingRef.current = true; }}
        onBlur={commit}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            editingRef.current = false;
            event.currentTarget.value = value ?? '';
            event.currentTarget.blur();
          }
        }}
      />
    </label>
  );
}

/**
 * Nightly 'mark-note' (KAL-721): the pick's note, several lines. Commit on
 * blur or Ctrl / Cmd + Enter; Enter starts a new line; Escape puts back what
 * was there.
 */
// r5b #10 (2026-11-24): a note typed and never clicked out of was lost on a
// reload, and the other person saw nothing until the blur. It now also saves
// after a short pause in typing.
const NOTE_SAVE_PAUSE_MS = 700;

function NoteBox({ value, mixed, disabled, onCommit }) {
  const ref = useRef(null);
  const editingRef = useRef(false);
  const savedRef = useRef(value ?? '');
  const timerRef = useRef(null);
  const startRef = useRef(value ?? '');
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  useEffect(() => {
    savedRef.current = value ?? '';
    if (!editingRef.current && ref.current) ref.current.value = value ?? '';
  }, [value]);
  useEffect(() => () => clearTimeout(timerRef.current), []);
  const save = () => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    if (inLeavingPanel(ref.current)) { editingRef.current = false; return; }
    const typed = ref.current?.value ?? '';
    // A mixed pick left blank keeps each mark's own note.
    if (mixed && !typed.trim()) return;
    if (typed !== savedRef.current) {
      savedRef.current = typed;
      onCommitRef.current(typed);
    }
  };
  const commit = () => {
    if (!editingRef.current) return;
    editingRef.current = false;
    save();
  };
  return (
    <textarea
      ref={ref}
      className="props-panel__number props-panel__note"
      aria-label="Note"
      rows={3}
      maxLength={MARK_NOTE_MAX}
      defaultValue={value ?? ''}
      placeholder={mixed ? 'Mixed' : 'Add a note'}
      disabled={disabled}
      data-props-note
      onFocus={() => { editingRef.current = true; startRef.current = savedRef.current; }}
      onInput={() => {
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => { if (editingRef.current) save(); }, NOTE_SAVE_PAUSE_MS);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          // Back to the note as it was when the box was entered, taking back
          // any pause-saves made since.
          clearTimeout(timerRef.current);
          editingRef.current = false;
          event.currentTarget.value = startRef.current;
          if (savedRef.current !== startRef.current) {
            savedRef.current = startRef.current;
            onCommitRef.current(startRef.current);
          }
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function Section({ title, children, id }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="props-panel__section" data-props-section={id}>
      <button
        type="button"
        className="props-panel__section-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{title}</span>
        <Icon name="chevronDown" size={14} color="currentColor" style={{ transform: open ? 'none' : 'rotate(-90deg)' }} />
      </button>
      {open && <div className="props-panel__section-body">{children}</div>}
    </section>
  );
}

function SliderRow({ label, word = label, value, ticks, min, max, unit, onPreview, onCommit, mixed }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? (Number.isFinite(Number(value)) ? Number(value) : min);
  const ticksId = `props-ticks-${label.replace(/\s+/g, '-')}`;
  // One drag = one commit = one undo step (tester report #1627). The value
  // is committed on the input's native change event too (a release off the
  // slider, a typed or scripted value), not only on pointer or key up, so a
  // drag never ends as previews alone; the ref keeps a release from
  // committing twice.
  const inputRef = useRef(null);
  const draftRef = useRef(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  // The committed value stays on the slider until the mark answers with it.
  // Falling back to the old value for that moment lost quick key presses:
  // eight arrows on Size moved it five.
  const [commits, setCommits] = useState(0);
  const commitDraft = useCallback(() => {
    const v = draftRef.current;
    if (v == null) return;
    draftRef.current = null;
    commitRef.current?.(v);
    setCommits((n) => n + 1);
  }, []);
  useEffect(() => {
    if (draft == null || draftRef.current != null) return undefined;
    if (Number(value) === draft) {
      setDraft(null);
      return undefined;
    }
    const giveUp = setTimeout(() => setDraft(null), 400); // a mark that kept its own value
    return () => clearTimeout(giveUp);
  }, [commits, draft, value]);
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return undefined;
    el.addEventListener('change', commitDraft);
    return () => el.removeEventListener('change', commitDraft);
  }, [commitDraft]);
  return (
    <div className="props-panel__slider-row">
      <span className="props-panel__row-label">{word}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={shown}
        aria-label={label}
        list={ticksId}
        ref={inputRef}
        onChange={(event) => { const v = Number(event.target.value); draftRef.current = v; setDraft(v); onPreview(v); }}
        onPointerUp={commitDraft}
        onKeyUp={commitDraft}
      />
      <datalist id={ticksId}>{ticks.map((t) => <option key={t} value={t} />)}</datalist>
      <span className="props-panel__value" data-props-value={label}>{mixed && draft == null ? 'Mixed' : `${Math.round(shown)}${unit}`}</span>
    </div>
  );
}

export default function SelectionPropertiesPanel({
  enabled,
  phone,
  api,
  paint,
  onOpenColourPicker,
  annotationsByPage,
  viewerId,
  documentId = null,
  tip,
  textFormat,
}) {
  const flagOn = useMemo(() => isFeatureOn('properties-panel'), []);
  const subjectOn = useMemo(() => isFeatureOn('mark-subject'), []);
  const noteOn = useMemo(() => isFeatureOn('mark-note'), []);
  const items = useSelectedItems();
  const open = usePropertiesPanelOpen();
  const pinned = usePropertiesPanelPinned();
  const dockEl = usePropertiesDockElement();
  const [frame, setFrame] = useState(null);
  // The "Selected colors" swatch whose colour row is open.
  const [recolourFrom, setRecolourFrom] = useState(null);
  const chromeTip = tip || (() => ({}));
  // The document's people, so a mark's maker reads by name here as on the
  // selection bar (r5b #12, 2026-11-24: the bar said "Cal Tester", this said
  // "Someone"). Same lookup the bar makes.
  const [people, setPeople] = useState([]);
  const wantsPeople = Boolean(enabled && open && documentId);
  useEffect(() => {
    if (!wantsPeople) return undefined;
    let live = true;
    Promise.all([import('../services/markComments.js'), import('../supabaseClient')])
      .then(([{ listCommentPeople }, { supabase }]) => listCommentPeople(supabase, documentId))
      .then((list) => { if (live) setPeople(Array.isArray(list) ? list : []); })
      .catch(() => { /* "Someone" stands in */ });
    return () => { live = false; };
  }, [wantsPeople, documentId]);
  const peopleById = useMemo(() => new Map(people.map((p) => [String(p.id), p])), [people]);

  const picked = useMemo(() => {
    const list = Array.isArray(items) ? items : [];
    const pages = new Set(list.map((item) => item.pageNumber));
    const objects = [];
    const kinds = [];
    const marks = []; // a callout as its page object, for its lock
    for (const item of list) {
      const objs = annotationsByPage?.[item.pageNumber]?.objects || [];
      const object = item.typeKey === 'callout' || item.typeKey === 'surveyMarker'
        ? null
        : objs.find((o) => objectId(o) === String(item.id)) || null;
      if (object) objects.push(object);
      marks.push(item.typeKey === 'callout'
        ? objs.find((o) => o?.data?.type === 'callout' && String(o.data.id) === String(item.id))
        : object);
      kinds.push(kindOfObject(object, item.typeKey));
    }
    return { list, objects, kinds, locked: isPickLocked(marks), pageNumber: pages.size === 1 ? [...pages][0] : null };
  }, [annotationsByPage, items]);

  // Someone else deleted the mark being edited here (r5b #21, 2026-11-24): the
  // panel used to close without a word. The last picked marks are kept after
  // the pick clears, because the pick and the page can change in either order.
  const lastPickedRef = useRef([]);
  useEffect(() => {
    const before = lastPickedRef.current;
    const now = picked.objects.map((o) => ({ id: objectId(o), page: picked.list.find((item) => String(item.id) === objectId(o))?.pageNumber }));
    if (now.length > 0) lastPickedRef.current = now;
    if (before.length === 0 || !annotationsByPage) return;
    const gone = before.filter(({ id, page }) => page != null
      && !now.some((n) => n.id === id)
      && !(annotationsByPage?.[page]?.objects || []).some((o) => objectId(o) === id));
    if (gone.length === 0) return;
    lastPickedRef.current = lastPickedRef.current.filter(({ id }) => !gone.some((g) => g.id === id));
    if (!typedFieldJustLeft()) return;
    showToast(gone.length === 1 ? 'Someone else deleted the mark you were editing.' : 'Someone else deleted the marks you were editing.', 'info');
  }, [annotationsByPage, picked]);

  // Pinned, it docks beside the viewer and stays up with nothing picked.
  const docked = Boolean(flagOn && enabled && !phone && pinned && dockEl);
  const active = docked || (flagOn && enabled && !phone && open && picked.list.length > 0);

  // r5b #13: the page notice (StorageFailureBanner) ends at this panel, so
  // its Retry and close stay in reach: 260px docked, 260 + its 10px gap floating.
  useEffect(() => {
    if (!active) return undefined;
    publishChromeInset('rightPanel', docked ? '260px' : '270px');
    return () => publishChromeInset('rightPanel', null);
  }, [active, docked]);

  // A box commits as it loses focus, and a press on the page picks before the
  // focus moves: typed words went to the newly picked mark. So a press outside
  // the panel leaves the box first.
  useEffect(() => {
    if (!active) return undefined;
    const leaveBox = (event) => leaveBoxOnPressOutside(event, '.props-panel');
    window.addEventListener('pointerdown', leaveBox, true);
    return () => window.removeEventListener('pointerdown', leaveBox, true);
  }, [active]);

  // Sit on the right of the viewer, under the tool bar. Measured before paint,
  // so a panel just unpinned (no frame yet this session) never blinks out.
  useLayoutEffect(() => {
    if (!active || docked) return undefined;
    const place = () => {
      // The on-screen viewer (a tab behind keeps its own), under the tool bars.
      const b = viewerBounds(false);
      // Beside the Survey panel while it is open, never over its rows.
      const rail = parseFloat(getChromeInsets().right) || 0;
      setFrame({ top: b.top + 10, right: Math.max(0, window.innerWidth - b.right, rail) + 10, bottom: Math.max(10, window.innerHeight - b.bottom + 10) });
    };
    const unwatch = watchViewerBounds(place);
    const unsubscribe = subscribeChromeInsets(place);
    return () => { unwatch(); unsubscribe(); };
  }, [active, docked]);

  // Callouts and Survey Markers are boxes in the page layer, not page objects,
  // so their place is read from the drawn layer. A drag, an undo or another
  // screen's move redraws them without changing the pick, so watch the
  // layers they sit in and read again after each redraw (tester #1717: X/Y
  // kept the moved place after an undo, and the old place after a drag).
  const [layerTick, setLayerTick] = useState(0);
  const boxPages = useMemo(() => [...new Set(picked.list
    .filter((item) => item.typeKey === 'callout' || item.typeKey === 'surveyMarker')
    .map((item) => item.pageNumber))], [picked.list]);
  useEffect(() => {
    if (!active || boxPages.length === 0 || typeof MutationObserver !== 'function') return undefined;
    let frameId = 0;
    const bump = () => {
      if (frameId) return;
      frameId = requestAnimationFrame(() => { frameId = 0; setLayerTick((n) => n + 1); });
    };
    const observer = new MutationObserver(bump);
    for (const page of boxPages) {
      const svg = document.querySelector(`svg[data-svg-annotation-layer="${page}"]`);
      if (svg) observer.observe(svg, { attributes: true, childList: true, subtree: true });
    }
    bump();
    return () => { observer.disconnect(); if (frameId) cancelAnimationFrame(frameId); };
  }, [active, boxPages, annotationsByPage]);
  const extraBoxes = useMemo(() => {
    if (!active) return [];
    return picked.list
      .filter((item) => item.typeKey === 'callout' || item.typeKey === 'surveyMarker')
      .map((item) => {
        const svg = document.querySelector(`svg[data-svg-annotation-layer="${item.pageNumber}"]`);
        const attr = item.typeKey === 'callout' ? 'data-callout-id' : 'data-survey-marker-id';
        const el = svg?.querySelector(`[${attr}="${CSS.escape(String(item.id))}"]`);
        const toPage = svg?.getScreenCTM?.()?.inverse?.();
        const r = el?.getBoundingClientRect?.();
        if (!toPage || !r) return null;
        const a = new DOMPoint(r.left, r.top).matrixTransform(toPage);
        const b = new DOMPoint(r.right, r.bottom).matrixTransform(toPage);
        return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
      })
      .filter(Boolean);
    // layerTick: read again after the layer redraws (see above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, picked.list, layerTick]);

  const transform = useMemo(
    () => (active ? readTransform(picked.objects, extraBoxes) : null),
    [active, extraBoxes, picked.objects],
  );

  // Moves sent since `transform` was last read. Arrow steps and the blur
  // after them all measure from here, so a step the page has taken but the
  // panel has not read back yet is not sent again.
  const sentMoveRef = useRef({ read: null, dx: 0, dy: 0 });
  if (sentMoveRef.current.read !== transform) sentMoveRef.current = { read: transform, dx: 0, dy: 0 };
  const commitMove = useCallback((field, value) => {
    const sent = sentMoveRef.current;
    const move = planTypedMove(shiftRead(transform, sent), field, value);
    if (!move || picked.pageNumber == null) return;
    if (sent.read === transform) { sent.dx += move.dx; sent.dy += move.dy; }
    window.dispatchEvent(new CustomEvent(ARRANGE_SELECTION_EVENT, { detail: { pageNumber: picked.pageNumber, op: 'move', ...move } }));
  }, [picked.pageNumber, transform]);

  const commitSize = useCallback((field, value) => {
    if (!transform?.sizable || picked.pageNumber == null) return;
    window.dispatchEvent(new CustomEvent(TRANSFORM_SELECTION_EVENT, { detail: { pageNumber: picked.pageNumber, op: 'size', field, value } }));
  }, [picked.pageNumber, transform]);

  const commitTurn = useCallback((value) => {
    const angle = wrapDegrees(value);
    if (angle == null || !transform?.turnable || picked.pageNumber == null) return;
    window.dispatchEvent(new CustomEvent(TRANSFORM_SELECTION_EVENT, { detail: { pageNumber: picked.pageNumber, op: 'turn', angle } }));
  }, [picked.pageNumber, transform]);

  // Owner 2026-12-02 ("nothing should get pushed or shoved abruptly"): the
  // panel comes and goes with a glide, never in one frame. Two presences, one
  // per place, so pinning or unpinning a shown panel lets the card leave
  // while the docked panel arrives (and back): the floating card slides 8px
  // in from the right as it fades in; the docked one slides out from under the
  // right rail. Both leave the way they came, a little faster
  // (SelectionPropertiesPanel.css). Reduced motion: both instant.
  const presences = (aside) => (
    <>
      {dockEl ? createPortal(
        <MotionPresence open={Boolean(aside && docked)} kind="panel" closingProps={LEAVING_PROPS}>
          {aside && docked ? aside : null}
        </MotionPresence>,
        dockEl,
      ) : null}
      {typeof document !== 'undefined' ? createPortal(
        <MotionPresence open={Boolean(aside && !docked)} kind="panel" closingProps={LEAVING_PROPS}>
          {aside && !docked ? aside : null}
        </MotionPresence>,
        document.body,
      ) : null}
    </>
  );

  // Home or a phone layout: the panel goes at once, as the viewer does. Its
  // exit would play over the home screen or the phone viewer.
  if (!enabled || phone) return null;
  if (!active || (!docked && !frame) || typeof document === 'undefined') return presences(null);

  // Nightly 'mark-subject': only page marks carry one (a callout or Survey
  // Marker in the pick hides the box), all on one page.
  const subjectShown = subjectOn && picked.objects.length > 0 && picked.objects.length === picked.list.length;
  const subject = subjectShown ? sharedMarkSubject(picked.objects) : '';
  const commitSubject = (text) => {
    if (picked.pageNumber == null) return;
    window.dispatchEvent(new CustomEvent(TRANSFORM_SELECTION_EVENT, { detail: { pageNumber: picked.pageNumber, op: 'subject', text } }));
  };
  // Nightly 'mark-note': page marks only, as the subject.
  const noteShown = noteOn && picked.objects.length > 0 && picked.objects.length === picked.list.length;
  const note = noteShown ? sharedMarkNote(picked.objects) : '';
  const commitNote = (text) => {
    if (picked.pageNumber == null) return;
    window.dispatchEvent(new CustomEvent(TRANSFORM_SELECTION_EVENT, { detail: { pageNumber: picked.pageNumber, op: 'note', text } }));
  };

  // "Selected colors": a swatch opens a row of colours; a pick recolours
  // every use of that colour in the pick.
  const recolour = (from, to) => {
    setRecolourFrom(null);
    if (picked.pageNumber == null) return;
    window.dispatchEvent(new CustomEvent(TRANSFORM_SELECTION_EVENT, { detail: { pageNumber: picked.pageNumber, op: 'recolour', from, to } }));
  };

  // A group pick publishes what every member can take; one mark goes by its
  // kind, as the tool bar's own pills do.
  const tool = api?.contextTool;
  const caps = (pickTakesPaint(picked.kinds) ? api?.selectionCapabilities : { stroke: false }) || {
    stroke: true,
    width: tool !== 'counter',
    lineStyle: ['arrow', 'line', 'rect', 'ellipse', 'polygon', 'polyline', 'text', 'callout'].includes(tool),
    arrowheads: tool === 'arrow' || tool === 'line',
    fill: ['rect', 'ellipse', 'polygon', 'cloud', 'text', 'callout', 'counter'].includes(tool),
  };
  // A Counter has a pin and the number on it, not a line and a fill (KAL-1065).
  const countPaint = tool === 'counter' && caps.fill && Boolean(paint?.number);
  const mixed = api?.selectionMixed || {};
  // Another pick starts its sliders fresh: a value just set on the last mark never shows on this one.
  const pickKey = picked.list.map((item) => `${item.pageNumber}:${item.typeKey}:${item.id}`).join(' ');
  // Nightly 'line-endings': the pictures with Start | End, for one line or for
  // the lines in a bigger pick.
  const endsGrid = isFeatureOn('line-endings') && Boolean(api?.selectedLineEnds) && (caps.arrowheads || picked.list.length > 1);
  const onlyInk = picked.kinds.length > 0 && picked.kinds.every((k) => k === 'pen' || k === 'highlighter');
  const single = picked.list.length === 1 ? picked.objects[0] : null;
  // A callout is listed on its page as a drawn group: who and when are read there.
  const lone = picked.list.length === 1 ? picked.list[0] : null;
  const about = single || (lone?.typeKey === 'callout'
    ? (annotationsByPage?.[lone.pageNumber]?.objects || []).find((o) => o?.data?.type === 'callout' && String(o.data.id) === String(lone.id))
    : null) || null;
  const author = about ? authorLabel(markAuthorId(about, viewerId), { viewerId, peopleById, pdfName: pdfAuthorNameOf(about) }) : null;
  const created = about ? formatDate(markCreatedAt(about)) : '';
  const colours = [...new Map(picked.objects.flatMap(recolourableColoursOf).map((c) => [colourKey(c), c])).values()].slice(0, 12);
  const styleValue = (api?.lineBorderStyle === 'cloud' && !api?.supportsCloudStyle) ? 'solid' : (api?.lineBorderStyle || 'solid');
  const textParts = splitTextColor(textFormat?.state?.fontColor);
  const fillNone = Boolean(paint?.fill) && !mixed.fillOpacity && paint.fill.opacity <= 0;
  // "No fill" changes only the opacity, so a pick of mixed fill colours keeps
  // them (Bugbot on #1387). A shape keeps one side visible, as the dots do.
  const clearFill = () => {
    if (paint?.shapeOneVisibleRule && (api?.strokeOpacity ?? 100) <= 0) api?.handleStrokeOpacityChange?.(100);
    api?.handleFillOpacityChange?.(0);
  };
  const textSize = Number(textFormat?.state?.fontSize) || 16;
  const setWidth = (width) => {
    api?.handleStrokeWidthInputChange?.({ target: { value: String(width) } });
    api?.handleStrokeWidthInputBlur?.({ currentTarget: { value: String(width) } });
  };

  return presences(
    <aside
      className={`props-panel props-panel--glides${docked ? ' props-panel--docked' : ''}`}
      data-properties-panel="true"
      data-properties-panel-docked={docked ? 'true' : undefined}
      aria-label="Properties"
      style={docked ? undefined : { top: frame.top, right: frame.right, bottom: frame.bottom }}
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <header className="props-panel__header">
        <div className="props-panel__heading">
          {/* Drawboard: a pinned panel with nothing picked is titled "Select". */}
          <div className="props-panel__count" data-props-count>{picked.list.length ? headerCountText(picked.list.length) : 'Select'}</div>
          {picked.list.length > 0 && <div className="props-panel__kind" data-props-kind>{kindLabel(picked.kinds)}</div>}
          {about && <div className="props-panel__meta">{[author, created].filter(Boolean).join(' · ')}</div>}
        </div>
        {!pinned && (
          <button
            type="button"
            className="props-panel__icon-button"
            aria-label="Collapse menu"
            {...chromeTip('Collapse menu', 'below')}
            onClick={() => setPropertiesPanelOpen(false)}
          >
            <Icon name="panelRight" size={16} color="currentColor" />
          </button>
        )}
        <button
          type="button"
          className={`props-panel__icon-button${pinned ? ' is-pinned' : ''}`}
          aria-label={pinned ? 'Unpin side panel' : 'Pin to side panel'}
          aria-pressed={pinned}
          data-props-pin
          {...chromeTip(pinned ? 'Unpin side panel' : 'Pin to side panel', 'below')}
          onClick={() => setPropertiesPanelPinned(!pinned)}
        >
          <Icon name="pushPin" size={16} color="currentColor" />
        </button>
      </header>
      {picked.list.length === 0 ? (
        <div className="props-panel__body props-panel__empty" data-props-empty>Pick a mark to see its settings here.</div>
      ) : (
      <fieldset className="props-panel__body props-panel__fields" disabled={picked.locked}>
        {picked.locked && (
          <div className="props-panel__locked" data-props-locked>
            {picked.list.length === 1 ? 'This mark is locked. Unlock it to change it.' : 'These marks are locked. Unlock them to change them.'}
          </div>
        )}
        {subjectShown && (
          <Section title="Subject" id="subject">
            <SubjectBox
              value={subject ?? ''}
              mixed={subject == null}
              placeholder={kindLabel(picked.kinds)}
              disabled={picked.pageNumber == null}
              onCommit={commitSubject}
            />
          </Section>
        )}
        {noteShown && (
          <Section title="Note" id="note">
            <NoteBox
              value={note ?? ''}
              mixed={note == null}
              disabled={picked.pageNumber == null}
              onCommit={commitNote}
            />
          </Section>
        )}
        {transform && (
          <Section title="Transform" id="transform">
            <div className="props-panel__grid">
              <NumberBox label="X" unit="pt" value={formatPt(transform.x)} disabled={picked.pageNumber == null} onCommit={(v) => commitMove('x', v)} />
              <NumberBox label="Y" unit="pt" value={formatPt(transform.y)} disabled={picked.pageNumber == null} onCommit={(v) => commitMove('y', v)} />
              <NumberBox label="W" unit="pt" value={formatPt(transform.w)} disabled={!transform.sizable} onCommit={(v) => commitSize('w', v)} />
              <NumberBox label="H" unit="pt" value={formatPt(transform.h)} disabled={!transform.sizable} onCommit={(v) => commitSize('h', v)} />
              <NumberBox
                label="R"
                unit="°"
                value={transform.rMixed ? '' : formatPt(transform.r)}
                placeholder={transform.rMixed ? 'Mixed' : undefined}
                disabled={!transform.turnable}
                onCommit={commitTurn}
              />
            </div>
          </Section>
        )}
        {colours.length > 0 && (
          <Section title="Selected colors" id="colours">
            <div className="props-panel__colours">
              {colours.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`props-panel__colour${recolourFrom === c ? ' is-current' : ''}`}
                  style={{ background: solidColour(c) }}
                  data-props-colour={c}
                  aria-label={`Recolor ${c}`}
                  aria-expanded={recolourFrom === c}
                  disabled={picked.pageNumber == null}
                  {...chromeTip('Change this color everywhere in the selection', 'below')}
                  onClick={() => setRecolourFrom((cur) => (cur === c ? null : c))}
                />
              ))}
            </div>
            {recolourFrom && colours.includes(recolourFrom) && (
              <div className="props-panel__row props-panel__recolour" data-props-recolour={recolourFrom}>
                <span className="props-panel__row-label">To</span>
                <QuickColourDots {...quickColoursForTool(api?.quickColourTool || tool, isFeatureOn('tool-quick-colours'))} value={recolourFrom} onPick={(hex) => recolour(recolourFrom, hex)} />
              </div>
            )}
          </Section>
        )}
        {countPaint && (
          <>
            <Section title="Pin" id="pin">
              <div className="props-panel__row" data-annotation-color-trigger>
                <span className="props-panel__row-label">Color</span>
                <QuickColourDots
                  {...quickColoursForTool(tool, isFeatureOn('tool-quick-colours'))}
                  value={paint.quick.color}
                  onPick={(hex) => paint.quick.apply(hex, paint.quick.opacity)}
                  onOpenPicker={onOpenColourPicker}
                />
              </div>
              <SliderRow
                key={`Pin opacity ${pickKey}`}
                label="Opacity"
                value={api?.fillOpacity}
                ticks={OPACITY_TICKS}
                min={0}
                max={100}
                unit="%"
                onPreview={(v) => api?.handleFillOpacityChange?.(v, { phase: 'preview' })}
                onCommit={(v) => api?.handleFillOpacityChange?.(v, { phase: 'commit' })}
              />
            </Section>
            <Section title="Number" id="number">
              <div className="props-panel__row">
                <span className="props-panel__row-label">Color</span>
                <QuickColourDots
                  value={paint.number.color}
                  colours={FILL_QUICK_COLOURS}
                  names={FILL_QUICK_COLOUR_NAMES}
                  onPick={(hex) => paint.number.apply(hex, 1)}
                />
              </div>
            </Section>
          </>
        )}
        {!countPaint && caps.stroke !== false && paint && (
          <Section title="Stroke" id="stroke">
            <div className="props-panel__row" data-annotation-color-trigger>
              <span className="props-panel__row-label">Color</span>
              {/* The mark's own three colours, as on the bar and the settings row. */}
              <QuickColourDots
                {...quickColoursForTool(api?.quickColourTool || tool, isFeatureOn('tool-quick-colours'))}
                value={mixed.strokeColor ? null : paint.quick.color}
                customActive={mixed.strokeColor ? false : undefined}
                onPick={(hex) => paint.quick.apply(hex, paint.quick.opacity)}
                onOpenPicker={onOpenColourPicker}
              />
            </div>
            <SliderRow
              key={`Opacity ${pickKey}`}
              label="Opacity"
              value={api?.strokeOpacity}
              mixed={Boolean(mixed.strokeOpacity)}
              ticks={OPACITY_TICKS}
              min={0}
              max={100}
              unit="%"
              onPreview={(v) => api?.handleStrokeOpacityChange?.(v, { phase: 'preview' })}
              onCommit={(v) => api?.handleStrokeOpacityChange?.(v, { phase: 'commit' })}
            />
            {api?.selectedPenType && typeof api?.setSelectedPenType === 'function' && (
              // Nightly 'pen-types' (tester report #1619): change the pen of
              // strokes already drawn, as the bar's pen pill does for new ones.
              <div className="props-panel__row" role="radiogroup" aria-label="Pen type" data-props-pen-type>
                <span className="props-panel__row-label">Pen</span>
                <div className="props-panel__chips">
                  {PEN_TYPES.map((type) => {
                    const current = api.selectedPenType.type === type.id;
                    return (
                      <button
                        key={type.id}
                        type="button"
                        role="radio"
                        className={`props-panel__chip${current ? ' is-current' : ''}`}
                        aria-checked={current}
                        data-props-pen-type={type.id}
                        {...chromeTip(`${type.label}: ${type.sub}`, 'below')}
                        onClick={() => { if (!current) api.setSelectedPenType(type.id); }}
                      >
                        {type.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {caps.width !== false && !onlyInk && (
              <div className="props-panel__row" role="group" aria-label="Thickness">
                <span className="props-panel__row-label">Thickness</span>
                <div className="props-panel__chips">
                  {THICKNESS_TICKS.map((w) => {
                    const current = !mixed.width && Number(api?.strokeWidthInputValue) === w;
                    return (
                      <button key={w} type="button" className={`props-panel__chip${current ? ' is-current' : ''}`} aria-pressed={current} aria-label={`Thickness ${w} pt`} onClick={() => setWidth(w)}>
                        {w}
                      </button>
                    );
                  })}
                </div>
                <span className="props-panel__value" data-props-value="Thickness">{mixed.width ? 'Mixed' : `${api?.strokeWidthInputValue ?? ''} pt`}</span>
              </div>
            )}
          </Section>
        )}
        {(caps.lineStyle || caps.arrowheads || endsGrid) && (
          <Section title="Border styles" id="border">
            {caps.lineStyle && (
              <div className="props-panel__tiles" role="group" aria-label="Dash pattern">
                {lineStyleOptionsWith(isFeatureOn('line-dashes') && api?.contextTool !== 'callout')
                  .filter((option) => option.value !== 'cloud' || api?.supportsCloudStyle)
                  .map((option) => {
                    const current = !mixed.lineStyle && option.value === styleValue;
                    return (
                      <button key={option.value} type="button" className={`props-panel__tile${current ? ' is-current' : ''}`} aria-pressed={current} aria-label={option.label} {...chromeTip(option.label, 'below')} onClick={() => api?.setLineBorderStyle?.(option.value)}>
                        <Icon name={LINE_STYLE_SAMPLE_ICONS[option.value]} size={24} color="currentColor" />
                      </button>
                    );
                  })}
              </div>
            )}
            {endsGrid && (
              // Nightly 'line-endings': Drawboard's Start | End grid of ten.
              <LineEndingsPanel api={api} tool={api?.contextTool} tip={chromeTip} compact />
            )}
            {caps.arrowheads && !endsGrid && (
              <>
                <div className="props-panel__row-label props-panel__sub">Endings</div>
                <div className="props-panel__tiles" role="group" aria-label="Arrow end">
                  {ARROWHEAD_MENU_ORDER.map((head) => {
                    const current = api?.arrowheadStyle === head;
                    return (
                      <button key={head} type="button" className={`props-panel__tile props-panel__tile--word${current ? ' is-current' : ''}`} aria-pressed={current} onClick={() => api?.setArrowheadStyle?.(head)}>
                        {ARROWHEAD_SHORT_LABELS[head] || head}
                      </button>
                    );
                  })}
                </div>
                {api?.setArrowBothEnds && (
                  <label className="props-panel__check">
                    <input type="checkbox" checked={Boolean(api?.arrowBothEnds)} onChange={(event) => api.setArrowBothEnds(event.target.checked)} />
                    <span>Both ends</span>
                  </label>
                )}
              </>
            )}
          </Section>
        )}
        {!countPaint && caps.fill && (
          <Section title="Fill" id="fill">
            {paint?.fill && (
              // Drawboard: a "none" swatch, then white and the presets.
              <div className="props-panel__row" data-props-fill-colour>
                <span className="props-panel__row-label">Color</span>
                <button
                  type="button"
                  className={`props-panel__none${fillNone ? ' is-current' : ''}`}
                  data-props-fill-none
                  aria-label="No fill"
                  aria-pressed={fillNone}
                  {...chromeTip('No fill', 'below')}
                  onClick={clearFill}
                />
                <QuickColourDots
                  value={fillNone || mixed.fillColor ? null : paint.fill.color}
                  colours={FILL_QUICK_COLOURS}
                  names={FILL_QUICK_COLOUR_NAMES}
                  onPick={(hex) => paint.fill.apply(hex, paint.fill.opacity > 0 ? paint.fill.opacity : 1)}
                />
              </div>
            )}
            <SliderRow
              key={`Fill opacity ${pickKey}`}
              label="Fill opacity"
              word="Opacity"
              value={api?.fillOpacity}
              mixed={Boolean(mixed.fillOpacity)}
              ticks={OPACITY_TICKS}
              min={0}
              max={100}
              unit="%"
              onPreview={(v) => api?.handleFillOpacityChange?.(v, { phase: 'preview' })}
              onCommit={(v) => api?.handleFillOpacityChange?.(v, { phase: 'commit' })}
            />
            {api?.selectedHatch && typeof api?.setSelectedHatch === 'function' && (
              // Nightly 'hatch-fill': Drawboard's hatch patterns, drawn in the border colour.
              <div className="props-panel__row props-panel__row--wrap" data-props-hatch>
                <span className="props-panel__row-label">Pattern</span>
                <button
                  type="button"
                  className={`props-panel__none${api.selectedHatch.pattern ? '' : ' is-current'}`}
                  data-props-hatch-none
                  aria-label="No pattern"
                  aria-pressed={!api.selectedHatch.pattern}
                  {...chromeTip('No pattern', 'below')}
                  onClick={() => api.setSelectedHatch(null)}
                />
                {HATCH_PATTERNS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`props-panel__hatch${api.selectedHatch.pattern === p.id ? ' is-current' : ''}`}
                    data-props-hatch-pattern={p.id}
                    aria-label={p.label}
                    aria-pressed={api.selectedHatch.pattern === p.id}
                    {...chromeTip(p.label, 'below')}
                    onClick={() => api.setSelectedHatch(p.id)}
                  >
                    <Icon name={p.icon} size={18} color="currentColor" />
                  </button>
                ))}
              </div>
            )}
          </Section>
        )}
        {textFormat?.api && (
          // Drawboard's Text section (text box and callout): Color, Opacity
          // and Size. Font, bold and align stay on the text bar, as there.
          <Section title="Text" id="text">
            <div className="props-panel__row" data-props-text-colour>
              <span className="props-panel__row-label">Color</span>
              <QuickColourDots
                value={textParts.hex}
                onPick={(hex) => textFormat.api.setFontColor?.(composeTextColor(hex, textParts.opacity))}
              />
            </div>
            <SliderRow
              key={`Text opacity ${pickKey}`}
              label="Text opacity"
              word="Opacity"
              value={Math.round(textParts.opacity * 100)}
              ticks={OPACITY_TICKS}
              min={5}
              max={100}
              unit="%"
              onPreview={(v) => textFormat.api.setFontColor?.(composeTextColor(textParts.hex, v / 100), { phase: 'preview' })}
              onCommit={(v) => textFormat.api.setFontColor?.(composeTextColor(textParts.hex, v / 100), { phase: 'commit' })}
            />
            <SliderRow
              key={`Size ${pickKey}`}
              label="Size"
              value={textSize}
              ticks={TEXT_SIZE_TICKS}
              min={6}
              max={72}
              unit=" pt"
              onPreview={() => {}}
              onCommit={(v) => textFormat.api.setFontSize?.(v)}
            />
          </Section>
        )}
      </fieldset>
      )}
    </aside>,
  );
}

// AppShell's dock: the 260px beside the right rail where the pinned panel
// sits. It lies OVER the viewer's right edge, as the Survey panel does, and
// counts as a side panel (viewerSideOverlay.js): the viewer keeps its size and
// its own band re-fit glides the page into the room left of the panel while
// the panel slides in. It used to be a flex column that took 260px from the
// viewer in one frame, so the page jumped (owner 2026-12-02). It stays drawn,
// no longer a side panel, while the docked panel slides back out.
export function PropertiesPanelDockHost({ enabled }) {
  const flagOn = useMemo(() => isFeatureOn('properties-panel'), []);
  const pinned = usePropertiesPanelPinned();
  const shown = Boolean(flagOn && enabled && pinned);
  const drawn = useStaysForExit(shown, exitMs('panel'));
  const occluderRef = useViewerSideOccluderRef();
  const ref = useCallback((el) => {
    setPropertiesDockElement(el);
    occluderRef(el);
  }, [occluderRef]);
  // The panel's slide and the page's glide get the frames: text layers and
  // thumbnails wait, and the page's scroll bars stay hidden (viewerMotion.js),
  // as for the left rail's panels. Not on the first render (a reload).
  // Only a pin or unpin inside the viewer moves the page: going Home or to a
  // phone layout (enabled turns false) moves nothing, and under reduced
  // motion nothing slides or glides (as PDFSidebar.jsx).
  const shownBeforeRef = useRef(shown);
  const enabledBeforeRef = useRef(enabled);
  useLayoutEffect(() => {
    const wasShown = shownBeforeRef.current;
    const wasEnabled = enabledBeforeRef.current;
    shownBeforeRef.current = shown;
    enabledBeforeRef.current = enabled;
    if (wasShown === shown || !enabled || !wasEnabled || prefersReducedMotion()) return;
    holdViewersForLayoutMotion();
  }, [shown, enabled]);
  // Home hides the right rail and a phone layout has none: the dock goes at
  // once instead of sliding its panel out over the home screen.
  if (!drawn || !enabled) return null;
  return (
    <div
      ref={ref}
      className="props-panel-dock"
      data-properties-dock={shown ? 'true' : undefined}
      data-viewer-occluder={shown ? 'side' : undefined}
    />
  );
}
