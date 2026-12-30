/* Survey Hub — Documents tab.
   Faithful port of the Claude Design prototype (survey-hub/layout2-ledger.jsx,
   Ledger_Documents): a sortable spec-ledger with a side preview pane.

   The markup, styling, spacing, columns and preview sections mirror the
   mockup element for element. Only the data is swapped: real documents are
   mapped into the display shape the markup expects. Fields the app does not
   store yet (page count, revision, per-event activity) fall back gracefully
   without changing the layout.
*/
import { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { searchedFor } from '../components/ClearSearch.jsx';
import useStaysForExit from '../hooks/useStaysForExit.js';
import { MOTION_MS, prefersReducedMotion } from '../utils/motion.js';
import { isFeatureOn } from '../featureFlags.js';
import { requestHomeDownload } from '../utils/homeDownload.js';
import { useTooltip } from '../components/Tooltip';
import { createPortal } from 'react-dom';
import { HubShell, Icon, Avatar, NoPreview, PdfThumb, Search, EmptyState } from './HubShell';
import { countLabel } from './countLabel.js';
import { splitFileNameLines } from './fileNameDisplay.js';
import { presenceInitials } from '../components/presenceIdentity.js';
import SectionIconButton, { SelectModeButtons } from '../components/SectionIconButton.jsx';
import SwipeActionsRow, { buildSwipeActions } from '../components/SwipeActionsRow.jsx';
import { MoveCopyModal, RenameModal } from './BulkModals';
import PdfPageThumb from './PdfPageThumb';
import { useThumbnailBackfill } from '../hooks/useThumbnailBackfill';
import { useStorage } from '../hooks/useDatabase';
import { useOfflineDocumentActions } from './offlineDocumentActions.js';
import { useDeviceFileRows, deleteDeviceFile, deleteDeviceFiles, renameDeviceFile } from './deviceFileActions.js';
import useBrowserOnline from '../hooks/useBrowserOnline.js';
import { getDocumentCollaborators, getDocumentOwnerProfile } from '../services/documentAnnotationService';
import { supabase } from '../supabaseClient';
import { documentTeamRows } from './documentTeam.js';
import { subscribeLibraryChange } from '../hooks/libraryChangeBus.js';
import Spinner from '../components/Spinner';
import DismissBarrier from '../components/DismissBarrier';
import { clickableProps } from '../utils/keyActivate';
import useModalFocusTrap from './useModalFocusTrap';
import { isPhoneLayout } from '../utils/layoutMode.js';
import {
  cloudDocumentSelectionBlock, duplicateSelection, confirmedTransferFiles, deleteDocumentSelection,
  documentDeleteBlock, documentMoreItems, documentRegisterItems, documentSelectionShareBlock,
} from './documentSelectionShare.js';
import { canManageDocument, lockedBlock, manageSelectionBlock, shareBlockReason } from './documentPermissions.js';
import { activateOrExplain } from '../utils/disabledReasonToast.js';
import { dateWords } from '../utils/dateWords.js';
import MenuRows from '../components/MenuRows.jsx';
import MotionPresence from '../components/MotionPresence.jsx';
import NewDocumentDialog from './NewDocumentDialog.jsx';
import PaperTemplatesDialog, { createNotebookPaperFile } from './PaperTemplatesDialog.jsx';
import { useSampleDrawing } from './useSampleDrawing.js';
import useFileDropZone from '../hooks/useFileDropZone';
import FileDropOverlay from '../components/FileDropOverlay';
import { dismissToast, showToast } from '../utils/toast';
import {
  DOCUMENT_DRAG_TYPE,
  movedToProjectMessage,
  nextDocumentSelection,
  selectionBeforeClick,
  pruneSelection,
  selectAllCheckState,
  selectionModeFromEvent,
} from './documentSelection.js';
import { DOCUMENT_NAME_MAX } from './documentNameRules.js';
import { keyboardControlProps } from '../utils/keyboardActivation.js';
import { preloadPdfViewerNow } from '../utils/pdfViewerPrefetch.js';
import { useRowHold } from './rowLongPress.js';
import {
  DENSITY_ROW, HOME_SORTS, contentBoxWidth, docsNavHasActive, LIST_DENSITIES, firstSortDir, homeLedgerColumns, homeViewCounts, inHomeView,
  matchesHomeSearch, readHomeSort, readListView, relativeTime, sortHomeRows, tagCounts, writeHomeSort, writeListView,
  EDITED_RANGES, HOME_COLUMN_OPTIONS, HOME_FILTER_TEXT, NO_PROJECT, homeColumnKeys, homeFilterActiveCount, passesEditedRange, passesLabelFilter,
  passesProjectFilter, projectFilterKey, readHomeColumns, toggleHomeColumn, toggleInList, writeHomeColumns,
  formatSize,
} from './homeLibrary.js';
import { useHomeExtras } from './homeLibraryData.js';
import { RowsInTurn } from './rowsInTurn.js';
import { KeepPlace, placeStyle } from './keepPlace.js';
import { useListGlide } from '../utils/listGlide.js';
import BusyLabel from '../components/BusyLabel';
import { DocumentsSkeleton, ListRowsSkeleton } from '../components/Skeleton';
import { clearDocumentsViewRequest, peekDocumentsViewRequest, publishDocumentsRail } from './documentsRail.js';
import { HOME_VIEW_LABEL, HomeFilterButton, HomeNavSection, ViewCount, HomeTiles, ListViewButton, TagCell, TagPopover } from './HomeLibraryBits.jsx';
import { ReviewChips, ReviewFields, ReviewLine, useDocumentReviews, useReviewPeople } from './DocumentReviewBits.jsx';
import { EMPTY_REVIEW_FILTER, ledgerRowHeight, REVIEW_STATUSES, passesReviewFilter, reviewFilterIsEmpty, reviewStatusCounts, reviewStatus } from './documentReview.js';
import { BulkChoiceDialog, RegisterChips, SheetDetailsDialog, SheetLine, disciplineChoices, hasSheetLine } from './SheetRegisterBits.jsx';
import { downloadCsv, useSheetRegister } from './sheetRegisterData.js';
import {
  EMPTY_REGISTER_FILTER, REGISTER_SORTS, disciplineCounts, matchesRegisterSearch, passesRegisterFilter,
  registerCsv, registerCsvName, registerFilterIsEmpty, sheetInfo, sortRegisterRows,
} from '../sheets/sheetRegister.js';
import useMenuExit from '../hooks/useMenuExit.js';

/* A whole-pixel line: at the page's 1.4 the row came to 61.58px, and the
   opaque name cell then rounded over the 1px line under some rows. */
const rowNameStyle = { fontWeight: 600, fontSize: 13, lineHeight: '18px', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' };

const ledgerHeader = {
  background: 'var(--ink-700)',
  borderBottom: '1px solid var(--ink-500)',
  borderTop: 0,
  /* Column labels: 11/600 in normal case with no tracking, the viewer's
     label style (owner 2026-10-02, UI consistency audit). */
  fontSize: 11, letterSpacing: 0,
  color: 'var(--ink-200)', fontWeight: 600,
  padding: '8px 0',
  /* The cells mix plain labels and flex groups (File, Sheet number, Status)
     beside a taller columns button; centre them all, or the plain labels sat
     4px above the File group (tester walk, Nov 17). */
  alignItems: 'center',
  /* The rows carry a 2px left edge (gold on the previewed row); the header
     keeps the same edge so its select-all box and labels sit over the row
     boxes and cells, not 2px left of them (owner 2026-10-28). */
  borderLeft: '2px solid transparent',
};

// Survey calm gold (2026-10-01): no ribbon colour equals the accent gold.
const RIBBON = ['#f0883e', '#7ab7e6', '#a6e07a', '#c293e6', '#e69a7a', '#9aa3b2'];
/* The row menu wears the shared home menu (hub.css .hub-menu / .hub-menu__item,
   owner 2026-10-02): 28px items at 12px on desktop, 44px at 15px on the phone. */
const isPhoneWidth = () => isPhoneLayout();

/* `point` (a right-click) opens the menu AT the cursor, its top-left corner on
   the pointer, like every desktop context menu; otherwise it hangs under the
   ⋮ button, right-aligned to it. Shell audit 2026-10-13 (Drawboard): the menu
   slides in from the side it opens on in 100 ms (hub.css
   .documents-row-menu), takes focus on its first item, and Up/Down/Home/End
   move through it; Escape (DismissBarrier) closes it and focus goes back to
   what opened it. */
export function DocumentActionMenu({ anchorRect, point = null, items, onClose, returnFocusTo = null, focusFirst = false, minWidth = 168 }) {
  const ref = useRef(null);
  // #2365: fades out on the menu exit time instead of vanishing.
  useMenuExit(ref);
  const tip = useTooltip();

  useEffect(() => {
    // Opened from the keyboard: focus the first item (it wears the app's
    // focus ring). Opened with the mouse: the menu itself takes focus, so no
    // item lights up under the pointer but Up/Down still work at once.
    const frame = requestAnimationFrame(() => {
      const first = focusFirst ? ref.current?.querySelector('[role="menuitem"]:not(:disabled)') : null;
      (first || ref.current)?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      const active = document.activeElement;
      if (returnFocusTo && returnFocusTo.isConnected
        && (!active || active === document.body || ref.current?.contains(active))) {
        returnFocusTo.focus?.({ preventScroll: true });
      }
    };
  // Mount/unmount only: the menu is remounted for each opening.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!anchorRect && !point) return null;

  const phone = isPhoneWidth();
  const menuWidth = phone ? Math.max(minWidth, 200) : minWidth;
  const estHeight = items.length * (phone ? 44 : 28) + 19;
  let top;
  let left;
  let opensUp = false;
  if (point) {
    top = point.y + 2;
    if (top + estHeight > window.innerHeight - 8) { top = Math.max(8, point.y - estHeight - 2); opensUp = true; }
    left = Math.max(8, Math.min(point.x + 2, window.innerWidth - menuWidth - 8));
  } else {
    top = anchorRect.bottom + 4;
    if (top + estHeight > window.innerHeight - 8) { top = Math.max(8, anchorRect.top - estHeight - 4); opensUp = true; }
    left = Math.max(8, Math.min(anchorRect.right - menuWidth, window.innerWidth - menuWidth - 8));
  }

  const onKeyDown = (event) => {
    const list = Array.from(ref.current?.querySelectorAll('[role="menuitem"]:not(:disabled)') || []);
    if (!list.length) return;
    const at = list.indexOf(document.activeElement);
    let next = null;
    if (event.key === 'ArrowDown') next = list[(at + 1) % list.length];
    else if (event.key === 'ArrowUp') next = list[at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length];
    else if (event.key === 'Home') next = list[0];
    else if (event.key === 'End') next = list[list.length - 1];
    else if (event.key === 'Tab') { event.preventDefault(); onClose(); return; }
    if (!next) return;
    event.preventDefault();
    next.focus({ preventScroll: true });
  };

  return createPortal(
    <>
      <DismissBarrier insideRefs={[ref]} onDismiss={onClose} />
      <div
        ref={ref}
        role="menu"
        aria-label="Actions"
        tabIndex={-1}
        className={`hub-menu documents-row-menu${opensUp ? ' opens-up' : ''}`}
        style={{ top, left, minWidth: menuWidth }}
        onKeyDown={onKeyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        <MenuRows items={items} tip={tip} tipSide="right" onClose={onClose} />
      </div>
    </>,
    document.body,
  );
}

/* Drag picture for documents dragged onto a project (Drawboard l.5058): up
   to three stacked row cards, 320 px wide, each turned a little (±5°) and
   offset 3 px, with a count when more than one goes. Built off screen, handed
   to setDragImage, removed on the next frame. */
function makeDocumentDragGhost(names) {
  if (typeof document === 'undefined') return null;
  const ghost = document.createElement('div');
  ghost.className = 'documents-drag-ghost';
  const shown = names.slice(0, 3);
  shown.forEach((name, index) => {
    const card = document.createElement('div');
    card.className = 'documents-drag-ghost__card';
    const turn = shown.length === 1 ? 0 : (index === 0 ? 0 : (index % 2 ? -5 : 5));
    card.style.transform = `translate(${index * -3}px, ${index * -3}px) rotate(${turn}deg)`;
    card.style.zIndex = String(10 - index);
    card.textContent = name;
    ghost.appendChild(card);
  });
  if (names.length > 1) {
    const badge = document.createElement('span');
    badge.className = 'documents-drag-ghost__count';
    badge.textContent = String(names.length);
    ghost.appendChild(badge);
  }
  document.body.appendChild(ghost);
  return ghost;
}

/* The Team avatar is YOUR face: the one initials rule (owner 2026-10-02) and
   your own pastel (utils/userColors.js, owner 2026-10-07) - the same face the
   account button and the viewer's presence row show. */
const initialsOf = (name) => presenceInitials(name || 'You');

const longDate = (value) => {
  const ms = Date.parse(value || 0) || 0;
  return ms
    ? dateWords(new Date(ms), undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : '—';
};

/* The sorts this list offers with the flags as they are now. */
function homeSortOptions() {
  return [...(isFeatureOn('home-columns') ? HOME_SORTS : [
    ['name', 'File'],
    ['project', 'Project'],
    ['edited', 'Last edited'],
    ['size', 'Size'],
  ]), ...(isFeatureOn('sheet-register') ? REGISTER_SORTS.filter(([key]) => key !== 'status' || isFeatureOn('document-review')) : [])];
}
const homeSortKeys = () => homeSortOptions().map(([key]) => key);

/* Nightly offline-docs: a small mark beside the name of a document kept on
   this device (Drawboard shows a downloaded badge the same way). */
export function OfflineBadge({ leading = false }) {
  const tip = useTooltip();
  return (
    <span
      className="offline-doc-badge"
      role="img"
      aria-label="Available offline"
      {...tip('Available offline on this device', 'below')}
      style={{ display: 'inline-flex', alignItems: 'center', marginLeft: leading ? 0 : 6, marginRight: leading ? 5 : 0, flex: 'none', color: 'var(--text-secondary, #6b7280)', verticalAlign: 'middle' }}
    >
      <Icon name="availableOffline" size={12} />
    </span>
  );
}

/* A locked document says so in its row, and its label too: locking one used to
   change nothing on Home but a word in the row's menu. */
export function LockedBadge({ note = '', leading = false }) {
  const tip = useTooltip();
  const words = note ? `Locked: ${note}` : 'Locked';
  return (
    <span
      className="locked-doc-badge"
      role="img"
      aria-label={words}
      {...tip(words, 'below')}
      style={{ display: 'inline-flex', alignItems: 'center', marginLeft: leading ? 0 : 6, marginRight: leading ? 5 : 0, flex: 'none', color: 'var(--text-3)', verticalAlign: 'middle' }}
    >
      <Icon name="lock" size={12} />
    </span>
  );
}

export default function DocumentsLedger({
  documents = [],
  projects = [],
  user = null,
  templatesLocked = false,
  onNav,
  onOpenDocument,
  onUpload,
  onSuiteImport,
  onCreateProject,
  onSendDocument,
  onDropFiles,
  uploadBusy = false,
  onShare,
  onDuplicate,
  onDelete,
  onRename,
  onMoveCopy,
  onLockDocument,
  onPdfTools,
  onSaveDeviceFile = null,
}) {
  const tip = useTooltip();
  const [selId, setSelId] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(true);
  // The picked order stays after a reload (#2611).
  const [{ key: sortKey, dir: sortDir }, setSort] = useState(() => readHomeSort(globalThis.localStorage, homeSortKeys()));
  const [docSelectMode, setDocSelectMode] = useState(false);
  const [selDocs, setSelDocs] = useState(() => new Set());
  const [search, setSearch] = useState('');
  const [transfer, setTransfer] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [docMenu, setDocMenu] = useState(null);
  const [clipboardDoc, setClipboardDoc] = useState(null);
  const [mobileDetailId, setMobileDetailId] = useState(null);
  const [mobileSortOpen, setMobileSortOpen] = useState(false);
  const mobileSortRef = useRef(null);
  const mobileDetailModalRef = useRef(null);
  const mobileDetailCloseRef = useRef(null);
  const mobileDetailOpenerRef = useRef(null);
  const closeMobileDetail = useCallback(() => setMobileDetailId(null), []);
  useModalFocusTrap({
    active: Boolean(mobileDetailId),
    containerRef: mobileDetailModalRef,
    initialFocusRef: mobileDetailCloseRef,
    returnFocusRef: mobileDetailOpenerRef,
    onClose: closeMobileDetail,
  });

  /* Supabase storage helper — let PdfPageThumb fetch a document's bytes to
     render its real first page via the authenticated download (private bucket). */
  const { downloadDocument, fileStamp } = useStorage();
  // Nightly offline-docs: "Make available offline" in the row menu.
  const offline = useOfflineDocumentActions({ userId: user?.id, downloadDocument, fileStamp });

  // Nightly device-files: PDFs opened with no account, kept on this device.
  const deviceFileRows = useDeviceFileRows();
  const [savingDeviceFiles, setSavingDeviceFiles] = useState(false);
  // offline-docs: with no signal, documents kept on this device are listed
  // even when the saved list (library cache) missed them. Online, the server's
  // list wins (a kept document it no longer lists is not shown).
  const deviceOnline = useBrowserOnline();
  const keptRows = offline.keptRows;
  const listDocuments = useMemo(() => {
    let list = documents;
    if (!deviceOnline && keptRows.length > 0) {
      const listed = new Set(documents.map((d) => d.id));
      const missing = keptRows.filter((row) => row?.id && !listed.has(row.id));
      if (missing.length) list = [...documents, ...missing];
    }
    return deviceFileRows.enabled && deviceFileRows.rows.length > 0 ? [...deviceFileRows.rows, ...list] : list;
  }, [deviceFileRows.enabled, deviceFileRows.rows, documents, deviceOnline, keptRows]);
  const [homeDownloadOn] = useState(() => isFeatureOn('home-download'));
  // Nightly 'new-document': New makes a blank document (desktop) or opens a
  // small New sheet with Upload and Blank document (phone).
  const [newDocumentOn] = useState(() => isFeatureOn('new-document'));
  const [newDocOpen, setNewDocOpen] = useState(false);
  const canCreateBlank = newDocumentOn && Boolean(onDropFiles);
  // Nightly 'home-templates' (Drawboard's + menu > Create): Notebook paper in
  // one tap and Other templates. New then opens a menu on desktop.
  const [templatesOn] = useState(() => isFeatureOn('home-templates'));
  const canCreateTemplates = templatesOn && Boolean(onDropFiles);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const makeNotebookPaper = async () => {
    try {
      const file = await createNotebookPaperFile(listDocuments.map((d) => d?.name));
      // Made here, so no upload check or sheet ask, as Blank document.
      await onDropFiles([file], { projectId: null, open: true, newDocument: true });
    } catch (err) {
      console.error('[DocumentsLedger] notebook paper failed', err);
      showToast('Could not make the notebook paper. Try again.', 'error');
    }
  };
  const createItems = [
    canCreateBlank && { key: 'blank', icon: 'plus', label: 'New document', run: () => setNewDocOpen(true) },
    onCreateProject && { key: 'project', label: 'New project', run: onCreateProject },
    canCreateTemplates && { key: 'notebook', icon: 'document', label: 'Notebook paper', run: makeNotebookPaper },
    canCreateTemplates && { key: 'templates', icon: 'template', label: 'Other templates', run: () => setTemplatesOpen(true) },
  ].filter(Boolean);
  // An upload still in flight (temp- id) has no saved row to open yet.
  const canDownloadDoc = (raw) => Boolean(raw?.id) && !String(raw.id).startsWith('temp-');
  /* KAL-907 round 4: Download for a selection. One document opens and the
     viewer's Download with marks runs (as the row menu); two or more go in
     one zip, each with its marks (homeBulkDownload.js). */
  const bulkDownloadBusyRef = useRef(false);
  const downloadDocuments = async (list) => {
    const files = (list || []).filter(canDownloadDoc);
    if (!files.length || !onOpenDocument) return;
    if (files.length === 1) { requestHomeDownload(files[0].id); onOpenDocument(files[0]); return; }
    if (bulkDownloadBusyRef.current) return;
    bulkDownloadBusyRef.current = true;
    const getting = showToast(`Getting ${countLabel(files.length, 'file')} ready to download…`, 'info', { duration: 0 });
    try {
      const { downloadDocumentsZip } = await import('./homeBulkDownload.js');
      const result = await downloadDocumentsZip({ client: supabase, user, documents: files, download: downloadDocument });
      dismissToast(getting);
      if (!result.count) showToast('Survey could not download those files. Try again.', 'error');
      else if (result.left.length) showToast(`Downloaded ${countLabel(result.count, 'file')}. ${countLabel(result.left.length, 'file')} could not be added.`, 'warn');
      else if (result.saved) showToast(`Downloaded ${countLabel(result.count, 'file')}`, 'success');
    } catch (err) {
      dismissToast(getting);
      console.warn('[DocumentsLedger] bulk download failed', err);
      showToast('Survey could not download those files. Try again.', 'error');
    } finally {
      bulkDownloadBusyRef.current = false;
    }
  };

  /* Drawboard Home extras (Nightly, homeLibrary.js): personal tags, Shared
     by me / Shared with me, Last opened + Created columns, more sorts and
     list sizes. Each has its own flag; with all three off this list is
     exactly what it was. */
  const [tagsOn] = useState(() => isFeatureOn('home-tags'));
  const [sharedViewsOn] = useState(() => isFeatureOn('home-shared-views'));
  const [columnsOn] = useState(() => isFeatureOn('home-columns'));
  const extrasOn = tagsOn || sharedViewsOn || columnsOn;
  const homeExtras = useHomeExtras({ userId: user?.id || null, tags: tagsOn, opened: columnsOn, shared: sharedViewsOn });
  const tagsReady = tagsOn && homeExtras.enabled;
  /* KAL-907 round 5 (S1): a view or label picked in the rail on another
     Home page opens Documents on it (documentsRail.js). */
  const [viewRequest] = useState(() => peekDocumentsViewRequest());
  useEffect(() => { clearDocumentsViewRequest(viewRequest); }, [viewRequest]);
  const [homeView, setHomeView] = useState(() => (sharedViewsOn && viewRequest?.view) || 'all');
  /* KAL-907 round 4: the picked labels (any of them), from the rail (one at
     a time) or the Filter popover (several). `tagFilter` is the one label
     the rail and the phone menu show as picked. */
  const [tagFilters, setTagFilters] = useState(() => (tagsReady && viewRequest?.tag ? [viewRequest.tag] : []));
  const tagFilter = tagFilters.length === 1 ? tagFilters[0] : null;
  // The Filter popover's Project and Edited choices, and its Columns.
  const [projectFilter, setProjectFilter] = useState([]);
  const [editedFilter, setEditedFilter] = useState('any');
  const [shownColumns, setShownColumns] = useState(() => readHomeColumns(globalThis.localStorage));
  const toggleColumn = (key) => setShownColumns((cur) => {
    const next = toggleHomeColumn(cur, key);
    writeHomeColumns(globalThis.localStorage, next);
    return next;
  });
  const [density, setDensity] = useState(() => (columnsOn ? readListView(globalThis.localStorage).density : 'medium'));
  const changeDensity = (next) => { setDensity(next); writeListView(globalThis.localStorage, { density: next }); };
  const [tagPopover, setTagPopover] = useState(null);
  const [listWidth, setListWidth] = useState(0);
  const listScrollRef = useRef(null);
  const mobileListRef = useRef(null);
  /* KAL-907: read the list's width before the first paint. It used to start
     at 0 and wait for the ResizeObserver, so the first frame drew every
     column and then dropped the ones that do not fit. */
  useLayoutEffect(() => {
    const el = listScrollRef.current;
    if (!extrasOn || !el) return undefined;
    setListWidth(Math.round(contentBoxWidth(el)));
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => setListWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [extrasOn]);

  const projectNameById = useMemo(() => {
    const m = new Map();
    for (const p of projects) m.set(p.id, p.name);
    return m;
  }, [projects]);

  // Map each real document into the shape the ledger markup expects.
  const mapped = useMemo(() => listDocuments.map((d, i) => {
    // Use '' (not 0) as the empty fallback: Date.parse(0) coerces to the string
    // "0" and resolves to Jan 1 2000, whereas Date.parse('') is NaN → no date.
    const ms = Date.parse(d.updated_at || d.created_at || '') || 0;
    const dt = ms ? new Date(ms) : null;
    return {
      raw: d,
      id: d.id,
      name: d.name,
      project: d.device_file ? 'On this device' : (projectNameById.get(d.project_id) || 'Sandbox'),
      size: formatSize(d.file_size),
      sizeBytes: Number(d.file_size) || 0,
      pages: d.pages ?? d.page_count ?? null,
      rev: d.rev || '',
      editedMs: ms,
      touchedTime: dt ? dateWords(dt, undefined, { hour: 'numeric', minute: '2-digit' }) : '—',
      touchedAbs: dt ? dateWords(dt, undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '',
      lastEditedAbs: longDate(d.updated_at || d.created_at),
      uploadedAbs: longDate(d.created_at),
      color: RIBBON[i % RIBBON.length],
      shared: !!d.shared,
      createdMs: Date.parse(d.created_at || '') || 0,
      openedMs: homeExtras.openedByDoc.get(d.id) || (d.device_file && Date.parse(d.last_opened_at || '')) || 0,
      tags: homeExtras.tagsByDoc.get(d.id) || [],
    };
  }), [listDocuments, projects, homeExtras.openedByDoc, homeExtras.tagsByDoc]);

  // Document review (Nightly, flag 'document-review'; DocumentReviewBits.jsx):
  // status, owner and markup count under each name, chips to filter by them.
  const [reviewOn] = useState(() => isFeatureOn('document-review'));
  const documentIds = useMemo(() => documents.map((d) => d.id), [documents]);
  const { reviews, save: saveReview } = useDocumentReviews(reviewOn, documentIds, user?.id);
  // The chip rows that set these filters are hidden by default (owner
  // 2026-12-12); the filters only apply while the chips can be seen.
  const [filterChipsOn] = useState(() => isFeatureOn('home-filter-chips'));
  const [reviewFilter, setReviewFilter] = useState(EMPTY_REVIEW_FILTER);
  const reviewCounts = useMemo(() => (reviewOn ? reviewStatusCounts(documentIds, reviews) : null), [reviewOn, documentIds, reviews]);

  // Sheet register (Nightly, flag 'sheet-register'; SheetRegisterBits.jsx):
  // sheet number, revision and discipline under each name, discipline and
  // open-items chips, sheet number and status sorts, bulk status / assign /
  // discipline, Edit details and the drawing list CSV.
  const [registerOn] = useState(() => isFeatureOn('sheet-register'));
  const register = useSheetRegister(registerOn, documentIds);
  const [registerFilter, setRegisterFilter] = useState(EMPTY_REGISTER_FILTER);
  const [detailsTarget, setDetailsTarget] = useState(null);
  const [bulkChoice, setBulkChoice] = useState(null); // { kind, ids }
  const [bulkMenu, setBulkMenu] = useState(null);
  const infoById = useMemo(() => {
    const m = new Map();
    if (!registerOn) return m;
    for (const d of mapped) m.set(d.id, sheetInfo(d.raw, register.extras.get(d.id), register.edits.get(d.id)));
    return m;
  }, [registerOn, mapped, register.extras, register.edits]);
  const openItemsOf = (id) => register.extras.get(id)?.openItems || 0;
  const disciplineRows = useMemo(() => (registerOn ? disciplineCounts([...infoById.values()]) : []), [registerOn, infoById]);
  const openWithCount = useMemo(
    () => (registerOn ? mapped.filter((d) => (register.extras.get(d.id)?.openItems || 0) > 0).length : 0),
    [registerOn, mapped, register.extras],
  );
  // A discipline no listed document has any more stops filtering.
  useEffect(() => {
    if (registerFilter.discipline != null && !disciplineRows.some((row) => row.discipline === registerFilter.discipline)) {
      setRegisterFilter((f) => ({ ...f, discipline: null }));
    }
  }, [registerFilter.discipline, disciplineRows]);

  const onHeaderClick = (key) => {
    const next = sortKey === key
      ? { key, dir: sortDir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: columnsOn ? firstSortDir(key) : (key === 'edited' || key === 'size' ? 'desc' : 'asc') };
    setSort(next);
    writeHomeSort(globalThis.localStorage, next);
  };
  const arrow = (key) => (sortKey === key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : '');

  const viewScope = { userId: user?.id || null, sharedByMeIds: homeExtras.sharedByMeIds };
  const viewCounts = useMemo(
    () => homeViewCounts(mapped.map((d) => d.raw), viewScope),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapped, user?.id, homeExtras.sharedByMeIds],
  );
  const tagRows = useMemo(
    () => (tagsReady ? tagCounts(homeExtras.tagsByDoc, mapped.map((d) => d.id)) : []),
    [tagsReady, homeExtras.tagsByDoc, mapped],
  );
  // A tag that no listed document carries any more stops filtering (once the
  // labels are known: one picked on another page waits for them).
  useEffect(() => {
    if (!tagFilters.length || !homeExtras.tagsKnown) return;
    const kept = tagFilters.filter((t) => tagRows.some((row) => row.tag.toLowerCase() === t.toLowerCase()));
    if (kept.length !== tagFilters.length) setTagFilters(kept);
  }, [tagFilters, tagRows, homeExtras.tagsKnown]);
  const homeViews = sharedViewsOn ? ['all', 'shared-by-me', 'shared-with-me'] : [];
  // KAL-907 round 5 (S1): what the rail's Documents fold shows, for the
  // other Home pages (documentsRail.js, DocumentsRailNav.jsx).
  useEffect(() => {
    if (!sharedViewsOn && !tagsReady) return;
    publishDocumentsRail({
      userId: user?.id || null,
      views: sharedViewsOn ? ['all', 'shared-by-me', 'shared-with-me'] : [],
      counts: viewCounts,
      hubCounts: homeViewCounts(documents, { userId: user?.id || null }),
      tags: tagsReady ? tagRows : null,
      tagsKnown: homeExtras.tagsKnown,
    });
  }, [sharedViewsOn, tagsReady, user?.id, viewCounts, documents, tagRows, homeExtras.tagsKnown]);
  const pickHomeView = (next) => { setHomeView(next); setTagFilters([]); };
  // #2394: a label shows every document with it, so picking one leaves the
  // shared views for All (only the label shows as picked, and nothing else
  // filters). Picking the picked label again clears it.
  const pickTag = (tag) => {
    setHomeView('all');
    setTagFilters((cur) => (cur.length === 1 && tag && cur[0].toLowerCase() === tag.toLowerCase() ? [] : (tag ? [tag] : [])));
  };
  const allDocNames = useMemo(() => mapped.map((d) => d.name), [mapped]);
  const statusOrder = useMemo(() => new Map(REVIEW_STATUSES.map((st, i) => [st.id, i])), []);
  const registerSortHelpers = {
    infoOf: (d) => infoById.get(d.id) || { number: '' },
    statusRank: (d) => (statusOrder.has(reviews.get(d.id)?.status) ? statusOrder.get(reviews.get(d.id).status) : Infinity),
  };
  const docs = useMemo(() => {
    let arr;
    // "Keep both names" (name_aliases): the extra name finds the document too.
    const extraNames = (d) => d.raw?.name_aliases || [];
    const reviewOk = (d) => (!reviewOn || passesReviewFilter(reviews.get(d.id), reviewFilter, user?.id))
      && (!registerOn || passesRegisterFilter(infoById.get(d.id), openItemsOf(d.id), registerFilter));
    const registerHit = (d) => registerOn && matchesRegisterSearch(infoById.get(d.id), search);
    // KAL-907 round 4: the Filter popover's Project and Edited choices.
    const popoverOk = (d) => passesProjectFilter(d.raw?.device_file ? null : d.raw?.project_id, projectFilter)
      && passesEditedRange(d.editedMs, editedFilter);
    if (extrasOn) {
      arr = mapped.filter((d) => (
        (!sharedViewsOn || inHomeView(d.raw, { view: homeView, ...viewScope }))
        && passesLabelFilter(d.tags, tagFilters)
        && (matchesHomeSearch(d.name, tagsReady ? [...(d.tags || []), ...extraNames(d)] : extraNames(d), search) || registerHit(d))
        && reviewOk(d)
        && popoverOk(d)
      ));
      if (registerOn && (sortKey === 'sheet' || sortKey === 'status')) return sortRegisterRows(arr, sortKey, sortDir, registerSortHelpers);
      // The extra sorts (Last opened, Created, Pages) come with home-columns;
      // without it the list sorts exactly as before.
      if (columnsOn) return sortHomeRows(arr, sortKey, sortDir);
    } else {
      arr = mapped.filter((d) => (matchesHomeSearch(d.name, extraNames(d), search) || registerHit(d)) && reviewOk(d) && popoverOk(d));
      if (registerOn && (sortKey === 'sheet' || sortKey === 'status')) return sortRegisterRows(arr, sortKey, sortDir, registerSortHelpers);
    }
    const sign = sortDir === 'asc' ? 1 : -1;
    if (sortKey === 'name') arr.sort((a, b) => sign * a.name.localeCompare(b.name));
    else if (sortKey === 'project') arr.sort((a, b) => sign * (a.project || '').localeCompare(b.project || ''));
    else if (sortKey === 'edited') arr.sort((a, b) => sign * (a.editedMs - b.editedMs));
    else if (sortKey === 'size') arr.sort((a, b) => sign * (a.sizeBytes - b.sizeBytes));
    return arr;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapped, search, sortKey, sortDir, extrasOn, columnsOn, homeView, tagFilters, projectFilter, editedFilter, sharedViewsOn, tagsReady, homeExtras.sharedByMeIds, reviewOn, reviews, reviewFilter, user?.id, registerOn, infoById, register.extras, registerFilter]);
  // A file that comes or goes lets the others glide; what the person typed, sorted or filtered shows at once.
  const listChosen = useMemo(() => ({}), [search, sortKey, sortDir, homeView, tagFilters, projectFilter, editedFilter, reviewFilter, registerFilter, density]); // eslint-disable-line react-hooks/exhaustive-deps
  useListGlide(listScrollRef, docs, listChosen);
  useListGlide(mobileListRef, docs, listChosen);
  const mobileDetailDoc = docs.find((d) => d.id === mobileDetailId) || null;

  /* Idle thumbnail backfill (2026-09-23): fills missing thumbnails one at a
     time, in the order shown, only while this list is on screen. The
     sentinel below is how it knows: hidden hub → no client rects → paused. */
  const backfillHostRef = useRef(null);

  // PDFs dragged in from the computer land in Documents, like the Upload
  // button (owner request 2026-10-13). The outline goes round the list card.
  const dropCardRef = useRef(null);
  const { dropProps, overlay: dropOverlay } = useFileDropZone({
    enabled: Boolean(onDropFiles),
    resolveTarget: (event) => {
      const card = dropCardRef.current;
      const el = card && card.getClientRects().length > 0
        ? card
        : event.currentTarget.querySelector?.('main') || event.currentTarget;
      return { key: 'documents', kind: 'documents', el, projectId: null };
    },
    onDropFiles: (files) => onDropFiles?.(files, { projectId: null }),
  });
  // An empty Home offers a made-up floor plan (useSampleDrawing.js).
  const { sampleBusy, trySample } = useSampleDrawing(onDropFiles, 'DocumentsLedger');
  const sampleAction = onDropFiles
    ? { secondaryLabel: <BusyLabel busy={sampleBusy} doing="Opening sample…">Try a sample drawing</BusyLabel>, onSecondary: trySample }
    : {};
  const backfillDocs = useMemo(() => docs.map((d) => d.raw), [docs]);
  useThumbnailBackfill(backfillDocs, { downloadDocument, hostRef: backfillHostRef });

  useEffect(() => {
    if (selId == null && docs.length) setSelId(docs[0].id);
  }, [docs, selId]);

  const sel = docs.find((d) => d.id === selId) || docs[0];
  const toggleDocSel = (id) => setSelDocs((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  /* Desktop multi-select (shell audit 2026-10-13, copying Drawboard): the
     checkbox column is always there; click = select one + preview it,
     Shift-click = range from the anchor, Ctrl/Cmd-click or the box = add or
     remove one. Two or more selected turns the preview pane into the
     "N selected" pane with the bulk actions. The phone keeps its Select mode
     (same selDocs set, its own cards). */
  const anchorRef = useRef(null);
  const pickedRef = useRef(null); // the row a plain click picked, until the selection changes
  const docOrder = useMemo(() => docs.map((d) => d.id), [docs]);
  useEffect(() => {
    // Archived, moved or filtered-away rows leave the selection.
    setSelDocs((prev) => (prev.size ? pruneSelection(prev, docOrder) : prev));
  }, [docOrder]);
  const selectedDocs = docs.filter((d) => selDocs.has(d.id));
  const selectedRaw = selectedDocs.map((d) => d.raw);
  const bulkSelected = !docSelectMode && selectedDocs.length >= 2;
  const previewDoc = !docSelectMode && selectedDocs.length === 1 ? selectedDocs[0] : sel;
  // Who can own the review of the document in the preview (or phone details).
  const teamDocRaw = (mobileDetailDoc || previewDoc)?.raw || null;
  const teamDocId = teamDocRaw?.id || null;
  const reviewPeople = useReviewPeople(reviewOn && !teamDocRaw?.device_file ? teamDocId : null);
  // Team for the open preview (desktop panel or phone detail): owner + collaborators.
  const [teamCollab, setTeamCollab] = useState({ id: null, rows: [], owner: null });
  const teamOwnerIsMe = Boolean(user?.id && teamDocRaw?.user_id === user.id);
  // A share made from the Share dialog changes this list; read it again then.
  // The old rows stay on screen until the new ones arrive.
  const [teamReadCount, setTeamReadCount] = useState(0);
  useEffect(() => subscribeLibraryChange(() => setTeamReadCount((n) => n + 1)), []);
  useEffect(() => {
    if (!teamDocId || teamDocRaw?.device_file) return undefined;
    let live = true;
    Promise.all([
      getDocumentCollaborators(teamDocId),
      teamOwnerIsMe ? null : getDocumentOwnerProfile(teamDocId).catch(() => null),
    ])
      // A read that failed is not a team of one: what was there stays.
      .then(([res, owner]) => { if (live && !res?.error) setTeamCollab({ id: teamDocId, rows: res?.data || [], owner }); })
      .catch(() => {});
    return () => { live = false; };
  }, [teamDocId, teamOwnerIsMe, teamDocRaw?.device_file, teamReadCount]);
  const teamFresh = teamCollab.id === teamDocId;
  // Review status and owner need edit access (set_document_review checks
  // user_can_access_document(..., 'editor')). Ask the server the same
  // question, so access through a project counts and a missing or unknown
  // role never shows editable fields that would fail to save.
  const [reviewEditAccess, setReviewEditAccess] = useState({ id: null, ok: false });
  useEffect(() => {
    // A file kept on this device is not on the server (and shows no review).
    if (!reviewOn || !teamDocId || teamOwnerIsMe || !supabase || teamDocRaw?.device_file) return undefined;
    let live = true;
    supabase.rpc('user_can_access_document', { doc_id: teamDocId, required_role: 'editor' })
      .then(({ data, error }) => { if (live) setReviewEditAccess({ id: teamDocId, ok: !error && data === true }); })
      .catch(() => { if (live) setReviewEditAccess({ id: teamDocId, ok: false }); });
    return () => { live = false; };
  }, [reviewOn, teamDocId, teamOwnerIsMe, teamDocRaw?.device_file]);
  const canEditReview = teamOwnerIsMe || (reviewEditAccess.id === teamDocId && reviewEditAccess.ok);
  const teamRows = documentTeamRows(teamDocRaw, teamFresh ? teamCollab.rows : [], user, teamFresh ? teamCollab.owner : null);
  const renderTeam = (nameStyle) => teamRows.map((p) => (
    <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <Avatar initials={initialsOf(p.name)} id={p.id} size={22} />
      {/* A long email takes the line and "Owner" drops under it, never off the pane. */}
      <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, minWidth: 0 }}>
        <span style={{ ...nameStyle, minWidth: 0, overflowWrap: 'anywhere' }}>{p.isMe ? `${p.name} (you)` : p.name}</span>
        {p.role === 'owner' && p.name !== 'Owner' ? <span className="meta" style={{ fontSize: 11 }}>Owner</span> : null}
      </span>
    </div>
  ));
  const applySelection = (mode, d) => {
    const selected = selectionBeforeClick({ order: docOrder, selected: selDocs, picked: pickedRef.current, id: d.id, mode });
    const next = nextDocumentSelection({ order: docOrder, selected, anchor: anchorRef.current, id: d.id, mode });
    anchorRef.current = next.anchor;
    pickedRef.current = null;
    setSelDocs(next.selected);
    if (next.selected.has(d.id)) setSelId(d.id);
    else if (next.selected.size) setSelId([...next.selected][next.selected.size - 1]);
    setPreviewOpen(true);
  };
  // A tablet (iPad, Android tablet) gets this desktop list but has no
  // double-click: a tap only showed the preview, and the "Double-click a row"
  // hint is hidden on touch, so opening a file took a hunt for "Open file".
  // A finger or pen tap opens the file, as on a phone and in Drawboard.
  const rowPointerTypeRef = useRef('');
  const onRowPointerDown = (event) => {
    rowPointerTypeRef.current = event.pointerType || '';
    preloadPdfViewerNow(event);
  };
  const onDesktopRowClick = (event, d) => {
    if (docSelectMode) { toggleDocSel(d.id); return; }
    if (!event.shiftKey && !event.metaKey && !event.ctrlKey) {
      setSelId(d.id); setPreviewOpen(true); clearDesktopSelection();
      // The next Shift- or Ctrl-click goes on from this row.
      anchorRef.current = d.id; pickedRef.current = d.id;
      const pointerType = event.nativeEvent?.pointerType || rowPointerTypeRef.current;
      if ((pointerType === 'touch' || pointerType === 'pen') && onOpenDocument) onOpenDocument(d.raw);
      return;
    }
    applySelection(selectionModeFromEvent(event), d);
  };
  const clearDesktopSelection = () => { setSelDocs(new Set()); anchorRef.current = null; pickedRef.current = null; };
  const deleteSelected = async () => {
    const ran = await deleteDocumentSelection(selectedRaw, user?.id, deleteDeviceFiles, onDelete);
    // A cloud archive can finish after the user has made a new selection.
    if (ran) {
      setSelDocs((current) => current === selDocs ? new Set() : current);
      if (anchorRef.current && selDocs.has(anchorRef.current)) anchorRef.current = null;
    }
  };
  const headerCheck = selectAllCheckState(selectedDocs.length, docs.length);
  const toggleAllDesktop = () => {
    if (headerCheck === 'true') { clearDesktopSelection(); return; }
    setSelDocs(new Set(docOrder));
    anchorRef.current = docOrder[0] ?? null;
  };

  /* Esc clears the selection and Ctrl/Cmd+A selects every row, while the
     Documents list is on screen (not under an open document) and you are not
     typing (desktop only). */
  useEffect(() => {
    const onKey = (event) => {
      if (isPhoneLayout() || event.defaultPrevented) return;
      const target = event.target;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (!dropCardRef.current || dropCardRef.current.getClientRects().length === 0) return;
      // The home stays mounted (inert) under an open document and keeps its
      // size, so without this its Ctrl+A ran first now and then and the
      // drawing's "select all marks" never happened.
      if (dropCardRef.current.closest('[inert]')) return;
      if (event.key === 'Escape' && selDocs.size) {
        clearDesktopSelection();
      } else if ((event.key === 'a' || event.key === 'A') && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && docOrder.length) {
        event.preventDefault();
        setSelDocs(new Set(docOrder));
        anchorRef.current = docOrder[0];
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selDocs, docOrder]);

  /* Drag documents (one, or the selection) onto a project in the left rail
     to move them there (Drawboard: rows onto a folder). While a drag is on,
     the rail lists the projects as drop targets (HubShell). */
  const [docDrag, setDocDrag] = useState(null);
  const docDragGhostRef = useRef(null);
  const rowBadges = (d) => (
    <>
      {d.raw?.locked_at != null && <LockedBadge note={d.raw.locked_label || ''} />}
      {offline.isKept(d.id) && <OfflineBadge />}
    </>
  );
  const onRowDragStart = (event, d) => {
    if (event.defaultPrevented) return;
    if (isPhoneLayout() || docSelectMode || !onMoveCopy) { event.preventDefault(); return; }
    let ids;
    if (selDocs.has(d.id) && selDocs.size > 1) {
      ids = docOrder.filter((id) => selDocs.has(id));
    } else {
      ids = [d.id];
      setSelDocs(new Set([d.id]));
      anchorRef.current = d.id;
      setSelId(d.id);
    }
    const reason = cloudDocumentSelectionBlock(ids.length > 1 ? selectedRaw : [d.raw], user?.id);
    if (reason) {
      event.preventDefault();
      showToast(reason, 'info');
      return;
    }
    const names = ids.map((id) => docs.find((doc) => doc.id === id)?.name || 'Document');
    try {
      event.dataTransfer.effectAllowed = 'move';
      // Only our own type: no text/plain, so a drop on the search box (or
      // any text field) cannot paste the file names into it.
      event.dataTransfer.setData(DOCUMENT_DRAG_TYPE, JSON.stringify(ids));
      const ghost = makeDocumentDragGhost(names);
      if (ghost) {
        docDragGhostRef.current = ghost;
        event.dataTransfer.setDragImage(ghost, 24, 18);
        requestAnimationFrame(() => { ghost.remove(); if (docDragGhostRef.current === ghost) docDragGhostRef.current = null; });
      }
    } catch { /* a script-made DataTransfer may refuse some calls */ }
    setDocMenu(null);
    setDocDrag({ ids });
  };
  const onRowDragEnd = () => {
    docDragGhostRef.current?.remove();
    docDragGhostRef.current = null;
    setDocDrag(null);
  };
  // The browser sends dragend to the row that was picked up. If that row left
  // the page meanwhile (a sort, a search, a sync), nobody hears it, so the
  // first move with no button down ends the drag instead (KAL-1001).
  useEffect(() => {
    if (!docDrag) return undefined;
    const onMove = (event) => { if (event.buttons === 0) onRowDragEnd(); };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [docDrag]);
  // Moving is owner-only on the server too, so it is off like Rename and
  // Delete instead of failing after a project was picked.
  const moveBlock = (raws) => cloudDocumentSelectionBlock(raws, user?.id) || manageSelectionBlock(raws, user?.id, 'move');
  const dropDocumentsOnProject = async (ids, project) => {
    setDocDrag(null);
    if (!project?.id || !onMoveCopy) return;
    const list = ids.map((id) => docs.find((d) => d.id === id)).filter(Boolean);
    if (list.length !== ids.length) {
      showToast('The document list changed. Select the files again.', 'info');
      return;
    }
    const reason = moveBlock(list.map((d) => d.raw));
    if (reason) { showToast(reason, 'info'); return; }
    const moving = list.filter((d) => d.raw?.project_id !== project.id);
    if (!moving.length) {
      showToast(`Already in ${project.name}`, 'info');
      return;
    }
    try {
      // true = moved; anything else means it bailed (and said why).
      const moved = await onMoveCopy(moving.map((d) => d.raw), project.id, 'move');
      if (moved === true) showToast(movedToProjectMessage(moving.length, project.name), 'success');
    } catch { /* hubMoveCopyDocuments already showed the error */ }
  };

  // Columns: [select/shared icon] [thumbnail — no header] [File name]
  // [Project] [Last edited] [Size]. The thumbnail has its own column so the
  // "File" header sits over the name, and every thumbnail is centred in a
  // fixed-width column, aligned under one another.
  // With nothing selectable (empty ledger) the preview pane never renders —
  // don't reserve a blank grid column/border for it.
  const showPreview = previewOpen && docs.length > 0;
  // The pane glides shut (hub.css, --motion-panel): it stays drawn, inert,
  // while its column folds to nothing, then leaves the page.
  const previewPaneShown = useStaysForExit(showPreview, prefersReducedMotion() ? 0 : MOTION_MS.panel);
  // Last column: the row's ⋮ (it used to be the first; the always-on
  // checkbox took that place, as in Drawboard and every desktop file list).
  // With the preview open the columns come from hub.css
  // (.documents-ledger-grid.is-preview): a container query drops Size, then
  // Project, on narrow (tablet) list panes so the row's More button stays
  // on screen instead of scrolling off the right edge.
  // With the Home extras on, the columns come from homeLedgerColumns (they
  // drop one at a time as the list narrows) instead of the class templates.
  const densityRow = DENSITY_ROW[density] || DENSITY_ROW.medium;
  // Shared by me / with me adds no column, so on its own it keeps the
  // original list layout.
  // KAL-907 round 4: the Filter popover's Columns pick which show.
  const homeCols = (tagsReady || columnsOn)
    ? homeLedgerColumns({ width: listWidth, opened: columnsOn, created: columnsOn, tags: tagsReady, thumb: densityRow.thumb, show: homeColumnKeys(shownColumns) })
    : null;
  // Survey's Sheet and Status "columns" are its sheet number line and review
  // line under the name; the popover turns them off like any column.
  const showSheetLine = registerOn && (!homeCols || shownColumns.includes('sheet'));
  const showReviewLine = reviewOn && (!homeCols || shownColumns.includes('status'));
  const showTiles = columnsOn && density === 'tiles';
  const grid = homeCols ? homeCols.template : (showPreview ? undefined : '32px 54px 2fr 1fr 1fr 1fr 36px');
  const gridClass = homeCols
    ? 'documents-ledger-grid home-ledger-grid'
    : `documents-ledger-grid${showPreview ? ' is-preview' : ''}`;
  const stickyCell = (selected) => ({
    position: 'sticky', left: 0, zIndex: 2,
    background: selected ? 'var(--ink-600)' : 'var(--ink-700)',
    // Fades with its row (hub.css, 150ms): changed at once it showed as a
    // dark box over the name while the rest of the row faded (2026-10-27).
    transition: 'background-color var(--state-time, 150ms) var(--state-ease, var(--ease-standard))',
    ...(homeCols ? { padding: `${densityRow.pad}px 14px` } : { padding: '12px 14px' }),
    display: 'flex', alignItems: 'center', gap: 10,
    minWidth: 0,
  });

  const cloudBlock = cloudDocumentSelectionBlock(selectedRaw, user?.id);
  const duplicate = duplicateSelection(selectedRaw, user?.id);
  const duplicateSelected = () => activateOrExplain(duplicate.reason, () => {
    if (!onDuplicate) return;
    if (duplicate.notice) showToast(duplicate.notice, 'info');
    onDuplicate(duplicate.files);
    clearDesktopSelection();
  });
  const duplicateDocument = (raw) => {
    const { reason, files, notice } = duplicateSelection([raw], user?.id);
    activateOrExplain(reason, () => {
      if (notice) showToast(notice, 'info');
      onDuplicate?.(files);
    });
  };
  const localOnly = selectedRaw.length > 0 && selectedRaw.every((doc) => doc.device_file);
  const clearSel = () => setSelDocs(new Set());
  const canManageDoc = (raw) => canManageDocument(raw, user?.id);
  const selectionBlock = (verb) => verb === 'share'
    ? documentSelectionShareBlock(selectedRaw, user?.id)
    : documentDeleteBlock(selectedRaw, user?.id);
  const startTransfer = (mode, files = selectedRaw) => {
    activateOrExplain(mode === 'move' ? moveBlock(files) : cloudDocumentSelectionBlock(files, user?.id), () => setTransfer({ mode, files }));
  };
  const transferFiles = transfer?.files || [];
  const transferProjects = new Set(transferFiles.map((file) => file.project_id ?? null));
  const cloudActionProps = (onClick, reason = cloudBlock) => ({
    'aria-disabled': reason ? true : undefined,
    ...tip(reason || '', 'above'),
    onClick: (event) => activateOrExplain(reason, () => onClick(event)),
  });
  /* Sheet register actions: Edit details, the bulk picks and the list CSV. */
  const friendlyRegisterError = (err, fallback) => (
    /Document not found/i.test(err?.message || '') ? 'You need edit access to change these details.' : (err?.message || fallback)
  );
  const saveSheetDetails = async (d, value) => {
    const info = infoById.get(d.id) || {};
    try {
      if (value.number !== (info.number || '') || value.revision !== (info.revision || '')) {
        await register.saveDetails(d.id, { number: value.number, revision: value.revision });
      }
    } catch (err) {
      throw new Error(friendlyRegisterError(err, 'Survey could not save the sheet number. Try again.'));
    }
    if (value.discipline !== (info.disciplinePicked ? info.discipline : '')) {
      const ok = await register.setDiscipline([d.id], value.discipline);
      if (!ok) throw new Error('Survey could not save the discipline. Check you can edit this drawing.');
    }
    if (value.name !== d.name && canManageDoc(d.raw) && onRename) await onRename(d.raw, value.name);
  };
  const myName = user?.name || user?.email?.split('@')[0] || 'You';
  const bulkChoices = (kind) => {
    if (kind === 'status') return [{ value: '', label: 'No status' }, ...REVIEW_STATUSES.map((st) => ({ value: st.id, label: st.label }))];
    if (kind === 'assign') return [{ value: 'me', label: 'Assign to me' }, { value: '', label: 'Unassigned' }];
    return disciplineChoices();
  };
  const BULK_TITLES = { status: 'Set status', assign: 'Assign', discipline: 'Set discipline' };
  const applyBulkChoice = async (kind, ids, value) => {
    if (kind === 'discipline') {
      const ok = await register.setDiscipline(ids, value);
      if (!ok) showToast('Some drawings kept their discipline: you need edit access to change them.', 'warn');
      return;
    }
    const patch = kind === 'status'
      ? { status: value || null }
      : { ownerId: value === 'me' ? user?.id || null : null, ownerName: value === 'me' ? myName : null };
    await Promise.all(ids.map((id) => saveReview(id, patch)));
  };
  const exportRegisterCsv = (list) => {
    // CSV is built locally and can include device files, even without a server ID.
    const rows = list.map((d) => {
      const info = infoById.get(d.id) || {};
      const review = reviews.get(d.id);
      const extra = register.extras.get(d.id);
      return {
        number: info.number, name: d.name, revision: info.revision, discipline: info.discipline,
        status: reviewStatus(review?.status)?.label || '', assignee: review?.ownerName || '',
        markups: review?.markupCount ?? '', openItems: extra?.openItems || 0, tags: d.tags,
        project: d.project === 'Sandbox' ? '' : d.project, uploadedMs: d.createdMs,
        uploadedBy: extra?.uploaderName || '', editedMs: d.editedMs, version: extra?.version ?? '',
      };
    });
    downloadCsv(registerCsv(rows), registerCsvName());
    showToast(`Exported ${countLabel(rows.length, 'document')}`, 'success');
  };
  // The register's bulk picks for a list of documents (bulk pane, right-click
  // menu, phone Select mode).
  const registerBulkItems = registerOn ? documentRegisterItems({
    docs: selectedRaw,
    reason: cloudBlock,
    reviewOn,
    open: (kind, ids) => setBulkChoice({ kind, ids }),
    exportCsv: () => exportRegisterCsv(selectedDocs),
  }) : [];
  const canDownloadSelection = homeDownloadOn && Boolean(onOpenDocument) && selectedRaw.some(canDownloadDoc);
  const moreItems = documentMoreItems({
    docs: selectedRaw,
    reason: cloudBlock,
    download: canDownloadSelection ? () => downloadDocuments(selectedRaw) : null,
    addLabels: tagsReady ? () => openTags(selectedDocs, bulkMenu.rect, bulkMenu.trigger) : null,
    registerItems: registerBulkItems,
    merge: onPdfTools ? () => onPdfTools(selectedRaw, 'merge') : null,
  });
  // Never let a change to the list turn an open menu into a partial action.
  const matchesSelection = (ids) => ids.length === selectedRaw.length && ids.every((id) => selDocs.has(id));
  const staleBulkMenu = bulkMenu && (!moreItems.length || !matchesSelection(bulkMenu.ids));
  const staleDocMenu = docMenu && (docMenu.ids.length > 1 ? !matchesSelection(docMenu.ids) : !docOrder.includes(docMenu.id));
  useEffect(() => {
    if (staleBulkMenu) setBulkMenu(null);
    if (staleDocMenu) setDocMenu(null);
  }, [staleBulkMenu, staleDocMenu]);
  const showDocumentDetails = (doc) => {
    if (isPhoneLayout()) {
      mobileDetailOpenerRef.current = docMenu?.trigger || document.activeElement;
      setMobileDetailId(doc.id);
      return;
    }
    setSelId(doc.id);
    setSelDocs(new Set([doc.id]));
    anchorRef.current = doc.id;
    setPreviewOpen(true);
  };

  const sortOptions = homeSortOptions();
  const activeSortLabel = sortOptions.find(([key]) => key === sortKey)?.[1] || 'Sort';

  // Shared by me or Shared with me holds nothing: the count read "0 files"
  // and a dimmed Select sat over the empty state, which says it already
  // (polish pass, KAL-652, as Archive and Issues). All files keeps them.
  const sharedViewEmpty = sharedViewsOn && homeView !== 'all' && viewCounts[homeView] === 0;
  // #2399: Shared by me before its list has loaded: no empty notice yet.
  const sharedViewPending = sharedViewsOn && homeView !== 'all' && viewCounts[homeView] == null;
  /* KAL-907 round 4: the Filter button between the count and Select, and
     its popover (HomeLibraryBits.jsx). Desktop and tablet; the phone keeps
     its Show / Sort menu. */
  const reviewChipsOn = filterChipsOn && reviewOn && mapped.length > 0;
  const registerChipsOn = filterChipsOn && registerOn && mapped.length > 0;
  const filterProjects = useMemo(() => {
    const list = [...projects]
      .filter((p) => p?.id)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true }))
      .map((p) => ({ key: projectFilterKey(p.id), name: p.name || 'Untitled project' }));
    if (mapped.some((d) => d.raw?.device_file || d.raw?.project_id == null)) list.push({ key: NO_PROJECT, name: 'Not in a project' });
    return list;
  }, [projects, mapped]);
  const filterActiveCount = homeFilterActiveCount({
    view: sharedViewsOn ? homeView : 'all',
    projects: projectFilter,
    labels: tagFilters,
    edited: editedFilter,
    review: reviewChipsOn && !reviewFilterIsEmpty(reviewFilter),
    register: registerChipsOn && !registerFilterIsEmpty(registerFilter),
  });
  const clearFilters = () => {
    setHomeView('all');
    setTagFilters([]);
    setProjectFilter([]);
    setEditedFilter('any');
    setReviewFilter(EMPTY_REVIEW_FILTER);
    setRegisterFilter(EMPTY_REGISTER_FILTER);
  };
  const filterColumns = (tagsReady || columnsOn)
    ? HOME_COLUMN_OPTIONS.filter((c) => (
      (c.key !== 'sheet' || registerOn) && (c.key !== 'status' || reviewOn)
      && ((c.key !== 'opened' && c.key !== 'created') || columnsOn) && (c.key !== 'labels' || tagsReady)
    ))
    : null;
  const filterButton = (
    <HomeFilterButton
      activeCount={filterActiveCount}
      views={homeViews.map((key) => [key, HOME_VIEW_LABEL[key]])}
      view={homeView}
      onView={setHomeView}
      projects={filterProjects}
      pickedProjects={projectFilter}
      onToggleProject={(key) => setProjectFilter((cur) => toggleInList(cur, key))}
      labels={tagsReady ? tagRows.map((row) => row.tag) : null}
      pickedLabels={tagFilters}
      onToggleLabel={(tag) => setTagFilters((cur) => toggleInList(cur, tag, { caseless: true }))}
      edited={editedFilter}
      onEdited={setEditedFilter}
      extra={[
        reviewChipsOn && {
          id: 'review', title: 'Review status', hint: HOME_FILTER_TEXT.review,
          node: <ReviewChips filter={reviewFilter} onChange={setReviewFilter} counts={reviewCounts} />,
        },
        registerChipsOn && {
          id: 'register', title: 'Sheet details', hint: HOME_FILTER_TEXT.register,
          node: <RegisterChips filter={registerFilter} onChange={setRegisterFilter} disciplines={disciplineRows} openCounts={{ with: openWithCount }} />,
        },
      ].filter(Boolean)}
      columns={filterColumns}
      shownColumns={shownColumns}
      onToggleColumn={toggleColumn}
      onClear={clearFilters}
    />
  );
  const subtitle = (
    <>
    <DismissBarrier
      active={mobileSortOpen}
      insideRefs={[mobileSortRef]}
      onDismiss={() => setMobileSortOpen(false)}
      menu
    />
    {/* Centred, not baseline (owner 2026-10-28): Select mode's taller row
        moved the baseline and pushed "N files" down 3 px. Centred in the
        header's fixed 22 px band, the count stays put in both modes. */}
    {/* KAL-907 round 4: "N files", Filter, Select on one line, every box
        24 px and centred on the count's line (hub.css .home-count-row). */}
    <span className="documents-mobile-summary home-count-row" data-home-count-row="" style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      {/* #2416: a shared view still loading shows the grey count, never "0 files". */}
      <span className="documents-file-count" aria-live="polite">{sharedViewPending
        ? <><b><span className="is-pending" data-count-pending="" aria-hidden="true" /></b> files</>
        : docSelectMode
          ? <><b>{selectedRaw.length}</b> selected</>
          : <><b>{docs.length}</b> {docs.length === 1 ? 'file' : 'files'}</>}</span>
      {filterButton}
      <span className="documents-select-row mobile-header-select-row documents-mobile-select-sort-row documents-select-toolbar">
        <span className="documents-mobile-select-main">
          <SectionIconButton
            action="select"
            label={docSelectMode ? 'Done' : 'Select'}
            nothingToSelect={docs.length === 0}
            active={docSelectMode}
            className="mobile-header-select-button"
            onClick={() => { const next = !docSelectMode; setDocSelectMode(next); if (!next) setSelDocs(new Set()); }}
          />
          {docSelectMode && (() => {
            const docSelCount = selectedRaw.length;
            const allSel = docSelCount === docs.length && docs.length > 0;
            return (
              <span className="documents-select-actions mobile-header-select-actions" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 8 }}>
                <SelectModeButtons
                  phone={isPhoneLayout()}
                  count={docSelCount}
                  allSelected={allSel}
                  total={docs.length}
                  onToggleAll={() => setSelDocs(allSel ? new Set() : new Set(docs.map((d) => d.id)))}
                  onDuplicate={duplicateSelected}
                  onMove={() => startTransfer('move')}
                  onCopy={() => startTransfer('copy')}
                  can={{ share: selectionBlock('share'), delete: selectionBlock('delete'), move: moveBlock(selectedRaw), copy: cloudBlock, duplicate: duplicate.reason }}
                  onShare={() => onShare && onShare(selectedRaw)}
                  onDelete={deleteSelected}
                  deleteProps={localOnly ? { label: 'Delete from this device', tooltip: 'Delete from this device' } : undefined}
                />
                {moreItems.length > 0 && (
                  <button
                    type="button"
                    className="hub-icon-btn"
                    aria-haspopup="menu"
                    aria-label="More actions"
                    data-sheet-bulk-more=""
                    disabled={docSelCount === 0}
                    {...tip('More actions')}
                    onClick={(e) => { const trigger = e.currentTarget; setBulkMenu(bulkMenu ? null : { ids: selectedRaw.map((d) => d.id), rect: trigger.getBoundingClientRect(), trigger, fromKeyboard: e.detail === 0 }); }}
                  ><Icon name="more" size={14} /></button>
                )}
              </span>
            );
          })()}
        </span>
      </span>
    </span>
    </>
  );

  /* The sort control. It belongs with the search field in the header's second
     row — both narrow the list you are looking at — so it renders inside the
     actions slot below rather than beside "Select" on a row of its own. Its
     label IS the live sort, which is why it keeps a visible label instead of
     collapsing to a glyph. */
  // KAL-926: the phone's Show choices (the desktop rail's views and labels).
  const phoneShowOn = (sharedViewsOn || tagsReady) && mapped.length > 0;
  /* KAL-907 round 5 (phone audit S2, decision 13): the desktop Filter's
     Project and Edited choices in this menu too (the phone has no Filter
     button). Project is a tick list (any of them) that stays open for more
     ticks; Edited is one pick that closes the menu, like Show and Sort. */
  const phoneProjectsOn = mapped.length > 0 && filterProjects.length > 0;
  const phoneEditedOn = mapped.length > 0;
  const phoneFiltersOn = phoneShowOn || phoneProjectsOn || phoneEditedOn;
  const pickedProjectLabel = projectFilter.length === 1
    ? (filterProjects.find((p) => p.key === projectFilter[0])?.name || null)
    : projectFilter.length > 1 ? `${projectFilter.length} projects` : null;
  const phoneShowLabel = tagFilter || (homeView !== 'all' ? HOME_VIEW_LABEL[homeView] : null)
    || pickedProjectLabel
    || (editedFilter !== 'any' ? (EDITED_RANGES.find(([key]) => key === editedFilter)?.[1] || null) : null);
  const mobileSortControl = (
    <span className="documents-mobile-sort-control" ref={mobileSortRef}>
      <button
        className={`btn documents-mobile-filter${phoneShowLabel ? ' is-filtered' : ''}`}
        type="button"
        aria-haspopup="menu"
        aria-expanded={mobileSortOpen}
        data-home-show-button=""
        onClick={() => setMobileSortOpen((open) => !open)}
      >
        <span className="documents-mobile-filter-visual">
          <Icon name="filter" size={12} />
          <span>{phoneShowLabel || activeSortLabel}</span>
        </span>
      </button>
      {mobileSortOpen && (
        <div className="documents-mobile-sort-menu" role="menu">
          {/* KAL-926 (owner 2026-12-12: the phone app matches the web one to
              one): All files, Shared by me, Shared with me and the labels sit
              in the desktop's left rail, never as a row of tabs over the list.
              The phone has no rail, so they head this menu instead of the
              chip row it used to show. */}
          {phoneShowOn ? (
            <>
              <div className="home-sort-menu-heading" role="presentation">Show</div>
              {homeViews.map((key) => {
                const on = homeView === key && !tagFilter;
                return (
                  <button
                    key={`v:${key}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    className={on ? 'active' : ''}
                    data-home-view={key}
                    onClick={() => { pickHomeView(key); setMobileSortOpen(false); }}
                  >
                    <span className="home-sort-menu-label">{HOME_VIEW_LABEL[key]}<ViewCount className="home-sort-menu-count" value={viewCounts[key]} /></span>
                    <span>{on ? '✓' : ''}</span>
                  </button>
                );
              })}
              {tagRows.map((row) => {
                const on = Boolean(tagFilter && tagFilter.toLowerCase() === row.tag.toLowerCase());
                return (
                  <button
                    key={`t:${row.tag}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    className={on ? 'active' : ''}
                    data-home-tag={row.tag}
                    onClick={() => { pickTag(row.tag); setMobileSortOpen(false); }}
                  >
                    <span className="home-sort-menu-label home-sort-menu-tag"><Icon name="tag" size={11} color="currentColor" /><span>{row.tag}</span><span className="home-sort-menu-count">{row.count}</span></span>
                    <span>{on ? '✓' : ''}</span>
                  </button>
                );
              })}
              <div className="home-sort-menu-separator" role="separator" />
            </>
          ) : null}
          {phoneProjectsOn ? (
            <>
              <div className="home-sort-menu-heading" role="presentation" data-home-phone-filter="project">Project</div>
              {filterProjects.map((p) => {
                const on = projectFilter.includes(p.key);
                return (
                  <button
                    key={`p:${p.key}`}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    className={on ? 'active' : ''}
                    data-home-phone-project={p.key}
                    onClick={() => setProjectFilter((cur) => toggleInList(cur, p.key))}
                  >
                    <span className="home-sort-menu-label home-sort-menu-tag"><span>{p.name}</span></span>
                    <span>{on ? '✓' : ''}</span>
                  </button>
                );
              })}
              <div className="home-sort-menu-separator" role="separator" />
            </>
          ) : null}
          {phoneEditedOn ? (
            <>
              <div className="home-sort-menu-heading" role="presentation" data-home-phone-filter="edited">Edited</div>
              {EDITED_RANGES.map(([key, text]) => {
                const on = editedFilter === key;
                return (
                  <button
                    key={`e:${key}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    className={on ? 'active' : ''}
                    data-home-phone-edited={key}
                    onClick={() => { setEditedFilter(key); setMobileSortOpen(false); }}
                  >
                    <span>{text}</span>
                    <span>{on ? '✓' : ''}</span>
                  </button>
                );
              })}
              <div className="home-sort-menu-separator" role="separator" />
            </>
          ) : null}
          {phoneFiltersOn ? <div className="home-sort-menu-heading" role="presentation">Sort</div> : null}
          {sortOptions.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="menuitem"
              className={sortKey === key ? 'active' : ''}
              onClick={() => { onHeaderClick(key); setMobileSortOpen(false); }}
            >
              <span>{label}</span>
              <span>{sortKey === key ? (sortDir === 'asc' ? '↑' : '↓') : ''}</span>
            </button>
          ))}
          {/* Phone: the list sizes share this menu (the header row has no
              room for a fourth control). */}
          {columnsOn ? (
            <>
              <div className="home-sort-menu-separator" role="separator" />
              {LIST_DENSITIES.map(([key, label]) => (
                <button
                  key={`d:${key}`}
                  type="button"
                  role="menuitemradio"
                  aria-checked={density === key}
                  className={density === key ? 'active' : ''}
                  onClick={() => { changeDensity(key); setMobileSortOpen(false); }}
                >
                  <span>{label}</span>
                  <span>{density === key ? '✓' : ''}</span>
                </button>
              ))}
            </>
          ) : null}
          {registerOn ? (
            <>
              <div className="home-sort-menu-separator" role="separator" />
              <button type="button" role="menuitem" data-sheet-register-export="phone" onClick={() => { setMobileSortOpen(false); exportRegisterCsv(docs); }}>
                <span>Export list (CSV)</span>
                <span />
              </button>
            </>
          ) : null}
        </div>
      )}
    </span>
  );

  /* KAL-73: cloud uploads run in the background after the picker closes; the
     Upload button is the one fixed point that can show that work honestly.
     A ring over the words, disabled until the bytes are durable. */
  const uploadButtonBody = <BusyLabel busy={uploadBusy} doing="Uploading…">{onSuiteImport ? <><Icon name="plus" size={12} />New / Import</> : <><Icon name="upload" size={12} />Upload</>}</BusyLabel>;
  const searchLabel = tagsReady ? 'Search documents and labels' : 'Search documents';
  const actions = (
    <>
      <div className="documents-mobile-search-actions hub-mobile-search-actions">
        <Search label={searchLabel} placeholder="Search" value={search} onChange={setSearch} dismissActionSelector=".hub-empty-state button" width="100%" />
        {mobileSortControl}
        {(onSuiteImport || onUpload) && (
          <button className="btn primary hub-mobile-primary-action" data-home-new="phone" disabled={uploadBusy} aria-haspopup={onSuiteImport ? 'dialog' : undefined} onClick={() => onSuiteImport ? onSuiteImport({ actions: createItems }) : onUpload()}>
            {uploadBusy ? uploadButtonBody : <><Icon name="plus" size={12} />{onSuiteImport ? 'New / Import' : 'New'}</>}
          </button>
        )}
      </div>
      <div className="documents-desktop-search">
        <Search label={searchLabel} placeholder="Search documents" value={search} onChange={setSearch} dismissActionSelector=".hub-empty-state button, [data-sheet-register-export]" />
      </div>
      {registerOn && (
        <button className="btn documents-desktop-new" data-sheet-register-export="desktop" disabled={docs.length === 0} aria-label="Export list" onClick={() => exportRegisterCsv(docs)} {...tip('Export the list as a CSV')}>
          <Icon name="download" size={12} /><span className="documents-desktop-label">Export list</span>
        </button>
      )}
      {(onSuiteImport || onUpload) && (
        <button className="btn primary documents-desktop-upload" data-home-new={onSuiteImport ? 'desktop' : undefined} disabled={uploadBusy} aria-haspopup={onSuiteImport ? 'dialog' : undefined} onClick={() => onSuiteImport ? onSuiteImport({ actions: createItems }) : onUpload()}>
          {uploadButtonBody}
        </button>
      )}
      {newDocOpen && (
        <NewDocumentDialog
          existingNames={listDocuments.map((d) => d?.name)}
          onCreate={(file, { open = true } = {}) => onDropFiles([file], { projectId: null, open, newDocument: true })}
          onClose={() => setNewDocOpen(false)}
        />
      )}
      {templatesOpen && (
        <PaperTemplatesDialog
          existingNames={listDocuments.map((d) => d?.name)}
          onCreate={(file) => onDropFiles([file], { projectId: null, open: true, newDocument: true })}
          onClose={() => setTemplatesOpen(false)}
        />
      )}
    </>
  );

  const mobileDocMeta = (d) => (
    [d.project === 'Sandbox' ? null : d.project,
      columnsOn && sortKey === 'opened' && d.openedMs ? `Opened ${relativeTime(d.openedMs).toLowerCase()}`
        : columnsOn && sortKey === 'created' && d.createdMs ? `Created ${relativeTime(d.createdMs).toLowerCase()}`
          // KAL-963: "8 mins ago", as Drawboard's phone list reads.
          : (relativeTime(d.editedMs) || d.touchedAbs || d.lastEditedAbs),
      d.size]
      .filter(Boolean)
      // The dot stays with the words before it, so a second line never starts with one.
      .join('\u00a0· ') || 'No details'
  );
  const openMobileDoc = (d) => {
    if (docSelectMode) { toggleDocSel(d.id); return; }
    onOpenDocument && onOpenDocument(d.raw);
  };
  const openDocMenu = (e, d) => {
    e.stopPropagation();
    const trigger = e.currentTarget;
    const rect = e.currentTarget.getBoundingClientRect();
    // detail 0 = Enter/Space on the button, not a mouse click.
    const fromKeyboard = e.detail === 0;
    setDocMenu((cur) => (cur && cur.id === d.id && !cur.point ? null : { id: d.id, ids: [d.id], rect, trigger, fromKeyboard }));
  };
  /* Right-click a row: the same menu, at the cursor. A row outside the
     selection becomes the selection first (Finder, Explorer); inside a
     selection of two or more, the menu acts on all of them. */
  const onDesktopRowContextMenu = (event, d) => {
    if (isPhoneLayout() || docSelectMode) return;
    event.preventDefault();
    let ids;
    if (selDocs.has(d.id) && selDocs.size > 1) {
      ids = docOrder.filter((id) => selDocs.has(id));
    } else {
      ids = [d.id];
      setSelDocs(new Set([d.id]));
      anchorRef.current = d.id;
      setSelId(d.id);
      setPreviewOpen(true);
    }
    const moreButton = event.currentTarget.querySelector?.('button[aria-haspopup="menu"]') || null;
    // The keyboard's menu key / Shift+F10 fires this with no pointer press.
    const fromKeyboard = event.button !== 2 && event.clientX === 0 && event.clientY === 0;
    let point = { x: event.clientX, y: event.clientY };
    if (fromKeyboard) {
      const r = event.currentTarget.getBoundingClientRect();
      point = { x: r.left + 280, y: r.top + r.height / 2 };
    }
    setDocMenu({ id: d.id, ids, point, trigger: moreButton, fromKeyboard });
  };
  /* KAL-963 (Drawboard phone audit): press and hold a document to open its
     menu where the finger is, as Drawboard's Dashboard does. The More
     button stays for the same menu by a tap. */
  const rowHold = useRowHold(({ x, y, row, element }) => {
    const moreButton = element?.querySelector?.('button[aria-haspopup="menu"]') || null;
    setDocMenu({ id: row.id, ids: [row.id], point: { x, y }, trigger: moreButton, fromKeyboard: false });
  });
  const renderMobileMore = (d) => (
    <button
      aria-haspopup="menu"
      type="button"
      onClick={(e) => openDocMenu(e, d)}
      className="hub-icon-btn"
      aria-label="More" {...tip('More')}
    ><Icon name="more" size={14} /></button>
  );
  /* UX 2026-09-22: an unchecked box has no fill, so its edge is the whole
     control and must clear WCAG 1.4.11's 3:1. It used to be --ink-300
     (= --text-disabled), which fails contrast on purpose — 2.54:1 on this card,
     so an empty box read as a disabled one. --border is 3.60:1. Checked stays
     gold, and the 1.4px width is unchanged. Same swap in the row checkbox below
     and in ArchiveScreen / ProjectsFolderTree. */
  const renderMobileCheck = (d, size = 18) => {
    const isChecked = selDocs.has(d.id);
    return (
      <span style={{ width: size, height: size, border: `1.4px solid ${isChecked ? 'var(--gold)' : 'var(--border-strong)'}`, background: isChecked ? 'var(--gold)' : 'transparent', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {isChecked && <Icon name="check" size={11} color="var(--accent-text)" />}
      </span>
    );
  };
  /* Owner 2026-11-16: the phone thumbnail is just the page, like the desktop
     row's - the real page shape, no dark letterbox around it. */
  const renderMobileThumb = (d, height = 54) => (
    <div className="mobile-doc-thumbnail" style={{ height }}>
      <PdfPageThumb
        doc={d.raw}
        downloadDocument={downloadDocument}
        variant="row"
        height={height}
        maxWidth={52}
        fallback={<div style={{ width: Math.round(height * 0.77), height, flex: 'none' }}><PdfThumb height={height} stamp="" color={d.color} /></div>}
      />
    </div>
  );
  /* Owner 2026-10-27: slide a document left for Duplicate, Move, Copy, Share
     and Delete - the select-mode actions for just this one, with the same
     owner rules as its menu. Delete moves it to Archive with an Undo. */
  const documentSwipeActions = (d) => {
    if (d.raw?.device_file) return buildSwipeActions({ onDelete: () => deleteDeviceFile(d.raw), can: { delete: true } });
    const pickOnly = () => setSelDocs(new Set([d.id]));
    return buildSwipeActions({
      lead: 'share',
      onDuplicate: onDuplicate ? () => onDuplicate([d.raw]) : undefined,
      onMove: onMoveCopy ? () => { pickOnly(); startTransfer('move', [d.raw]); } : undefined,
      onCopy: onMoveCopy ? () => { pickOnly(); startTransfer('copy', [d.raw]); } : undefined,
      onShare: onShare ? () => onShare([d.raw]) : undefined,
      onDelete: onDelete ? () => onDelete([d.raw]) : undefined,
      can: {
        share: manageSelectionBlock([d.raw], user?.id, 'share') || true,
        delete: manageSelectionBlock([d.raw], user?.id, 'delete') || true,
        move: manageSelectionBlock([d.raw], user?.id, 'move') || true,
      },
    });
  };
  const renderMobileCard = (d) => {
    const isChecked = selDocs.has(d.id);
    const nameParts = splitFileNameLines(d.name, allDocNames);
    return (
      <SwipeActionsRow key={`mobile-${d.id}`} label={d.name} disabled={docSelectMode} actions={documentSwipeActions(d)} className="mobile-doc-swipe">
      <div
        data-document-id={d.id}
        data-glide={d.id}
        className={`mobile-doc-card${docSelectMode && isChecked ? ' is-selected' : ''}`}
        {...rowHold.props(d, !docSelectMode)}
        onPointerDown={(event) => {
          preloadPdfViewerNow(event);
          if (!docSelectMode) rowHold.props(d).onPointerDown(event);
        }}
        onClick={() => openMobileDoc(d)}
      >
        <div style={{ display: 'grid', placeItems: 'center', minWidth: 0 }}>
          {docSelectMode ? renderMobileCheck(d) : renderMobileMore(d)}
        </div>
        <div style={{ minWidth: 0 }}>
          {/* The name is the button (#2479): the card also holds More and the
              checkbox, and a button can't hold buttons. A tap anywhere on the
              card still opens it. */}
          <div
            className="mobile-card-title mobile-doc-file-name"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              openMobileDoc(d);
            }}
          >
            <span className="mobile-doc-file-name-head">{nameParts.head}</span>
            {nameParts.tail ? <span className="mobile-doc-file-name-tail">{nameParts.tail}</span> : null}
          </div>
          {/* The title cuts long names off, so the phone shows the mark first in the meta line. */}
          <div className="mobile-card-meta">{d.raw?.locked_at != null && <LockedBadge note={d.raw.locked_label || ''} leading />}{offline.isKept(d.id) && <OfflineBadge leading />}{mobileDocMeta(d)}</div>
          {tagsReady && d.tags.length ? (
            <div className="mobile-card-tags">{d.tags.slice(0, 3).map((tag) => <span key={tag} className="home-tag-chip"><span className="home-tag-chip__text">{tag}</span></span>)}</div>
          ) : null}
          {registerOn && <SheetLine info={infoById.get(d.id)} openItems={openItemsOf(d.id)} />}
          {reviewOn && <ReviewLine review={reviews.get(d.id)} />}
        </div>
        <div style={{ display: 'grid', placeItems: 'center', minWidth: 0 }}>
          {renderMobileThumb(d)}
        </div>
      </div>
      </SwipeActionsRow>
    );
  };

  // One after the other, and no further once one is refused: at the plan's
  // limit each next one would only say the same.
  const saveAllDeviceFiles = async () => {
    setSavingDeviceFiles(true);
    try {
      for (const row of deviceFileRows.rows) if (!(await onSaveDeviceFile(row, { stayHome: true }))) break;
    } finally { setSavingDeviceFiles(false); }
  };

  // device-files: say plainly where these files live, with one way to keep them.
  const deviceNotice = deviceFileRows.enabled && deviceFileRows.rows.length > 0 ? (
    <div className="device-files-notice" role="note" style={{ display: 'flex', alignItems: 'center', gap: 10, margin: 8, padding: '8px 12px', borderRadius: 8, background: 'var(--ink-700, rgba(255,255,255,0.04))', border: '1px solid var(--ink-500, rgba(255,255,255,0.12))', fontSize: 12, lineHeight: 1.4 }}>
      <Icon name="download" size={14} />
      <span style={{ flex: 1, minWidth: 0 }}>
        {user?.id
          ? 'Files marked "On this device" are nowhere else. Save them to your account to keep them safe and use them anywhere.'
          : 'These files are only on this device. Sign in to keep them safe and use them anywhere.'}
      </span>
      {!user?.id && onSaveDeviceFile && (
        <button type="button" className="btn" onClick={() => onSaveDeviceFile(null)}>Sign in</button>
      )}
      {user?.id && onSaveDeviceFile && (
        <button type="button" className="btn" disabled={savingDeviceFiles} aria-busy={savingDeviceFiles} onClick={saveAllDeviceFiles} style={{ flexShrink: 0, position: 'relative' }}>
          {savingDeviceFiles && <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><Spinner size={14} color="currentColor" /></span>}
          <span style={{ opacity: savingDeviceFiles ? 0 : 1 }}>{deviceFileRows.rows.length === 1 ? 'Save to my account' : 'Save all to my account'}</span>
        </button>
      )}
    </div>
  ) : null;

  /* Home extras: the Add tag popover, the extra columns and their header. */
  // #2396: the popover hands focus back to what opened it (a Labels cell, or
  // the More button whose menu held "Add label…").
  const openTags = (list, rect, opener = null) => {
    if (!tagsReady || !list.length) return;
    const reason = cloudDocumentSelectionBlock(list.map((d) => d.raw), user?.id);
    if (reason) { showToast(reason, 'info'); return; }
    const back = opener || docMenu?.trigger || bulkMenu?.trigger
      || (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
    setDocMenu(null);
    setTagPopover({ ids: list.map((d) => d.id), rect, opener: back });
  };
  const closeTags = () => {
    const opener = tagPopover?.opener;
    setTagPopover(null);
    if (opener?.isConnected) requestAnimationFrame(() => { if (opener.isConnected) opener.focus({ preventScroll: true }); });
  };
  const HOME_HEAD_LABEL = { project: 'Project', opened: 'Last opened', created: 'Created', edited: 'Last edited', size: 'Size', tags: 'Labels' };
  const homeHeaderCell = (key) => {
    const label = HOME_HEAD_LABEL[key];
    // The same box as the headers you can sort by, so the words stand on one line.
    if (key === 'tags') return <span key={key} style={{ height: 24, lineHeight: '24px', marginBlock: 'calc((1.4em - 24px) / 2)', paddingRight: 8 }}>{label}</span>;
    return (
      <span
        key={key}
        data-home-col={key}
        className="hub-sort-head"
        {...clickableProps(() => onHeaderClick(key))}
        style={{ color: sortKey === key ? 'var(--bone-100)' : 'inherit' }}
      >{label}{arrow(key)}</span>
    );
  };
  const homeCell = (key, d) => {
    if (key === 'project') {
      return <span key={key} className="meta" style={{ fontSize: 12, paddingRight: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{d.project === 'Sandbox' ? null : d.project}</span>;
    }
    if (key === 'opened') return <span key={key} className="home-rel-time" data-home-opened={d.openedMs ? 'yes' : 'no'}>{d.openedMs ? relativeTime(d.openedMs) : '—'}</span>;
    if (key === 'created') return <span key={key} className="home-rel-time">{d.createdMs ? relativeTime(d.createdMs) : '—'}</span>;
    if (key === 'edited') {
      return density === 'compact'
        ? <span key={key} className="home-rel-time">{d.editedMs ? relativeTime(d.editedMs) : '—'}</span>
        : (
          <div key={key} className="nums" style={{ fontSize: 11, padding: '6px 0', lineHeight: 1.35 }}>
            <div style={{ fontWeight: 600 }}>{d.touchedTime}</div>
            <div style={{ color: 'var(--text-3)' }}>{d.touchedAbs}</div>
          </div>
        );
    }
    if (key === 'size') return <span key={key} className="nums" style={{ fontSize: 11 }}>{d.size}</span>;
    if (key === 'tags') {
      return (
        <span key={key} style={{ minWidth: 0, display: 'flex', paddingRight: 8 }}>
          <TagCell tags={d.tags} compact={density === 'compact'} onOpen={(rect, el) => openTags([d], rect, el)} />
        </span>
      );
    }
    return null;
  };
  const tileMeta = (d) => {
    if (sortKey === 'opened' && d.openedMs) return `Opened ${relativeTime(d.openedMs).toLowerCase()}`;
    if (sortKey === 'created' && d.createdMs) return `Created ${relativeTime(d.createdMs).toLowerCase()}`;
    return [d.project === 'Sandbox' ? null : d.project, relativeTime(d.editedMs) || d.touchedAbs || d.lastEditedAbs].filter(Boolean).join(' · ');
  };
  const documentsNav = (sharedViewsOn || tagsReady) ? (
    <HomeNavSection
      views={homeViews}
      view={homeView}
      counts={viewCounts}
      tags={tagsReady ? tagRows : null}
      tagsKnown={homeExtras.tagsKnown}
      tag={tagFilters}
      onView={pickHomeView}
      onTag={pickTag}
    />
  ) : null;
  // An empty list says why and offers the way out, as Archive and Issues do.
  // It used to be one small grey line at the top left, under filter chips and
  // column heads that had nothing to filter or sort (polish pass, KAL-652).
  const chipFiltersOn = (reviewOn && !reviewFilterIsEmpty(reviewFilter)) || (registerOn && !registerFilterIsEmpty(registerFilter));
  // The Filter popover's own choices (Project, Edited, two or more labels).
  const popoverFiltersOn = projectFilter.length > 0 || editedFilter !== 'any' || tagFilters.length > 1;
  const viewIsEmpty = sharedViewEmpty;
  const showAll = { secondaryLabel: 'Show all files', onSecondary: () => pickHomeView('all') };
  const emptyNotice = (() => {
    if (chipFiltersOn || popoverFiltersOn) {
      return {
        icon: 'search', line: 'No documents match these filters',
        secondaryLabel: 'Clear filters',
        onSecondary: clearFilters,
      };
    }
    if (search.trim()) {
      return { icon: 'search', line: 'No documents match your search', description: searchedFor(search), secondaryLabel: 'Clear search', onSecondary: () => setSearch('') };
    }
    if (extrasOn && tagFilter) {
      // #2400: "label", as everywhere in this feature (Tag is a device's name).
      return { icon: 'tag', line: `No documents with the label "${tagFilter}"`, ...showAll };
    }
    if (extrasOn && homeView === 'shared-by-me') {
      return {
        icon: 'share', line: 'Nothing shared yet',
        description: "Documents you share with others show here. To share one, open its More menu and choose Share.",
        ...showAll,
      };
    }
    if (extrasOn && homeView === 'shared-with-me') {
      return { icon: 'users', line: 'Nothing shared with you yet', description: 'Documents others share with you show here.', ...showAll };
    }
    return { icon: 'search', line: 'No documents match your search' };
  })();

  return (
    <>
    <span ref={backfillHostRef} aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' }} />
    <HubShell
      tab="documents"
      onNav={onNav}
      title="Documents"
      subtitle={subtitle}
      actions={actions}
      userName={user?.name || user?.email?.split('@')[0] || 'You'}
      templatesLocked={templatesLocked}
      dropProps={dropProps}
      documentsNav={documentsNav}
      documentsCount={documentsNav ? viewCounts.all : undefined}
      documentsNavActive={Boolean(documentsNav) && docsNavHasActive({ view: homeView, tag: tagFilters[0] || null })}
      projectDrop={docDrag ? {
        projects,
        onDrop: (ids, project) => dropDocumentsOnProject(ids.length ? ids : docDrag.ids, project),
      } : null}
    >
      <div className="documents-ledger-body" style={{ padding: '0 8px 8px 8px', flex: 1, minHeight: 0 }}>
        <div ref={dropCardRef} className="card documents-desktop-card" style={{ display: 'grid', gridTemplateColumns: showPreview ? 'minmax(0, 2.2fr) minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 0fr)', height: '100%', overflow: 'hidden' }}>
          <div ref={listScrollRef} className="slim-scroll documents-ledger-scroll" style={{ overflow: 'auto', ...placeStyle(), borderRight: previewPaneShown ? '1px solid var(--ink-500)' : 0 }}>
            <KeepPlace items={docs} box={listScrollRef} />
            {deviceNotice}
            <div>
              {/* KAL-907 round 4: the review and register chip rows moved
                  into the Filter popover (Review status, Sheet details). */}
              {!viewIsEmpty && mapped.length > 0 && <div className={gridClass} style={{ ...ledgerHeader, display: 'grid', gridTemplateColumns: grid, position: 'sticky', top: 0, zIndex: 3 }}>
                {!showTiles && <span className="documents-ledger-head-check" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {docSelectMode && docs.length > 0 && (
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={headerCheck}
                      aria-label={headerCheck === 'true' ? 'Select none' : 'Select all documents'}
                      className={`documents-row-check${headerCheck !== 'false' ? ' is-checked' : ''}`}
                      onClick={toggleAllDesktop}
                      {...tip(headerCheck === 'true' ? 'Select none' : 'Select all')}
                    >
                      <span className="documents-row-check__box" aria-hidden="true">
                        {headerCheck === 'true' && <Icon name="check" size={10} color="var(--accent-text)" />}
                        {headerCheck === 'mixed' && <span className="documents-row-check__dash" />}
                      </span>
                    </button>
                  )}
                </span>}
                {!showTiles && <span></span>}
                {!showTiles && (() => {
                  const fileSort = clickableProps(() => onHeaderClick('name'));
                  const fileLook = { color: sortKey === 'name' ? 'var(--bone-100)' : 'inherit' };
                  if (!registerOn) return <span className="hub-sort-head" {...fileSort} style={{ marginLeft: 8, ...fileLook }}>File{arrow('name')}</span>;
                  // Sheet register: Sheet number and Status sorts beside File.
                  return (
                    /* With the preview open the File column is narrow: the
                       header says "Sheet", and the group clips with "…" rather
                       than running into Project (tester walk, Nov 17). */
                    <span className="hub-sort-heads" style={{ padding: '5px 14px', gap: 12 }}>
                      <span className="hub-sort-head" {...fileSort} style={{ ...fileLook, flexShrink: 0 }}>File{arrow('name')}</span>
                      {sortOptions.filter(([key]) => (key === 'sheet' && showSheetLine) || (key === 'status' && showReviewLine)).map(([key, label]) => (
                        <span key={key} data-register-sort={key} className="hub-sort-head" {...clickableProps(() => onHeaderClick(key))} style={{ flexShrink: key === 'sheet' ? 0 : 1, color: sortKey === key ? 'var(--bone-100)' : 'inherit' }}>{key === 'sheet' ? 'Sheet' : label}{arrow(key)}</span>
                      ))}
                    </span>
                  );
                })()}
                {showTiles ? (
                  /* Tiles: no columns to head, so the header is a row of
                     sorts (the same keys the list's headers sort by). */
                  <span className="home-tiles-sorts hub-sort-heads" style={{ gridColumn: '1 / -2', gap: 16, padding: '5px 14px' }}>
                    <span style={{ color: 'var(--text-3)', whiteSpace: 'nowrap', flex: 'none' }}>Sort by</span>
                    {HOME_SORTS.filter(([key]) => key !== 'project').map(([key, label]) => (
                      <span key={key} data-home-tile-sort={key} className="hub-sort-head" {...clickableProps(() => onHeaderClick(key))} style={{ flexShrink: 0, color: sortKey === key ? 'var(--bone-100)' : 'inherit' }}>{label}{arrow(key)}</span>
                    ))}
                  </span>
                ) : null}
                {showTiles ? (
                  <span style={{ display: 'flex', justifyContent: 'center' }}>
                    <ListViewButton density={density} onChange={changeDensity} />
                  </span>
                ) : homeCols ? (
                  <>
                    {homeCols.keys.map(homeHeaderCell)}
                    <span style={{ display: 'flex', justifyContent: 'center' }}>
                      {columnsOn ? <ListViewButton density={density} onChange={changeDensity} /> : null}
                    </span>
                  </>
                ) : (
                  <>
                <span className="documents-col-project hub-sort-head" {...clickableProps(() => onHeaderClick('project'))} style={{ color: sortKey === 'project' ? 'var(--bone-100)' : 'inherit' }}>Project{arrow('project')}</span>
                <span className="hub-sort-head" {...clickableProps(() => onHeaderClick('edited'))} style={{ color: sortKey === 'edited' ? 'var(--bone-100)' : 'inherit' }}>Last edited{arrow('edited')}</span>
                <span className="documents-col-size hub-sort-head" {...clickableProps(() => onHeaderClick('size'))} style={{ color: sortKey === 'size' ? 'var(--bone-100)' : 'inherit' }}>Size{arrow('size')}</span>
                <span></span>
                  </>
                )}
              </div>}
              {/* A shared view whose list is still loading shows placeholder
                  rows, never a blank list the rows pop into (2404 follow-up). */}
              {docs.length === 0 && sharedViewPending && <ListRowsSkeleton rows={5} bare label="Loading shared files…" />}
              {docs.length === 0 && !sharedViewPending && (
                mapped.length === 0 ? (
                  <div style={{ paddingTop: 96 }}>
                    <EmptyState
                      icon="doc"
                      line="No documents yet"
                      description={onUpload ? "Upload a PDF, or drag one here, to start marking it up." : "Nothing has been shared with you yet."}
                      actionIcon={onSuiteImport ? 'plus' : 'upload'}
                      actionLabel={onSuiteImport ? 'New / Import' : onUpload ? 'Upload PDF' : undefined}
                      onAction={() => onSuiteImport ? onSuiteImport({ actions: createItems }) : onUpload?.()}
                      {...sampleAction}
                    />
                  </div>
                ) : (
                  <div className="documents-empty-notice" style={{ paddingTop: viewIsEmpty ? 96 : 48 }}>
                    <EmptyState {...emptyNotice} />
                  </div>
                )
              )}
              {showTiles && docs.length > 0 ? (
                <HomeTiles
                  docs={docs}
                  selectedIds={selDocs}
                  previewId={!bulkSelected && previewDoc ? previewDoc.id : null}
                  downloadDocument={downloadDocument}
                  metaFor={tileMeta}
                  tagsByDoc={homeExtras.tagsByDoc}
                  onTags={tagsReady}
                  onClick={(event, d) => onDesktopRowClick(event, d)}
                  onDoubleClick={(event, d) => { if (!docSelectMode) onOpenDocument && onOpenDocument(d.raw); }}
                  onContextMenu={(event, d) => onDesktopRowContextMenu(event, d)}
                  onMore={(event, d) => openDocMenu(event, d)}
                />
              ) : <RowsInTurn
                items={docs}
                box={listScrollRef}
                // The rows still to come hold their room, so the scroll bar stays put.
                room={(left) => <div key="room" aria-hidden="true" style={{ height: left * (homeCols ? ledgerRowHeight(densityRow) : 50) }} />}
                render={(d) => {
                const isChecked = selDocs.has(d.id);
                // The previewed row wears the gold edge; selected rows the
                // selected fill. With nothing picked yet the previewed row
                // keeps its fill too (the list opens previewing the first).
                const isPreviewed = !bulkSelected && Boolean(previewDoc) && d.id === previewDoc.id;
                const isFilled = docSelectMode ? isChecked : (isChecked || (selDocs.size === 0 && isPreviewed));
                const isDragging = Boolean(docDrag && docDrag.ids.includes(d.id));
                return (
                  <SwipeActionsRow key={d.id} label={d.name} disabled={docSelectMode} actions={documentSwipeActions(d)}>
                  <div
                    data-document-id={d.id}
                    data-glide={d.id}
                    className={`documents-ledger-row ${gridClass}${isFilled ? ' is-selected' : ''}${isDragging ? ' is-dragging' : ''}${homeCols ? ` is-density-${density}` : ''}`}
                    // KAL-66: data-, not aria-selected - a plain div may not
                    // carry aria-selected (axe aria-allowed-attr); the row's
                    // checkbox is what announces the state.
                    data-selected={isChecked ? 'true' : 'false'}
                    draggable={Boolean(onMoveCopy) && !docSelectMode}
                    onDragStart={(event) => onRowDragStart(event, d)}
                    onDragEnd={onRowDragEnd}
                    // Shift/Ctrl-click must not paint a text selection across rows.
                    onMouseDown={(event) => { if (event.shiftKey || event.metaKey || event.ctrlKey) event.preventDefault(); }}
                    onPointerDown={onRowPointerDown}
                    onClick={(event) => onDesktopRowClick(event, d)}
                    // Enter opens the file, as a double-click does; Space picks the row (#2548).
                    {...keyboardControlProps((event) => {
                      if (event.key === 'Enter' && !docSelectMode && onOpenDocument) onOpenDocument(d.raw);
                      else event.currentTarget.click();
                    })}
                    data-held-menu=""
                    onContextMenu={(event) => onDesktopRowContextMenu(event, d)}
                    onDoubleClick={(event) => {
                      if (docSelectMode || event.shiftKey || event.metaKey || event.ctrlKey) return;
                      onOpenDocument && onOpenDocument(d.raw);
                    }}
                    style={{
                      display: 'grid', gridTemplateColumns: grid, alignItems: 'center',
                      // UX 2026-09-22: the row divider. It was --ink-600
                      // (= --surface-3) on a --surface-2 card: 1.16:1, so the
                      // ledger read as one unbroken block. --surface-3 means
                      // SELECTED and is not a boundary colour; --border is
                      // 3.60:1 here.
                      borderBottom: '1px solid var(--border)',
                      borderLeft: '2px solid transparent',
                      background: isFilled ? 'var(--ink-600)' : 'transparent',
                      cursor: 'pointer',
                      // Skip layout/paint for off-screen rows. The height held for
                      // one is its real height, or the rows settle as they draw.
                      contentVisibility: 'auto',
                      containIntrinsicSize: `0 ${homeCols ? ledgerRowHeight({
                        ...densityRow,
                        sheetLine: showSheetLine && hasSheetLine(infoById.get(d.id), openItemsOf(d.id)),
                        review: showReviewLine ? reviews.get(d.id) : null,
                      }) : 50}px`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 8px' }}>
                      {(docSelectMode || bulkSelected) && <button
                        type="button"
                        role="checkbox"
                        aria-checked={isChecked}
                        aria-label={`Select ${d.name}`}
                        className={`documents-row-check${isChecked ? ' is-checked' : ''}`}
                        onMouseDown={(event) => { if (event.shiftKey) event.preventDefault(); }}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (docSelectMode) { toggleDocSel(d.id); return; }
                          applySelection(event.shiftKey ? 'range' : 'toggle', d);
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        <span className="documents-row-check__box" aria-hidden="true">
                          {isChecked && <Icon name="check" size={10} color="var(--accent-text)" />}
                        </span>
                      </button>}
                    </div>
                    {/* Thumbnail column — its own cell, centred so every
                        thumbnail lines up under the next. A real first-page
                        render, fixed in height with width set to the page's
                        true aspect ratio; a wide sheet shrinks to keep 8 px
                        clear of the name. Shares the by-id render cache with
                        the preview pane; falls back to the stylised
                        placeholder on failure. */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {homeCols ? (
                        <PdfPageThumb
                          doc={d.raw}
                          downloadDocument={downloadDocument}
                          variant="row"
                          height={densityRow.thumb}
                          maxWidth={densityRow.thumb + 16}
                          fallback={<div style={{ width: Math.round(densityRow.thumb * 0.77), height: densityRow.thumb, flex: 'none' }}><PdfThumb height={densityRow.thumb} stamp="" color={d.color} /></div>}
                        />
                      ) : (
                      <PdfPageThumb
                        doc={d.raw}
                        downloadDocument={downloadDocument}
                        variant="row"
                        height={30}
                        maxWidth={46}
                        fallback={<div style={{ width: 23, height: 30, flex: 'none' }}><PdfThumb height={30} stamp="" color={d.color} /></div>}
                      />
                      )}
                    </div>
                    <div className="documents-ledger-name-cell" style={stickyCell(isFilled)}>
                      {showReviewLine || showSheetLine ? (
                        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                          <span style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
                            <span style={rowNameStyle}>{d.name}</span>
                            {rowBadges(d)}
                          </span>
                          {showSheetLine && <SheetLine info={infoById.get(d.id)} openItems={openItemsOf(d.id)} />}
                          {showReviewLine && <ReviewLine review={reviews.get(d.id)} />}
                        </div>
                      ) : (
                        <>
                          <span style={rowNameStyle}>{d.name}</span>
                          {rowBadges(d)}
                        </>
                      )}
                    </div>
                    {homeCols ? homeCols.keys.map((key) => homeCell(key, d)) : (
                    <>
                    <span className="meta documents-col-project" style={{ fontSize: 12, padding: '12px 12px 12px 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{/* Polish round 2 (2026-10-04): a file in no project leaves the cell
                        empty, as the phone row, the preview and the phone details
                        already do; it used to print a mono "N/A". */}
                      {d.project === 'Sandbox' ? null : d.project}</span>
                    <div className="nums" style={{ fontSize: 11, padding: '10px 0', lineHeight: 1.35 }}>
                      <div style={{ fontWeight: 600 }}>{d.touchedTime}</div>
                      <div style={{ color: 'var(--text-3)' }}>{d.touchedAbs}</div>
                    </div>
                    <span className="nums documents-col-size" style={{ fontSize: 11, padding: '12px 0' }}>{d.size}</span>
                    </>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <button
                        aria-haspopup="menu"
                        type="button"
                        onClick={(e) => openDocMenu(e, d)}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="hub-icon-btn"
                        aria-label="More" {...tip('More')}
                      ><Icon name="more" size={14} /></button>
                    </div>
                  </div>
                  </SwipeActionsRow>
                );
              }} />}
            </div>
          </div>
          {previewPaneShown && bulkSelected && (
            /* "N selected" pane (Drawboard's "2 selected ×" bulk pane): the
               preview pane while two or more documents are picked. The
               actions are the ones the phone's Select mode already has. */
            <aside className="documents-bulk-pane" inert={!showPreview} aria-label={`${selectedDocs.length} documents selected`}>
              <div className="documents-bulk-pane__head">
                <span className="documents-bulk-pane__count">{countLabel(selectedDocs.length, 'document')} selected</span>
                <button type="button" onClick={clearDesktopSelection} aria-label="Clear selection" {...tip('Clear selection')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
              </div>
              <div className="documents-bulk-pane__stack" aria-hidden="true">
                {selectedDocs.slice(0, 3).reverse().map((d, index, shown) => (
                  <div
                    key={d.id}
                    className="documents-bulk-pane__sheet"
                    style={{ transform: `translate(${(shown.length - 1 - index) * 10}px, ${(shown.length - 1 - index) * -10}px)` }}
                  >
                    <PdfPageThumb
                      doc={d.raw}
                      downloadDocument={downloadDocument}
                      variant="preview"
                      fill
                      fallback={<PdfThumb height="100%" color={d.color} stamp="" />}
                    />
                  </div>
                ))}
              </div>
              <ul className="documents-bulk-pane__names">
                {selectedDocs.slice(0, 4).map((d) => <li key={d.id}>{d.name}</li>)}
                {selectedDocs.length > 4 && <li className="meta">and {selectedDocs.length - 4} more</li>}
              </ul>
              <div style={{ flex: 1, minHeight: 0 }} />
              <div className="documents-bulk-pane__actions">
                {canDownloadSelection && (
                  <button type="button" className="hub-menu__item" data-home-bulk-download="" {...cloudActionProps(() => downloadDocuments(selectedRaw))}>
                    <Icon name="download" size={15} color="var(--ink-200)" />Download
                  </button>
                )}
                <button type="button" className="hub-menu__item" {...cloudActionProps(() => startTransfer('move'), moveBlock(selectedRaw))}>
                  <Icon name="moveTo" size={15} color="var(--ink-200)" />Move to project…
                </button>
                <button type="button" className="hub-menu__item" {...cloudActionProps(() => startTransfer('copy'))}>
                  <Icon name="copy" size={15} color="var(--ink-200)" />Copy to project…
                </button>
                <button type="button" className="hub-menu__item" {...cloudActionProps(duplicateSelected, duplicate.reason)}>
                  <Icon name="duplicate" size={15} color="var(--ink-200)" />Duplicate
                </button>
                {tagsReady && (
                  <button type="button" className="hub-menu__item" data-home-bulk-tags="" {...cloudActionProps((event) => openTags(selectedDocs, event.currentTarget.getBoundingClientRect()))}>
                    <Icon name="tag" size={15} color="var(--ink-200)" />Add labels…
                  </button>
                )}
                {registerBulkItems.map((it) => (
                  <button key={it.key} type="button" className="hub-menu__item" data-sheet-bulk={it.key} {...cloudActionProps(it.onClick, it.reason ?? null)}>
                    <Icon name={it.icon} size={15} color="var(--ink-200)" />{it.label}
                  </button>
                ))}
                {onPdfTools && (
                  <button type="button" className="hub-menu__item" {...cloudActionProps(() => onPdfTools(selectedRaw, 'merge'))}>
                    <Icon name="pages" size={15} color="var(--ink-200)" />Merge into one PDF
                  </button>
                )}
                <button type="button" className="hub-menu__item" aria-disabled={selectionBlock('share') ? true : undefined} {...tip(selectionBlock('share') || '', 'above')} onClick={() => activateOrExplain(selectionBlock('share'), () => onShare && onShare(selectedRaw))}>
                  <Icon name="share" size={15} color="var(--ink-200)" />Share
                </button>
                <button type="button" className="hub-menu__item is-danger" aria-disabled={selectionBlock('delete') ? true : undefined} {...tip(selectionBlock('delete') || '', 'above')} onClick={() => activateOrExplain(selectionBlock('delete'), deleteSelected)}>
                  <Icon name="trash" size={15} color="currentColor" />{localOnly ? 'Delete from this device' : 'Delete'}
                </button>
              </div>
            </aside>
          )}
          {previewPaneShown && !bulkSelected && previewDoc && (
            /* Preview pane — a fixed-height flex column: the page at the pane's
               full width with the details under it, which scroll when the
               window is short, and the action buttons pinned at the bottom. */
            <aside inert={!showPreview} style={{ padding: 18, position: 'relative', height: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flex: 'none' }}>
                <div className="section-label">Preview</div>
                <button onClick={() => setPreviewOpen(false)} aria-label="Close preview" {...tip('Close preview')} className="hub-icon-btn"><Icon name="close" size={13} /></button>
              </div>
              <div className="documents-preview-body slim-scroll">
              <div style={{ fontSize: 15, fontWeight: 700, flex: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{previewDoc.name}</div>
              <div className="meta" style={{ marginTop: 4, fontSize: 12, flex: 'none', overflowWrap: 'anywhere' }}>
                {[previewDoc.project === 'Sandbox' ? null : previewDoc.project, previewDoc.size, previewDoc.pages != null ? countLabel(previewDoc.pages, 'page') : null, previewDoc.rev || null].filter(Boolean).join(' · ')}
              </div>
              {/* Preview: the page at its true shape, full width, at most
                  360 px tall, with no backdrop round it. */}
              <div style={{ marginTop: 14, maxHeight: 360, flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                <PdfPageThumb
                  key={previewDoc.id}
                  doc={previewDoc.raw}
                  downloadDocument={downloadDocument}
                  variant="preview"
                  fit
                  priority
                  fallback={<NoPreview />}
                />
              </div>
              {/* Team — the document's owner (uploader), then its collaborators.
                  A file kept on this device has no team and no review: both
                  showed as an empty heading and two greyed-out fields. */}
              {!previewDoc.raw?.device_file && (
              <div style={{ marginTop: 14, flex: 'none' }}>
                <div className="section-label">Team</div>
                <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                  {renderTeam({ fontSize: 12, fontWeight: 600 })}
                </div>
              </div>
              )}
              {reviewOn && !previewDoc.raw?.device_file && (
                <div style={{ marginTop: 14, flex: 'none' }} data-doc-review-panel="">
                  <ReviewFields review={reviews.get(previewDoc.id)} people={reviewPeople} canEdit={canEditReview} onSave={(patch) => saveReview(previewDoc.id, patch)} />
                </div>
              )}
              {/* Last edited + Uploaded dates. */}
              <div style={{ marginTop: 14, flex: 'none', display: 'grid', gap: 10 }}>
                <div>
                  <div className="section-label">Last edited</div>
                  <div className="nums" style={{ fontSize: 12, marginTop: 3 }}>{previewDoc.lastEditedAbs}</div>
                </div>
                <div>
                  <div className="section-label">{columnsOn ? 'Created' : 'Uploaded'}</div>
                  <div className="nums" style={{ fontSize: 12, marginTop: 3 }}>{previewDoc.uploadedAbs}</div>
                </div>
                {columnsOn ? (
                  <div>
                    <div className="section-label">Last opened</div>
                    <div className="nums" data-home-preview-opened="" style={{ fontSize: 12, marginTop: 3 }}>{previewDoc.openedMs ? relativeTime(previewDoc.openedMs) : 'Not opened yet'}</div>
                  </div>
                ) : null}
                {tagsReady ? (
                  <div>
                    <div className="section-label">Labels</div>
                    <div style={{ marginTop: 3 }}><TagCell tags={previewDoc.tags} onOpen={(rect, el) => openTags([previewDoc], rect, el)} /></div>
                  </div>
                ) : null}
              </div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 14, flex: 'none' }}>
                <button className="btn primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => onOpenDocument && onOpenDocument(previewDoc.raw)}>Open file</button>
                <button className="btn documents-preview-share" aria-disabled={shareBlockReason(previewDoc.raw, user?.id) ? true : undefined} {...tip(shareBlockReason(previewDoc.raw, user?.id) || 'Share', 'above')} onClick={() => activateOrExplain(shareBlockReason(previewDoc.raw, user?.id), () => onShare && onShare([previewDoc.raw]))} aria-label="Share"><Icon name="share" size={16} /></button>
                {homeDownloadOn && onOpenDocument && canDownloadDoc(previewDoc.raw) && (
                  <button className="btn documents-preview-share" data-home-download="" {...tip('Download', 'above')} onClick={() => { requestHomeDownload(previewDoc.raw.id); onOpenDocument(previewDoc.raw); }} aria-label="Download"><Icon name="download" size={16} /></button>
                )}
              </div>
              {/* The row's double-click opens the file too; say so (mouse only). */}
              <div className="documents-preview-open-hint">Double-click a row or press Enter to open it</div>
            </aside>
          )}
        </div>
        <div ref={mobileListRef} className="documents-mobile-list slim-scroll" style={placeStyle()}>
          <KeepPlace items={docs} box={mobileListRef} />
          {deviceNotice}
          {filterChipsOn && reviewOn && mapped.length > 0 && (
            <ReviewChips filter={reviewFilter} onChange={setReviewFilter} counts={reviewCounts} phone />
          )}
          {filterChipsOn && registerOn && mapped.length > 0 && (
            <RegisterChips filter={registerFilter} onChange={setRegisterFilter} disciplines={disciplineRows} openCounts={{ with: openWithCount }} phone />
          )}
          {docs.length === 0 && sharedViewPending && <ListRowsSkeleton rows={5} bare label="Loading shared files…" />}
          {docs.length === 0 && !sharedViewPending && (
            mapped.length === 0 ? (
              <EmptyState
                icon="doc"
                line="No documents yet"
                description={onUpload ? "Upload a PDF to start marking it up." : "Nothing has been shared with you yet."}
                actionIcon={onSuiteImport ? 'plus' : 'upload'}
                actionLabel={onSuiteImport ? 'New / Import' : onUpload ? 'Upload PDF' : undefined}
                onAction={() => onSuiteImport ? onSuiteImport({ actions: createItems }) : onUpload?.()}
                {...sampleAction}
              />
            ) : (
              <EmptyState {...emptyNotice} />
            )
          )}
          {docs.length > 0 && (showTiles ? (
            <HomeTiles
              docs={docs}
              selectedIds={selDocs}
              previewId={null}
              downloadDocument={downloadDocument}
              metaFor={tileMeta}
              tagsByDoc={homeExtras.tagsByDoc}
              onTags={tagsReady}
              onClick={(event, d) => openMobileDoc(d)}
              onDoubleClick={() => {}}
              onContextMenu={() => {}}
              onMore={(event, d) => openDocMenu(event, d)}
            />
          ) : (tagsReady && !homeExtras.tagsKnown
            // #2398: a first visit has no copy of the labels yet; the cards
            // wait for them under the loading rows, so a card never grows by
            // a label row and pushes the ones under it down.
            ? <DocumentsSkeleton rows={Math.min(8, docs.length)} label="Loading labels…" />
            : <RowsInTurn items={docs} box={mobileListRef} render={renderMobileCard} />))}
        </div>
        {/* The sheet leaves on the dialog exit (120 ms fade, card to 0.98),
            as it came in, instead of vanishing in one frame. */}
        <MotionPresence open={Boolean(mobileDetailDoc)} kind="dialog">
        {mobileDetailDoc ? (
          <div className="documents-mobile-detail-scrim" onClick={closeMobileDetail}>
            <section
              ref={mobileDetailModalRef}
              className="documents-mobile-detail-modal slim-scroll"
              role="dialog"
              aria-modal="true"
              aria-label={`${mobileDetailDoc.name} details`}
              tabIndex={-1}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="documents-mobile-detail-head">
                <div>
                  <span>Document details</span>
                  <strong>{mobileDetailDoc.name}</strong>
                </div>
                <button ref={mobileDetailCloseRef} type="button" aria-label="Close details" {...tip('Close details')} onClick={closeMobileDetail} className="hub-icon-btn"><Icon name="close" size={13} /></button>
              </div>
              <div className="documents-mobile-detail-meta">
                {[mobileDetailDoc.project === 'Sandbox' ? null : mobileDetailDoc.project, mobileDetailDoc.size, mobileDetailDoc.pages != null ? countLabel(mobileDetailDoc.pages, 'page') : null].filter(Boolean).join(' · ')}
              </div>
              <div className="documents-mobile-detail-preview">
                <PdfPageThumb
                  doc={mobileDetailDoc.raw}
                  downloadDocument={downloadDocument}
                  variant="preview"
                  fill
                  priority
                  fallback={<NoPreview />}
                />
              </div>
              <div className="documents-mobile-detail-facts">
                {!mobileDetailDoc.raw?.device_file && (
                <div>
                  <span>Team</span>
                  <div style={{ display: 'grid', gap: 6 }}>
                    {teamRows.map((p) => (
                      <div key={p.id} className="documents-mobile-detail-owner">
                        <Avatar initials={initialsOf(p.name)} id={p.id} size={22} />
                        <strong>{p.isMe ? `${p.name} (you)` : p.name}</strong>
                      </div>
                    ))}
                  </div>
                </div>
                )}
                {reviewOn && !mobileDetailDoc.raw?.device_file && (
                  <div data-doc-review-panel="">
                    <ReviewFields review={reviews.get(mobileDetailDoc.id)} people={reviewPeople} canEdit={canEditReview} onSave={(patch) => saveReview(mobileDetailDoc.id, patch)} />
                  </div>
                )}
                <div><span>Last edited</span><strong>{mobileDetailDoc.lastEditedAbs}</strong></div>
                <div><span>{columnsOn ? 'Created' : 'Uploaded'}</span><strong>{mobileDetailDoc.uploadedAbs}</strong></div>
                {columnsOn ? <div><span>Last opened</span><strong>{mobileDetailDoc.openedMs ? relativeTime(mobileDetailDoc.openedMs) : 'Not opened yet'}</strong></div> : null}
                {tagsReady ? (
                  <div><span>Labels</span><TagCell tags={mobileDetailDoc.tags} onOpen={(rect, el) => openTags([mobileDetailDoc], rect, el)} /></div>
                ) : null}
              </div>
              {/* Same pair as the desktop preview panel: a wide Open file,
                  then Share as an icon at the right (owner: icons over words
                  for actions; phone and desktop match). */}
              <div className="documents-mobile-detail-actions">
                <button type="button" className="btn primary" onClick={() => { setMobileDetailId(null); onOpenDocument && onOpenDocument(mobileDetailDoc.raw); }}>Open file</button>
                <button type="button" className="btn documents-preview-share" aria-disabled={shareBlockReason(mobileDetailDoc.raw, user?.id) ? true : undefined} {...tip(shareBlockReason(mobileDetailDoc.raw, user?.id) || 'Share', 'above')} onClick={() => activateOrExplain(shareBlockReason(mobileDetailDoc.raw, user?.id), () => { setMobileDetailId(null); onShare && onShare([mobileDetailDoc.raw]); })} aria-label="Share"><Icon name="share" size={18} /></button>
                {homeDownloadOn && onOpenDocument && canDownloadDoc(mobileDetailDoc.raw) && (
                  <button type="button" className="btn documents-preview-share" data-home-download="" onClick={() => { setMobileDetailId(null); requestHomeDownload(mobileDetailDoc.raw.id); onOpenDocument(mobileDetailDoc.raw); }} aria-label="Download"><Icon name="download" size={18} /></button>
                )}
              </div>
            </section>
          </div>
        ) : null}
        </MotionPresence>
      </div>
    </HubShell>
    <FileDropOverlay overlay={dropOverlay} />
    <MoveCopyModal
      open={Boolean(transfer)}
      initialMode={transfer?.mode}
      onClose={() => setTransfer(null)}
      projects={projects}
      itemName={transferFiles.length === 1 ? transferFiles[0].name : ''}
      currentProjectId={transferProjects.size === 1 ? transferFiles[0].project_id : null}
      count={transferFiles.length}
      onConfirm={async (destId, mode) => {
        const files = confirmedTransferFiles(transferFiles, docOrder);
        // The dialog can turn a Copy into a Move.
        const blocked = mode === 'move' ? moveBlock(files) : null;
        if (blocked) throw new Error(blocked);
        await onMoveCopy?.(files, destId, mode, { tells: false });
        clearSel();
      }}
    />
    <RenameModal
      open={!!renameTarget}
      onClose={() => setRenameTarget(null)}
      title="Rename document"
      initialName={renameTarget?.name || ''}
      maxLength={DOCUMENT_NAME_MAX}
      onConfirm={(name) => (renameTarget?.device_file ? renameDeviceFile(renameTarget, name) : onRename?.(renameTarget, name))}
    />
    {docMenu && !staleDocMenu && (() => {
      const doc = docs.find((d) => d.id === docMenu.id);
      if (!doc) return null;
      const locked = doc.raw?.locked_at != null;
      const canLock = user?.id && doc.raw?.user_id === user.id;
      return (
        <DocumentActionMenu
          anchorRect={docMenu.rect}
          point={docMenu.point}
          returnFocusTo={docMenu.trigger}
          focusFirst={Boolean(docMenu.fromKeyboard)}
          onClose={() => setDocMenu(null)}
          items={doc.raw?.device_file && docMenu.ids.length === 1 ? [
            // device-files: only on this device, so only what works here.
            { label: 'Open', onClick: () => onOpenDocument && onOpenDocument(doc.raw) },
            { label: 'Rename', onClick: () => setRenameTarget(doc.raw) },
            ...(onSaveDeviceFile ? [{ label: user?.id ? 'Save to my account' : 'Sign in to save to your account', onClick: () => onSaveDeviceFile(doc.raw) }] : []),
            { label: 'Delete from this device', danger: true, onClick: () => deleteDeviceFile(doc.raw) },
          ] : (docMenu.ids?.length || 0) > 1 ? [
            // Right-click inside a selection of two or more: the bulk actions,
            // in the row menu's order.
            { label: 'Duplicate', reason: duplicate.reason, onClick: duplicateSelected },
            ...(tagsReady ? [{ label: 'Add labels…', reason: cloudBlock, onClick: () => openTags(selectedDocs, docMenu.rect || (docMenu.point ? { left: docMenu.point.x, right: docMenu.point.x, top: docMenu.point.y, bottom: docMenu.point.y } : null)) }] : []),
            ...registerBulkItems,
            ...(onPdfTools ? [{ label: 'Merge into one PDF', reason: cloudBlock, onClick: () => onPdfTools(selectedRaw, 'merge') }] : []),
            ...(canDownloadSelection ? [{ label: 'Download', reason: cloudBlock, onClick: () => downloadDocuments(selectedRaw) }] : []),
            { label: 'Share', reason: selectionBlock('share'), onClick: () => onShare && onShare(selectedRaw) },
            { label: 'Move to project…', reason: moveBlock(selectedRaw), onClick: () => startTransfer('move') },
            { label: 'Copy to project…', reason: cloudBlock, onClick: () => startTransfer('copy') },
            { label: `Delete ${docMenu.ids.length} documents${localOnly ? ' from this device' : ''}`, danger: true, reason: selectionBlock('delete'), onClick: deleteSelected },
          ] : [
            // A phone has no preview panel: Details opens the phone's details
            // sheet (team, review status and owner, dates, labels), which
            // nothing opened before (2318 tester pass).
            // The rest is the one row menu of all three apps, in its order
            // (KAL-1001). PDF tools and Lock are Survey's own.
            ...(onOpenDocument ? [{ label: 'Open', onClick: () => onOpenDocument(doc.raw) }] : []),
            ...(isPhoneLayout() ? [{ label: 'Details', onClick: () => showDocumentDetails(doc) }] : []),
            { label: 'Rename', reason: manageSelectionBlock([doc.raw], user?.id, 'rename'), onClick: () => setRenameTarget(doc.raw) },
            ...(registerOn ? [{ label: 'Edit details…', onClick: () => { setDocMenu(null); setDetailsTarget(doc.id); } }] : []),
            ...(onDuplicate ? [{ label: 'Duplicate', reason: duplicateSelection([doc.raw], user?.id).reason, onClick: () => duplicateDocument(doc.raw) }] : []),
            { label: 'Copy', onClick: () => setClipboardDoc(doc.raw) },
            { label: 'Paste', disabled: !clipboardDoc, onClick: () => clipboardDoc && onDuplicate && onDuplicate([clipboardDoc], projectNameById.has(doc.raw?.project_id) ? doc.raw.project_id : null) },
            ...(onPdfTools ? [{ label: 'PDF tools…', onClick: () => onPdfTools([doc.raw]) }] : []),
            ...(tagsReady ? [{ label: doc.tags.length ? 'Edit labels…' : 'Add label…', onClick: () => openTags([doc], docMenu.rect || (docMenu.point ? { left: docMenu.point.x, right: docMenu.point.x, top: docMenu.point.y, bottom: docMenu.point.y } : null)) }] : []),
            ...(homeDownloadOn && onOpenDocument && canDownloadDoc(doc.raw) ? [{
              label: 'Download',
              onClick: () => { requestHomeDownload(doc.raw.id); onOpenDocument(doc.raw); },
            }] : []),
            ...(onSendDocument && canDownloadDoc(doc.raw) ? [
              { label: 'Send to Walkthru', onClick: () => onSendDocument(doc.raw, 'walkthru') },
              { label: 'Send to Plot', onClick: () => onSendDocument(doc.raw, 'plot') },
            ] : []),
            { label: 'Share', reason: manageSelectionBlock([doc.raw], user?.id, 'share'), onClick: () => onShare && onShare([doc.raw]) },
            ...(onMoveCopy ? [
              { label: 'Move to project…', reason: moveBlock([doc.raw]), onClick: () => startTransfer('move', [doc.raw]) },
              { label: 'Copy to project…', reason: cloudDocumentSelectionBlock([doc.raw], user?.id), onClick: () => startTransfer('copy', [doc.raw]) },
            ] : []),
            {
              label: locked ? 'Unlock document' : 'Lock document',
              disabled: !canLock,
              onClick: () => onLockDocument && onLockDocument(doc.raw),
            },
            ...(offline.menuItem(doc.raw) ? [offline.menuItem(doc.raw)] : []),
            { label: 'Delete', danger: true, reason: manageSelectionBlock([doc.raw], user?.id, 'delete'), onClick: () => onDelete && onDelete([doc.raw]) },
          ]}
        />
      );
    })()}
    {bulkMenu && !staleBulkMenu && (
      <DocumentActionMenu
        anchorRect={bulkMenu.rect}
        returnFocusTo={bulkMenu.trigger}
        focusFirst={bulkMenu.fromKeyboard}
        minWidth={200}
        items={moreItems}
        onClose={() => setBulkMenu(null)}
      />
    )}
    {bulkChoice && (
      <BulkChoiceDialog
        kind={bulkChoice.kind}
        title={BULK_TITLES[bulkChoice.kind]}
        count={bulkChoice.ids.length}
        choices={bulkChoices(bulkChoice.kind)}
        onPick={(value) => applyBulkChoice(bulkChoice.kind, bulkChoice.ids, value)}
        onClose={() => setBulkChoice(null)}
      />
    )}
    {detailsTarget && (() => {
      const d = mapped.find((x) => x.id === detailsTarget);
      if (!d) return null;
      return (
        <SheetDetailsDialog
          name={d.name}
          info={infoById.get(d.id)}
          renameBlock={manageSelectionBlock([d.raw], user?.id, 'rename') && (lockedBlock([d.raw], 'rename') || 'Only the owner can rename this drawing.')}
          canEdit={canManageDoc(d.raw) || d.raw?.my_role !== 'viewer'}
          onSave={(value) => saveSheetDetails(d, value)}
          onClose={() => setDetailsTarget(null)}
        />
      );
    })()}
    <MotionPresence open={Boolean(tagPopover)} kind="menu">
    {tagPopover ? (
      <TagPopover
        anchorRect={tagPopover.rect || { left: 16, right: 16, top: 80, bottom: 80 }}
        docs={mapped.filter((d) => tagPopover.ids.includes(d.id))}
        tagsByDoc={homeExtras.tagsByDoc}
        onAdd={(ids, tags) => homeExtras.addTags(ids, tags).then((ok) => {
          if (!ok) showToast('Survey could not save that label. Try again.', 'error');
          else if (ok === 'queued') showToast('Offline: the label is kept on this device and syncs when you are back online.', 'info');
        })}
        onRemove={(ids, tag) => homeExtras.removeTag(ids, tag).then((ok) => {
          if (!ok) showToast('Survey could not remove that label. Try again.', 'error');
          else if (ok === 'queued') showToast('Offline: the change is kept on this device and syncs when you are back online.', 'info');
        })}
        onClose={closeTags}
      />
    ) : null}
    </MotionPresence>
    </>
  );
}
