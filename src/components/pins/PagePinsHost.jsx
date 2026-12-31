/* Nightly 'comment-pins': the viewer side of page pins, mounted once.
 *   - Loads the document's comments (pins are page threads with a spot) and
 *     keeps them live, into services/pagePinsStore for every page's layer.
 *   - N arms the Pin tool; while it is on, M cycles Comment, Issue, Task.
 *   - The composer opens beside a new pin: Enter makes a new line, the send
 *     button (or Ctrl / Cmd + Enter) saves. The tool stays on afterwards.
 *   - A pin's card opens beside it: header (Comment, or ISS-7 with its status
 *     pill), author row with Edit / Copy link / Delete, the words, replies and
 *     "Add a reply".
 *   - A dragged pin moves (PIN_MOVE_EVENT from the layer).
 * Rules: utils/pagePins.js. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../supabaseClient';
import { useMarkComments } from '../../hooks/useMarkComments.js';
import { useConfirmDialog } from '../dialogPrompts';
import { useTooltip } from '../Tooltip';
import useMenuExit from '../../hooks/useMenuExit.js';
import MenuRows from '../MenuRows.jsx';
import { showToast } from '../../utils/toast';
import { isTypingTarget } from '../../utils/typingTarget.js';
import { useBackLayer } from '../../utils/backNavigation.js';
import { isPhoneLayout } from '../../utils/layoutMode.js';
import { requestMarkCommentsFocus } from '../../services/markCommentsFocus.js';
import { frameEdges } from '../../utils/keepOnScreen.js';
import {
  addMarkComment,
  addPagePin,
  commentShareUrl,
  deleteMarkComment,
  editMarkComment,
  insertMention,
  matchPeople,
  MARK_COMMENT_MAX_CHARS,
  mentionQueryAt,
  mentionsInText,
  notifyCommentMentions,
  personLabel,
  setMarkCommentResolved,
  updatePagePin,
} from '../../services/markComments.js';
import { getPagePinsState, setPageCommentHint, setPagePinsState, usePagePins } from '../../services/pagePinsStore.js';
import {
  PIN_KIND_LABELS,
  PIN_KINDS,
  PIN_STATUS_LABELS,
  PIN_STATUSES,
  PIN_TOOL_ID,
  isPinCycleKey,
  isPinToolKey,
  nextPinKind,
  placePinCard,
  pinCode,
  pinStatusColor,
  readPinFilter,
  PIN_INK,
} from '../../utils/pagePins.js';
import { PinFace, PIN_MOVE_EVENT } from './PagePinsLayer.jsx';
import { useOutsideClose } from './PinControls.jsx';
import { PinKindGlyph, PinSendGlyph } from './PinGlyphs.jsx';
import { keyboardClockValue } from '../../mobile/keyboardViewport.js';
import { failureWords } from '../../utils/failureWords.js';
import { marksHidden, setMarksHidden } from '../../utils/marksHidden.js';
import { MOTION_MS, prefersReducedMotion } from '../../utils/motion.js';
import { lookWhileMoving } from '../../utils/lookWhileMoving.js';
import { dropKeptWords, keepWords, keptWordsKey, readKeptWords } from '../../utils/keptWords.js';
import { closeUnlessPinch } from '../../utils/endTypingAfterPress.js';

const GUTTER = 12;
const CARD_LAYER = ':is([data-pin-card], [data-pin-composer]) :is([role="menu"], [role="listbox"])';

const chromeRects = (selector) => Array.from(document.querySelectorAll(selector), (el) => el.getBoundingClientRect())
  .filter((rect) => rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < window.innerWidth);

/** Where the room for a card ends: the phone's dock or the keyboard, else the window. */
function roomBottom() {
  const dockTops = chromeRects('.mobile-pdf-dock').map((rect) => rect.top);
  const view = window.visualViewport;
  // The card rides on the keyboard's edge; it used to jump there in one frame (KAL-1018).
  const covered = keyboardClockValue(performance.now());
  const keys = covered !== null ? window.innerHeight - covered : view ? view.offsetTop + view.height : Infinity;
  return Math.min(window.innerHeight, ...dockTops, keys);
}
/** A small menu under `button`, or over it when there is no room below (rows are 44px on a phone). */
const menuSide = (button, rows) => (button.getBoundingClientRect().bottom + rows * 44 + 14 > roomBottom()
  ? { bottom: 'calc(100% + 4px)' }
  : { top: 'calc(100% + 4px)' });

