/* Projects: the Issues or Tasks list of one project (flag `project-issues`,
   Drawboard Projects parity, rows IS-01..58 of
   drawboard-trial/deep/projects-parity-spec.md).

   A table (ID, Summary, Status, Assignee, Links, Due) with search by title or
   ID, quick filters (Created by me, Assigned to me, Due soon, Overdue),
   status-group chips, tag chips, an assignee picker, sortable headers, Show
   archived, select mode (Archive, Export, Delete) and an Issues Register CSV.
   A row opens its detail beside the list (in a sheet on a phone): summary,
   description, status, assignee, due date, tags, linked documents, then
   Discussion and Activity. Survey's way where it reads better: changes save
   as you go, and Archive / Delete act at once with an Undo toast instead of a
   confirm (Survey rule). */
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTooltip } from '../components/Tooltip';
import { Icon, Avatar, EmptyState } from '../home/HubShell';
import MenuRows from '../components/MenuRows.jsx';
import BusyLabel from '../components/BusyLabel';
import { ListRowsSkeleton } from '../components/Skeleton.jsx';
import DialogCard, { DIALOG_FIELD_STYLE, DIALOG_LABEL_STYLE } from '../components/DialogCard.jsx';
import DismissBarrier from '../components/DismissBarrier';
import { searchedFor } from '../components/ClearSearch.jsx';
import MotionPresence from '../components/MotionPresence.jsx';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import ValueSelect from '../components/ValueSelect.jsx';
import SectionIconButton from '../components/SectionIconButton.jsx';
import { presenceInitials } from '../components/presenceIdentity.js';
import { useVisibleProjectSelection } from '../home/useVisibleProjectSelection';
import { checkboxProps } from '../utils/keyActivate';
import { keyboardControlProps } from '../utils/keyboardActivation.js';
import { isPhoneLayout } from '../utils/layoutMode.js';
import { usePhoneBackLayer } from '../utils/backNavigation.js';
import { nextDocumentSelection } from '../home/documentSelection.js';
import { dismissToast, showToast } from '../utils/toast';
import { afterUndoWindow } from '../utils/undoWindow.js';
import { plainRequestError } from '../utils/plainRequestError.js';
import { withoutTextFlips } from '../utils/searchText.js';
import { useLeaveWarning } from '../utils/useLeaveWarning.js';
import { saveFile } from '../tools/browser.js';
import {
  ITEM_KINDS, ITEM_SORTS, QUICK_FILTERS, STATUS_GROUPS,
  allItemTags, assigneeOptions, describeEvent, filterItems, formatDue, groupCounts, isDueSoon, isOverdue,
  itemCode, itemsCsv, localDay, parseItemTags, readItemsSort, registerFileName, sortItems, statusInfo, statusesFor, timeAgo, writeItemsSort,
} from './projectItems.js';
import {
  useProjectItems, loadItemEvents, loadItemComments, deleteItemComment, loadLatestComments,
  notifyItemAssignee, findItemPin,
} from './projectItemsData.js';
import { COMMENT_LIVE_TABLES, applyLiveComment } from './projectLiveSync.js';
import { useProjectLive } from './useProjectLive.js';
import { supabase } from '../supabaseClient';
import { clashToastText, typedOverToastText, waitingComments } from './projectItemsOutbox.js';
import {
  createSafeLazyExport, ItemDetailErrorBoundary, ItemSectionErrorBoundary,
} from './ItemDetailBoundary.jsx';
import { safeArray, safeItemLinks, safeItemTags, safeKindInfo } from './itemDetailSafetyLogic.js';
import { isFeatureOn } from '../featureFlags.js';
import { requestMarkCommentsFocus } from '../services/markCommentsFocus.js';
import useLoadAgainWhenBack from '../hooks/useLoadAgainWhenBack.js';
import './projectItems.css';

// #2481: a change made with no signal waits on this device.
// With a signal but no answer from the server, the signal is not to blame.
const savedOnDevice = () => (navigator.onLine === false
  ? 'Saved on this device. It syncs when you are back online.'
  : 'Saved on this device. We can’t reach the server. Survey will try again.');
const SAVED_TOAST_ID = 'project-items-saved-on-device';

// Nightly 'project-photos': loads only when an item opens with the flag on.
// Wrapped so a stale post-deploy chunk or undefined module never crashes the
// issue detail or the whole app (#1871).
const ItemPhotosLazy = createSafeLazyExport(
  () => import('../projectPhotos/ProjectPhotosPanel.jsx'),
  { pick: (m) => m?.ItemPhotos, label: 'Photos', testAttr: 'data-item-photos-fallback' },
);

function PopMenu({ anchorRect, items, onClose, minWidth = 180 }) {
  const tip = useTooltip();
  const ref = useRef(null);
  if (!anchorRect) return null;
  const phone = isPhoneLayout();
  const width = phone ? Math.max(minWidth, 200) : minWidth;
  const est = items.length * (phone ? 44 : 28) + 10;
  let top = anchorRect.bottom + 4;
  if (top + est > window.innerHeight - 8) top = Math.max(8, anchorRect.top - est - 4);
  const left = Math.max(8, Math.min(anchorRect.right - width, window.innerWidth - width - 8));
  return createPortal(
    <>
      <DismissBarrier insideRefs={[ref]} onDismiss={onClose} menu />
      {/* A short screen (a phone held sideways) scrolls the rows instead of
          cutting off the bottom ones (the phone list menu's sort rows). */}
      <div ref={ref} role="menu" className="hub-menu" data-item-menu style={{ top, left, minWidth: width, maxHeight: Math.max(120, window.innerHeight - top - 8), overflowY: 'auto', overscrollBehavior: 'contain' }}>
        <MenuRows items={items} tip={tip} onClose={onClose} />
      </div>
    </>,
    document.body,
  );
}

/* Phones keep the browser's own list (ValueSelect's rule); elsewhere the
   app's drop-down. */
function FieldSelect({ label, value, options, onChange, disabled, testId }) {
  if (isPhoneLayout()) {
    return (
      <select
        className="item-native-select"
        aria-label={label}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.detail ? `${o.label}, ${o.detail}` : o.label}</option>)}
      </select>
    );
  }
  return (
    <span data-testid={testId} style={{ display: 'block' }}>
      <ValueSelect label={label} value={value} options={options} onChange={onChange} disabled={disabled} size="sm" />
    </span>
  );
}

function StatusChip({ status, kind }) {
  const info = statusInfo(status);
  return <span className={`item-status is-${info.tone}`} data-item-status={info.key} data-item-kind={kind}><i aria-hidden="true" />{info.label}</span>;
}

function Person({ id, lookup, size = 18, empty = 'Unassigned' }) {
  if (!id) return <span className="item-person is-empty">{empty}</span>;
  const m = lookup(id);
  const name = m?.name || 'Teammate';
  return (
    <span className="item-person">
      <Avatar initials={presenceInitials(name)} id={id} size={size} />
      <span className="item-person__name">{name}</span>
    </span>
  );
}

/* Save-as-you-go text: commits on blur or Enter (Shift+Enter in the
   description makes a new line). */
