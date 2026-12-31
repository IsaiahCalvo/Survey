/**
 * CommentsPanel - comments on marks (behind the 'mark-comments' flag).
 *
 * Threads hang off one mark or a page. Start one from the selection bar's
 * Comment button (OPEN_MARK_COMMENTS_EVENT) or "Comment on page N"; reply,
 * @mention someone on the document (they get an email that opens the
 * comment), edit or delete your own. A deleted comment leaves a stub so the
 * replies keep their place. Clicking a thread's label zooms to its mark the
 * way History does. Viewers read; editors post (the server checks both).
 * Editors resolve a thread when it is dealt with (KAL-415, as Drawboard
 * does): it leaves the Open list for Resolved, where Reopen brings it back.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../Icons';
import SectionIconButton from '../components/SectionIconButton.jsx';
import './CommentsPanel.css';
import { supabase } from '../supabaseClient';
import { useTooltip } from '../components/Tooltip';
import { useConfirmDialog } from '../components/dialogPrompts';
import { showToast } from '../utils/toast';
import ListItemContextMenu from '../components/ListItemContextMenu.jsx';
import { listMenuPointFrom } from '../utils/listContextMenu.js';
import { copyText } from '../utils/appContextMenuItems.js';
import { useMarkComments } from '../hooks/useMarkComments.js';
import { isDeviceDocumentId } from '../services/deviceFiles.js';
import AccountNeededNote from './AccountNeededNote.jsx';
import {
  MARK_COMMENT_MAX_CHARS,
  addMarkComment,
  commentPieces,
  commentShareUrl,
  deleteMarkComment,
  editMarkComment,
  groupThreads,
  insertMention,
  listMarkComments,
  matchPeople,
  mentionQueryAt,
  mentionsInText,
  notifyCommentMentions,
  personLabel,
  setMarkCommentResolved,
  splitResolvedThreads,
  threadShows,
} from '../services/markComments.js';
import { historyGlyphFor, historyTypeKey } from '../utils/historyFeed.js';
import { presenceInitials } from '../components/presenceIdentity.js';
import { USER_INITIALS_INK, userColorFill } from '../utils/userColors.js';
import { historyMarkFilterNoun } from '../utils/historyMarkFilter.js';
import { historyAnnotationInkBox } from '../utils/historyGeometry.js';
import { measureMarkBox } from '../components/revisions/historyPageOverlay.js';
import { isFeatureOn } from '../featureFlags.js';
import { PinKindGlyph } from '../components/pins/PinGlyphs.jsx';
import { requestPageCommentPin, setPageCommentHint, setPagePinsState } from '../services/pagePinsStore.js';
import { PIN_KIND_LABELS, pinCode } from '../utils/pagePins.js';
import { failureWords } from '../utils/failureWords.js';
import { marksHidden, setMarksHidden } from '../utils/marksHidden.js';
import { dropKeptWords, keepWords, keptWordsKey, readKeptWords } from '../utils/keptWords.js';
import { useListGlide } from '../utils/listGlide.js';
import { loadFailedWords } from '../utils/loadFailedWords.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import { shortDate } from '../utils/dateWords.js';

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function timeLabel(iso) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const minutes = Math.round((Date.now() - at.getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return shortDate(at);
}

/**
 * A text box that offers people as you type "@". It grows with its text.
 * `inline` (editing a posted comment): no buttons of its own and the body's
 * own type, so the words stay where they were; the comment's head carries
 * Cancel / Save, which call submit() / onCancel through the ref.
 */