const cardStyle = (width) => ({
  position: 'fixed',
  width,
  maxWidth: `calc(100vw - ${GUTTER * 2}px)`,
  boxSizing: 'border-box',
  background: 'var(--surface-2)',
  color: 'var(--text-1)',
  border: '1px solid var(--surface-3)',
  borderRadius: 10,
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
  padding: 10,
  // Over the page layers and the picked bar (5700).
  zIndex: 5800,
  fontSize: 13,
});
const iconBtn = {
  width: 28,
  height: 28,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--text-2)',
  cursor: 'pointer',
  padding: 0,
  fontSize: 16,
};
const textBtn = {
  border: 'none',
  background: 'transparent',
  color: 'var(--text-2)',
  cursor: 'pointer',
  fontSize: 12,
  padding: '4px 6px',
  borderRadius: 6,
};

function timeLabel(iso) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const minutes = Math.round((Date.now() - at.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return at.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const EASE_OUT = 'cubic-bezier(0.33, 1, 0.68, 1)';

/** Beside the pin (right, else left), top-aligned; on a narrow screen, under it. */
function useBesideAnchor(anchor, width, open) {
  const [pos, setPos] = useState(null);
  const cardRef = useRef(null);
  // The card fades out as every pop-up does; it used to vanish in one frame (KAL-1018).
  useMenuExit(cardRef);
  useLayoutEffect(() => {
    if (!open || !anchor) { setPos(null); return undefined; }
    let last = null;
    return lookWhileMoving(() => {
      const r = document.querySelector(`[data-page-pin-anchor="${anchor}"]`)?.getBoundingClientRect();
      if (!r) return false;
      const card = cardRef.current;
      const leftChrome = chromeRects('.mobile-pdf-tools, .left-rail__column, [data-pinned-dock-shell="left"]');
      const rightChrome = chromeRects('[data-pinned-dock-shell="right"]');
      const next = placePinCard({
        anchor: r,
        width,
        height: card?.offsetHeight || 160,
        leftEdge: Math.max(0, ...leftChrome.map((rect) => rect.right)),
        // The camera's side is the frame's, not the card's.
        rightEdge: Math.min(window.innerWidth + 8 - frameEdges(document.getElementById('root')).right, ...rightChrome.map((rect) => rect.left)),
        viewportHeight: roomBottom(),
      });
      if (last && last.left === next.left && last.top === next.top && last.width === next.width) return false;
      // No room left on its side: it glides across to the other one.
      const across = last ? last.left - next.left : 0;
      if (card && Math.abs(across) > width / 2 && !prefersReducedMotion()) {
        card.animate?.({ translate: [`${across}px 0`, '0 0'] }, { duration: MOTION_MS.panel, easing: EASE_OUT });
      }
      last = next;
      // On the card in this very frame: by way of React it came one frame
      // after the page it hangs on.
      if (card) Object.assign(card.style, { left: `${next.left}px`, top: `${next.top}px`, width: `${next.width}px` });
      setPos(next);
      return true;
    }, window, () => document.querySelector(`[data-page-pin-anchor="${anchor}"]`));
  }, [anchor, width, open]);
  return [pos, cardRef];
}

/** A text box that offers people after "@". Enter: new line (or save, for a reply). */
function PinTextBox({ people, placeholder, initial = '', initialMentions = [], enterSaves = false, autoFocus = false, onSubmit, onChange, boxRef, minHeight = 36, keepKey = null, keepPlace = null }) {
  // Words left here by a reload or a closed tab (keptWords.js).
  const [kept] = useState(() => readKeptWords(keepKey));
  const [text, setText] = useState(kept?.text ?? initial);
  const [picked, setPicked] = useState(() => (people || []).filter((p) => (kept?.mentions || initialMentions).includes(p.id)));
  const [mention, setMention] = useState(null);
  const [active, setActive] = useState(0);
  const areaRef = useRef(null);
  const matches = mention ? matchPeople(people, mention.query) : [];
  // The list of people can load after the words came back.
  const mentioned = () => [...picked, ...(people || []).filter((p) => kept?.mentions?.includes(p.id) && !picked.some((x) => x.id === p.id))];
  const mentionedIds = () => [...new Set([...picked.map((p) => p.id), ...(kept?.mentions || [])])];

  useEffect(() => { onChange?.(text); }, [text, onChange]);
  useLayoutEffect(() => {
    if (keepKey) keepWords(keepKey, { text: text === initial ? '' : text, mentions: mentionedIds(), ...keepPlace });
  }, [text, picked, keepKey, initial, keepPlace?.kind, keepPlace?.pageNumber, keepPlace?.x, keepPlace?.y]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.max(minHeight, area.scrollHeight)}px`;
  }, [text, minHeight]);
  useLayoutEffect(() => {
    if (!autoFocus) return;
    const area = areaRef.current;
    area?.focus({ preventScroll: true });
    area?.setSelectionRange(area.value.length, area.value.length);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const read = (value, caret) => { setMention(mentionQueryAt(value, caret)); setActive(0); };
  const pick = (person) => {
    if (!mention) return;
    const { text: next, caret } = insertMention(text, mention, person);
    setText(next);
    setPicked((c) => (c.some((p) => p.id === person.id) ? c : [...c, person]));
    setMention(null);
    requestAnimationFrame(() => { areaRef.current?.focus(); areaRef.current?.setSelectionRange(caret, caret); });
  };
  const submit = async () => {
    const body = text.trim();
    if (!body) return;
    const ok = await onSubmit?.(body, mentionsInText(body, mentioned()));
    if (ok !== false) { dropKeptWords(keepKey); setText(''); setPicked([]); setMention(null); }
  };
  if (boxRef) {
    boxRef.current = {
      submit,
      focus: () => areaRef.current?.focus({ preventScroll: true }),
      startMention: () => {
        const area = areaRef.current;
        if (!area) return;
        const caret = area.selectionStart ?? text.length;
        const before = text.slice(0, caret);
        const add = before && !/\s$/.test(before) ? ' @' : '@';
        const next = before + add + text.slice(caret);
        setText(next);
        requestAnimationFrame(() => {
          area.focus();
          const at = caret + add.length;
          area.setSelectionRange(at, at);
          read(next, at);
        });
      },
    };
  }

  return (
    <div style={{ position: 'relative' }}>
      <textarea
        ref={areaRef}
        value={text}
        rows={1}
        maxLength={MARK_COMMENT_MAX_CHARS}
        placeholder={placeholder}
        aria-label={placeholder}
        data-pin-input="true"
        enterKeyHint={enterSaves ? 'send' : undefined}
        onChange={(e) => { setText(e.target.value); read(e.target.value, e.target.selectionStart); }}
        onKeyDown={(e) => {
          // Esc goes on to the card around this box, which closes on it.
          if (e.key !== 'Escape' || matches.length) e.stopPropagation();
          if (matches.length) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % matches.length); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + matches.length) % matches.length); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[active]); return; }
            if (e.key === 'Escape') { e.preventDefault(); setMention(null); return; }
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || (enterSaves && !e.shiftKey))) { e.preventDefault(); submit(); }
        }}
        style={{
          width: '100%',
          boxSizing: 'border-box',
          resize: 'none',
          minHeight,
          maxHeight: 200,
          padding: '8px 10px',
          borderRadius: 8,
          border: '1px solid var(--surface-3)',
          background: 'var(--surface-1)',
          color: 'var(--text-1)',
          font: 'inherit',
          fontSize: 13,
          lineHeight: 1.4,
          outline: 'none',
        }}
      />
      {matches.length > 0 && (
        <div role="listbox" aria-label="People on this document" style={{ ...cardStyle(240), position: 'absolute', left: 0, top: '100%', padding: 4, zIndex: 2 }}>
          {matches.map((person, index) => (
            <button
              key={person.id}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => { e.preventDefault(); pick(person); }}
              style={{ ...textBtn, display: 'block', width: '100%', textAlign: 'left', background: index === active ? 'var(--surface-3)' : 'transparent', color: 'var(--text-1)' }}
            >
              {personLabel(person)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusPill({ kind, status, onChange, disabled = false }) {
  const [open, setOpen] = useState(null); // the side it opens to
  const listRef = useRef(null);
  useOutsideClose(open, setOpen, [listRef]);
  const color = pinStatusColor(kind, status);
  // Someone who can only view reads the status: a label, since a disabled
  // button's faint ink can't be read on the status colour.
  const Pill = disabled ? 'span' : 'button';
  return (
    <span ref={listRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <Pill
        data-pin-status-pill={status}
        {...(disabled ? {} : {
          type: 'button',
          'aria-haspopup': 'listbox',
          'aria-expanded': Boolean(open),
          'aria-label': `Status: ${PIN_STATUS_LABELS[status]}`,
          onClick: (e) => { const side = menuSide(e.currentTarget, (PIN_STATUSES[kind] || []).length); setOpen((o) => (o ? null : side)); },
        })}
        style={{
          border: 'none',
          borderRadius: 999,
          background: color,
          color: PIN_INK,
          fontSize: 11,
          fontWeight: 600,
          padding: '3px 9px',
          cursor: disabled ? 'default' : 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
        }}
      >
        {PIN_STATUS_LABELS[status]}
        {!disabled && <span aria-hidden="true" style={{ fontSize: 10 }}>▾</span>}
      </Pill>
      {open && (
        <div role="listbox" aria-label="Status" style={{ ...cardStyle(150), position: 'absolute', right: 0, ...open, padding: 4 }}>
          {(PIN_STATUSES[kind] || []).map((s) => (
            <button
              key={s}
              type="button"
              role="option"
              aria-selected={s === status}
              data-pin-status-option={s}
              onClick={() => { setOpen(null); if (s !== status) onChange?.(s); }}
              style={{ ...textBtn, display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', color: 'var(--text-1)', background: s === status ? 'var(--surface-3)' : 'transparent' }}
            >
              <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: pinStatusColor(kind, s) }} />
              {PIN_STATUS_LABELS[s]}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

function KindSwitch({ kind, onKind }) {
  return (
    <div role="radiogroup" aria-label="Pin type" style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
      {PIN_KINDS.map((k) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={k === kind}
          data-pin-kind-option={k}
          onClick={() => onKind(k)}
          style={{ ...textBtn, display: 'inline-flex', alignItems: 'center', gap: 4, background: k === kind ? 'var(--surface-3)' : 'transparent', color: k === kind ? 'var(--text-1)' : 'var(--text-2)' }}
        >
          <PinKindGlyph kind={k} size={14} />
          {PIN_KIND_LABELS[k]}
        </button>
      ))}
    </div>
  );
}

function PinComposer({ draft, people, coarse, keepKey, onSave, onDiscard: onClosed }) {
  const tip = useTooltip();
  const [status, setStatus] = useState('draft');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  // State lags a render, so a double click (or Save plus Ctrl+Enter) could
  // send two pins: the ref blocks the second at once.
  const busyRef = useRef(false);
  const boxRef = useRef(null);
  const [pos, cardRef] = useBesideAnchor('draft', 320, true);
  const kind = draft.kind;
  const onDiscard = () => { dropKeptWords(keepKey); onClosed(); };
  const noun = PIN_KIND_LABELS[kind];
  // A status picked for one kind may not exist for the next (M cycles kinds):
  // fall back to that kind's first status rather than save one it refuses.
  const kindStatuses = PIN_STATUSES[kind] || [];
  const shownStatus = kindStatuses.includes(status) ? status : (kindStatuses[0] || 'draft');
  // #1664: on a phone the placing tap's late focus() can miss, so the field
  // isn't focused; then a letter ran a tool shortcut (E: Eraser), the tool
  // switch dropped this draft and the comment was lost. While the composer is
  // open, typing outside a field goes into it instead: focusing it inside the
  // keydown lets that same key land there.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (typeof event.key !== 'string' || event.key.length !== 1) return;
      if (isTypingTarget(document.activeElement)) return;
      if (!boxRef.current?.focus) return;
      boxRef.current.focus();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
  // The words stay when the pin gets another spot or type: keep typing there.
  useEffect(() => { boxRef.current?.focus(); }, [kind, draft.pageNumber, draft.x, draft.y]);
  const save = async (body, mentions) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      return await onSave({ body, mentions, status: kind === 'comment' ? null : shownStatus });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-label={`New ${noun.toLowerCase()}`}
      data-pin-composer={kind}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDiscard(); } }}
      style={{ ...cardStyle(pos?.width ?? 320), left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
    >
      {coarse && <KindSwitch kind={kind} onKind={(k) => setPagePinsState((s) => ({ kind: k, draft: s.draft ? { ...s.draft, kind: k } : null }))} />}
      {kind !== 'comment' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <strong style={{ fontSize: 13 }}>{noun}</strong>
          <StatusPill kind={kind} status={shownStatus} onChange={setStatus} />
        </div>
      )}
      <PinTextBox
        boxRef={boxRef}
        people={people}
        placeholder={kind === 'comment' ? 'Add a comment' : 'Add a short summary...'}
        autoFocus
        keepKey={keepKey}
        keepPlace={{ kind, pageNumber: draft.pageNumber, x: draft.x, y: draft.y }}
        onChange={setText}
        onSubmit={save}
      />
      <div style={{ display: 'flex', alignItems: 'center', marginTop: 8, gap: 4 }}>
        <button type="button" style={iconBtn} aria-label="Mention someone" {...tip('Mention someone', 'below')} onClick={() => boxRef.current?.startMention()}>@</button>
        <span style={{ flex: 1 }} />
        <button type="button" style={iconBtn} aria-label={`Discard new ${noun.toLowerCase()}`} {...tip('Discard', 'below')} data-pin-discard="true" onClick={onDiscard}>✕</button>
        <button
          type="button"
          aria-label={`Save ${noun.toLowerCase()}`}
          {...tip(`Save ${noun.toLowerCase()}`, 'below')}
          data-pin-save="true"
          disabled={!text.trim() || busy}
          onClick={() => boxRef.current?.submit()}
          style={{ ...iconBtn, borderRadius: '50%', background: text.trim() && !busy ? 'var(--accent, #2f6fed)' : 'var(--surface-3)', color: PIN_INK }}
        >
          <PinSendGlyph />
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** "Add a reply". Enter sends it; a phone also gets the new comment's round send button. */
function ReplyBox({ people, coarse, keepKey, onReply }) {
  const tip = useTooltip();
  const boxRef = useRef(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const send = async (body, mentions) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try { return await onReply(body, mentions); } finally { busyRef.current = false; setBusy(false); }
  };
  const ready = Boolean(text.trim()) && !busy;
  const box = <PinTextBox boxRef={boxRef} people={people} placeholder="Add a reply" keepKey={keepKey} enterSaves onChange={setText} onSubmit={send} minHeight={32} />;
  if (!coarse) return box;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
      <div style={{ flex: 1, minWidth: 0 }}>{box}</div>
      <button
        type="button"
        aria-label="Send reply"
        {...tip('Send reply', 'below')}
        data-pin-reply-send="true"
        disabled={!ready}
        onClick={() => boxRef.current?.submit()}
        style={{ ...iconBtn, flex: 'none', marginBottom: 5, borderRadius: '50%', background: ready ? 'var(--accent)' : 'var(--surface-3)', color: PIN_INK }}
      >
        <PinSendGlyph />
      </button>
    </div>
  );
}

function PinCard({ coarse, pin, replies, people, userId, canWrite, panelOn, documentId, onClose, onEditBody, onDelete, onReply, onStatus, onDeleteReply, onResolve }) {
  const tip = useTooltip();
  const [pos, cardRef] = useBesideAnchor(pin.id, 360, true);
  const [menuOpen, setMenuOpen] = useState(null); // the side it opens to
  useBackLayer(Boolean(menuOpen) && isPhoneLayout(), () => setMenuOpen(null));
  const menuRef = useRef(null);
  useOutsideClose(menuOpen, setMenuOpen, [menuRef]);
  const [editing, setEditing] = useState(false);
  const editRef = useRef(null);
  const editKey = keptWordsKey(userId, documentId, `edit-${pin.id}`);
  const author = people.find((p) => p.id === pin.authorId);
  const mine = Boolean(userId && pin.authorId === userId);
  const title = pin.kind === 'comment' ? 'Comment' : pinCode(pin);
  // r5b #17/#18: a comment pin resolves and reopens from its own card, and a
  // resolved one says so (no reply box until it is reopened).
  const resolvedAt = pin.kind === 'comment' ? pin.comment?.resolvedAt || null : null;
  const resolvedBy = resolvedAt ? pin.comment?.resolvedBy || null : null;
  const resolver = resolvedBy ? people.find((p) => p.id === resolvedBy) : null;
  const copyLink = async (id) => {
    setMenuOpen(null);
    try {
      await navigator.clipboard.writeText(commentShareUrl(window.location, documentId, id));
      showToast('Link copied', 'success');
    } catch {
      showToast('Could not copy the link');
    }
  };
  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-label={title}
      data-pin-card={pin.kind}
      data-pin-card-id={pin.id}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); if (menuOpen) setMenuOpen(false); else onClose(); } }}
      style={{ ...cardStyle(pos?.width ?? 360), left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <strong style={{ fontSize: 13 }} data-pin-card-title="true">{title}</strong>
        <span style={{ flex: 1 }} />
        {pin.kind !== 'comment' && <StatusPill kind={pin.kind} status={pin.status} disabled={!canWrite} onChange={onStatus} />}
        {panelOn && (
          <button type="button" style={iconBtn} aria-label="Open in the Comments panel" {...tip('Open in the Comments panel', 'below')} onClick={() => requestMarkCommentsFocus({ documentId, commentId: pin.id, pageNumber: pin.pageNumber })}>
            ⇱
          </button>
        )}
        <button type="button" style={iconBtn} aria-label="Close" {...tip('Close', 'below')} onClick={onClose}>✕</button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <PinFace kind="comment" authorId={pin.authorId} people={people} size={24} />
        <span style={{ fontWeight: 600 }}>{pin.authorId ? personLabel(author) : 'Former member'}{mine ? ' (you)' : ''}</span>
        <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{timeLabel(pin.createdAt)}{pin.comment?.editedAt ? ' · edited' : ''}</span>
        <span style={{ flex: 1 }} />
        <span ref={menuRef} style={{ position: 'relative' }}>
          <button type="button" style={iconBtn} aria-label="More" aria-haspopup="menu" aria-expanded={Boolean(menuOpen)} data-pin-card-menu="true" {...tip('More', 'below')} onClick={(e) => { const side = menuSide(e.currentTarget, 4); setMenuOpen((o) => (o ? null : side)); }}>⋮</button>
          {menuOpen && (
            <div role="menu" className="hub-menu" style={{ position: 'absolute', right: 0, ...menuOpen, minWidth: 150, whiteSpace: 'nowrap' }}>
              <MenuRows
                tip={tip}
                onClose={() => setMenuOpen(null)}
                items={[
                  { label: 'Copy link', onClick: () => copyLink(pin.id) },
                  pin.kind === 'comment' && canWrite && onResolve && { label: resolvedAt ? 'Reopen' : 'Resolve', onClick: () => onResolve(!resolvedAt) },
                  mine && canWrite && { label: 'Edit', icon: 'edit', onClick: () => setEditing(true) },
                  canWrite && (mine || !pin.authorId) && { label: 'Delete', danger: true, onClick: () => onDelete() },
                ].filter(Boolean)}
              />
            </div>
          )}
        </span>
      </div>
      {editing ? (
        <div style={{ marginTop: 6 }}>
          <PinTextBox boxRef={editRef} people={people} placeholder="Edit" keepKey={editKey} initial={pin.body} initialMentions={pin.comment?.mentions || []} autoFocus onSubmit={async (body, mentions) => { const ok = await onEditBody(body, mentions); if (ok !== false) setEditing(false); return ok; }} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4, marginTop: 6 }}>
            <button type="button" style={textBtn} onClick={() => { dropKeptWords(editKey); setEditing(false); }}>Cancel</button>
            <button type="button" style={{ ...textBtn, color: 'var(--text-1)', fontWeight: 600 }} data-pin-edit-save="true" onClick={() => editRef.current?.submit()}>Save</button>
          </div>
        </div>
      ) : (
        <div data-pin-card-body="true" style={{ margin: '6px 0 8px 32px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--text-1)' }}>{pin.body}</div>
      )}
      {replies.length > 0 && (
        <div style={{ borderTop: '1px solid var(--surface-3)', paddingTop: 6, marginBottom: 6, maxHeight: 220, overflowY: 'auto' }}>
          {replies.map((r) => {
            const who = people.find((p) => p.id === r.authorId);
            return (
              <div key={r.id} data-pin-reply={r.id} style={{ display: 'flex', gap: 8, padding: '4px 0' }}>
                <PinFace kind="comment" authorId={r.authorId} people={people} size={20} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12 }}>
                    <span style={{ fontWeight: 600 }}>{r.authorId ? personLabel(who) : 'Former member'}</span>
                    <span style={{ color: 'var(--text-3)', marginLeft: 6 }}>{timeLabel(r.createdAt)}</span>
                    {r.authorId === userId && canWrite && (
                      <button type="button" style={{ ...textBtn, padding: '0 4px', marginLeft: 4 }} onClick={() => onDeleteReply(r)}>Delete</button>
                    )}
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{r.body}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {resolvedAt && (
        <div data-pin-card-resolved="true" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-3)', margin: '0 0 2px 32px' }}>
          <span>Resolved{resolvedBy ? ` by ${resolvedBy === userId ? 'you' : personLabel(resolver)}` : ''} · {timeLabel(resolvedAt)}</span>
          {canWrite && onResolve && (
            <button type="button" style={{ ...textBtn, padding: '0 4px', color: 'var(--text-1)' }} data-pin-card-reopen="true" onClick={() => onResolve(false)}>Reopen</button>
          )}
        </div>
      )}
      {canWrite && !resolvedAt && (
        <ReplyBox people={people} coarse={coarse} keepKey={keptWordsKey(userId, documentId, `reply-${pin.id}`)} onReply={onReply} />
      )}
    </div>,
    document.body,
  );
}

export default function PagePinsHost({
  enabled = false,
  isActive = true,
  documentId = null,
  userId = null,
  readOnly = false,
  activeTool,
  setActiveTool,
  panelOn = false,
}) {
  const live = Boolean(enabled && isActive && documentId);
  const { comments, people, applyLocal } = useMarkComments(documentId, { enabled: live });
  const [askConfirm, confirmDialog] = useConfirmDialog();
  const canWrite = !readOnly;
  const coarse = useMemo(() => {
    try { return window.matchMedia?.('(pointer: coarse), (hover: none)')?.matches === true; } catch { return false; }
  }, []);

  // Publish this document's pins while its tab is in front.
  useEffect(() => {
    if (!live) return;
    setPagePinsState({ enabled: true, documentId, userId, canWrite, comments, people });
  }, [live, documentId, userId, canWrite, comments, people]);
  useEffect(() => {
    if (!live) return undefined;
    // A comment that was being typed when the page went comes back in its box.
    const kept = canWrite ? readKeptWords(keptWordsKey(userId, documentId, 'new')) : null;
    const draft = kept?.pageNumber ? { kind: kept.kind, pageNumber: kept.pageNumber, x: kept.x, y: kept.y, returned: true } : null;
    setPagePinsState({ filter: readPinFilter(userId), draft, openId: null, moving: null });
    return () => {
      if (getPagePinsState().documentId === documentId) {
        setPagePinsState({ enabled: false, draft: null, openId: null, moving: null });
      }
    };
  }, [live, documentId, userId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Putting the tool down drops an unsaved pin (one that came back stays: the
  // tool was never picked up).
  useEffect(() => {
    if (!live || activeTool === PIN_TOOL_ID) return;
    setPageCommentHint(null);
    const { draft: unsaved } = getPagePinsState();
    if (unsaved && !unsaved.returned) setPagePinsState({ draft: null });
  }, [activeTool, live]);

  // #1988: a press outside an open pin's card closes it, like every other
  // popover. A press on a pin (it opens its own card) or in a card is left
  // alone, and so is an unsaved pin, so its words are never lost.
  useEffect(() => {
    if (!live) return undefined;
    const onPointerDown = (event) => {
      if (!getPagePinsState().openId) return;
      if (event.target?.closest?.('[data-pin-card], [data-page-pin-anchor], [role="menu"], [role="listbox"]')) return;
      const { openId } = getPagePinsState();
      // Two fingers zoom the page and leave the comment open.
      closeUnlessPinch(event, () => { if (getPagePinsState().openId === openId) setPagePinsState({ openId: null }); });
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [live]);

  // On a phone Back closes the card, and the document stays. The words of a new
  // comment are kept for the next one.
  const cardOpen = usePagePins((s) => s.documentId === documentId && Boolean(s.openId || s.draft));
  useBackLayer(live && cardOpen && isPhoneLayout(), () => setPagePinsState({ openId: null, draft: null }));

  // N arms the tool; while it is on, M cycles the type (capture, so M's
  // usual "put the tools down" never sees it). Esc closes a card.
  const toolRef = useRef(activeTool);
  toolRef.current = activeTool;
  useEffect(() => {
    if (!live) return undefined;
    const onKey = (event) => {
      if (isTypingTarget(event.target)) return;
      if (event.key === 'Escape') {
        // A menu open in the card takes this Escape; the card stays (R5).
        if (document.querySelector(CARD_LAYER)) return;
        const s = getPagePinsState();
        if (s.openId || s.draft) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setPagePinsState({ openId: null, draft: null });
        }
        return;
      }
      if (!canWrite) return;
      if (isPinToolKey(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setActiveTool?.(PIN_TOOL_ID);
        return;
      }
      if (isPinCycleKey(event) && toolRef.current === PIN_TOOL_ID) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setPagePinsState((s) => {
          const kind = nextPinKind(s.kind);
          return { kind, draft: s.draft ? { ...s.draft, kind } : null };
        });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [live, canWrite, setActiveTool]);

  // A dragged pin lands: show it there at once, then save.
  useEffect(() => {
    if (!live) return undefined;
    const onMove = async (event) => {
      const { id, pageNumber, x, y } = event.detail || {};
      const before = getPagePinsState().comments.find((c) => c.id === id);
      if (!before?.pin) { setPagePinsState({ moving: null }); return; }
      applyLocal({ ...before, pageNumber, pin: { ...before.pin, x, y, turn: null, turnBy: 0 } });
      setPagePinsState({ moving: null });
      try {
        applyLocal(await updatePagePin(supabase, { commentId: id, pageNumber, x, y }));
      } catch (err) {
        applyLocal(before);
        showToast(failureWords('Could not move the pin', err));
      }
    };
    window.addEventListener(PIN_MOVE_EVENT, onMove);
    return () => window.removeEventListener(PIN_MOVE_EVENT, onMove);
  }, [live, applyLocal]);

  const draft = usePagePins((s) => (s.documentId === documentId ? s.draft : null));
  const openId = usePagePins((s) => (s.documentId === documentId ? s.openId : null));
  const pins = usePagePins((s) => s.pins);
  // An open comment, or one being written, shows its pin with "Hide marks" on too.
  useEffect(() => {
    if ((openId || draft) && marksHidden()) setMarksHidden(false);
  }, [openId, draft]);
  const openPin = openId ? pins.find((p) => p.id === openId) : null;
  const replies = useMemo(() => (openId ? comments.filter((c) => c.threadId === openId && !c.deletedAt) : []), [comments, openId]);
  const linkOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;

  const savePin = useCallback(async ({ body, mentions, status }) => {
    const d = getPagePinsState().draft;
    if (!d) return false;
    try {
      const saved = await addPagePin(supabase, { documentId, pageNumber: d.pageNumber, x: d.x, y: d.y, kind: d.kind, body, status, mentions });
      if (saved) applyLocal(saved);
      if (saved?.mentions?.length) notifyCommentMentions(supabase, saved.id, linkOrigin);
      setPagePinsState({ draft: null });
      return true;
    } catch (err) {
      showToast(failureWords('Could not save the pin', err));
      return false;
    }
  }, [documentId, applyLocal, linkOrigin]);

  // A comment that came back waits for its page to be on screen: its box takes
  // the keys, so it never opens over another page.
  const [returnedSeen, setReturnedSeen] = useState(false);
  const waitsForPage = Boolean(draft?.returned) && !returnedSeen;
  useEffect(() => {
    if (!draft?.returned) { setReturnedSeen(false); return undefined; }
    if (!waitsForPage) return undefined;
    const look = () => {
      const r = document.querySelector('[data-page-pin-anchor="draft"]')?.getBoundingClientRect();
      if (r && r.top > 0 && r.bottom < window.innerHeight && r.right > 0 && r.left < window.innerWidth) setReturnedSeen(true);
    };
    const timer = window.setInterval(look, 250);
    return () => window.clearInterval(timer);
  }, [draft, waitsForPage]);
  const draftShown = !waitsForPage;

  if (!live) return confirmDialog;
  return (
    <>
      {draft && draftShown && (
        <PinComposer
          keepKey={keptWordsKey(userId, documentId, 'new')}
          draft={draft}
          people={people}
          coarse={coarse}
          onSave={savePin}
          onDiscard={() => setPagePinsState({ draft: null })}
        />
      )}
      {openPin && !draft && (
        <PinCard
          coarse={coarse}
          key={openPin.id}
          pin={openPin}
          replies={replies}
          people={people}
          userId={userId}
          canWrite={canWrite}
          panelOn={panelOn}
          documentId={documentId}
          onClose={() => setPagePinsState({ openId: null })}
          onStatus={async (status) => {
            const before = openPin.comment;
            applyLocal({ ...before, pin: { ...before.pin, status } });
            try {
              applyLocal(await updatePagePin(supabase, { commentId: openPin.id, status }));
            } catch (err) {
              applyLocal(before);
              showToast(failureWords('Could not change the status', err));
            }
          }}
          onEditBody={async (body, mentions) => {
            try {
              const saved = await editMarkComment(supabase, { commentId: openPin.id, body, mentions });
              if (saved) applyLocal(saved);
              if (saved?.mentions?.length) notifyCommentMentions(supabase, saved.id, linkOrigin);
              return true;
            } catch (err) {
              showToast(failureWords('Could not save the change', err));
              return false;
            }
          }}
          onReply={async (body, mentions) => {
            try {
              const saved = await addMarkComment(supabase, { documentId, pageNumber: openPin.pageNumber, body, threadId: openPin.id, mentions });
              if (saved) applyLocal(saved);
              if (saved?.mentions?.length) notifyCommentMentions(supabase, saved.id, linkOrigin);
              return true;
            } catch (err) {
              showToast(failureWords('Could not post the reply', err));
              return false;
            }
          }}
          onResolve={async (resolved) => {
            const pinId = openPin.id;
            const run = async (next, quiet) => {
              try {
                applyLocal(await setMarkCommentResolved(supabase, { commentId: pinId, resolved: next }));
                // A resolved pin hides; its card goes with it.
                if (next) setPagePinsState((s) => (s.openId === pinId ? { openId: null } : null));
                if (!quiet) {
                  showToast(next ? 'Comment resolved' : 'Comment reopened', 'success', {
                    duration: 6000,
                    action: { label: 'Undo', id: `pin:${pinId}`, onClick: () => { run(!next, true); } },
                  });
                }
              } catch (err) {
                showToast(failureWords((next ? 'Could not resolve the comment' : 'Could not reopen the comment'), err));
              }
            };
            await run(resolved, false);
          }}
          onDeleteReply={async (reply) => {
            try { applyLocal(await deleteMarkComment(supabase, reply.id)); } catch (err) { showToast(failureWords('Could not delete the reply', err)); }
          }}
          onDelete={() => {
            const noun = PIN_KIND_LABELS[openPin.kind];
            askConfirm({
              title: `Delete this ${noun}?`,
              // Deleting the pin leaves the project's own row (migration
              // 20261224080000: only the project owner removes rows), so say so.
              message: openPin.kind === 'comment'
                ? 'This is a permanent action and cannot be undone.'
                : `The pin is removed for good. In a project, the ${noun} stays in the project’s ${noun}s list.`,
              confirmLabel: `Delete ${noun.toLowerCase()}`,
              danger: true,
            }).then(async (confirmed) => {
              if (!confirmed) return;
              try {
                applyLocal(await deleteMarkComment(supabase, openPin.id));
                setPagePinsState({ openId: null });
              } catch (err) {
                showToast(failureWords('Could not delete the pin', err));
              }
            });
          }}
        />
      )}
      {confirmDialog}
    </>
  );
}