function CommitText({ value, onCommit, multiline = false, placeholder, label, disabled, className, testId }) {
  const initial = value == null ? '' : String(value);
  const [draft, setDraft] = useState(initial);
  const focused = useRef(false);
  const cancel = useRef(false);
  const cancelEdit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    // blur runs before React applies setDraft. Never commit the canceled edit.
    cancel.current = true;
    setDraft(initial);
    e.currentTarget.blur();
  };
  // A saved change gets a fresh box, so the browser's own Undo can't bring
  // back older text and save it over someone else's (#2535).
  const [saves, setSaves] = useState(0);
  const saved = useRef(initial);
  const showSaved = () => {
    setDraft(initial);
    if (saved.current !== initial) { saved.current = initial; setSaves((n) => n + 1); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!focused.current) showSaved(); }, [initial]);
  // What the box held when it took focus. Left as it was, it saves nothing,
  // even if someone else saved new text meanwhile.
  const before = useRef(initial);
  const commit = () => {
    if ((draft || '') === before.current) showSaved();
    // Text that arrived while this box was in use (a live change from another
    // screen) is about to be replaced: hand it over, so the person hears of it.
    else if ((draft || '') !== initial) onCommit(withoutTextFlips(draft), initial.trim() === before.current.trim() ? undefined : initial);
  };
  useLeaveWarning(draft !== initial && draft !== before.current);
  const common = {
    value: draft,
    placeholder,
    'aria-label': label,
    'data-testid': testId,
    disabled,
    className,
    onFocus: () => { focused.current = true; cancel.current = false; before.current = draft; },
    maxLength: multiline ? 10000 : 200,
    'data-cancel-edit-on-escape': '',
    onBlur: () => { focused.current = false; if (!cancel.current) commit(); },
    onChange: (e) => setDraft(e.target.value),
  };
  if (multiline) {
    return <textarea key={saves} {...common} rows={4} onKeyDown={(e) => { if (e.key === 'Escape' && !e.nativeEvent.isComposing) cancelEdit(e); }} />;
  }
  return (
    <input
      key={saves}
      {...common}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); }
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) cancelEdit(e);
      }}
    />
  );
}