const CommentBox = forwardRef(function CommentBox({ people, placeholder, initial = '', initialMentions = [], submitLabel, onSubmit, onCancel, autoFocus = false, busy = false, inline = false, onDirtyChange = null, keepKey = null }, ref) {
  // Words left here by a reload or a closed tab (keptWords.js).
  const [kept] = useState(() => readKeptWords(keepKey));
  const [text, setText] = useState(kept?.text ?? initial);
  const [picked, setPicked] = useState(() => people.filter((p) => (kept?.mentions || initialMentions).includes(p.id)));
  const [mention, setMention] = useState(null);
  const [active, setActive] = useState(0);
  const areaRef = useRef(null);
  const matches = mention ? matchPeople(people, mention.query) : [];

  // The list of people can load after the words came back.
  const mentioned = () => [...picked, ...people.filter((p) => kept?.mentions?.includes(p.id) && !picked.some((x) => x.id === p.id))];
  useLayoutEffect(() => {
    if (keepKey) keepWords(keepKey, { text: text === initial ? '' : text, mentions: [...new Set([...picked.map((p) => p.id), ...(kept?.mentions || [])])] });
  }, [text, picked, keepKey, initial, kept]);
  const cancel = onCancel ? () => { dropKeptWords(keepKey); onCancel(); } : null;

  const readMention = (value, caret) => {
    const next = mentionQueryAt(value, caret);
    setMention(next);
    setActive(0);
  };
  const pick = (person) => {
    if (!mention) return;
    const { text: next, caret } = insertMention(text, mention, person);
    setText(next);
    setPicked((current) => (current.some((p) => p.id === person.id) ? current : [...current, person]));
    setMention(null);
    requestAnimationFrame(() => {
      const area = areaRef.current;
      if (!area) return;
      area.focus();
      area.setSelectionRange(caret, caret);
    });
  };
  const submit = async () => {
    const body = text.trim();
    if (!body || busy) return;
    const ok = await onSubmit(body, mentionsInText(body, mentioned()));
    if (ok !== false) {
      dropKeptWords(keepKey);
      setText('');
      setPicked([]);
      setMention(null);
    }
  };
  useImperativeHandle(ref, () => ({ submit, cancel }));
  const canSubmit = Boolean(text.trim()) && !busy;
  useEffect(() => { onDirtyChange?.(canSubmit); }, [canSubmit, onDirtyChange]);

  // Grow with the text (no inner scroll bar, no jump when a line wraps).
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  }, [text]);
  // Editing starts with the caret after the last word.
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!autoFocus || !area) return;
    area.focus({ preventScroll: true });
    area.setSelectionRange(area.value.length, area.value.length);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    // Its buttons stay over the phone keyboard with it.
    <div className={`comments-box${inline ? ' comments-box--inline' : ''}`} data-keyboard-reveal-target={inline ? undefined : ''}>
      <textarea
        ref={areaRef}
        value={text}
        rows={1}
        maxLength={MARK_COMMENT_MAX_CHARS}
        placeholder={placeholder}
        aria-label={placeholder}
        data-comment-input="true"
        onChange={(e) => { setText(e.target.value); readMention(e.target.value, e.target.selectionStart); }}
        onClick={(e) => readMention(e.currentTarget.value, e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (matches.length) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % matches.length); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + matches.length) % matches.length); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[active]); return; }
            if (e.key === 'Escape') { e.preventDefault(); setMention(null); return; }
          }
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); return; }
          if (e.key === 'Escape' && cancel) { e.preventDefault(); cancel(); }
        }}
      />
      {matches.length > 0 && (
        <div className="comments-mentions" role="listbox" aria-label="People on this document">
          {matches.map((person, index) => (
            <button
              key={person.id}
              type="button"
              role="option"
              aria-selected={index === active}
              data-mention-option={person.id}
              className={`comments-mentions__item${index === active ? ' is-active' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pick(person); }}
            >
              <span>{personLabel(person)}</span>
              {person.email && <span className="comments-mentions__email">{person.email}</span>}
            </button>
          ))}
        </div>
      )}
      {!inline && (
        <div className="comments-box__actions">
          {cancel && <button type="button" className="comments-text-btn" onClick={cancel}>Cancel</button>}
          <button type="button" className="comments-text-btn comments-text-btn--primary" data-comment-submit="true" disabled={!canSubmit} onClick={submit}>
            {submitLabel}
          </button>
        </div>
      )}
    </div>
  );
});

function CommentItem({ comment, peopleById, mine, canWrite, onEdit, onDelete, onCopyLink, onReply, onResolve = null, editing, setEditing, people, tip, keepKey = null }) {
  const author = peopleById.get(comment.authorId);
  const boxRef = useRef(null);
  const bodyRef = useRef(null);
  const [canSave, setCanSave] = useState(true);
  // Right-click: the comment's own actions (owner 2026-11-12: no browser
  // menu anywhere; a proper menu where there are actions).
  const [menuPoint, setMenuPoint] = useState(null);
  // #1770: React delegates onClick to #root, so mobile browsers' touch
  // adjustment treated .comments-item__body as non-interactive and snapped taps
  // onto the Resolve button right below it. A direct click listener marks the
  // body itself as a tap candidate while letting clicks bubble to openThread.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || editing) return undefined;
    const noop = () => {};
    el.addEventListener('click', noop);
    return () => el.removeEventListener('click', noop);
  }, [editing]);
  if (comment.deletedAt) {
    return (
      <div className="comments-item comments-item--deleted" data-comment-id={comment.id}>
        <span>Comment deleted</span>
      </div>
    );
  }
  return (
    <div
      className={`comments-item${editing ? ' is-editing' : ''}`}
      data-comment-id={comment.id}
      onContextMenu={editing ? undefined : (event) => {
        const point = listMenuPointFrom(event);
        if (point) setMenuPoint(point);
      }}
    >
      {menuPoint && (
        // The menu is portalled, but React still bubbles its clicks here:
        // they must not also open the thread.
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <span style={{ display: 'contents' }} onClick={(event) => event.stopPropagation()}>
        <ListItemContextMenu
          point={menuPoint}
          onClose={() => setMenuPoint(null)}
          items={[
            { label: 'Copy link', onClick: () => onCopyLink(comment) },
            { label: 'Copy text', icon: 'copy', onClick: () => { copyText(comment.body).then((ok) => { if (ok) showToast('Comment copied', 'success'); }); } },
            canWrite && onReply && { label: 'Reply', icon: 'comment', onClick: onReply },
            // A thread's first comment also carries Resolve / Reopen, as under the thread.
            canWrite && onResolve && { label: comment.resolvedAt ? 'Reopen' : 'Resolve', onClick: onResolve },
            mine && canWrite && { label: 'Edit', icon: 'edit', onClick: () => setEditing(comment.id) },
            mine && canWrite && { label: 'Delete', danger: true, onClick: () => onDelete(comment) },
          ]}
        />
        </span>
      )}
      <div className="comments-item__head">
        {/* Owner 2026-11-10 (Comments "very professional"): each comment
            wears its author's face - their own pastel and initials, the same
            disc as the presence row and the share list. */}
        <span
          className="comments-avatar"
          aria-hidden="true"
          style={comment.authorId ? { background: userColorFill(comment.authorId), color: USER_INITIALS_INK } : undefined}
        >
          {comment.authorId ? presenceInitials(personLabel(author)) : '?'}
        </span>
        <span className="comments-item__author">{comment.authorId ? personLabel(author) : 'Former member'}</span>
        <span className="comments-item__time">
          {timeLabel(comment.createdAt)}{comment.editedAt ? ' · edited' : ''}
        </span>
        {/* Editing swaps the icons for Cancel / Save in the same row, so
            nothing below moves (owner 2026-11-09: "it shifts things around"). */}
        {editing ? (
          <span className="comments-item__tools">
            <button type="button" className="comments-text-btn" onClick={() => boxRef.current?.cancel()}>Cancel</button>
            <button type="button" className="comments-text-btn comments-text-btn--primary" data-comment-submit="true" disabled={!canSave} onClick={() => boxRef.current?.submit()}>Save</button>
          </span>
        ) : (
          <span className="comments-item__tools">
            <button type="button" className="comments-icon" aria-label="Copy link to comment" {...tip('Copy link')} onClick={() => onCopyLink(comment)}>
              <Icon name="formatHyperlink" size={14} />
            </button>
            {mine && canWrite && (
              <>
                <button type="button" className="comments-icon" aria-label="Edit comment" {...tip('Edit')} onClick={() => setEditing(comment.id)}>
                  <Icon name="edit" size={14} />
                </button>
                <button type="button" className="comments-icon" aria-label="Delete comment" {...tip('Delete')} onClick={() => onDelete(comment)}>
                  <Icon name="trash" size={14} />
                </button>
              </>
            )}
          </span>
        )}
      </div>
      {editing ? (
        <CommentBox
          ref={boxRef}
          inline
          people={people}
          keepKey={keepKey}
          initial={comment.body}
          initialMentions={comment.mentions}
          placeholder="Edit comment"
          autoFocus
          onDirtyChange={setCanSave}
          onCancel={() => setEditing(null)}
          onSubmit={(body, mentions) => onEdit(comment, body, mentions)}
        />
      ) : (
        <div ref={bodyRef} className="comments-item__body" data-comment-body="true">
          {commentPieces(comment.body, comment.mentions, peopleById).map((piece, i) => (
            piece.mention
              ? <span key={i} className="comments-mention">{piece.text}</span>
              : <React.Fragment key={i}>{piece.text}</React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CommentsPanel({
  documentId,
  user,
  isActive = true,
  pageNum = 1,
  canWrite = false,
  locateHistoryMark = null,
  focusHistoryMark = null,
  selectHistoryMark = null,
  onNavigateToPage = null,
  onRequestSheetClose = null,
  focusRequest = null,
  // Desktop: the rail's title row, where the + for a page comment sits.
  headActionsHost = null,
  onCount = null,
}) {
  const tip = useTooltip();
  const [askConfirm, confirmDialog] = useConfirmDialog();
  const { comments, people, status, applyLocal, reload } = useMarkComments(documentId);
  useLoadAgainWhenBack(status === 'error', reload);
  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const threads = useMemo(() => groupThreads(comments), [comments]);
  const lists = useMemo(() => splitResolvedThreads(threads), [threads]);
  useEffect(() => { onCount?.(lists.open.length); }, [onCount, lists.open.length]);
  const [view, setView] = useState('open'); // 'open' | 'resolved'
  // The panel stays mounted across documents: each one opens on Open.
  useEffect(() => { setView('open'); }, [documentId]);
  const shown = view === 'resolved' ? lists.resolved : lists.open;
  const [draft, setDraft] = useState(null); // { markId, pageNumber }
  // A new thread is open, so starting one shows the Open list, where it lands.
  // It also drops a link's mark, so the link can't pull the list away.
  useEffect(() => {
    if (!draft) return;
    setView('open');
    setHighlightId(null);
  }, [draft]);
  const [replyingTo, setReplyingTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [highlightId, setHighlightId] = useState(null);
  // The thread whose mark was last shown on the page (it stays marked).
  const [activeThreadId, setActiveThreadId] = useState(null);
  const listRef = useRef(null);
  // Somebody's new thread or answer lets the others make room in one glide.
  useListGlide(listRef, `${shown.map((thread) => `${thread.id}:${thread.replies.length}`).join()} ${Boolean(draft)} ${replyingTo}`, `${documentId} ${view}`);
  const userId = user?.id || null;

  // Start a comment on a mark, or show one from a link. A mark that already
  // has a thread opens that thread (reply box ready) instead of a second one,
  // as Drawboard does. Until the comments have loaded we can't know, so the box
  // opens at once and what is typed in it goes along to the thread.
  const [pendingMarkRequest, setPendingMarkRequest] = useState(null);
  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.commentId) {
      setHighlightId(focusRequest.commentId);
    } else if (focusRequest.markId) {
      setPendingMarkRequest(focusRequest);
    } else if (canWrite) {
      setDraft({ markId: null, pageNumber: Number(focusRequest.pageNumber) || pageNum || 1 });
    }
  }, [focusRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pendingMarkRequest || status === 'idle') return;
    const markId = String(pendingMarkRequest.markId);
    const existing = threads.find((t) => t.markId != null && String(t.markId) === markId);
    const openBox = () => setDraft((open) => (open?.markId === markId ? open : { markId, pageNumber: Number(pendingMarkRequest.pageNumber) || pageNum || 1 }));
    if (!existing && status === 'loading') {
      if (canWrite) openBox();
      return;
    }
    setPendingMarkRequest(null);
    const draftKey = keptWordsKey(userId, documentId, `panel-${markId}`);
    const typed = existing && draft?.markId === markId ? readKeptWords(draftKey) : null;
    if (typed && existing.root.resolvedAt) return; // nowhere to reply: the words stay in their own box
    if (typed) {
      keepWords(keptWordsKey(userId, documentId, `reply-${existing.id}`), typed);
      dropKeptWords(draftKey);
    }
    if (existing) {
      setDraft(null);
      setActiveThreadId(existing.id);
      setView(existing.root.resolvedAt ? 'resolved' : 'open');
      if (canWrite && !existing.root.resolvedAt) setReplyingTo(existing.id);
      setHighlightId(existing.root.id);
    } else if (canWrite) {
      openBox();
    }
  }, [pendingMarkRequest, status, threads, canWrite, pageNum]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeDraft = () => { setDraft(null); setPendingMarkRequest(null); };
  // Comment pressed again while its box is open puts the caret back in the box
  // (a box that opens takes it by itself).
  useEffect(() => {
    if (!focusRequest || focusRequest.commentId || !canWrite) return undefined;
    const frame = requestAnimationFrame(() => {
      const box = listRef.current?.querySelector('[data-comment-draft] textarea') || listRef.current?.querySelector('textarea');
      if (box && box !== document.activeElement) box.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, canWrite]);

  // A linked comment in a resolved thread opens the Resolved list (and back),
  // once per link: later list changes never pull the list back to it.
  const viewSetForRef = useRef(null);
  useEffect(() => {
    if (!highlightId) { viewSetForRef.current = null; return; }
    if (viewSetForRef.current === highlightId) return;
    const thread = threads.find((t) => t.root.id === highlightId || t.replies.some((r) => r.id === highlightId));
    if (!thread) return;
    viewSetForRef.current = highlightId;
    setView(thread.root.resolvedAt ? 'resolved' : 'open');
  }, [highlightId, threads]);

  // A link (an e-mail, an issue's drawing) also turns to the comment's page.
  // The file may still be opening, so it asks again until the page is there.
  const [turnTo, setTurnTo] = useState(null);
  const turnedForRef = useRef(null);
  useEffect(() => {
    if (!focusRequest?.commentId || turnedForRef.current === focusRequest) return;
    const root = comments.find((c) => c.id === focusRequest.commentId);
    if (!root) return;
    turnedForRef.current = focusRequest;
    setTurnTo({ page: Number(root.pageNumber) || 1 });
  }, [focusRequest, comments]);
  // The comment a link names can be deleted since. Read the list afresh (a
  // comment made a moment ago may not be here yet), then say so.
  const lookedForRef = useRef(null);
  useEffect(() => {
    const id = focusRequest?.commentId;
    if (!id || status !== 'ready' || lookedForRef.current === focusRequest) return;
    lookedForRef.current = focusRequest;
    if (threadShows(threads, id)) return;
    listMarkComments(supabase, documentId).then((list) => {
      if (lookedForRef.current !== focusRequest) return;
      if (threadShows(groupThreads(list), id)) { list.forEach(applyLocal); return; }
      setHighlightId((current) => (current === id ? null : current));
      showToast("That comment isn't in this document any more.", 'info');
    }).catch(() => {});
  }, [focusRequest, status, threads, documentId, applyLocal]);
  useEffect(() => {
    if (!turnTo) return undefined;
    if (turnTo.page === pageNum || turnTo.tries > 12) { setTurnTo(null); return undefined; }
    const timer = window.setTimeout(() => {
      onNavigateToPage?.(turnTo.page, { fallback: 'nearest', bypassActiveSpace: true });
      setTurnTo({ page: turnTo.page, tries: (turnTo.tries || 0) + 1 });
    }, turnTo.tries ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [turnTo, pageNum]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bring a linked comment into view once it has loaded (view: a link into a
  // resolved thread flips the list first, then scrolls). The mark then
  // clears on its own timer, which a later list change must not cancel.
  const [highlightShown, setHighlightShown] = useState(null);
  useEffect(() => {
    if (!highlightId || !isActive) return;
    const el = listRef.current?.querySelector?.(`[data-comment-id="${highlightId}"]`);
    if (!el) return;
    el.scrollIntoView?.({ block: 'center' });
    setHighlightShown(highlightId);
  }, [highlightId, isActive, comments, view]);
  useEffect(() => {
    if (!highlightShown) return undefined;
    const timer = window.setTimeout(() => {
      setHighlightId((current) => (current === highlightShown ? null : current));
      setHighlightShown(null);
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [highlightShown]);

  // What a thread hangs off: its words and the mark kind's own glyph.
  const markTarget = useCallback((markId, pageNumber) => {
    if (!markId) return { label: `Page ${pageNumber}`, icon: 'pages' };
    const located = typeof locateHistoryMark === 'function' ? locateHistoryMark(markId) : null;
    if (!located) return { label: `Removed mark · page ${pageNumber}`, icon: 'shapes' };
    const typeKey = located.kind === 'surveyMarker' ? 'surveyMarker' : historyTypeKey(located.annotation?.type, located.annotation);
    const noun = historyMarkFilterNoun([{ id: markId, typeKey }]).replace(/^this /, '');
    return { label: `${capitalize(noun)} · page ${located.pageNumber || pageNumber}`, icon: historyGlyphFor(typeKey) };
  }, [locateHistoryMark]);
  const markLabel = (markId, pageNumber) => markTarget(markId, pageNumber).label;

  // Owner 2026-11-09: the zoom to the mark glides, and the mark is picked
  // so you can see which one the comment means.
  const goTo = useCallback((markId, pageNumber) => {
    // As in the Annotations list: what you ask for is never one you can't see.
    if (marksHidden()) setMarksHidden(false);
    const located = markId && typeof locateHistoryMark === 'function' ? locateHistoryMark(markId) : null;
    const page = located?.pageNumber || pageNumber;
    const box = (markId && typeof document !== 'undefined' ? measureMarkBox(document, markId, page) : null)
      || (located?.annotation ? historyAnnotationInkBox(located.annotation) : null);
    const picked = located && typeof selectHistoryMark === 'function' ? selectHistoryMark(markId) : false;
    // Phone: the sheet covers half the page, so it steps down first (as a
    // Search hit does) and the mark lands in the whole view; reopen Comments
    // and the thread is still marked.
    if (typeof onRequestSheetClose === 'function') onRequestSheetClose();
    const focus = () => {
      const focused = typeof focusHistoryMark === 'function' ? focusHistoryMark(page, box, { animate: true }) : false;
      if (!focused) onNavigateToPage?.(page, { fallback: 'nearest', bypassActiveSpace: true });
    };
    // Picking a mark brings up its style row above the page; centre in the
    // view that is left once that row is in (Locate on page waits the same
    // three frames).
    if (picked && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      const raf = window.requestAnimationFrame;
      raf(() => raf(() => raf(focus)));
    } else {
      focus();
    }
  }, [focusHistoryMark, locateHistoryMark, onNavigateToPage, onRequestSheetClose, selectHistoryMark]);

  const linkOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const post = async ({ body, mentions, markId = null, pageNumber, threadId = null }) => {
    setBusy(true);
    try {
      const saved = await addMarkComment(supabase, { documentId, pageNumber, body, markId, threadId, mentions });
      applyLocal(saved);
      if (saved?.mentions?.length) notifyCommentMentions(supabase, saved.id, linkOrigin);
      return true;
    } catch (err) {
      showToast(failureWords('Could not post the comment', err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const edit = async (comment, body, mentions) => {
    try {
      applyLocal(await editMarkComment(supabase, { commentId: comment.id, body, mentions }));
      setEditing(null);
      return true;
    } catch (err) {
      showToast(failureWords('Could not save the change', err));
      return false;
    }
  };
  const remove = (comment) => {
    askConfirm({
      title: 'Delete this comment?',
      message: `It is removed for everyone.${comments.some((c) => c.threadId === comment.id && !c.deletedAt) ? ' Replies stay.' : ''}`,
      confirmLabel: 'Delete',
      danger: true,
    }).then(async (confirmed) => {
      if (!confirmed) return;
      try {
        applyLocal(await deleteMarkComment(supabase, comment.id));
      } catch (err) {
        showToast(failureWords('Could not delete the comment', err));
      }
    });
  };
  // Act first with an Undo on the toast, no confirm (owner rule).
  const setResolved = async (thread, resolved, { quiet = false } = {}) => {
    try {
      applyLocal(await setMarkCommentResolved(supabase, { commentId: thread.root.id, resolved }));
      if (replyingTo === thread.id) setReplyingTo(null);
      if (!quiet) {
        showToast(resolved ? 'Thread resolved' : 'Thread reopened', 'success', {
          duration: 6000,
          action: { label: 'Undo', id: `thread:${thread.root.id}`, onClick: () => { setResolved(thread, !resolved, { quiet: true }); } },
        });
      }
    } catch (err) {
      showToast(failureWords((resolved ? 'Could not resolve the thread' : 'Could not reopen the thread'), err));
    }
  };
  const copyLink = async (comment) => {
    try {
      await navigator.clipboard.writeText(commentShareUrl(window.location, documentId, comment.id));
      showToast('Link copied', 'success');
    } catch {
      showToast('Could not copy the link');
    }
  };

  const itemProps = { peopleById, people, canWrite, onEdit: edit, onDelete: remove, onCopyLink: copyLink, setEditing, tip };

  // Nightly 'page-comments-one': one way to comment on a page, as Drawboard
  // does. The + arms the viewer's Page comment tool, so the comment gets a
  // spot (a pin) and shows here like any other thread. Where pins are off
  // (a file on this device, no account) it starts a page thread as before.
  const pageCommentsOne = isFeatureOn('page-comments-one');
  const newPageComment = () => {
    if (pageCommentsOne && requestPageCommentPin()) {
      // #1968: the prompt lets the press through to the page it points at.
      const touch = typeof onRequestSheetClose === 'function' || window.matchMedia?.('(pointer: coarse), (hover: none)').matches;
      let hint;
      if (touch) {
        hint = showToast('Tap the page where the comment goes.', 'info', { passThrough: true });
      } else {
        hint = showToast('Click the page where the comment goes.', 'info', { passThrough: true });
      }
      setPageCommentHint(hint);
      // #1955: on a phone the Comments sheet and its backdrop covered the
      // page, so the next tap hit the list or just closed the sheet. The
      // sheet steps aside; the armed Page comment tool stays armed.
      if (typeof onRequestSheetClose === 'function') onRequestSheetClose();
      return;
    }
    setDraft({ markId: null, pageNumber: pageNum || 1 });
  };
  const newPageCommentLabel = pageCommentsOne ? 'Page comment' : `Comment on page ${pageNum || 1}`;
  // A pin thread names its kind and opens its card on the page.
  const pinOf = (thread) => (pageCommentsOne && !thread.markId ? thread.root.pin || null : null);
  const pinLabel = (pin, pageNumber) => {
    const code = pinCode(pin);
    return `${code ? `${code} · ` : ''}${PIN_KIND_LABELS[pin.kind] || 'Comment'} on page ${pageNumber}`;
  };
  const showThread = (thread) => {
    setActiveThreadId(thread.id);
    goTo(thread.markId, thread.pageNumber);
    if (pinOf(thread)) setPagePinsState({ openId: thread.id });
  };
  const newButton = canWrite && !draft ? (
    headActionsHost
      ? createPortal(
        <SectionIconButton action="add" label={newPageCommentLabel} data-comment-new="true" onClick={newPageComment} />,
        headActionsHost,
      )
      // The empty list has its own button for this, so a phone never shows two.
      : threads.length === 0 && status === 'ready' ? null : (
        <button type="button" className="comments-text-btn comments-new" data-comment-new="true" onClick={newPageComment}>
          <Icon name="plus" size={14} /> {newPageCommentLabel}
        </button>
      )
  ) : null;
  // A press anywhere on a thread (not on its buttons or a text box) shows its mark.
  const openThread = (event, thread) => {
    if (event.target.closest?.('button, textarea, input, a, [role="listbox"]')) return;
    if (typeof window !== 'undefined' && String(window.getSelection?.() || '')) return;
    showThread(thread);
  };

  const filter = threads.length > 0 ? (
    <div className="comments-filter" data-glide="filter" role="group" aria-label="Show threads">
      {[['open', 'Open', lists.open.length], ['resolved', 'Resolved', lists.resolved.length]].map(([key, label, count]) => (
        <button
          key={key}
          type="button"
          className={`comments-filter__btn${view === key ? ' is-on' : ''}`}
          aria-pressed={view === key}
          data-comment-filter={key}
          // Picking a list yourself drops a link's mark, so it can't pull
          // the list back to its thread.
          onClick={() => { setView(key); setHighlightId(null); setHighlightShown(null); }}
        >
          {label} <span className="comments-filter__count">{count}</span>
        </button>
      ))}
    </div>
  ) : null;

  // A file opened with no account lives in this browser only: nobody else
  // can read a comment on it, so say what would let them (KAL-658).
  if (isDeviceDocumentId(documentId)) {
    return (
      <div className="comments-panel" data-testid="comments-panel" ref={listRef}>
        <AccountNeededNote name="comments">
          Comments are for files in an account, where other people can read and answer them.
        </AccountNeededNote>
      </div>
    );
  }

  return (
    <div className="comments-panel" data-testid="comments-panel" ref={listRef}>
      {newButton}
      {filter}
      {draft && (
        <div className="comments-thread comments-thread--draft" data-comment-draft={draft.markId || `page-${draft.pageNumber}`}>
          <div className="comments-thread__target">
            <Icon name={markTarget(draft.markId, draft.pageNumber).icon} size={13} />
            <span>{markLabel(draft.markId, draft.pageNumber)}</span>
          </div>
          <CommentBox
            people={people}
            keepKey={keptWordsKey(userId, documentId, `panel-${draft.markId || 'page'}`)}
            placeholder="Add a comment. Type @ to mention someone."
            submitLabel="Post"
            autoFocus
            busy={busy}
            onCancel={closeDraft}
            onSubmit={async (body, mentions) => {
              const ok = await post({ body, mentions, markId: draft.markId, pageNumber: draft.pageNumber });
              if (ok) closeDraft();
              return ok;
            }}
          />
        </div>
      )}
      {status === 'loading' && threads.length === 0 && !draft && <div className="comments-empty">Loading comments…</div>}
      {status === 'error' && (
        <div className="comments-empty">
          {loadFailedWords('Comments couldn’t load')}
          <button type="button" className="hub-btn panel-empty__btn dialog-touch-pad" onClick={reload}>Try again</button>
        </div>
      )}
      {status === 'ready' && threads.length === 0 && !draft && (
        <div className="comments-empty">
          No comments yet. {canWrite ? 'Pick a mark and press Comment.' : ''}
          {canWrite && <button type="button" className="hub-btn panel-empty__btn dialog-touch-pad" data-comment-new="true" onClick={newPageComment}>Comment on this page</button>}
        </div>
      )}
      {threads.length > 0 && shown.length === 0 && !draft && (
        <div className="comments-empty">
          {view === 'resolved' ? 'No resolved threads.' : 'No open threads. Resolved ones are under Resolved.'}
        </div>
      )}
      {shown.map((thread) => (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the label button is the keyboard way in
        <div
          key={thread.id}
          className={`comments-thread${[thread.root, ...thread.replies].some((c) => c.id === highlightId) ? ' is-highlighted' : ''}${activeThreadId === thread.id ? ' is-active' : ''}${thread.root.resolvedAt ? ' is-resolved' : ''}`}
          data-comment-thread={thread.id}
          data-glide={thread.id}
          data-comment-resolved={thread.root.resolvedAt ? 'true' : undefined}
          onClick={(event) => openThread(event, thread)}
        >
          <button
            type="button"
            className="comments-thread__target comments-thread__target--link"
            {...tip(thread.markId || pinOf(thread) ? 'Show on the page' : `Go to page ${thread.pageNumber}`)}
            onClick={() => showThread(thread)}
            data-comment-pin={pinOf(thread)?.kind}
          >
            {pinOf(thread)
              ? <PinKindGlyph kind={pinOf(thread).kind} size={13} />
              : <Icon name={markTarget(thread.markId, thread.pageNumber).icon} size={13} />}
            <span>{pinOf(thread) ? pinLabel(pinOf(thread), thread.pageNumber) : markLabel(thread.markId, thread.pageNumber)}</span>
          </button>
          {thread.root.resolvedAt && (
            <div className="comments-resolved-note" data-comment-resolved-note="true">
              <Icon name="check" size={12} />
              <span>
                Resolved{thread.root.resolvedBy ? ` by ${thread.root.resolvedBy === userId ? 'you' : personLabel(peopleById.get(thread.root.resolvedBy))}` : ''} · {timeLabel(thread.root.resolvedAt)}
              </span>
            </div>
          )}
          <CommentItem comment={thread.root} keepKey={keptWordsKey(userId, documentId, `edit-${thread.root.id}`)} mine={thread.root.authorId === userId} editing={editing === thread.root.id} onReply={thread.root.resolvedAt ? null : () => setReplyingTo(thread.id)} onResolve={() => setResolved(thread, !thread.root.resolvedAt)} {...itemProps} />
          {thread.replies.map((reply) => (
            <div key={reply.id} className="comments-reply">
              <CommentItem comment={reply} keepKey={keptWordsKey(userId, documentId, `edit-${reply.id}`)} mine={reply.authorId === userId} editing={editing === reply.id} onReply={thread.root.resolvedAt ? null : () => setReplyingTo(thread.id)} {...itemProps} />
            </div>
          ))}
          {canWrite && thread.root.resolvedAt && (
            <div className="comments-thread__actions">
              <button type="button" className="comments-text-btn comments-reply-btn" data-comment-reopen={thread.id} onClick={() => setResolved(thread, false)}>
                Reopen
              </button>
            </div>
          )}
          {canWrite && !thread.root.resolvedAt && (replyingTo === thread.id ? (
            <div className="comments-reply">
              <CommentBox
                people={people}
                keepKey={keptWordsKey(userId, documentId, `reply-${thread.id}`)}
                placeholder="Reply. Type @ to mention someone."
                submitLabel="Reply"
                autoFocus
                busy={busy}
                onCancel={() => setReplyingTo(null)}
                onSubmit={async (body, mentions) => {
                  const ok = await post({ body, mentions, threadId: thread.id, pageNumber: thread.pageNumber });
                  if (ok) setReplyingTo(null);
                  return ok;
                }}
              />
            </div>
          ) : (
            <div className="comments-thread__actions">
              <button type="button" className="comments-text-btn comments-reply-btn" data-comment-reply={thread.id} onClick={() => setReplyingTo(thread.id)}>
                Reply
              </button>
              <button type="button" className="comments-text-btn" data-comment-resolve={thread.id} onClick={() => setResolved(thread, true)}>
                Resolve
              </button>
            </div>
          ))}
        </div>
      ))}
      {confirmDialog}
    </div>
  );
}