function ItemDetail({
  item, kind, lookup, members, documents, userId, canEdit, canDelete, phone, project, photosOn = false,
  onUpdate, onClose, onDuplicate, onArchive, onUnarchive, onDelete, onOpenDocument,
  hiddenComments, onDeleteComment, onAddComment, pending,
}) {
  const tip = useTooltip();
  const [tab, setTab] = useState('discussion');
  const [menu, setMenu] = useState(null);
  const [events, setEvents] = useState([]);
  const [loadedComments, setComments] = useState([]);
  // A deleted comment hides at once, while its Undo is up.
  const waiting = useMemo(() => waitingComments(pending, item.id), [pending, item.id]);
  const comments = useMemo(() => [...loadedComments, ...waiting.filter((w) => !loadedComments.some((c) => c.id === w.id))]
    .filter((c) => !hiddenComments?.has(c.id)), [loadedComments, waiting, hiddenComments]);
  // An item made with no signal has nothing on the server to read yet.
  const onlyHere = safeArray(pending).some((op) => op.type === 'create' && op.id === item.id);
  const onlyHereRef = useRef(onlyHere);
  onlyHereRef.current = onlyHere;
  const [commentStatus, setCommentStatus] = useState('loading');
  const [activityFailed, setActivityFailed] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  useLeaveWarning(Boolean(commentDraft.trim()));
  const [tagDraft, setTagDraft] = useState('');
  const [sending, setSending] = useState(false);
  const today = localDay();
  const k = safeKindInfo(kind, item?.kind, ITEM_KINDS);
  const safeDocs = useMemo(() => safeArray(documents).filter((d) => d && d.id != null), [documents]);
  const safeMembers = useMemo(() => safeArray(members).filter((m) => m && m.id != null), [members]);
  const safeLinks = useMemo(() => safeItemLinks(item?.links), [item?.links]);
  const safeTags = useMemo(() => safeItemTags(item?.tags), [item?.tags]);

  // Only the newest Activity read is shown: an older one that comes back
  // late never replaces a fuller log.
  const eventsReadRef = useRef(0);
  const refreshEvents = useCallback(async () => {
    const read = ++eventsReadRef.current;
    if (onlyHereRef.current) { setActivityFailed(false); return; }
    const raw = await loadItemEvents(item.id).catch(() => ({ error: true }));
    if (read !== eventsReadRef.current) return;
    setActivityFailed(Boolean(raw?.error));
    if (raw?.error) return;
    const res = { events: safeArray(raw?.events) };
    if (read === eventsReadRef.current) setEvents(res.events);
  }, [item.id]);
  // Only the newest read lands: a slow answer for the item shown before
  // never replaces this item's thread.
  const commentsReadRef = useRef(0);
  const readingCommentsRef = useRef(false);
  const refreshComments = useCallback(async ({ quiet = false } = {}) => {
    const read = ++commentsReadRef.current;
    if (onlyHereRef.current) { setCommentStatus('ready'); return; }
    readingCommentsRef.current = true;
    if (!quiet) setCommentStatus('loading');
    const res = await loadItemComments(item.id).catch(() => ({ error: true }));
    if (read !== commentsReadRef.current) return;
    readingCommentsRef.current = false;
    if (!quiet || !res?.error) setCommentStatus(res?.error ? 'error' : 'ready');
    if (!res?.error) setComments(safeArray(res?.comments));
  }, [item.id]);
  // A teammate's comment shows, and one they delete goes, while the details
  // are open (#2551). A change heard during a read is read again, since that
  // answer may be from before it.
  useProjectLive({
    client: supabase, projectId: item.project_id, enabled: Boolean(item.project_id), tables: COMMENT_LIVE_TABLES,
    reload: () => refreshComments({ quiet: true }),
    onChange: (_table, payload) => {
      setComments((cur) => applyLiveComment(cur, payload, { itemId: item.id }));
      if (readingCommentsRef.current && (payload?.new?.item_id === item.id || payload?.eventType === 'DELETE')) refreshComments();
    },
  });

  useEffect(() => {
    setTab('discussion');
    setCommentDraft('');
    setTagDraft('');
    setComments([]);
    setEvents([]);
    refreshComments();
    refreshEvents();
    return () => {
      eventsReadRef.current += 1;
      commentsReadRef.current += 1;
    };
  }, [item.id, refreshComments, refreshEvents]);
  // A waiting comment that went stays where it was, and what could not be
  // read with no signal is read once there is one.
  const wasWaitingRef = useRef(waiting);
  useLayoutEffect(() => {
    const went = wasWaitingRef.current.filter((w) => !waiting.some((c) => c.id === w.id));
    wasWaitingRef.current = waiting;
    if (!went.length) return;
    setComments((cur) => [...cur, ...went.filter((w) => !cur.some((c) => c.id === w.id)).map((w) => ({ ...w, waiting: false }))]);
    refreshComments({ quiet: true });
  }, [waiting, refreshComments]);
  useEffect(() => {
    const again = () => { refreshComments({ quiet: true }); refreshEvents(); };
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [refreshComments, refreshEvents]);
  useLoadAgainWhenBack(commentStatus === 'error', () => refreshComments());
  useLoadAgainWhenBack(activityFailed, () => refreshEvents());
  // A saved change adds a line to the Activity tab.
  useEffect(() => { refreshEvents(); }, [item.updated_at, refreshEvents]);

  const save = async (patch) => {
    const res = await onUpdate(item.id, patch);
    if (res?.error) showToast(`Survey could not save that change. ${plainRequestError(res.error)}`, 'error');
    else if (res?.queued) showToast(savedOnDevice(), 'info', { id: SAVED_TOAST_ID });
    return res;
  };
  // Two people typing in one box: the last save stays, and it says what it
  // replaced, with a way to put that back (#2490).
  const saveText = async (field, text, replaced) => {
    const res = await save({ [field]: text });
    if (replaced === undefined || res?.error || res?.queued || res?.stale) return;
    showToast(typedOverToastText(item, field, replaced), 'info', {
      id: `item-clash-${item.id}-${field}`,
      duration: Infinity,
      action: { label: 'Use the other one', onClick: () => save({ [field]: replaced }) },
    });
  };
  // Nightly 'item-assign-email': the new assignee gets an email with a link.
  const [assignEmailOn] = useState(() => isFeatureOn('item-assign-email'));
  const assign = async (id) => {
    const res = await save({ assignee_id: id });
    // A change still waiting on this device is not on the server's log yet.
    if (!assignEmailOn || res?.error || res?.queued || !id || id === userId) return;
    const out = await notifyItemAssignee(item.id);
    if (out.sent) {
      const name = safeMembers.find((m) => m.id === id)?.name || 'They';
      showToast(`${name} will get an email about ${itemCode(item.kind, item.number)}.`, 'success');
    }
  };

  const addTags = () => {
    const next = parseItemTags(tagDraft);
    if (!next.length) return;
    setTagDraft('');
    save((now) => {
      const merged = [...safeItemTags(now?.tags)];
      for (const t of next) if (!merged.some((m) => m.toLowerCase() === t.toLowerCase())) merged.push(t);
      return { tags: merged.slice(0, 20) };
    });
  };

  const linkedIds = new Set(safeLinks.map((l) => l.document_id));
  const unlinked = safeDocs.filter((d) => !linkedIds.has(d.id));
  const docName = (id) => safeDocs.find((d) => d.id === id)?.name || 'Removed document';

  const send = async () => {
    const body = withoutTextFlips(commentDraft).trim();
    if (!body || sending) return;
    setSending(true);
    const res = await onAddComment(item.id, body);
    setSending(false);
    if (res.error) { showToast('Survey could not send that comment. Try again.', 'error'); return; }
    if (res.queued) showToast(savedOnDevice(), 'info', { id: SAVED_TOAST_ID });
    setCommentDraft((current) => current === commentDraft ? '' : current);
    if (res.comment) setComments((cur) => cur.some(c => c.id === res.comment.id) ? cur : [...cur, res.comment]);
  };

  const archived = Boolean(item.archived_at);
  const menuItems = [
    ...(canEdit ? [{ label: 'Duplicate', onClick: () => onDuplicate(item) }] : []),
    ...(canDelete && !archived ? [{ label: 'Archive', icon: 'download', onClick: () => onArchive([item.id]) }] : []),
    ...(canDelete && archived ? [{ label: 'Unarchive', icon: 'undo', onClick: () => onUnarchive([item.id]) }] : []),
    ...(canDelete && archived ? [{ label: 'Delete', danger: true, onClick: () => onDelete([item.id]) }] : []),
  ];

  return (
    <div className={`item-detail${phone ? ' is-sheet' : ''}`} data-item-detail={item.id} role={phone ? 'dialog' : 'region'} aria-modal={phone || undefined} aria-label={`${itemCode(item.kind, item.number)} details`}>
      <div className="item-detail__head">
        <span className="item-code" data-item-code>{itemCode(item.kind, item.number)}</span>
        {archived && <span className="item-archived-badge">Archived</span>}
        <span style={{ flex: 1 }} />
        {menuItems.length > 0 && (
          <button
            type="button"
            className="hub-icon-btn"
            aria-haspopup="menu"
            aria-label={`More for ${itemCode(item.kind, item.number)}`}
            {...tip('More')}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu((m) => (m ? null : r)); }}
          ><Icon name="more" size={14} /></button>
        )}
        <button type="button" className="hub-icon-btn" aria-label="Close details" {...tip('Close')} onClick={onClose}><Icon name="close" size={14} /></button>
      </div>
      <div className="item-detail__body slim-scroll">
        <CommitText
          className="item-title-input"
          label="Summary"
          placeholder={`${k.one} summary`}
          value={item.title}
          disabled={!canEdit}
          testId="item-title"
          onCommit={(title, replaced) => saveText('title', String(title ?? '').slice(0, 200), replaced)}
        />
        <div className="item-fields">
          <label className="item-field-label" htmlFor={`item-status-${item.id}`}>Status</label>
          <FieldSelect
            label="Status"
            testId="item-status-select"
            value={item.status || 'draft'}
            disabled={!canEdit}
            options={statusesFor(item.kind).map((s) => ({ value: s.key, label: s.label }))}
            onChange={(status) => save({ status })}
          />
          <span className="item-field-label">Assignee</span>
          <FieldSelect
            label="Assignee"
            testId="item-assignee-select"
            value={item.assignee_id || ''}
            disabled={!canEdit}
            options={[{ value: '', label: 'Unassigned' }, ...assigneeOptions(safeMembers, userId, item.assignee_id)]}
            onChange={(id) => assign(id || null)}
          />
          <span className="item-field-label">Due date</span>
          <span className="item-due-field">
            <input
              type="date"
              aria-label="Due date"
              data-testid="item-due"
              className={`item-date${isOverdue(item, today) ? ' is-overdue' : ''}`}
              value={typeof item.due_date === 'string' ? item.due_date.slice(0, 10) : ''}
              disabled={!canEdit}
              onChange={(e) => save({ due_date: e.target.value || null })}
            />
            {item.due_date && canEdit && (
              <button type="button" className="hub-icon-btn" aria-label="Clear due date" {...tip('Clear due date')} onClick={() => save({ due_date: null })}><Icon name="close" size={12} /></button>
            )}
          </span>
          <span className="item-field-label">Labels</span>
          <span className="item-tags-field">
            {safeTags.map((t) => (
              <span key={t} className="item-tag">
                {t}
                {canEdit && (
                  <button type="button" aria-label={`Remove label ${t}`} onClick={() => save((now) => ({ tags: safeItemTags(now?.tags).filter((x) => x !== t) }))}><Icon name="close" size={10} /></button>
                )}
              </span>
            ))}
            {canEdit && (
              <input
                className="item-tag-input"
                aria-label="Add labels"
                placeholder={safeTags.length ? 'Add label' : 'Separate labels with commas'}
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onBlur={addTags}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTags(); } }}
              />
            )}
          </span>
        </div>
        <span className="item-field-label item-block-label">Description</span>
        <CommitText
          multiline
          className="item-description"
          label="Description"
          placeholder="Add a description"
          value={item.description}
          disabled={!canEdit}
          testId="item-description"
          onCommit={(description, replaced) => saveText('description', String(description ?? '').slice(0, 10000), replaced)}
        />
        <span className="item-field-label item-block-label">Linked documents<b className="hub-section-count">{safeLinks.length}</b></span>
        <div className="item-links" data-item-links>
          {safeLinks.map((l) => (
            <div key={l.document_id} className="item-link-row">
              <button type="button" className="item-link-open" onClick={() => { const d = safeDocs.find((x) => x.id === l.document_id); if (d) { onClose?.(); onOpenDocument?.(d); findItemPin(item.id, d.id).then((commentId) => { if (commentId) requestMarkCommentsFocus({ documentId: String(d.id), commentId }); }); } }}>
                <Icon name="document" size={13} contentType="document" />
                <span>{docName(l.document_id)}</span>
              </button>
              {canEdit && (
                <button type="button" className="hub-icon-btn" aria-label={`Unlink ${docName(l.document_id)}`} {...tip('Unlink')} onClick={() => save((now) => ({ links: safeItemLinks(now?.links).filter((x) => x.document_id !== l.document_id) }))}><Icon name="close" size={12} /></button>
              )}
            </div>
          ))}
          {canEdit && unlinked.length > 0 && (
            <FieldSelect
              label="Link a document"
              testId="item-link-select"
              value=""
              options={[{ value: '', label: 'Link a document…' }, ...unlinked.map((d) => ({ value: d.id, label: d.name || 'Untitled document' }))]}
              onChange={(id) => { if (id) save((now) => ({ links: [...safeItemLinks(now?.links).filter((x) => x.document_id !== id), { document_id: id }] })); }}
            />
          )}
          {!safeLinks.length && !(canEdit && unlinked.length) && <span className="meta item-empty-line">No linked documents.</span>}
        </div>
        {photosOn && project && (
          <ItemSectionErrorBoundary label="Photos" testAttr="data-item-photos-fallback" resetKey={item.id}>
            <Suspense fallback={null}>
              <ItemPhotosLazy project={project} item={item} canEdit={canEdit} lookupMember={lookup} />
            </Suspense>
          </ItemSectionErrorBoundary>
        )}
        <div className="item-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'discussion'} className={tab === 'discussion' ? 'is-on' : ''} onClick={() => setTab('discussion')}>
            Discussion{(comments.length > 0 || commentStatus === 'ready') && <b className="hub-section-count">{comments.length}</b>}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'activity'} className={tab === 'activity' ? 'is-on' : ''} onClick={() => setTab('activity')}>Activity</button>
        </div>
        {tab === 'discussion' ? (
          <div className="item-discussion" data-item-discussion>
            {commentStatus === 'loading' && <span role="status" className="meta">Loading comments…</span>}
            {commentStatus === 'error' && <div role="alert" className="list-load-error">Could not load comments. <button className="btn" type="button" onClick={refreshComments}>Try again</button></div>}
            {commentStatus === 'ready' && comments.length === 0 && <span className="meta item-empty-line">No comments yet.</span>}
            {comments.map((c, idx) => (
              <div key={c.id ?? idx} className="item-comment">
                <Avatar initials={presenceInitials(lookup(c.author_id)?.name || 'Teammate')} id={c.author_id} size={22} />
                <div className="item-comment__text">
                  <div className="item-comment__meta"><b>{lookup(c.author_id)?.name || 'Teammate'}</b> · {c.waiting ? 'Waiting to send' : timeAgo(c.created_at)}</div>
                  <div className="item-comment__body">{c.body}</div>
                </div>
                {canEdit && (commentStatus === 'ready' || c.waiting) && c.author_id === userId && (
                  <button
                    type="button"
                    className="hub-icon-btn"
                    aria-label="Delete comment"
                    {...tip('Delete comment')}
                    onClick={() => onDeleteComment(c.id)}
                  ><Icon name="trash" size={12} /></button>
                )}
              </div>
            ))}
            {canEdit && <div className="item-comment-box">
              <textarea
                aria-label="Write a comment"
                data-testid="item-comment-input"
                placeholder="Write a comment"
                rows={2}
                maxLength={4000}
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
              />
              <button type="button" className="btn primary" data-testid="item-comment-send" disabled={!commentDraft.trim() || sending || commentStatus === 'loading'} onClick={send}>Send</button>
            </div>}
          </div>
        ) : (
          <div className="item-activity" data-item-activity>
            {events.map((ev, idx) => (
              <div key={ev.id ?? idx} className="item-event">
                <b>{lookup(ev.actor_id)?.name || 'Teammate'}</b> {describeEvent(ev, { memberName: (id) => lookup(id)?.name, kind })}
                <span className="meta"> · {timeAgo(ev.created_at)}</span>
              </div>
            ))}
            {activityFailed && <div role="alert" className="list-load-error">Could not load activity. <button className="btn" type="button" onClick={refreshEvents}>Try again</button></div>}
            {!activityFailed && events.length === 0 && <span className="meta item-empty-line">Nothing yet.</span>}
          </div>
        )}
      </div>
      {menu && <PopMenu anchorRect={menu} items={menuItems} onClose={() => setMenu(null)} />}
    </div>
  );
}

export default function ProjectItemsPanel({
  project, kind = 'issue', user = null, role = 'viewer', members = [], lookupMember, documents = [],
  onOpenDocument, phone: phoneProp, photosOn = false, openItemId = null, onShownItemChange = null,
}) {
  const tip = useTooltip();
  const phone = phoneProp ?? isPhoneLayout();
  const k = ITEM_KINDS[kind] || ITEM_KINDS.issue;
  const userId = user?.id || null;
  const canEdit = role === 'owner' || role === 'editor';
  const canDelete = role === 'owner';
  // How a send of offline work went (#2481, #2457): a clash keeps the other
  // person's value and offers "Keep mine"; a refused change says so.
  const dataRef = useRef(null);
  const lookupRef = useRef(lookupMember);
  lookupRef.current = lookupMember;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const onSyncResult = useCallback((result) => {
    const memberName = (id) => lookupRef.current?.(id)?.name || '';
    for (const c of result.conflicts) {
      for (const clash of c.fields) {
        showToast(clashToastText(c, clash, { memberName }), 'info', {
          id: `item-clash-${c.op.id}-${clash.field}`,
          duration: Infinity,
          action: {
            label: 'Keep mine',
            onClick: async () => {
              const res = await dataRef.current?.update(c.op.id, { [clash.field]: clash.mine });
              if (res?.error) showToast(`Survey could not save that change. ${plainRequestError(res.error)}`, 'error');
            },
          },
        });
      }
    }
    for (const r of result.refused) {
      const msg = r.error?.message ? plainRequestError(r.error.message) : 'The server refused it.';
      if (r.op.type === 'comment') {
        showToast(`Survey could not send the comment "${r.op.body}". ${msg}`, 'error', { duration: Infinity });
      } else if (r.op.type === 'create') {
        const one = (ITEM_KINDS[r.op.row?.kind] || ITEM_KINDS.issue).one.toLowerCase();
        showToast(`Survey could not add the ${one} "${r.op.row?.title || ''}" made offline. ${msg}`, 'error', { duration: Infinity });
      } else {
        const it = dataRef.current?.items.find((i) => i.id === r.op.id);
        showToast(`Survey could not save a change made offline${it ? ` to ${itemCode(it.kind, it.number)}` : ''}. ${msg}`, 'error');
      }
    }
    // Nightly 'item-assign-email': an assignment kept offline emails its
    // assignee once it is on the server (the email reads the server's log).
    if (isFeatureOn('item-assign-email')) {
      for (const x of [...result.sent, ...result.conflicts]) {
        const to = x.written?.includes('assignee_id') ? x.item?.assignee_id : null;
        if (to && to !== userIdRef.current) notifyItemAssignee(x.item.id).catch(() => {});
      }
    }
    if (result.sent.length && !result.conflicts.length && !result.refused.length && !result.remaining.length) {
      showToast('Changes made offline are synced.', 'success', { id: SAVED_TOAST_ID });
    }
  }, []);
  const data = useProjectItems({ projectId: project?.id, userId, onSyncResult });
  useLoadAgainWhenBack(Boolean(data.error), data.reload);
  dataRef.current = data;
  const { items } = data;
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState(() => new Set());
  const [groups, setGroups] = useState(() => new Set());
  const [tagFilter, setTagFilter] = useState(() => new Set());
  const [assignee, setAssignee] = useState('all');
  const [archived, setArchived] = useState(false);
  // The picked order stays after a reload, as the file list's does (#2611).
  const [sort, setSort] = useState(() => readItemsSort(globalThis.localStorage));
  const [openId, setOpenId] = useState(openItemId);
  // A photo's link chip opens its item here (Nightly 'project-photos').
  useEffect(() => { if (openItemId) setOpenId(openItemId); }, [openItemId]);
  // The project list keeps the item showing for a reload (home/hubPlace.js).
  useEffect(() => { onShownItemChange?.(openId); }, [openId, onShownItemChange]);
  const [selecting, setSelecting] = useState(false);
  const [picks, setSel] = useState(() => new Set());
  usePhoneBackLayer(selecting, () => { setSelecting(false); setSel(new Set()); });
  const [menu, setMenu] = useState(null); // { rect, items }
  const [createDraft, setCreateDraft] = useState(null); // { title: string } | null (#1743)
  useLeaveWarning(Boolean(createDraft?.title.trim()));
  const [createBusy, setCreateBusy] = useState(false);
  // Set before React draws the disabled button: a triple click made three
  // issues (#2572).
  const createInFlightRef = useRef(false);
  const [hiddenIds, setHiddenIds] = useState(() => new Set()); // deleted, Undo still open
  const hideOwnerRef = useRef(new Map()); // id -> the delete that hid it
  const [hiddenComments, setHiddenComments] = useState(() => new Set());
  const [width, setWidth] = useState(1000);
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const pickAnchorRef = useRef(null); // the row a Shift-click range starts from

  // The list's own width (the details pane takes a share of the panel).
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const nextWidth = entries?.[0]?.contentRect?.width;
      if (Number.isFinite(nextWidth)) setWidth(nextWidth);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new project or list starts clean, but for an item asked for from
  // outside (a photo's link chip, an "assigned to you" email link).
  const openItemIdRef = useRef(openItemId);
  openItemIdRef.current = openItemId;
  useEffect(() => {
    setOpenId(openItemIdRef.current || null); setSel(new Set()); setSelecting(false); setQ(''); setQuick(new Set());
    setGroups(new Set()); setTagFilter(new Set()); setAssignee('all'); setArchived(false);
    setCreateDraft(null); setCreateBusy(false); createInFlightRef.current = false;
  }, [project?.id, kind]);

  const lookup = useCallback((id) => (lookupMember ? lookupMember(id) : null), [lookupMember]);
  const memberName = useCallback((id) => lookup(id)?.name || '', [lookup]);
  const today = localDay();
  const listItems = useMemo(() => items.filter((i) => i.kind === kind), [items, kind]);
  const tags = useMemo(() => allItemTags(listItems), [listItems]);
  const archivedCount = useMemo(() => listItems.filter((i) => i.archived_at).length, [listItems]);
  // Every filter but the status chips; their counts follow it (#2612).
  const matching = useMemo(() => filterItems(listItems, {
    q, quick, tags: tagFilter, archived, userId, today,
    assignees: assignee === 'all' ? new Set() : new Set([assignee]),
  }), [archived, assignee, listItems, q, quick, tagFilter, today, userId]);
  const counts = useMemo(() => groupCounts(matching, { archived }), [archived, matching]);
  const shown = useMemo(() => sortItems(filterItems(matching, { groups, archived }), sort.key, sort.dir, { memberName }), [archived, groups, matching, memberName, sort]);
  const open = listItems.find((i) => i.id === openId) || null;
  const split = !phone && (rootRef.current?.clientWidth || width) >= 860;
  const compact = width < 640;
  const sheetRef = useRef(null);
  const closeDetails = () => setOpenId(null);
  useFocusTrap(sheetRef, Boolean(open && !split), { onEscape: closeDetails, avoidTextFields: true });

  const toggle = (setter) => (key) => setter((cur) => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const createItem = () => {
    if (!canEdit) { showToast(`Only editors can add ${k.many.toLowerCase()}.`, 'info'); return; }
    setCreateDraft({ title: '' });
  };

  const submitCreateItem = async (event) => {
    event?.preventDefault?.();
    if (createBusy || createInFlightRef.current || !createDraft) return;
    const title = withoutTextFlips(createDraft.title).trim();
    if (!title) return;
    createInFlightRef.current = true;
    setCreateBusy(true);
    const res = await data.create(kind, { title });
    createInFlightRef.current = false;
    if (res.stale) return;
    setCreateBusy(false);
    if (res.error) { showToast(`Survey could not add the ${k.one.toLowerCase()}. ${plainRequestError(res.error)}`, 'error'); return; }
    if (res.queued) showToast(savedOnDevice(), 'info', { id: SAVED_TOAST_ID });
    setCreateDraft(null);
    setArchived(false);
    setOpenId(res.item.id);
  };

  const archiveIds = (ids) => changeArchive(ids, true);
  const unarchiveIds = (ids) => changeArchive(ids, false);
  const changeArchive = async (ids, archive) => {
    const { confirmed, error, stale } = await (archive ? data.archive(ids) : data.unarchive(ids));
    const verb = archive ? 'archive' : 'unarchive';
    if (error) {
      const failed = ids.length - confirmed.length;
      showToast(`Survey could not ${verb} ${failed === 1 ? '1 item' : failed + ' items'}. ${plainRequestError(error)}`, 'error');
    }
    if (!confirmed.length) return;
    if (!stale) {
      if (confirmed.includes(openId)) setOpenId(null);
      setSel((current) => {
        const remaining = new Set(current);
        confirmed.forEach(id => remaining.delete(id));
        return remaining;
      });
    }
    const label = confirmed.length === 1 ? k.one : `${confirmed.length} ${k.many.toLowerCase()}`;
    showToast(`${label} ${verb}d`, 'info', {
      action: { label: 'Undo', id: confirmed.join(','), onClick: async () => {
        const result = await (archive ? data.unarchive(confirmed) : data.archive(confirmed));
        if (result.error) showToast('Survey could not undo that change. Please try again.', 'error');
      } },
    });
  };
  /* Delete cannot be undone on the server, so it waits 5 s for Undo. The
     toast is taken down when the 5 s are up (even if a hover paused its own
     clock), so Undo is never on screen after the delete has gone out. */
  const deleteIds = (ids) => {
    if (ids.includes(openId)) setOpenId(null);
    setSel(new Set());
    let undone = false;
    // Each row remembers the latest delete that hid it, so an older delete's
    // timer never shows a row a newer delete is still holding back.
    const token = {};
    ids.forEach((id) => hideOwnerRef.current.set(id, token));
    const unhide = () => setHiddenIds((cur) => {
      const n = new Set(cur);
      ids.forEach((id) => {
        if (hideOwnerRef.current.get(id) !== token) return;
        hideOwnerRef.current.delete(id);
        n.delete(id);
      });
      return n;
    });
    // The queue may evict a repeat synchronously. Hide first so that
    // Undo (including eviction) always restores the intended rows.
    setHiddenIds((cur) => new Set([...cur, ...ids]));
    const undo = () => {
      undone = true;
      unhide();
    };
    const toastId = showToast(ids.length === 1 ? `${k.one} deleted` : `${ids.length} ${k.many.toLowerCase()} deleted`, 'info', {
      action: { label: 'Undo', id: ids.join(','), onClick: undo },
      onEvict: undo,
      duration: 5000,
    });
    afterUndoWindow(async () => {
      dismissToast(toastId);
      if (undone) return;
      unhide();
      const res = await data.remove(ids);
      if (res.error) showToast(plainRequestError(res.error), 'error');
    }, 5000);
  };

  /* A comment's delete waits 5 s for Undo too (#2551). It lives here, not in
     the details, so Undo still works after the details close. Once sent, the
     id stays hidden: an open thread never shows the comment again. */
  const deleteComment = (id) => {
    let undone = false;
    setHiddenComments((cur) => new Set(cur).add(id));
    const unhide = () => setHiddenComments((cur) => { const n = new Set(cur); n.delete(id); return n; });
    const undo = () => { undone = true; unhide(); };
    const toastId = showToast('Comment deleted', 'info', {
      action: { label: 'Undo', id, onClick: undo },
      onEvict: undo,
      duration: 5000,
    });
    afterUndoWindow(async () => {
      dismissToast(toastId);
      if (undone) return;
      if (data.dropComment(id)) return;
      const res = await deleteItemComment(id);
      if (res.error) { unhide(); showToast('Survey could not delete that comment.', 'error'); }
    }, 5000);
  };

  const duplicateItem = async (item) => {
    const res = await data.duplicate(item);
    if (res.stale) return;
    if (res.error) { showToast(`Survey could not duplicate that. ${plainRequestError(res.error)}`, 'error'); return; }
    setArchived(false);
    setOpenId(res.item.id);
    if (res.queued) showToast(savedOnDevice(), 'info', { id: SAVED_TOAST_ID });
    else showToast(`${itemCode(res.item.kind, res.item.number)} added`, 'success');
  };

  const exportCsv = async (list) => {
    let latest;
    try {
      latest = await loadLatestComments(project.id);
    } catch {
      showToast('Could not load the latest comments. Please retry the export.', 'error');
      return;
    }
    const csv = itemsCsv(list, {
      memberName,
      docName: (id) => documents.find((d) => d.id === id)?.name || '',
      lastComment: (id) => latest.get(id) || '',
    });
    saveFile(csv, registerFileName(project?.name, kind), 'text/csv;charset=utf-8');
  };

  const rowMenu = (item) => [
    ...(canEdit ? [{ label: 'Duplicate', onClick: () => duplicateItem(item) }] : []),
    ...(canDelete && !item.archived_at ? [{ label: 'Archive', icon: 'download', onClick: () => archiveIds([item.id]) }] : []),
    ...(canDelete && item.archived_at ? [{ label: 'Unarchive', icon: 'undo', onClick: () => unarchiveIds([item.id]) }] : []),
    ...(canDelete && item.archived_at ? [{ label: 'Delete', danger: true, onClick: () => deleteIds([item.id]) }] : []),
  ];

  const sortBy = (key) => {
    const next = sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'number' ? 'desc' : 'asc' };
    setSort(next);
    writeItemsSort(globalThis.localStorage, next);
  };
  // KAL-926: the phone has no column heads to tap, so its list menu sorts
  // by the same fields the desktop's heads do (tap the picked one again to
  // turn it round).
  const phoneSortRows = phone ? [
    { separator: true, key: 'sort-separator' },
    ...[['number', 'ID'], ['title', 'Summary'], ['status', 'Status'], ['assignee', 'Assignee'], ['due', 'Due']].map(([key, label]) => ({
      label: `Sort by ${label}${sort.key === key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}`,
      icon: sort.key === key ? 'check' : false,
      onClick: () => sortBy(key),
    })),
  ] : [];
  const listMenu = [
    { label: archived ? `Show unarchived ${k.many.toLowerCase()}` : `Show archived ${k.many.toLowerCase()} (${archivedCount})`, icon: 'history', onClick: () => { setArchived((a) => !a); setSel(new Set()); setOpenId(null); } },
    ...(canEdit ? [{ label: 'Export CSV', icon: 'fileCsv', onClick: () => exportCsv(shown) }] : []),
    ...phoneSortRows,
  ];

  const visible = shown.filter((i) => !hiddenIds.has(i.id));
  const sel = useVisibleProjectSelection(visible, picks, setSel);
  const selItems = visible.filter((i) => sel.has(i.id));
  const allSel = selItems.length === visible.length && visible.length > 0;

  const headCell = (key, label, className = '') => {
    const on = sort.key === key;
    return (
      <button
        type="button"
        className={`item-th ${className}${on ? ' is-sorted' : ''}`}
        aria-label={`Sort by ${label}`}
        onClick={() => sortBy(key)}
      >
        {label}{on && <Icon name={sort.dir === 'asc' ? 'chevronUp' : 'chevronDown'} size={10} />}
      </button>
    );
  };

  const memberOptions = [
    { value: 'all', label: 'Any assignee' },
    { value: 'none', label: 'Unassigned' },
    ...assigneeOptions(members, userId),
  ];

  const filtersOn = q || quick.size || groups.size || tagFilter.size || assignee !== 'all';
  // Nothing raised yet: the search, Select, filter chips (all at 0) and a
  // second coral New button sat over the empty state, which has its own
  // (polish pass, KAL-652). They show once there is one. The same goes when
  // every one is archived: the chips all read 0 and filter nothing. A filter
  // left on keeps the bar, so Clear stays in reach.
  const nothingYet = !data.loading && listItems.length === 0 && !archived;
  const nothingOpen = nothingYet || (!data.loading && !archived && !filtersOn && listItems.length === archivedCount);
  const clearFilters = () => { setQ(''); setQuick(new Set()); setGroups(new Set()); setTagFilter(new Set()); setAssignee('all'); };

  const detail = open && (
    <ItemDetail
      key={open.id}
      item={open} kind={kind} lookup={lookup} members={members} documents={documents} userId={userId}
      canEdit={canEdit} canDelete={canDelete} phone={!split} project={project} photosOn={photosOn}
      onUpdate={data.update} onClose={closeDetails} onDuplicate={duplicateItem}
      onArchive={archiveIds} onUnarchive={unarchiveIds} onDelete={deleteIds} onOpenDocument={onOpenDocument}
      hiddenComments={hiddenComments} onDeleteComment={deleteComment} onAddComment={data.comment} pending={data.pending}
    />
  );
  const detailSheet = (
    <MotionPresence open={Boolean(open)}>
      {open && (
        <div ref={sheetRef} className="survey-hub item-sheet-layer">
          <button
            type="button"
            className="item-sheet-scrim"
            aria-hidden="true"
            tabIndex={-1}
            data-glyph-only=""
            onMouseDown={(event) => event.preventDefault()}
            onClick={closeDetails}
          />
          <ItemDetailErrorBoundary itemCode={itemCode(open.kind, open.number)} resetKey={open.id} phone onClose={closeDetails}>
            {detail}
          </ItemDetailErrorBoundary>
        </div>
      )}
    </MotionPresence>
  );

  return (
    <div ref={rootRef} className={`project-items${split ? ' is-split' : ''}${split && open ? ' has-detail' : ''}${phone ? ' is-phone' : ''}${compact ? ' is-compact' : ''}`} data-project-items={kind}>
      <div ref={listRef} className="project-items__list">
        <div className="project-items__bar">
          {canEdit && !nothingOpen && (
            <button type="button" className="btn primary hub-new-btn" data-testid="item-new" onClick={createItem}>
              <Icon name="plus" size={11} />New {k.one.toLowerCase()}
            </button>
          )}
          {!nothingOpen && <div className="hub-search item-search">
            <Icon name="search" size={13} color="var(--ink-200)" />
            <input
              aria-label={`Search ${k.many.toLowerCase()}`}
              data-testid="item-search"
              placeholder="Search by summary or ID"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>}
          <span style={{ flex: 1 }} />
          {canEdit && !nothingOpen && <SectionIconButton
            action="select"
            phone={phone}
            label={selecting ? 'Done' : 'Select'}
            nothingToSelect={visible.length === 0}
            active={selecting}
            onClick={() => { setSelecting((s) => !s); setSel(new Set()); pickAnchorRef.current = null; }}
          />}
          <button
            type="button"
            className="hub-icon-btn"
            aria-haspopup="menu"
            aria-label={`${k.many} list options`}
            data-testid="item-list-menu"
            {...tip(`${k.many} list options`)}
            onClick={(e) => { const rect = e.currentTarget.getBoundingClientRect(); setMenu((m) => (m ? null : { rect, items: listMenu })); }}
          ><Icon name="moreHorizontal" size={14} /></button>
        </div>
        {!nothingOpen && <div className="project-items__chips" data-item-chips>
          {QUICK_FILTERS.map((f) => (
            <button key={f.key} type="button" className="item-chip" aria-pressed={quick.has(f.key)} onClick={() => toggle(setQuick)(f.key)}>{f.label}</button>
          ))}
          <span className="item-chip-sep" aria-hidden="true" />
          {STATUS_GROUPS.map((g) => (
            <button key={g.key} type="button" className="item-chip" aria-pressed={groups.has(g.key)} onClick={() => toggle(setGroups)(g.key)}>
              {g.label}<b className="hub-section-count">{counts[g.key]}</b>
            </button>
          ))}
          {tags.length > 0 && <span className="item-chip-sep" aria-hidden="true" />}
          {tags.map((t) => (
            <button key={t} type="button" className="item-chip is-tag" aria-pressed={tagFilter.has(t)} onClick={() => toggle(setTagFilter)(t)}>{t}</button>
          ))}
          <span className="item-assignee-filter">
            <FieldSelect label="Assignee filter" testId="item-assignee-filter" value={assignee} options={memberOptions} onChange={setAssignee} />
          </span>
          {/* Its place is kept while no filter is on: in a narrow window it wrapped
              to a row of its own and pushed the list down as it came. */}
          <button type="button" className="item-chip is-clear" style={filtersOn ? undefined : { visibility: 'hidden' }} onClick={clearFilters}>Clear</button>
        </div>}
        {archived && (
          <div className="item-archived-note">
            Showing archived {k.many.toLowerCase()}.{' '}
            {/* The way back sat only in the ... menu. */}
            <button type="button" className="btn ghost item-archived-back" onClick={() => { setArchived(false); setSel(new Set()); setOpenId(null); }}>Show open {k.many.toLowerCase()}</button>
          </div>
        )}
        {selecting && (
          <div className="project-items__bulk" data-item-bulk>
            <button
              type="button"
              className="item-select-all"
              role="checkbox"
              aria-label="Select all"
              aria-checked={allSel ? true : selItems.length ? 'mixed' : false}
              disabled={!visible.length}
              onClick={() => setSel(allSel ? new Set() : new Set(visible.map((i) => i.id)))}
            >
              <span className={`item-check${selItems.length ? ' is-on' : ''}`} aria-hidden="true">
                {selItems.length > 0 && <Icon name={allSel ? 'check' : 'minus'} size={10} color="var(--accent-text)" />}
              </span>
              <span className="meta">{selItems.length} selected</span>
            </button>
            <span style={{ flex: 1 }} />
            {canDelete && !archived && <button type="button" className="btn" disabled={!selItems.length} onClick={() => archiveIds(selItems.map((i) => i.id))}>Archive</button>}
            {canDelete && archived && <button type="button" className="btn" disabled={!selItems.length} onClick={() => unarchiveIds(selItems.map((i) => i.id))}>Unarchive</button>}
            {canEdit && <button type="button" className="btn" disabled={!selItems.length} onClick={() => exportCsv(selItems)}>Export</button>}
            {canDelete && archived && <button type="button" className="btn danger" disabled={!selItems.length} onClick={() => deleteIds(selItems.map((i) => i.id))}>Delete</button>}
          </div>
        )}
        {!phone && visible.length > 0 && (
          <div className={`item-row item-row--head${selecting ? ' has-check' : ''}`} role="row">
            {selecting ? <span /> : null}
            {headCell('number', 'ID')}
            {headCell('title', 'Summary')}
            {headCell('status', 'Status')}
            {!compact && headCell('assignee', 'Assignee')}
            {!compact && <span className="item-th is-static">Links</span>}
            {headCell('due', 'Due')}
            <span />
          </div>
        )}
        {data.error && (
          <div role="alert" className="item-empty-line list-load-error">
            Could not load {k.many.toLowerCase()}.{listItems.length > 0 ? ' Showing the last loaded list.' : ''}
            <button type="button" className="btn" onClick={data.reload}>Try again</button>
          </div>
        )}
        <div className="project-items__rows slim-scroll" role="list" data-item-rows>
          {data.error && !listItems.length ? null : data.loading && !listItems.length ? (
            <ListRowsSkeleton rows={4} bare label={`Loading ${k.many.toLowerCase()}…`} />
          ) : visible.length === 0 ? (
            listItems.length === 0 && !archived ? (
              canEdit ? (
                <EmptyState icon="listChecks" line={`No ${k.many.toLowerCase()} yet`} description={`Raise ${kind === 'issue' ? 'an issue' : 'a task'} with an ID, a status, an assignee and a due date, and link it to drawings.`} actionLabel={`New ${k.one.toLowerCase()}`} onAction={createItem} />
              ) : (
                <div className="meta item-empty-line">No {k.many.toLowerCase()} yet.</div>
              )
            ) : !archived && !filtersOn && archivedCount > 0 ? (
              /* Every one is archived and no filter is on: "match these
                 filters" was wrong (KAL-652), and the bare line sat where
                 Tasks shows its full empty state. */
              <EmptyState
                icon="listChecks"
                line={`No open ${k.many.toLowerCase()}`}
                description={`${archivedCount} archived ${archivedCount === 1 ? k.one.toLowerCase() : k.many.toLowerCase()}. New ones show here.`}
                actionLabel={canEdit ? `New ${k.one.toLowerCase()}` : undefined}
                onAction={canEdit ? createItem : undefined}
                secondaryLabel={`Show archived (${archivedCount})`}
                onSecondary={() => { setArchived(true); setSel(new Set()); setOpenId(null); }}
              />
            ) : (
              /* The bare grey line, as Documents had: now the same empty
                 state with the way back. */
              archived && !filtersOn ? (
                <EmptyState
                  icon="history"
                  line={`No archived ${k.many.toLowerCase()}`}
                  secondaryLabel={`Show open ${k.many.toLowerCase()}`}
                  onSecondary={() => { setArchived(false); setSel(new Set()); setOpenId(null); }}
                />
              ) : q.trim() && !quick.size && !groups.size && !tagFilter.size && assignee === 'all' ? (
                <EmptyState
                  icon="search"
                  line={`No ${k.many.toLowerCase()} match your search`}
                  description={searchedFor(q)}
                  secondaryLabel="Clear search"
                  onSecondary={() => setQ('')}
                />
              ) : (
                <EmptyState
                  icon="search"
                  line={`No ${k.many.toLowerCase()} match these filters`}
                  secondaryLabel="Clear filters"
                  onSecondary={clearFilters}
                />
              )
            )
          ) : visible.map((item) => {
            const isSel = sel.has(item.id);
            const overdue = isOverdue(item, today);
            const soon = !overdue && isDueSoon(item, today);
            // Shift takes every row from the last one picked, as Documents does (#2614).
            const onRow = (e) => {
              if (!selecting) { setOpenId(item.id); return; }
              const order = visible.map((i) => i.id);
              const anchor = pickAnchorRef.current;
              const range = Boolean(e?.shiftKey) && order.includes(anchor);
              pickAnchorRef.current = item.id;
              setSel((cur) => (range
                ? new Set([...cur, ...nextDocumentSelection({ order, anchor, id: item.id, mode: 'range' }).selected])
                : nextDocumentSelection({ selected: cur, id: item.id, mode: 'toggle' }).selected));
            };
            const menuItems = rowMenu(item);
            if (phone) {
              return (
                <div
                  key={item.id}
                  role="listitem"
                  data-item-row={item.id}
                  className={`item-card${isSel ? ' is-selected' : ''}${item.id === openId ? ' is-open' : ''}`}
                  onClick={onRow}
                  {...keyboardControlProps()}
                >
                  <div className="item-card__top">
                    <span className="item-code">{itemCode(item.kind, item.number)}</span>
                    <StatusChip status={item.status} kind={item.kind} />
                    <span style={{ flex: 1 }} />
                    {selecting && <span className={`item-check${isSel ? ' is-on' : ''}`}>{isSel && <Icon name="check" size={10} color="var(--accent-text)" />}</span>}
                  </div>
                  <div className="item-card__title">{item.title || <span className="meta">No summary</span>}</div>
                  <div className="item-card__meta">
                    <Person id={item.assignee_id} lookup={lookup} size={16} />
                    {item.due_date && <span className={`item-due${overdue ? ' is-overdue' : ''}${soon ? ' is-soon' : ''}`}>{formatDue(item.due_date, today)}</span>}
                    {(item.links || []).length > 0 && <span className="item-links-count"><Icon name="formatHyperlink" size={11} />{item.links.length}</span>}
                  </div>
                </div>
              );
            }
            return (
              <div
                key={item.id}
                role="listitem"
                data-item-row={item.id}
                className={`item-row${selecting ? ' has-check' : ''}${isSel ? ' is-selected' : ''}${item.id === openId ? ' is-open' : ''}`}
                onClick={onRow}
                onMouseDown={(e) => { if (selecting && e.shiftKey) e.preventDefault(); /* no text selection */ }}
                data-held-menu=""
                onContextMenu={(e) => { if (!menuItems.length) return; e.preventDefault(); setMenu({ rect: { left: e.clientX, right: e.clientX + 180, top: e.clientY, bottom: e.clientY }, items: menuItems }); }}
                {...keyboardControlProps()}
              >
                {selecting ? (
                  <span className={`item-check${isSel ? ' is-on' : ''}`} {...checkboxProps(isSel, onRow, `Select ${itemCode(item.kind, item.number)}`)} onClick={(e) => { e.stopPropagation(); onRow(e); }}>
                    {isSel && <Icon name="check" size={10} color="var(--accent-text)" />}
                  </span>
                ) : null}
                <span className="item-code">{itemCode(item.kind, item.number)}</span>
                <span className="item-title">
                  <span className="item-title__text">{item.title || <span className="meta">No summary</span>}</span>
                  {!compact && (item.tags || []).slice(0, 2).map((t) => <span key={t} className="item-tag is-small">{t}</span>)}
                </span>
                <StatusChip status={item.status} kind={item.kind} />
                {!compact && <Person id={item.assignee_id} lookup={lookup} />}
                {!compact && <span className="item-links-count">{(item.links || []).length ? <><Icon name="formatHyperlink" size={11} />{item.links.length}</> : <span className="meta">—</span>}</span>}
                <span className={`item-due${overdue ? ' is-overdue' : ''}${soon ? ' is-soon' : ''}`}>{item.due_date ? formatDue(item.due_date, today) : <span className="meta">—</span>}</span>
                {menuItems.length ? (
                  <button
                    type="button"
                    className="hub-icon-btn"
                    aria-haspopup="menu"
                    aria-label={`More for ${itemCode(item.kind, item.number)}`}
                    {...tip('More')}
                    onClick={(e) => { e.stopPropagation(); const rect = e.currentTarget.getBoundingClientRect(); setMenu((m) => (m ? null : { rect, items: menuItems })); }}
                  ><Icon name="more" size={14} /></button>
                ) : <span />}
              </div>
            );
          })}
        </div>
      </div>
      {split ? (
        <MotionPresence open={Boolean(open)} kind="panel">
          {open && (
            <div className="item-detail-slot">
              <ItemDetailErrorBoundary itemCode={itemCode(open.kind, open.number)} resetKey={open.id} phone={false} onClose={closeDetails}>
                {detail}
              </ItemDetailErrorBoundary>
            </div>
          )}
        </MotionPresence>
      ) : (typeof document !== 'undefined' && document.body ? createPortal(detailSheet, document.body) : detailSheet)}
      {menu && <PopMenu anchorRect={menu.rect} items={menu.items} onClose={() => setMenu(null)} />}
      <DialogCard
        open={Boolean(createDraft)}
        as="form"
        title={`New ${k.one.toLowerCase()}`}
        ariaLabel={`New ${k.one.toLowerCase()}`}
        busy={createBusy}
        atRoot
        onClose={() => { if (!createBusy) setCreateDraft(null); }}
        cardProps={{ onSubmit: submitCreateItem, 'data-testid': 'new-item-dialog' }}
        footer={(
          <>
            <button type="button" className="hub-btn dialog-touch-pad" disabled={createBusy} onClick={() => setCreateDraft(null)}>Cancel</button>
            <button type="submit" className="hub-btn hub-btn--primary dialog-touch-pad" style={{ minWidth: 92 }} disabled={createBusy || !createDraft?.title?.trim()}>
              <BusyLabel busy={createBusy} doing="Creating…">{`Create ${k.one.toLowerCase()}`}</BusyLabel>
            </button>
          </>
        )}
      >
        <label htmlFor="new-project-item-title" style={DIALOG_LABEL_STYLE}>Title</label>
        <input
          id="new-project-item-title"
          type="text"
          data-autofocus=""
          className="dialog-prompt-input"
          data-testid="new-item-title"
          style={DIALOG_FIELD_STYLE}
          placeholder={`Short ${k.one.toLowerCase()} summary`}
          value={createDraft?.title || ''}
          onChange={(e) => setCreateDraft({ title: e.target.value })}
          maxLength={200}
        />
      </DialogCard>
    </div>
  );
}

/* Files · Issues · Tasks, above the open project (one row of tabs). */
export function ProjectItemsTabs({ value, onChange, counts = {}, issues = true, activity = false, photos = false }) {
  const tabs = [
    { key: 'files', label: 'Files' },
    ...(issues ? [{ key: 'issue', label: 'Issues' }, { key: 'task', label: 'Tasks' }] : []),
    // Nightly 'project-activity': Drawboard's project Activity page.
    ...(activity ? [{ key: 'activity', label: 'Activity' }] : []),
    // Nightly 'project-photos': Drawboard's project Photos page.
    ...(photos ? [{ key: 'photos', label: 'Photos' }] : []),
  ];
  return (
    <div className="project-items-tabs" role="tablist" aria-label="Project lists" data-project-items-tabs>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          className={value === t.key ? 'is-on' : ''}
          onClick={() => onChange(t.key)}
        >
          {t.label}{counts[t.key] != null && <b className="hub-section-count">{counts[t.key]}</b>}
        </button>
      ))}
    </div>
  );
}
