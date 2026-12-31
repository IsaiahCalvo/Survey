// SurveySpacesRail — the survey right rail. Renders the Survey panel docked on
// the right side of the viewer: the module/category controls, the survey-marker
// toolbar, and the export block (Open / Push / Pull / Live Sync). Published to
// the app shell via the rightRailApi object (mirrors the leftRailApi pattern);
// it talks to the shell purely through props, so it can be developed on its own.
//
// NAME NOTE: "Spaces" in the filename refers to the module/space data duality and
// the "Copy to Spaces" survey-marker action — this component renders NO Spaces
// tab or Spaces UI. The Spaces panel lives in the LEFT rail (PDFSidebar).
// Accurate rename candidate: SurveyRail.jsx.

import MenuGlide from './components/MenuGlide.jsx';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MOTION_MS } from './utils/motion.js';
import { afterExit } from './utils/safariFirstFrames.js';
import MotionPresence from './components/MotionPresence.jsx';
import { revealInOwnScroller } from './utils/revealInOwnScroller.js';
import { createPortal, flushSync } from 'react-dom';
import Icon from './Icons';
import ListItemContextMenu from './components/ListItemContextMenu';
import { afterMenuCloses, listMenuPointFrom } from './utils/listContextMenu.js';
import SwipeActionsRow, { buildSwipeActions } from './components/SwipeActionsRow.jsx';
import SurveyCategoryMoveDialog from './components/SurveyCategoryMoveDialog';
import SurveyMarkerTransferDialog from './components/SurveyMarkerTransferDialog';
import WaitingDevices from './survey/WaitingDevices.jsx';
import SurveyEmpty from './survey/SurveyEmpty.jsx';
import { surveyNeedsProToast } from './utils/surveyNeedsPro.js';
import SurveyModuleTabs, { PhoneSurveyModuleTabs } from './components/SurveyModuleTabs';
import CreateCategoryModal from './components/CreateCategoryModal';
import Spinner from './components/Spinner';
import { useTooltip } from './components/Tooltip';
import { isFeatureOn } from './featureFlags.js';
import DragRearrangeHandle from './reorder/DragRearrangeHandle';
import { SortableRearrangeList, SortableRearrangeRow } from './reorder/SortableRearrangeList';
import { moveItemById } from './reorder/flatReorderUtils.js';
import { COLORS } from './theme';
import reviewWarningIcon from './assets/review-warning.svg';
import { SYNC_TONE_COLORS, liveSyncGateStatus, liveSyncVerifyStatus, syncMessagePresentation } from './services/excelSyncStatus';
import { compareSurveyMarkersForOrder } from './utils/surveyMarkerOrdering';
import { showToast } from './utils/toast';
import { watchLightPopover } from './components/dismissRules.js';
import { useConfirmDialog } from './components/dialogPrompts';
import SurveyMarkerNotes from './components/SurveyMarkerNotes';
import SurveyMarkerPlace from './components/SurveyMarkerPlace.jsx';
import SurveyMarkerTracking, { SurveyMarkerTrackingBadge } from './components/SurveyMarkerTracking.jsx';
import { extractWalkthruNoteText } from './suite/walkthruNoteText.js';
import { useDocumentPeople } from './hooks/useDocumentPeople.js';
import { EMPTY_TRACKING_FILTER, nextTracking, passesTrackingFilter, todayKey } from './utils/markerTracking.js';
import { recordAndNotifyDocumentHistoryEvent } from './services/documentHistoryService.js';
import { buildSurveyMarkerUpdateHistoryRow } from './services/surveyMarkerHistory.js';
import { buildNoteWithMedia, getSurveyMediaUrl, normalizeNoteMedia, uploadSurveyMedia } from './services/surveyMediaService';
import { deleteSurveyMediaOrQueue } from './services/surveyMediaDeleteQueue';
import { flushSurveyMediaUploads } from './services/surveyMediaUploadQueue.js';
import { lineAnswerOf, noteWithRef, sendWaitingMedia } from './services/waitingMarkerMedia.js';
import { UNSENT_CHECK_MS } from './services/offlineMarksSender.js';
import SurveyAgentPanel from './components/SurveyAgentPanel.jsx';
import { isSurveyAgentEnabled } from './agent/surveyAgentFlag.js';
import { surveyAgentBridge } from './agent/surveyAgentTools.js';
import { unlockPlayback } from './agent/agentVoice.js';
import { warmUpHandsFreeMic } from './agent/handsFreeMic.js';
import { activeAgentDocument } from './agent/webmcp.js';
import { findTagInDocument, findTagsLikeInDocument, readDocumentSheets } from './agent/planText.js';
import { sheetFloorOf } from './agent/spokenTag.js';
import { SHEET_DETENT_STANDARD, endSheetReveal, revealInSheet, useMobileSheetMotion } from './mobile/useMobileSheetMotion';
import { useSheetFocus } from './mobile/useSheetFocus';
// Phone Survey panel look (layout B, one card divided). Every rule in it is
// scoped to .mobile-survey-sheet, which only the phone sheet carries.
import './mobile/mobileSurveyPanel.css';
// Desktop Survey panel look (one list, divided). Every rule in it is scoped to
// .survey-rail, which only the desktop rail carries.
import './surveyRailPanel.css';
import { RAIL_CONTROL, RAIL_CONTROL_GLYPH, RAIL_GLYPH, getPDFId } from './viewerShared';
import { useViewerSideOccluderRef } from './utils/viewerSideOverlay.js';
import { autoCompleteOn, resolveAutoCompleteEntity } from './utils/surveyAutoEntity.js';
import { shownChecklist } from './services/conditionalLines.js';
import { downloadSurveyReportAs, surveyReportKit } from './services/surveyReport.js';
import { answerMeans, answerSetFor, answerTone, isItemIssue, itemKind, sameAnswer } from './services/answerSets.js';
import TypedAnswerInput, { CHOICE_BUTTONS_MAX, ChoiceSelect } from './components/TypedAnswerInput.jsx';
import SurveyReportMenu from './components/SurveyReportMenu.jsx';
import SheetSyncButton from './components/SheetSyncButton.jsx';
import { resolveSurveyMarkerPromptName } from './utils/surveyMarkerNamePrompt.js';
import { captureMorph, playMorph, prefersReducedMotion } from './surveyRailMorph.js';
import SectionIconButton, { SectionIconActions, SelectModeButtons } from './components/SectionIconButton.jsx';
import { glideAcrossNextChange } from './utils/loadoutTransition.js';
import SharedTemplateBadge from './components/SharedTemplateBadge.jsx';
import useSurveyRecents from './hooks/useSurveyRecents';
import { SURVEY_LIST_SEARCH_FROM, surveyTemplateSections } from './utils/surveyPickLists.js';
import { publishSideRoom, subscribeRightPanelYield } from './sidebar/panelLayoutStore.js';
import { publishChromeInset } from './utils/chromeInsets.js';
import { useProLock } from './hooks/useProLock.js';
import { useAuth } from './contexts/AuthContext';
import AccountNeededNote from './sidebar/AccountNeededNote.jsx';
import { hasAiConsent } from './legal/legalVersions';
import { planEditsTemplates } from './utils/templatePlan.js';
import { keyboardControlProps } from './utils/keyboardActivation.js';
import { REMOTE_ANSWERS_EVENT, remoteAnswerMessage } from './utils/remoteAnswerChanges.js';
import { failureWords } from './utils/failureWords.js';

const FONT_FAMILY = 'var(--font-ui)';

const getElementCenterY = (element) => {
  const rect = element?.getBoundingClientRect?.();
  return rect ? rect.top + rect.height / 2 : null;
};

const getNearestVerticalScrollContainer = (element) => {
  if (typeof window === 'undefined') return null;
  let current = element?.parentElement || null;
  while (current && current !== document.body && current !== document.documentElement) {
    const style = window.getComputedStyle(current);
    if (
      /auto|scroll|overlay/.test(style.overflowY || '')
      && current.scrollHeight > current.clientHeight
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return document.scrollingElement || document.documentElement;
};

const preserveElementViewportY = (element, mutateLayout) => {
  const beforeY = getElementCenterY(element);
  const scrollContainer = getNearestVerticalScrollContainer(element);

  mutateLayout();

  if (beforeY == null || !scrollContainer) return;
  const afterY = getElementCenterY(element);
  if (afterY == null) return;

  const deltaY = afterY - beforeY;
  if (Math.abs(deltaY) < 0.5) return;

  if (scrollContainer === document.scrollingElement || scrollContainer === document.documentElement) {
    window.scrollBy(0, deltaY);
  } else {
    scrollContainer.scrollTop += deltaY;
  }
};

// A category row's press, played on its own (owner, after bf3888e): the row
// darkens to the house --pressed fill and lets go, as when a finger presses
// it. Arming plays it forwards; disarming plays the very same press
// backwards. 280ms; nothing under prefers-reduced-motion.
// The desktop panel's slide (surveyRailExpand / surveyRailCollapse, 0.2s).
const RAIL_PANEL_SLIDE_MS = 200;
// Past its 200 ms, how long a closing slide may run late before the panel
// goes anyway (long frames on a busy page).
const RAIL_PANEL_SLIDE_BACKSTOP_MS = 300;
// The suite's panel curve (SUITE-RULES Motion: --motion-panel, ease out), the
// same as the left panel's and the page's re-fit beside it.
const PANEL_EASE = 'cubic-bezier(0.33, 1, 0.68, 1)';
const CATEGORY_PRESS_MS = 280;
const CATEGORY_PRESS_EASE = 'cubic-bezier(0.33, 1, 0.68, 1)';
function playCategoryArmPress(root, categoryId, direction = 'normal') {
  if (!root || prefersReducedMotion()) return null;
  const card = Array.from(root.querySelectorAll('[data-survey-category-id]')).find((node) => (
    node.getAttribute('data-survey-category-id') === String(categoryId)
    && !node.closest('[data-survey-morph-overlay]')
  ));
  const row = card?.querySelector('.survey-marker-category-row');
  if (!row || typeof row.animate !== 'function') return null;
  const pressed = getComputedStyle(row).getPropertyValue('--pressed').trim() || 'rgba(0, 0, 0, 0.25)';
  const rest = 'rgba(0, 0, 0, 0)';
  return row.animate([
    { offset: 0, backgroundColor: rest, easing: CATEGORY_PRESS_EASE },
    { offset: 0.3, backgroundColor: pressed },
    { offset: 0.45, backgroundColor: pressed, easing: CATEGORY_PRESS_EASE },
    { offset: 1, backgroundColor: rest },
  ], { duration: CATEGORY_PRESS_MS, direction });
}

const SurveyMarkerLeadingSelect = ({
  selected,
  onClick,
  title,
  ariaLabel,
  category = false
}) => {
  // KAL-65: rail controls use the app's instant shared tooltip, never a native
  // title= (the OS tooltip takes ~1.5s and is styled by the OS, so mixing the
  // two showed users two different tooltips on the same control).
  const tip = useTooltip();
  return (
    <button
      type="button"
      className={`survey-marker-leading-control survey-marker-leading-check${category ? ' survey-marker-leading-control-category' : ''}${selected ? ' is-selected' : ''}`}
      {...tip(title, 'below')}
      aria-label={ariaLabel}
      aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.(event);
      }}
    >
      <span className="survey-marker-leading-checkbox" aria-hidden="true">
        {selected && <Icon name="check" size={12} className="survey-marker-leading-checkmark" />}
      </span>
    </button>
  );
};

const formatConflictFieldLabel = (field) => {
  if (!field) return null;
  if (field === 'item') return 'Item name';
  if (field === 'entity') return 'Entity';
  if (field === 'notes') return 'Notes';
  if (field === 'changedBy') return 'Changed by';
  if (field === 'changedDate') return 'Changed date';
  if (String(field).startsWith('answer:')) return 'Checklist answer';
  return String(field);
};

/* KAL-292 — "Rows we couldn't place".
   Rows that arrive from the linked Excel workbook but map to NO Survey Marker used to be
   dropped silently: the user's Excel edits just never appeared and nothing said why. This
   compact list sits at the top of the Survey panel and names each one (sheet, row number,
   Item cell) with a plain-English reason.
   UX rules baked in here:
     - Renders NOTHING when there are no unplaced rows, so it adds no permanent chrome.
     - A whole-change-set hold is explained ONCE at the top; the per-row reasons are then
       suppressed (a hundred identical sentences is worse than useless).
     - The only actions are Dismiss / Dismiss all. There is deliberately NO "apply anyway":
       these are exactly the rows the server refused to write, and applying them from the
       client would route around that server-side gate. */
const ExcelUnplacedRows = ({
  rows = [],
  batchTitle = null,
  batchNotice = null,
  onDismiss,
  onDismissAll
}) => {
  const tip = useTooltip();
  if (!rows || rows.length === 0) return null;

  const describeRow = (row) => {
    const parts = [];
    if (row.rowNumber) parts.push(`Row ${row.rowNumber}`);
    if (row.sheetName) parts.push(row.sheetName);
    return parts.join(' · ');
  };

  return (
    <section className="survey-unplaced" aria-label="Rows we couldn’t place">
      <div className="survey-unplaced-header">
        <img src={reviewWarningIcon} alt="" width={14} height={14} aria-hidden="true" />
        <span className="survey-unplaced-title">
          {batchTitle || `Rows we couldn’t place (${rows.length})`}
        </span>
        <button
          type="button"
          className="survey-unplaced-dismiss-all"
          {...tip('Hide this list. Rows come back on the next sync if they still can’t be placed.', 'left')}
          onClick={() => onDismissAll?.()}
        >
          Dismiss all
        </button>
      </div>
      {batchNotice && (
        <p className="survey-unplaced-notice">{batchNotice}</p>
      )}
      {!batchNotice && (
        <p className="survey-unplaced-notice">
          These rows came from the linked Excel file but couldn’t be matched to a Survey Marker,
          so nothing in the app was changed.
        </p>
      )}
      <ul className="survey-unplaced-list">
        {rows.map((row) => (
          <li key={row.key} className="survey-unplaced-row">
            <div className="survey-unplaced-row-main">
              <span className="survey-unplaced-row-name">
                {row.itemName || 'Unnamed row'}
              </span>
              {describeRow(row) && (
                <span className="survey-unplaced-row-where">{describeRow(row)}</span>
              )}
              {row.message && (
                <span className="survey-unplaced-row-reason">{row.message}</span>
              )}
            </div>
            <button
              type="button"
              className="survey-unplaced-row-dismiss"
              {...tip('Hide this row. It comes back on the next sync if it still can’t be placed.', 'left')}
              aria-label={`Dismiss ${row.itemName || 'this row'}`}
              onClick={() => onDismiss?.(row.key)}
            >
              <Icon name="close" size={14} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

const SurveyMarkerReviewIndicator = ({
  markerId,
  message,
  conflict,
  onKeepApp,
  onUseExcel
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const closeTimerRef = useRef(null);

  const clearCloseTimer = () => {
    if (!closeTimerRef.current) return;
    window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
  };

  const openTooltip = () => {
    clearCloseTimer();
    setIsOpen(true);
  };

  const closeTooltipSoon = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setIsOpen(false);
      closeTimerRef.current = null;
    }, 280);
  };

  const closeTooltipNow = () => {
    clearCloseTimer();
    setIsOpen(false);
  };

  useEffect(() => clearCloseTimer, []);

  if (!message) return null;

  const conflictFields = Array.isArray(conflict?.conflictFields)
    ? [...new Set(conflict.conflictFields.map(formatConflictFieldLabel).filter(Boolean))]
    : [];

  return (
    <span
      className={`survey-marker-review-wrap${isOpen ? ' is-open' : ''}`}
      onMouseEnter={openTooltip}
      onMouseLeave={closeTooltipSoon}
      onFocus={openTooltip}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) closeTooltipSoon();
      }}
    >
      <button
        type="button"
        className="survey-marker-review-button"
        aria-label={message}
        aria-describedby={`survey-marker-review-${markerId || (conflict ? 'conflict' : 'review')}`}
        aria-expanded={isOpen}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            closeTooltipNow();
          }
        }}
      >
        <img src={reviewWarningIcon} alt="" width={15} height={15} aria-hidden="true" />
      </button>
      <span
        id={`survey-marker-review-${markerId || (conflict ? 'conflict' : 'review')}`}
        className="survey-marker-review-tooltip"
        role="tooltip"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="survey-marker-review-tooltip-title">
          {conflict ? 'Excel sync conflict' : 'Excel sync review'}
        </span>
        <span className="survey-marker-review-tooltip-body">
          {message}
        </span>
        {conflictFields.length > 0 && (
          <span className="survey-marker-review-tooltip-meta">
            Affected: {conflictFields.join(', ')}
          </span>
        )}
        {conflict && (
          <span className="survey-marker-review-tooltip-actions">
            <button
              type="button"
              onClick={(event) => {
                closeTooltipNow();
                onKeepApp?.(event);
              }}
            >
              Keep app
            </button>
            <button
              type="button"
              onClick={(event) => {
                closeTooltipNow();
                onUseExcel?.(event);
              }}
            >
              Use Excel
            </button>
          </span>
        )}
      </span>
    </span>
  );
};

// Phone: the open Survey Marker's checklist + note slide open and shut under
// its line (owner 2026-10-01: "animate expand and collapse, with no jumps").
// The block's measured height is eased 0 -> its content height (and back);
// the layout height changes every frame, so the sheet (and anything observing
// its size) follows smoothly. Open, it settles on `height: auto` at exactly
// the height it eased to, so nothing snaps when it finishes. (A 0fr -> 1fr
// grid row was tried first: Chromium sizes the box and its track differently
// mid-way, leaving a blank band under the clipped content.) While it closes
// it keeps showing what it showed last (the parent stops building the block
// for a closed marker), then unmounts. Reduced motion: no slide.
// Owner 2026-12-02 ("nothing should get pushed or shoved abruptly"): the same
// fold opens a category's marker list (phone and desktop) and a desktop
// marker's checklist, on --motion-collapse. `className` names the block's
// own CSS (the height transition lives there); `instant` folds with no slide,
// for the desktop's collapse-before-drag, which must be short at once.
const MOBILE_MARKER_SLIDE_MS = MOTION_MS.collapse;
const MobileSurveyMarkerCollapse = ({ open, children, className = 'mobile-survey-marker-body', instant = false }) => {
  const [mounted, setMounted] = useState(open);
  const lastChildrenRef = useRef(children);
  const ref = useRef(null);
  const instantRef = useRef(instant);
  instantRef.current = instant;
  // Mounted already open (the sheet reopening on an open marker): no slide.
  const skipFirstRef = useRef(open);
  if (open && children) lastChildrenRef.current = children;

  useLayoutEffect(() => {
    if (open && !mounted) setMounted(true);
  }, [open, mounted]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    el.inert = !open;
    const reduce = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (skipFirstRef.current || reduce || instantRef.current) {
      skipFirstRef.current = false;
      if (open) {
        el.style.height = 'auto';
        el.style.overflow = 'visible';
      } else {
        setMounted(false);
      }
      return undefined;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (open) {
        el.style.height = 'auto';
        el.style.overflow = 'visible';
      } else {
        setMounted(false);
      }
    };
    const from = el.getBoundingClientRect().height;
    const to = open ? el.scrollHeight : 0;
    el.style.overflow = 'hidden';
    el.style.height = `${from}px`;
    el.getBoundingClientRect();
    el.style.height = `${to}px`;
    const onEnd = (e) => {
      if (e.target === el && e.propertyName === 'height') finish();
    };
    el.addEventListener('transitionend', onEnd);
    const timer = setTimeout(finish, MOBILE_MARKER_SLIDE_MS * 3);
    return () => {
      done = true;
      el.removeEventListener('transitionend', onEnd);
      clearTimeout(timer);
    };
  }, [open, mounted]);

  if (!mounted) return null;
  return (
    <div
      ref={ref}
      className={className}
      aria-hidden={open ? undefined : 'true'}
    >
      {open ? children : lastChildrenRef.current}
    </div>
  );
};

// document_annotations.notes is TEXT: an object note can arrive as JSON
// text; anything else is a plain-text note.
function markerNoteObject(rawNote) {
  if (rawNote && typeof rawNote === 'object') {
    if (rawNote.type === 'doc') return { text: extractWalkthruNoteText(rawNote) };
    if (typeof rawNote.text === 'string' && rawNote.text.trim().startsWith('{')) {
      return { ...rawNote, text: extractWalkthruNoteText(rawNote.text) };
    }
    return rawNote;
  }
  if (typeof rawNote !== 'string') return {};
  try {
    const parsed = rawNote.trim().startsWith('{') ? JSON.parse(rawNote) : null;
    if (parsed && typeof parsed === 'object') {
      if (parsed.type === 'doc') return { text: extractWalkthruNoteText(parsed) };
      if (typeof parsed.text === 'string' && parsed.text.trim().startsWith('{')) {
        return { ...parsed, text: extractWalkthruNoteText(parsed.text) };
      }
      return parsed;
    }
    return { text: rawNote };
  } catch {
    return { text: rawNote };
  }
}

const SurveySpacesRail = ({
  activeSpaceId,
  addCategoryAsNewTemplate,
  addCategoryToCurrentTemplate,
  addChecklistItemToCurrentTemplate,
  applyLayoutDrivenZoom,
  categorySelectModeActive,
  copiedItemSelection,
  copyModeActive,
  DEFAULT_SURVEY_MARKER_OPACITY,
  deleteCategory = () => {},
  deleteRailMarkers = null,
  handleMoveSurveyCategories,
  transferSurveyMarkers,
  surveyTemplateVersionForDocument,
  reorderSurveyModules,
  duplicateSurveyMarker,
  canEditSurveyCategories = false,
  canModifySurveyMarkerItem,
  expandedCategories,
  expandedSurveyMarkers,
  exportMenuRef,
  features,
  getCanvasAnnotationVisibilityState,
  getCategoryName,
  getModuleDataKey,
  getModuleName,
  getSurveyAnnotationVisibilityState,
  graphClient,
  handleCancelRegionEdit,
  handleDeleteSurveyMarkerItem,
  handleExitSpaceMode,
  handleExportSpaceToCSV,
  handleExportSpaceToPDF,
  handleExportSurveyToExcel,
  handleLocateItemOnPDF,
  handleReorderSurveyCategories = () => {},
  handleReorderSpaces,
  handleRequestRegionEdit,
  handleSetActiveSpace,
  handleSpaceAssignPages,
  handleSpaceCreate,
  handleSpaceDelete,
  handleSpaceRemovePage,
  handleSpaceRenamePage,
  handleSpaceUpdate,
  handleSurveyToggle,
  handleSyncFromExcel,
  handleToggleCanvasAnnotations,
  handleToggleRegionOverlay,
  handleToggleSurveyAnnotations,
  hexToRgba,
  isExporting,
  isRegionOverlayEnabled,
  isRegionOverlayToggleEnabled,
  itemSelectModeActive,
  items,
  lastSyncMessage,
  linkedExcelExists,
  liveSyncEnabled,
  liveSyncGate,
  liveSyncStatus,
  liveSyncSupported,
  liveSyncVerify,
  msLogin,
  msNeedsReconnect,
  normalizeSurveyMarkerColor,
  numPages,
  onLiveSyncToggle,
  onVerifyLiveSync,
  onCloseSurveyMode,
  surveyReenterCollapsedRef = null,
  onRequestCreateTemplate,
  onSelectSurveyTemplate,
  pdfFile,
  selectedCategories,
  selectedCategoryId,
  // Survey calm gold (2026-10-01): true while the Survey Marker tool is armed,
  // so the chosen category is gold only when a touch on the page places it.
  surveyPlacementArmed = false,
  // Owner 2026-10-01 ("Yes, inline like phone"): { id, tick } - focus that
  // new desktop Survey Marker's name; undoSurveyMarkerPlacement(id) takes a
  // just-placed marker back as one Undo step (true when it did);
  // rememberSurveyEntity(id) - the entity a new desktop marker starts with.
  surveyMarkerNameFocusRequest = null,
  undoSurveyMarkerPlacement,
  rememberSurveyEntity,
  // 2026-10-13 (desktop entity bar): a ref this panel fills with its Entity
  // menu's write, so the bar can change a selected marker's entity the same way.
  surveyEntityApplyRef = null,
  selectedItemsInCategory,
  selectedModuleId,
  selectedSpaceId,
  selectedTemplate,
  setActiveCategoryDropdown,
  setActiveTool,
  setAnnotations,
  setCategorySelectModeActive,
  setCategorySelectModeForCategory,
  setCopiedItemSelection,
  setCopyModeActive,
  setExpandedCategories,
  setExpandedSurveyMarkers,
  setItemSelectModeActive,
  setItems,
  setNewSurveyMarkersByPage,
  setPendingLocationItem,
  setSelectedCategories,
  setSelectedCategoryId,
  setSelectedItemsInCategory,
  setSelectedModuleId,
  setSelectedSpaceId,
  setShowExportMenu,
  setShowSpaceSelection,
  setShowSurveyPanel,
  setSurveyMarkers,
  setSurveyMarkersToRemoveByPage,
  checkpointSurveyAnswer,
  showExportMenu,
  showRegionSelection,
  showSurveyPanel,
  spaces,
  surveyMarkers,
  surveyMediaHydrationReady,
  surveyTemplates = [],
  surveyReviewByMarkerId = {},
  surveyConflictByMarkerId = {},
  // KAL-292 — { rows, batchNotice, batchTitle } for the "Rows we couldn't place" surface.
  surveyUnplacedRows = null,
  onDismissUnplacedRow = null,
  onDismissAllUnplacedRows = null,
  onResolveExcelConflict = null,
  user,
  initialCollapsed = true,
  expandRequestKey = 0,
  collapseRequestKey = 0,
  onCollapseChange = null,
  // False while another tab is in front (AppShell keeps every open tab's rail
  // mounted, TabChromeSlot): a hidden rail leaves the shared page settings,
  // Escape and the panel-room rules to the front tab's rail.
  tabActive = true,
  mobileMode = false,
  // surveyMarkers as shown: a device whose Category this person can't see waits.
  shownSurveyMarkers = null,
  // Owner or editor of the document (PDFViewer's canRestoreFromHistory): may
  // add and remove Survey media and move legacy inline media to storage.
  canEditSurveyMarkers = true,
}) => {
  // The plain "Categories" head line's tag: h2 on the phone sheet (its first
  // heading), h3 under the desktop rail's h2 title.
  const CategoriesHeadingTag = mobileMode ? 'h2' : 'h3';
  // KAL-65: rail controls use the app's instant shared tooltip, never a native
  // title= (the OS tooltip takes ~1.5s and is styled by the OS, so mixing the
  // two showed users two different tooltips on the same control).
  const tip = useTooltip();
  const proLocked = useProLock();
  // #2287: the database lets only a plan with templates change one.
  const { tier: planTier, user: authUser, loading: authLoading } = useAuth();
  const planCanEditTemplates = planEditsTemplates(planTier);
  // Nightly 'survey-report': a report beside Export data (PowerPoint, PDF, Excel or CSV).
  const [surveyReportOn] = useState(() => isFeatureOn('survey-report'));
  const [sheetSyncOn] = useState(() => isFeatureOn('sheet-team-sync'));
  // Nightly: the template menu links to the Templates editor (answers, lines).
  const [customAnswersOn] = useState(() => isFeatureOn('custom-answers'));
  // Nightly, hidden: a line can show only after a certain answer.
  const [conditionalLinesOn] = useState(() => isFeatureOn('conditional-lines'));
  const shownLines = (category, responses) => shownChecklist(category?.checklist, responses, { on: conditionalLinesOn });
  // 'marker-tracking': status, who has it and a due date per item. The
  // Assigned to me / Due soon / Late / Hide done chips over the list are
  // Nightly only ('tracking-filters', owner 2026-11-12).
  const [trackingOn] = useState(() => isFeatureOn('marker-tracking'));
  const [trackingFiltersOn] = useState(() => isFeatureOn('tracking-filters'));
  const [trackingFilter, setTrackingFilter] = useState(EMPTY_TRACKING_FILTER);
  const trackingPeople = useDocumentPeople(pdfFile?.id || null, { enabled: trackingOn });
  const [isReporting, setIsReporting] = useState(false);
  const reportKitOf = () => surveyReportKit(selectedTemplate, availableSurveyTemplates);
  const handleSurveyReport = async (format = 'pptx') => {
    if (proLocked('excel') || isReporting) return;
    setIsReporting(true);
    try {
      const fileName = await downloadSurveyReportAs(format, { template: selectedTemplate, templates: availableSurveyTemplates, markers: surveyMarkers, pdfFile, people: trackingPeople });
      // Say where it went, as Export data does.
      showToast(`Exported ${fileName}`, 'success');
    } catch (error) {
      console.error('Failed to create the survey report', error);
      showToast('Unable to create the report. Please try again.', 'error');
    } finally {
      setIsReporting(false);
    }
  };
  // RULED 2026-09-23 (coordinator: auto refits keep the view; fits use the
  // band between panels): the open desktop panel covers the right ~272px of the
  // PDF, so it registers as a side panel. Fits then size and centre the page in
  // the part you can still see, search centres its match there, and the viewer
  // keeps scroll room so a page can be moved out from under it.
  const sideOccluderRef = useViewerSideOccluderRef();
  // KAL-57: themed replacement for the native confirm() that gated the three
  // bulk-delete actions in this rail (categories, copied items, category
  // items). Promise-based so each handler keeps its original
  // `if (!confirmed) return;` shape and nothing deletes before the user answers.
  const [askConfirm, confirmDialogElement] = useConfirmDialog();
  const [isSurveyPanelCollapsed, setIsSurveyPanelCollapsed] = useState(initialCollapsed);
  // Desktop panel motion (owner 2026-09-30 "the expand animation isn't
  // smooth"; 2026-10-07 Drawboard rail): the open panel slides out from under
  // the Survey rail (surveyRailExpand) and, once closed, stays drawn for the
  // 0.2s it takes to slide back under it (surveyRailCollapse). The slide's
  // own finish ends that, with a timer as a backstop, so a slide that never
  // runs cannot strand it on screen.
  const [railPanelLeaving, setRailPanelLeaving] = useState(false);
  const railPanelWasOpenRef = useRef(false);
  const railPanelElRef = useRef(null);
  useLayoutEffect(() => {
    if (mobileMode) return undefined;
    if (!isSurveyPanelCollapsed) {
      railPanelWasOpenRef.current = true;
      setRailPanelLeaving(false);
      return undefined;
    }
    if (!railPanelWasOpenRef.current) return undefined;
    railPanelWasOpenRef.current = false;
    // Reduce motion: no slide plays, so the panel goes at once (Codex
    // recheck3 on #2007: it stayed on screen ~210 ms after the click).
    if (prefersReducedMotion()) {
      setRailPanelLeaving(false);
      return undefined;
    }
    setRailPanelLeaving(true);
    // The panel goes when its own slide finishes. A timer, even one counted
    // from the slide's first frame, took it away early whenever frames ran
    // long: the page's re-fit riding the slide then lost its clock (Dec 8
    // tester note: cut at 75%; Codex recheck4 at 390 wide: cancelled at
    // 183 ms of 200). The timer stays only as a backstop, for a slide that
    // never started or never ends.
    let callOff = () => {};
    let live = true;
    const end = () => { if (live) setRailPanelLeaving(false); };
    const frame = window.requestAnimationFrame(() => {
      const slide = railPanelElRef.current?.getAnimations?.()
        .find((animation) => animation.animationName === 'surveyRailCollapse');
      slide?.finished?.then(end, () => {});
      callOff = afterExit(end, RAIL_PANEL_SLIDE_MS + (slide ? RAIL_PANEL_SLIDE_BACKSTOP_MS : 2 * (1000 / 60)));
    });
    return () => { live = false; window.cancelAnimationFrame(frame); callOff(); };
  }, [isSurveyPanelCollapsed, mobileMode]);
  const desktopSurveyPanelShown = !isSurveyPanelCollapsed || railPanelLeaving;
  // Round 5 #15: an answer on the open Survey Marker changed on another
  // screen. Say so, instead of the answer quietly flipping under you.
  const remoteAnswerViewRef = useRef(null);
  remoteAnswerViewRef.current = { expanded: expandedSurveyMarkers, template: selectedTemplate };
  useEffect(() => {
    if (!tabActive || typeof window === 'undefined') return undefined;
    const onRemote = (event) => {
      const { expanded, template } = remoteAnswerViewRef.current || {};
      const changes = (event?.detail?.changes || []).filter((c) => expanded?.[c.markerId]);
      if (!changes.length) return;
      const itemTextOf = (itemId) => {
        for (const mod of template?.modules || []) {
          for (const cat of mod?.categories || []) {
            const item = (cat?.checklist || []).find((it) => it?.id === itemId);
            if (item) return item.text;
          }
        }
        return '';
      };
      showToast(remoteAnswerMessage(changes, itemTextOf), 'info', { id: 'survey-remote-answer' });
    };
    window.addEventListener(REMOTE_ANSWERS_EVENT, onRemote);
    return () => window.removeEventListener(REMOTE_ANSWERS_EVENT, onRemote);
  }, [tabActive]);

  // KAL-420 follow-up (2026-10-13): publish what this rail covers on the
  // right, as PDFSidebar publishes the left rail's width, so the
  // storage / clean-up notice (StorageFailureBanner.css) ends at the rail
  // instead of running under it with its × out of reach. Desktop: the 48px
  // rail, plus the 320px panel while it is drawn. Phone: nothing (the
  // Survey sheet comes up from the bottom).
  useEffect(() => {
    if (!tabActive) return;
    // For the notice only (chromeInsets.js): a custom property on :root
    // restyled the whole document on every change.
    publishChromeInset('right', mobileMode ? '0px' : `${desktopSurveyPanelShown ? 48 + 320 : 48}px`);
    publishChromeInset('rightLanding', mobileMode ? '0px' : `${isSurveyPanelCollapsed ? 48 : 48 + 320}px`);
    // The left panel's width limit reads the same cover (panelLayoutStore.js).
    publishSideRoom({ rightCover: mobileMode ? 0 : (desktopSurveyPanelShown ? 48 + 320 : 48) });
  }, [mobileMode, desktopSurveyPanelShown, isSurveyPanelCollapsed, tabActive]);
  // Desktop/tablet pass 2026-10-21 (item 1): the left panel was just opened
  // beside this panel on a window too narrow for both - this one gives way
  // (PDFSidebar, resolveNarrowPanelYield). Survey itself stays on.
  useEffect(() => {
    if (mobileMode || !tabActive) return undefined;
    return subscribeRightPanelYield(() => setIsSurveyPanelCollapsed(true));
  }, [mobileMode, tabActive]);
  // Every open tab keeps its own rail (docs/TAB-SWITCHING.md): only the
  // front tab's rail owns these shared values, so closing a tab behind it
  // leaves them alone.
  const tabActiveRef = useRef(tabActive);
  tabActiveRef.current = tabActive;
  useEffect(() => () => {
    if (!tabActiveRef.current) return;
    publishSideRoom({ rightCover: 48 });
    // Gone: later UI reading the width falls back to its own default.
    publishChromeInset('right', null);
    publishChromeInset('rightLanding', null);
  }, []);
  const [openEntityDropdownId, setOpenEntityDropdownId] = useState(null);
  // The template switcher (owner 2026-10-01, "hybrid" design): the template
  // name in the panel header is a button. Phone: it swaps the category list
  // for an in-sheet list of templates. Desktop: it opens a small menu under
  // the rail header. The one way to switch template on each screen.
  const [isTemplateSelectorOpen, setIsTemplateSelectorOpen] = useState(false);
  const [templateSwitchQuery, setTemplateSwitchQuery] = useState('');
  // Mobile-only export menu in the sheet header (demo SurveySheet.tsx:324-348);
  // desktop keeps its bottom EXPORT bar untouched.
  const [isMobileExportMenuOpen, setIsMobileExportMenuOpen] = useState(false);
  // Phone: whether the open Survey Marker's entity menu is open.
  const [mobileDetailDropdown, setMobileDetailDropdown] = useState(null); // 'entity' | null
  // Desktop: the note glyph on a marker line opens the marker and puts the
  // caret in its inline Notes field (the 600px Note dialog is gone).
  const [noteFocusRequestId, setNoteFocusRequestId] = useState(null);
  const clearNoteFocusRequest = useCallback(() => setNoteFocusRequestId(null), []);
  // Desktop-only Create Category flow: the plus button in the "Categories"
  // heading row opens CreateCategoryModal (the old route opened a template
  // editor that has since been removed, leaving the button dead). Persistence
  // lives in PDFViewer via addCategoryToCurrentTemplate/addCategoryAsNewTemplate.
  const [isCreateCategoryModalOpen, setIsCreateCategoryModalOpen] = useState(false);
  const [railIconHover, setRailIconHover] = useState(null);
  const templateSelectorRef = useRef(null);
  const templateTitleButtonRef = useRef(null);
  const templateSwitchListRef = useRef(null);
  const mobileExportMenuRef = useRef(null);
  const surveyMarkerDragRestoreRef = useRef(null);
  const availableSurveyTemplates = Array.isArray(surveyTemplates) ? surveyTemplates : [];
  const [listContextMenu, setListContextMenu] = useState(null);
  const [movingCategoryIds, setMovingCategoryIds] = useState(null);
  // Move / Copy Survey Markers to another category: { mode, ids, categoryId }.
  const [markerTransfer, setMarkerTransfer] = useState(null);
  // The templates used most recently on this device (the desktop template
  // menu's own list - same storage key), for the phone switch list's "Recent".
  const recentTemplateIds = useSurveyRecents('template', 'all', selectedTemplate?.id ?? null);
  const surveyModuleOptions = selectedTemplate ? ((selectedTemplate.modules || selectedTemplate.spaces) || []) : [];
  const selectedModuleIndex = surveyModuleOptions.findIndex((module) => module.id === selectedModuleId);
  const activeSurveyModule = selectedModuleIndex >= 0 ? surveyModuleOptions[selectedModuleIndex] : null;

  // Create Category (desktop): hoisted from the old action-row IIFE so the
  // heading-row plus button and the modal share component scope.
  const openCreateCategoryModal = () => {
    if (!selectedTemplate?.id || !selectedModuleId) {
      showToast('Please select a template and module before creating a category.', 'warn');
      return;
    }
    setIsCreateCategoryModalOpen(true);
  };

  const handleCreateCategoryConfirm = async (option, { categoryName, newTemplateName }) => {
    try {
      if (option === 'modifyTemplate') {
        // Null when nothing was saved (the stored template changed while
        // this drawing stayed open, #2311): its own warning says why.
        const added = await addCategoryToCurrentTemplate?.(selectedModuleId, categoryName);
        if (added) showToast('Category added', 'success');
      } else if (option === 'newTemplate') {
        await addCategoryAsNewTemplate?.(selectedModuleId, categoryName, newTemplateName);
        showToast(`New template '${newTemplateName}' created`, 'success');
      }
      setIsCreateCategoryModalOpen(false);
    } catch (err) {
      console.error('[SurveySpacesRail] Failed to create category:', err);
      showToast('Failed to create category. Please try again.', 'error');
    }
  };
  // Phone (owner 2026-10-01, "works like desktop"): ONE accordion, the
  // desktop's tree - categories, their Survey Markers, and one open Survey
  // Marker inline. The open one rides the existing expandedSurveyMarkers state
  // (PDFViewer sets it when a placed Survey Marker is tapped or a new one
  // commits); on the phone only one is open at a time.
  const mobileDetailMarkerId = mobileMode
    ? (Object.keys(expandedSurveyMarkers || {}).find((id) => expandedSurveyMarkers[id] && surveyMarkers?.[id]) || null)
    : null;
  const mobileDetailMarker = mobileDetailMarkerId
    ? { ...surveyMarkers[mobileDetailMarkerId], id: mobileDetailMarkerId }
    : null;
  // Anything open in the phone accordion (a category or a Survey Marker)?
  // While it is, the sheet stands at Full screen (see the effect below).
  const mobileAccordionOpen = mobileMode && (
    Boolean(mobileDetailMarkerId)
    || Object.values(expandedCategories || {}).some(Boolean)
  );

  // Phase F (motion & feel): the survey sheet gets the same finger-follow drag +
  // velocity dismiss (dy>82 or vy>0.65) + spring-back + slide-down exit as the
  // hub/spaces sheets, replacing the old flat 48px touchend delta. Demo
  // SurveySetupSheet.tsx:51-96 / inv-demo §17. The real collapse still re-runs
  // the layout-driven zoom after the sheet finishes sliding down.
  const collapseSurveySheet = useCallback(() => {
    setIsSurveyPanelCollapsed(true);
    requestAnimationFrame(() => { applyLayoutDrivenZoom(); });
  }, [applyLayoutDrivenZoom]);
  // 2026-09-17: the hook owns the slide-up too now (see useMobileSheetMotion),
  // so it needs the real open state — this element stays mounted and only
  // toggles .is-collapsed.
  // Owner 2026-09-30: Survey is a browse panel, so it climbs Standard ->
  // Expanded -> Full like Pages / Spaces (DESIGN-SYSTEM.md "Phone bottom
  // panels"), which is also the height it rises to when you type in it.
  const {
    motionStyle: surveySheetMotionStyle,
    backdropStyle: surveyBackdropStyle,
    sheetProps: surveySheetProps,
    requestClose: requestSurveySheetClose,
    expanded: surveySheetExpanded,
    fullscreen: surveySheetFullscreen,
    setDetent: setSurveySheetDetent,
  } = useMobileSheetMotion(collapseSurveySheet, {
    open: mobileMode && !isSurveyPanelCollapsed,
    expandable: mobileMode,
    fullscreenable: mobileMode,
  });
  // KAL-66 / KAL-460: the phone sheet is modal (dimmed page behind it) -
  // focus goes in, Tab stays in, and Escape slides the sheet away first (it is
  // the topmost thing, dismiss rule R5); the next Escape puts an armed Survey
  // Marker tool down. Focus comes back after.
  // KAL-1018: Android's Back comes as that Escape. It takes one step back in
  // the sheet, as its own "Done", "Cancel" and "< Categories" do, before it
  // shuts it.
  const surveySheetStepBackRef = useRef(null);
  const surveySheetFocusRef = useSheetFocus(
    mobileMode && !isSurveyPanelCollapsed,
    () => { if (!surveySheetStepBackRef.current?.()) requestSurveySheetClose(); },
    surveySheetProps.ref,
  );

  // Close everything in the phone accordion (the "Categories" back button).
  const collapseMobileAccordion = () => {
    setMobileDetailDropdown(null);
    setExpandedSurveyMarkers((prev) => (Object.keys(prev || {}).length ? {} : prev));
    setExpandedCategories((prev) => (Object.keys(prev || {}).length ? {} : prev));
  };

  // Phone: where the list was, so closing the panel (a swipe, the dock, a
  // tap outside) and opening it again comes back to the same place. Saved on
  // every scroll with the accordion state it belongs to; restored only when
  // the same category / Survey Marker is still open (a tap on another placed
  // Survey Marker opens that one instead).
  const mobileAccordionKey = mobileMode
    ? `${Object.keys(expandedCategories || {}).filter((id) => expandedCategories[id]).join(',')}|${mobileDetailMarkerId || ''}`
    : '';
  const mobileSurveyListRef = useRef(null);
  const mobileListScrollRef = useRef({ top: 0, key: '' });
  const mobileListRestoredRef = useRef(false);
  useLayoutEffect(() => {
    if (!mobileMode || isSurveyPanelCollapsed) return;
    const list = mobileSurveyListRef.current;
    const saved = mobileListScrollRef.current;
    if (!list || !saved.top || saved.key !== mobileAccordionKey) return;
    list.scrollTop = saved.top;
    // The open Survey Marker's bring-to-top (below) skips this reopen.
    mobileListRestoredRef.current = Boolean(mobileDetailMarkerId);
    // Only on the reopen itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileMode, isSurveyPanelCollapsed]);

  // Owner 2026-10-01 ("Door -> Door 1 sent the panel to full height, though the
  // one item was already visible"): opening a category or a Survey Marker
  // grows the sheet only when what opened would not fit (useMobileSheetMotion
  // revealInSheet); closing everything lets it settle back (endSheetReveal).
  // On a reopen the list keeps its restored scroll.
  const surveyRevealRef = useRef({ open: false, key: '' });
  useEffect(() => {
    const was = surveyRevealRef.current;
    const open = mobileMode && !isSurveyPanelCollapsed;
    surveyRevealRef.current = { open, key: mobileAccordionKey };
    const list = mobileSurveyListRef.current;
    if (!open || !list) return;
    if (!mobileAccordionOpen) { endSheetReveal(list); return; }
    // Only what just opened (all of it on a reopen): closing a Survey Marker
    // inside an open category moves nothing.
    const [cats, markerId] = mobileAccordionKey.split('|');
    const [wasCats, wasMarkerId] = was.open ? was.key.split('|') : ['', ''];
    // The phone's open Survey Marker carries #mobile-survey-open-marker (the
    // desktop rail row is #highlight-item-<id>).
    const marker = markerId && markerId !== wasMarkerId
      ? (list.querySelector('#mobile-survey-open-marker') || document.getElementById(`highlight-item-${markerId}`))
      : null;
    const card = !marker && cats && cats !== wasCats
      ? list.querySelector('.survey-marker-category-main[aria-expanded="true"]')?.closest('.survey-marker-category-card')
      : null;
    if (marker || card) {
      const block = marker || card;
      const anchor = marker || card.querySelector('.survey-marker-category-row') || card;
      revealInSheet(block, { anchor, scroll: was.open });
      // Once the slide open and any growth have settled, finish the job with a
      // scroll if a few px are still under the edge (no height change then).
      if (was.open && typeof window !== 'undefined') {
        window.setTimeout(() => { if (block.isConnected) revealInSheet(block, { anchor, scroll: true }); }, 420);
      }
    }
    // mobileAccordionKey names what is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobileMode, isSurveyPanelCollapsed, mobileAccordionKey]);

  // Owner 2026-10-01 ("Yes, inline like phone"): a Survey Marker just placed
  // on desktop opens here with its name field focused and selected. While the
  // name is untouched, Escape takes the placement back (one Undo step);
  // typing, Enter or leaving the field keeps it.
  const justPlacedSurveyMarkerIdRef = useRef(null);
  useEffect(() => {
    if (mobileMode || !surveyMarkerNameFocusRequest?.id || typeof window === 'undefined') return undefined;
    const targetId = String(surveyMarkerNameFocusRequest.id);
    let frames = 0;
    let raf = 0;
    const tryFocus = () => {
      const input = Array.from(document.querySelectorAll('.survey-rail input[data-survey-marker-name-input]'))
        .find((el) => el.getAttribute('data-survey-marker-name-input') === targetId);
      if (input && input.offsetParent !== null) {
        justPlacedSurveyMarkerIdRef.current = targetId;
        // Never scroll the frame around the panel: it may still be sliding
        // in from off screen (utils/revealInOwnScroller.js).
        input.focus({ preventScroll: true });
        input.select();
        revealInOwnScroller(input);
        return;
      }
      frames += 1;
      if (frames < 40) raf = window.requestAnimationFrame(tryFocus);
    };
    raf = window.requestAnimationFrame(tryFocus);
    return () => window.cancelAnimationFrame(raf);
  }, [mobileMode, surveyMarkerNameFocusRequest]);

  // Phone: tapping a category opens it (and closes any other, one accordion).
  // KAL-930: on the phone a category's Survey Marker Select mode lives on its
  // open line. However that line closes (its own tap, another category, Back,
  // another module tab), the choosing ends with it, so no closed row keeps
  // its Place button hidden.
  useEffect(() => {
    if (!mobileMode || !itemSelectModeActive) return;
    const choosing = Object.keys(itemSelectModeActive).filter((id) => itemSelectModeActive[id]);
    if (!choosing.length || choosing.every((id) => expandedCategories?.[id])) return;
    setItemSelectModeActive?.({});
    setSelectedItemsInCategory?.({});
  }, [mobileMode, itemSelectModeActive, expandedCategories, setItemSelectModeActive, setSelectedItemsInCategory]);

  const toggleMobileCategory = (categoryId) => {
    const isOpen = Boolean(expandedCategories?.[categoryId]);
    setExpandedCategories(isOpen ? {} : { [categoryId]: true });
    // KAL-930: a category's Survey Marker Select mode lives on its open line,
    // so closing it (or opening another, which closes it) ends the choosing.
    if (itemSelectModeActive && Object.keys(itemSelectModeActive).length) {
      setItemSelectModeActive?.({});
      setSelectedItemsInCategory?.({});
    }
    if (isOpen || (mobileDetailMarker && mobileDetailMarker.categoryId !== categoryId)) {
      setExpandedSurveyMarkers((prev) => (Object.keys(prev || {}).length ? {} : prev));
    }
  };

  // Phone: "+ Place" on a category row arms the Survey Marker tool for that
  // category and slides the sheet away so the page is free to draw on.
  const placeMobileSurveyMarker = (categoryId) => {
    setSelectedCategoryId(categoryId);
    setActiveTool('survey-marker');
    requestSurveySheetClose();
  };

  const selectSurveyModule = (moduleId) => {
    if (!moduleId || moduleId === selectedModuleId) {
      return;
    }
    setSelectedModuleId(moduleId);
    setSelectedCategoryId(null);
    setActiveCategoryDropdown('survey');
    setActiveTool('survey-marker');
    setCopyModeActive(false);
    setCopiedItemSelection({});
    if (categorySelectModeActive) {
      setSelectedCategories({});
    }
    if (mobileMode) {
      // UX: flipping modules while the Survey Marker detail view is open must
      // return to the new module's category list. Keeping the detail open
      // would leave selectedModuleId pointing at a different module than the
      // shown marker, and commitSurveyMarkerName resolves the marker's linked
      // item via selectedModuleId — a rename in that state silently breaks
      // the marker <-> item link (adversarial review, 2026-07-12).
      setExpandedSurveyMarkers((prev) => (Object.keys(prev || {}).length ? {} : prev));
      // ...and the new module starts with its categories closed (the
      // accordion, and so the sheet's Full screen, belong to one module).
      setExpandedCategories((prev) => (Object.keys(prev || {}).length ? {} : prev));
    }
  };

  const exitSurveyMode = () => {
    if (typeof onCloseSurveyMode === 'function') {
      onCloseSurveyMode();
    } else {
      setShowSurveyPanel(false);
      setSelectedSpaceId(null);
      setSelectedModuleId(null);
      setSelectedCategoryId(null);
      setActiveCategoryDropdown(null);
      setCategorySelectModeActive(false);
      setCategorySelectModeForCategory(null);
      setSelectedCategories({});
      setCopyModeActive(false);
      setCopiedItemSelection({});
      setActiveTool('select');
    }
    if (mobileMode) {
      collapseMobileAccordion();
      mobileListScrollRef.current = { top: 0, key: '' };
    }
    setIsSurveyPanelCollapsed(true);
  };

  const surveyWasOnRef = useRef(Boolean(showSurveyPanel));
  useEffect(() => {
    const wasOn = surveyWasOnRef.current;
    surveyWasOnRef.current = Boolean(showSurveyPanel);
    if (showSurveyPanel) {
      // A document switch remounts the shared rail with its saved collapse
      // state. Only entering Survey opens it; an already-on mode restores it.
      if (wasOn) return;
      // Owner 2026-10-07 (survey bar round): an Undo of "Left Survey" puts
      // the panel back the way it was - closed, when it was closed.
      if (surveyReenterCollapsedRef?.current) {
        surveyReenterCollapsedRef.current = false;
        return;
      }
      setIsSurveyPanelCollapsed(false);
      return;
    }
    // Owner 2026-10-07: Survey is left from OUTSIDE the panel - "Done" at
    // the end of the survey bar - so the panel follows the mode out, and the
    // phone's accordion starts closed next time.
    if (!wasOn) return;
    if (mobileMode) {
      collapseMobileAccordion();
      mobileListScrollRef.current = { top: 0, key: '' };
    }
    setIsSurveyPanelCollapsed(true);
    // Only Survey turning on / off moves the panel here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSurveyPanel]);

  // Owner 2026-10-07 (DEBATE.md): opening Survey and closing the template
  // picker without choosing one leaves Survey - nothing was started, so there
  // is nothing to be "in" (and no Exit button is needed to undo it). Closing
  // the panel with a template chosen keeps you in Survey, as before.
  useEffect(() => {
    if (!isSurveyPanelCollapsed || !showSurveyPanel || selectedTemplate) return;
    exitSurveyMode();
    // Only the panel closing runs this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSurveyPanelCollapsed]);

  // Desktop: the Survey tab in the rail. Closed: open the panel (and start
  // Survey - the template picker - if it is off). Open: close it. Like every
  // rail tab (Drawboard model, owner 2026-10-07).
  // With no account the panel opens on the sign-in note, as Comments and
  // History do (KAL-1001). Survey itself stays off.
  const needsAccount = !mobileMode && !authLoading && !authUser && !showSurveyPanel && !features?.sharedWalkOpen;
  const [accountNoteOpen, setAccountNoteOpen] = useState(false);
  useEffect(() => {
    if (!accountNoteOpen || needsAccount) return;
    setAccountNoteOpen(false);
    if (!showSurveyPanel) setIsSurveyPanelCollapsed(true);
  }, [accountNoteOpen, needsAccount, showSurveyPanel]);
  const toggleDesktopSurveyPanel = () => {
    if (needsAccount) {
      setRailIconHover(null);
      setAccountNoteOpen(true);
      setIsSurveyPanelCollapsed((shut) => !shut);
      requestAnimationFrame(() => { applyLayoutDrivenZoom(); });
      return;
    }
    if (isSurveyPanelCollapsed && !showSurveyPanel && !features?.sharedWalkOpen && proLocked('survey')) return;
    // #2332: on Free the panel stays shut. Its empty picker offered New
    // template, which Free can't keep; the one Pro toast says why instead.
    if (isSurveyPanelCollapsed && !showSurveyPanel && !features?.advancedSurvey) {
      handleSurveyToggle();
      return;
    }
    setRailIconHover(null);
    if (!isSurveyPanelCollapsed) {
      setIsSurveyPanelCollapsed(true);
    } else {
      setIsSurveyPanelCollapsed(false);
      if (!showSurveyPanel) handleSurveyToggle();
    }
    requestAnimationFrame(() => { applyLayoutDrivenZoom(); });
  };

  // Owner 2026-10-07 (rail headers round): "On the right of all of these
  // tabs, to the right of the head of the title, there should be an exit
  // button to close out the window." Desktop: the close glyph at the right end
  // of every Survey panel title row (template list, a template, its sub-views)
  // - exactly the Survey tab pressed again. From the keyboard, focus goes back
  // to that tab, since this button leaves with the panel. The phone sheet keeps
  // its own header.
  const desktopPanelClose = mobileMode ? null : (
    <SectionIconButton
      icon="close"
      className="survey-rail__close"
      data-rail-panel-close=""
      label="Close Survey"
      tooltip="Close"
      onClick={(event) => {
        const fromKeyboard = event.detail === 0;
        const railHost = event.currentTarget.closest('[data-chrome-tab-slot], #chrome-right-host') || document;
        toggleDesktopSurveyPanel();
        if (fromKeyboard) {
          requestAnimationFrame(() => {
            railHost.querySelector('.survey-rail-strip button[aria-label="Survey"]')?.focus();
          });
        }
      }}
    />
  );

  const lastExpandRequestRef = useRef(expandRequestKey);
  useEffect(() => {
    if (expandRequestKey !== lastExpandRequestRef.current && expandRequestKey > 0) {
      setIsSurveyPanelCollapsed(false);
    }
    lastExpandRequestRef.current = expandRequestKey;
  }, [expandRequestKey]);

  useEffect(() => {
    if (collapseRequestKey <= 0) return;
    // Owner 2026-10-01 (iPhone: closing from the dock was abrupt): on the phone
    // the sheet slides down behind the dock like a swipe, or - when another
    // panel is opening in the same tap - hands over to it in place
    // (useMobileSheetMotion, PANEL TO PANEL).
    if (mobileMode && !isSurveyPanelCollapsed) {
      requestSurveySheetClose();
      return;
    }
    setIsSurveyPanelCollapsed(true);
    // Only a new request runs this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapseRequestKey]);

  // Phone: the template list is showing in place of the category list. Only
  // from the category list itself (the title is hidden while a category is
  // open, so an open accordion always wins).
  const isMobileTemplateSwitching = mobileMode && isTemplateSelectorOpen && !mobileAccordionOpen;

  const closeTemplateSwitcher = useCallback(({ focusTitle = true } = {}) => {
    setIsTemplateSelectorOpen(false);
    setTemplateSwitchQuery('');
    if (focusTitle) {
      requestAnimationFrame(() => templateTitleButtonRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  surveySheetStepBackRef.current = () => {
    if (surveyAgentView === 'chat') {
      if (!surveyAgentStepBackRef.current?.()) hideSurveyAgentChat();
      return true;
    }
    if (categorySelectModeActive) {
      setCategorySelectModeActive(false);
      setCategorySelectModeForCategory(null);
      setSelectedCategories({});
      return true;
    }
    if (Object.values(itemSelectModeActive || {}).some(Boolean)) {
      setItemSelectModeActive({});
      setSelectedItemsInCategory({});
      return true;
    }
    if (isMobileTemplateSwitching) {
      captureRailMorph();
      closeTemplateSwitcher();
      return true;
    }
    if (!mobileAccordionOpen) return false;
    collapseMobileAccordion();
    return true;
  };

  // Owner 2026-10-02 (after bf3888e: "a MORPH, not a fade"): when the
  // panel's page changes - a template picked, another one picked from the
  // menu or the phone's list, the phone's template list opened or closed -
  // each old row turns into its counterpart in the new page (position,
  // size, corners), extra rows grow out of the last one, surplus rows fold
  // into the row above, and words cross-dissolve only inside a row's box.
  // 300ms ease-in-out, transforms only, instant under reduced motion
  // (src/surveyRailMorph.js). captureRailMorph() runs just before the state
  // change; the layout effect below plays it once React has drawn the page.
  const templatePickerRef = useRef(null);
  const railMorphAnchorRef = useRef(null);
  const pendingRailMorphRef = useRef(null);
  // Which page the panel shows: the picker, a template's categories, or (on
  // the phone) the template list in their place.
  const railPageKey = `${selectedTemplate && showSurveyPanel ? `template:${selectedTemplate.id}` : 'picker'}${isMobileTemplateSwitching ? ':switching' : ''}`;
  const railPageKeyRef = useRef(railPageKey);
  railPageKeyRef.current = railPageKey;
  const captureRailMorph = useCallback(() => {
    const anchor = railMorphAnchorRef.current || templatePickerRef.current || templateTitleButtonRef.current;
    const root = anchor?.closest?.('.survey-rail, .mobile-survey-sheet');
    const before = captureMorph(root);
    pendingRailMorphRef.current = before ? { before, pageKey: railPageKeyRef.current } : null;
  }, []);

  // The morph plays on the commit that actually draws the new page (the
  // template arrives from PDFViewer, possibly a render or two later). One
  // that never comes - the same template picked again - is dropped.
  useLayoutEffect(() => {
    const pending = pendingRailMorphRef.current;
    if (!pending) return;
    const age = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - pending.before.at;
    if (pending.pageKey === railPageKey && age < 1500) return;
    pendingRailMorphRef.current = null;
    if (pending.pageKey !== railPageKey) playMorph(pending.before);
  });

  // The armed category (owner, after bf3888e): "When I click down on
  // something, that invokes it... and has an animation. When I hit Escape
  // that's essentially doing the exact opposite, so the animation should
  // just go in reverse, and that's it." Arming plays the row's press;
  // disarming - Escape, another category, another tool - plays the same
  // press backwards. At rest the row looks like any other.
  const armedCategoryId = surveyPlacementArmed && !categorySelectModeActive ? (selectedCategoryId || null) : null;
  const shownArmedCategoryRef = useRef(armedCategoryId);
  useLayoutEffect(() => {
    const previous = shownArmedCategoryRef.current;
    shownArmedCategoryRef.current = armedCategoryId;
    if (previous === armedCategoryId) return;
    // The phone's handle, or (desktop, no top row since 2026-10-07) the title.
    const anchor = railMorphAnchorRef.current || templateTitleButtonRef.current || templatePickerRef.current;
    const root = anchor?.closest?.('.survey-rail, .mobile-survey-sheet');
    if (!root) return;
    if (previous) playCategoryArmPress(root, previous, 'reverse');
    if (armedCategoryId) playCategoryArmPress(root, armedCategoryId, 'normal');
  }, [armedCategoryId]);

  // Escape is the way back out of placing (the owner's "exact opposite" of
  // arming): it puts the Survey Marker tool down. Anything that owns Escape
  // first - a text field, a dialog, a menu, an open popover (which consumes
  // it, src/components/dismissRules.js R5) - keeps it.
  useEffect(() => {
    if (!armedCategoryId || !tabActive || typeof window === 'undefined') return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="dialog"], [role="menu"], [role="listbox"]')) return;
      setActiveTool('select');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [armedCategoryId, setActiveTool, tabActive]);

  // Switch to another template. The current one only closes the switcher.
  const switchSurveyTemplate = (template) => {
    if (template && template.id !== selectedTemplate?.id) {
      // Another template starts on its category list.
      if (mobileMode) collapseMobileAccordion();
      captureRailMorph();
      onSelectSurveyTemplate?.(template);
    }
    closeTemplateSwitcher();
  };

  // The switcher never outlives what it belongs to: closing the panel, an
  // accordion opening (a placed Survey Marker tapped), another template, or
  // desktop's category-select mode (whose title is the module, not the
  // template) all put it away.
  useEffect(() => {
    if (!isTemplateSelectorOpen) return;
    if (isSurveyPanelCollapsed || mobileAccordionOpen || (!mobileMode && categorySelectModeActive)) {
      setIsTemplateSelectorOpen(false);
      setTemplateSwitchQuery('');
    }
  }, [isTemplateSelectorOpen, isSurveyPanelCollapsed, mobileAccordionOpen, mobileMode, categorySelectModeActive]);
  const lastTemplateIdRef = useRef(selectedTemplate?.id || null);
  useEffect(() => {
    setIsTemplateSelectorOpen(false);
    setTemplateSwitchQuery('');
    // Owner 2026-10-07: a template switched from the survey bar's menu also
    // starts on its category list on the phone (as a switch in the sheet).
    const previousId = lastTemplateIdRef.current;
    lastTemplateIdRef.current = selectedTemplate?.id || null;
    if (mobileMode && previousId && selectedTemplate?.id && previousId !== selectedTemplate.id) {
      collapseMobileAccordion();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplate?.id]);

  // Focus lands on the current template when the list or menu opens.
  useEffect(() => {
    if (!isTemplateSelectorOpen) return undefined;
    const frame = requestAnimationFrame(() => {
      const list = templateSwitchListRef.current;
      const current = list?.querySelector('[aria-current="true"], [aria-checked="true"]');
      current?.focus({ preventScroll: !mobileMode });
    });
    return () => cancelAnimationFrame(frame);
  }, [isTemplateSelectorOpen, mobileMode]);

  // Desktop: the template menu is a light popover — shared dismiss rules
  // R1/R2/R5 (src/components/dismissRules.js). The phone's list is part of
  // the sheet, so a tap elsewhere in it does not close it.
  useEffect(() => {
    if (!isTemplateSelectorOpen || mobileMode) return undefined;
    return watchLightPopover({
      contains: (target) => !templateSelectorRef.current || templateSelectorRef.current.contains(target),
      close: (_event, reason) => closeTemplateSwitcher({ focusTitle: reason === 'escape' }),
    });
  }, [isTemplateSelectorOpen, mobileMode, closeTemplateSwitcher]);

  // Desktop menu keys: up / down / Home / End move between templates.
  const handleTemplateMenuKeyDown = (event) => {
    const items = [...(templateSwitchListRef.current?.querySelectorAll('[role="menuitemradio"], [role="menuitem"]') || [])];
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    let next = null;
    if (event.key === 'ArrowDown') next = items[(index + 1) % items.length];
    else if (event.key === 'ArrowUp') next = items[(index - 1 + items.length) % items.length];
    else if (event.key === 'Home') next = items[0];
    else if (event.key === 'End') next = items[items.length - 1];
    else if (event.key === 'Tab') { closeTemplateSwitcher({ focusTitle: false }); return; }
    if (next) {
      event.preventDefault();
      next.focus();
    }
  };

  useEffect(() => {
    if (!isMobileExportMenuOpen) return undefined;
    // Light popover — shared dismiss rules R1/R2/R5 (src/components/dismissRules.js).
    return watchLightPopover({
      contains: (target) => !mobileExportMenuRef.current || mobileExportMenuRef.current.contains(target),
      close: () => setIsMobileExportMenuOpen(false),
    });
  }, [isMobileExportMenuOpen]);

  useEffect(() => {
    if (isSurveyPanelCollapsed) setIsMobileExportMenuOpen(false);
  }, [isSurveyPanelCollapsed]);

  // Reset detail-local UI whenever the selected Survey Marker changes so the
  // dropdowns never carry over to another marker.
  useEffect(() => {
    setMobileDetailDropdown(null);
  }, [mobileDetailMarkerId]);

  // Owner 2026-10-01: closing the sheet KEEPS the accordion (the open
  // category and Survey Marker) so reopening comes back to the same place;
  // only its menus close. (It used to clear it, after the demo's dock button.) A placement or a tap on a placed Survey
  // Marker still opens the sheet with its own category and marker open
  // (PDFViewer replaces the open set). Exiting Survey starts fresh.
  useEffect(() => {
    if (mobileMode && isSurveyPanelCollapsed) setMobileDetailDropdown(null);
  }, [mobileMode, isSurveyPanelCollapsed]);

  // Phone: bring the open Survey Marker to the top of the list (after a
  // placement it can be far down a long category). Scrolls the list only -
  // never scrollIntoView, which would also nudge the overflow-hidden sheet.
  useEffect(() => {
    if (!mobileMode || !mobileDetailMarkerId || isSurveyPanelCollapsed) return undefined;
    // Reopened where the finger left it: keep that scroll.
    if (mobileListRestoredRef.current) {
      mobileListRestoredRef.current = false;
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(`highlight-item-${mobileDetailMarkerId}`);
      const list = row?.closest('.mobile-survey-list');
      if (!row || !list) return;
      const rowTop = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
      // Already in the top part of the list: leave it where the finger was.
      if (rowTop >= list.scrollTop && rowTop <= list.scrollTop + list.clientHeight * 0.4) return;
      // One row of context (its category, or the row before) stays visible.
      list.scrollTop = Math.max(0, rowTop - 40);
    });
    return () => cancelAnimationFrame(frame);
  }, [mobileMode, mobileDetailMarkerId, isSurveyPanelCollapsed]);

  // Outside-tap closes the open Survey Marker's entity menu.
  useEffect(() => {
    if (!mobileDetailDropdown) return undefined;
    // Light popover — shared dismiss rules R1/R2/R5 (src/components/dismissRules.js).
    return watchLightPopover({
      contains: (target) => Boolean(target.closest('.mobile-survey-detail-dropdown-wrap')),
      close: () => setMobileDetailDropdown(null),
    });
  }, [mobileDetailDropdown]);

  useEffect(() => {
    if (typeof onCollapseChange === 'function') {
      onCollapseChange(isSurveyPanelCollapsed);
    }
  }, [isSurveyPanelCollapsed, onCollapseChange]);

  useEffect(() => {
    if (!openEntityDropdownId) return undefined;
    // Light popover — shared dismiss rules R1/R2/R5 (src/components/dismissRules.js).
    return watchLightPopover({
      contains: (target) => Boolean(target.closest('.survey-marker-entity-select-wrap, .survey-rail__entity-wrap')),
      close: () => setOpenEntityDropdownId(null),
    });
  }, [openEntityDropdownId]);

  // O(1) entity-by-id lookup for the per-marker render loop below (entity ids are
  // unique, so a Map.get matches the old entities.find first-and-only result).
  const entitiesMap = useMemo(() => {
    const entities = selectedTemplate?.entities || [];
    return new Map(entities.map((e) => [e.id, e]));
  }, [selectedTemplate?.entities]);

  // O(1) item-by-name+type lookup for the per-marker render loop below.
  // Replaces repeated O(|items|) Object.values(items).find(name && itemType)
  // scans. Names+itemType pairs are unique per item, so Map.get matches the
  // old find first-and-only result.
  const itemsByNameType = useMemo(() => {
    const m = new Map();
    Object.values(items).forEach(item => {
      if (item?.name != null && item?.itemType != null) {
        const k = `${item.name}\0${item.itemType}`;
        // First-match wins, exactly like the original Object.values(items).find():
        // if two items share name+type, keep the earliest (do not overwrite).
        if (!m.has(k)) m.set(k, item);
      }
    });
    return m;
  }, [items]);

  const commitSurveyMarkerName = (annotationId, categoryId, previousName, nextRawName, fallbackName) => {
    // BL-22 resolver (was the desktop Name pop-up's): blank -> the default name.
    const nextName = resolveSurveyMarkerPromptName(nextRawName ?? '', fallbackName ?? '') || fallbackName;
    const oldName = (previousName || '').trim() || fallbackName;
    if (!annotationId || nextName === oldName) return;

    const currentMarker = surveyMarkers[annotationId] || {};
    checkpointSurveyAnswer?.(annotationId, 'rename');
    setSurveyMarkers(prev => ({
      ...prev,
      [annotationId]: {
        ...(prev[annotationId] || {}),
        name: nextName
      }
    }));

    if (!selectedTemplate || !selectedModuleId || !categoryId) return;
    const categoryName = getCategoryName(selectedTemplate, selectedModuleId, categoryId);
    const itemFromMarkerId = currentMarker.itemId ? items[currentMarker.itemId] : null;
    const matchingItem = itemFromMarkerId || itemsByNameType.get(`${oldName}\0${categoryName}`);
    if (!matchingItem?.itemId) return;

    setItems(prev => ({
      ...prev,
      [matchingItem.itemId]: {
        ...(prev[matchingItem.itemId] || matchingItem),
        name: nextName
      }
    }));
  };

  // ——— Shared Survey Marker mutation helpers ———
  // UX (mobile demo parity): the mobile marker detail view re-houses the
  // desktop expanded-row logic (demo SurveySheet.tsx) with the SAME store
  // writes. These helpers are the single source for those writes so the
  // CRDT/sync layer sees identical operations from both surfaces.
  const findMarkerMatchingItem = (annotationId, markerModuleId, category) => {
    if (!selectedTemplate || !markerModuleId || !category) {
      return { matchingItem: null, moduleData: {}, dataKey: null };
    }
    const surveyMarkerData = surveyMarkers[annotationId];
    const categoryName = getCategoryName(selectedTemplate, markerModuleId, category.id);
    const markerName = surveyMarkerData?.name || '';
    const matchingItem = itemsByNameType.get(`${markerName}\0${categoryName}`) || null;
    const moduleName = getModuleName(selectedTemplate, markerModuleId);
    const dataKey = getModuleDataKey(moduleName);
    const moduleData = matchingItem?.[dataKey] || {};
    return { matchingItem, moduleData, dataKey };
  };

  // Same writes as the desktop expanded-row entity dropdown (handleEntitySelection
  // below): patch the marker annotation, then mirror onto the linked item's
  // module-specific data and its annotations. entityId '' / null clears.
  const applyEntitySelectionForMarker = (annotationId, markerModuleId, category, entityId, { automatic = false } = {}) => {
    const { matchingItem, moduleData, dataKey } = findMarkerMatchingItem(annotationId, markerModuleId, category);
    const entities = selectedTemplate?.entities || [];
    const entity = entityId ? entities.find(e => e.id === entityId) : null;
    // A user's pick is what the next desktop Survey Marker starts with.
    if (!automatic && typeof rememberSurveyEntity === 'function') rememberSurveyEntity(entity?.id || null);
    if (!automatic && (surveyMarkers[annotationId]?.entityId || null) !== (entity?.id || null)) checkpointSurveyAnswer?.(annotationId, 'entity');

    setSurveyMarkers(prev => ({
      ...prev,
      [annotationId]: {
        ...prev[annotationId],
        entityId: entity?.id,
        entityName: entity?.name,
        entityColor: entity?.color
      }
    }));

    if (matchingItem) {
      const updatedItem = {
        ...matchingItem,
        [dataKey]: {
          ...moduleData,
          entityId: entity ? entity.id : undefined,
          entityName: entity ? entity.name : undefined,
          entityColor: entity ? entity.color : undefined
        }
      };
      setItems(prev => ({
        ...prev,
        [matchingItem.itemId]: updatedItem
      }));
      setAnnotations(prev => {
        const updated = { ...prev };
        Object.values(updated).forEach(ann => {
          if (ann.itemId === matchingItem.itemId && ann.spaceId === selectedSpaceId) {
            updated[ann.annotationId] = {
              ...ann,
              entityId: entity ? entity.id : undefined,
              entityName: entity ? entity.name : undefined,
              entityColor: entity ? entity.color : undefined
            };
          }
        });
        return updated;
      });
    }
  };

  // The desktop entity bar (PDFViewer) changes a selected Survey Marker's
  // entity through this same write - the marker's own module and category.
  if (surveyEntityApplyRef) {
    surveyEntityApplyRef.current = (annotationId, entityId) => {
      const marker = surveyMarkers?.[annotationId];
      if (!marker) return false;
      const markerModuleId = marker.moduleId || selectedModuleId;
      const markerModule = (selectedTemplate?.modules || selectedTemplate?.spaces || []).find((module) => module.id === markerModuleId);
      const category = (markerModule?.categories || []).find((c) => c.id === marker.categoryId) || null;
      applyEntitySelectionForMarker(annotationId, markerModuleId, category, entityId);
      return true;
    };
  }

  // The checklist Y/N/N-A click handler, shared by the desktop row and the
  // phone's open Survey Marker. Owner ruling 2026-10-01 (auto entity): "When
  // every checklist answer is Y or N/A, set the entity to Complete by itself,
  // but never undo it." The rule lives in utils/surveyAutoEntity.js: every
  // ACTIVE item answered Y or N/A -> the template's Complete entity; a later
  // answer never clears or changes the entity; no Space has to be selected
  // (it used to run only with selectedSpaceId set, and cleared the entity to
  // None as soon as one answer was not Y / N/A).
  // `baseResponses`: the Survey agent sets several answers in one go before
  // the panel re-renders, so it passes the answers it already set.
  const applyChecklistResponseSelection = (annotationId, markerModuleId, category, markerRowName, checklistItemId, option, baseResponses = null) => {
    // A Viewer can read the answers but not change them (r5b #20: the click
    // used to go out and come back 403).
    if (canEditSurveyMarkers === false) return;
    const currentMarker = surveyMarkers[annotationId] || {};
    if (currentMarker.checklistResponses?.[checklistItemId]?.selection !== option) checkpointSurveyAnswer?.(annotationId);
    const nextResponses = {
      ...(baseResponses || currentMarker.checklistResponses),
      [checklistItemId]: {
        ...currentMarker.checklistResponses?.[checklistItemId],
        selection: option
      }
    };
    setSurveyMarkers(prev => ({
      ...prev,
      [annotationId]: {
        ...prev[annotationId],
        checklistResponses: {
          ...prev[annotationId]?.checklistResponses,
          [checklistItemId]: {
            ...prev[annotationId]?.checklistResponses?.[checklistItemId],
            selection: option
          }
        }
      }
    }));

    // The template's "Auto-mark as Complete" switch is off: leave the entity
    // alone. The switch is a setting, not part of the template version a
    // document keeps, so it is read from the live template.
    const liveTemplate = surveyTemplates.find((t) => String(t?.id) === String(selectedTemplate?.id)) || selectedTemplate;
    if (!autoCompleteOn(liveTemplate)) return;
    const { moduleData } = findMarkerMatchingItem(annotationId, markerModuleId, category);
    const completeEntity = resolveAutoCompleteEntity({
      answerSet: answerSetFor(selectedTemplate),
      checklist: shownLines(category, nextResponses),
      responses: nextResponses,
      entities: selectedTemplate?.entities,
      currentEntityId: currentMarker.entityId || moduleData?.entityId || null,
    });
    if (!completeEntity) return;
    applyEntitySelectionForMarker(annotationId, markerModuleId, category, completeEntity.id, { automatic: true });
    // Repaint the box on the page in the Complete colour (the same write the
    // old rule made, kept to this marker's own id).
    if (currentMarker.pageNumber && currentMarker.bounds) {
      const color = normalizeSurveyMarkerColor(completeEntity.color)
        || completeEntity.color
        || hexToRgba('#E3D1FB', DEFAULT_SURVEY_MARKER_OPACITY);
      setNewSurveyMarkersByPage(prev => {
        const pageMarkers = prev[currentMarker.pageNumber] || [];
        const existing = pageMarkers.find(h => h.annotationId === annotationId) || {};
        const painted = { ...existing, ...currentMarker.bounds, color, annotationId };
        delete painted.needsEntity;
        return {
          ...prev,
          [currentMarker.pageNumber]: [
            ...pageMarkers.filter(h => h.annotationId !== annotationId),
            painted
          ]
        };
      });
    }
  };

  // The open Survey Marker's note, edited inline (SurveyMarkerNotes) on the
  // phone and the desktop. Same write the retired Notes screen and Note
  // dialog made - patch the marker's `note` through setSurveyMarkers - so
  // persistence, sync and the Excel row see the identical operation. The
  // patch is functional, so a text save and an upload finishing at the same
  // moment both land. `requireExisting`: an upload that finishes after its
  // Survey Marker was deleted must not bring a stub of it back.
  // `lineAnswer`: a Photo or Signature line's { lineId, answerOf(nextNote) },
  // written in the same update so the answer lands even if the line's
  // control is gone by the time an upload finishes.
  const updateSurveyMarkerNote = useCallback((annotationId, updater, { requireExisting = false, lineAnswer = null } = {}) => {
    if (!annotationId) return;
    setSurveyMarkers(prev => {
      const existing = prev?.[annotationId];
      if (!existing && requireExisting) return prev;
      const prevNote = markerNoteObject(existing?.note);
      const nextNote = updater(prevNote);
      if (!nextNote || nextNote === prevNote) return prev;
      const prevText = typeof prevNote?.text === 'string' ? prevNote.text.trim() : '';
      const nextText = typeof nextNote?.text === 'string' ? nextNote.text.trim() : '';
      const answered = lineAnswer ? {
        checklistResponses: {
          ...existing?.checklistResponses,
          [lineAnswer.lineId]: { ...existing?.checklistResponses?.[lineAnswer.lineId], selection: lineAnswer.answerOf(nextNote) },
        },
      } : {};
      const nextMarker = {
        ...(existing || {}),
        note: nextNote,
        ...answered,
      };
      if (pdfFile?.id && nextText !== prevText) {
        const actorName = user?.user_metadata?.full_name || user?.name || user?.email?.split('@')[0] || 'Someone';
        const change = nextText ? (prevText ? 'updated note' : 'added note') : 'cleared note';
        void recordAndNotifyDocumentHistoryEvent(buildSurveyMarkerUpdateHistoryRow({
          markerId: annotationId,
          marker: nextMarker,
          documentId: pdfFile.id,
          userId: user?.id || null,
          actorName,
          change,
          updatedAt: new Date().toISOString(),
        }));
      }
      return {
        ...prev,
        [annotationId]: nextMarker,
      };
    });
  }, [pdfFile?.id, setSurveyMarkers, user]);

  // #1978: media picked on a Survey Marker with no signal waits on the device
  // (surveyMediaUploadQueue) until this document's markers have hydrated and
  // the signal is back, then lands on the marker's note like a live upload.
  const markersNowRef = useRef(surveyMarkers);
  markersNowRef.current = surveyMarkers;
  useEffect(() => {
    const documentId = pdfFile?.id;
    if (!documentId || !surveyMediaHydrationReady) return undefined;
    let cancelled = false;
    const flush = async () => {
      if (cancelled || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      let triedToAttach = false;
      const run = () => flushSurveyMediaUploads(documentId, {
        // This person's files, for markers that are still there.
        only: (item) => (!item.meta?.actorId || item.meta.actorId === user?.id) && Boolean(markersNowRef.current?.[item.markerId]),
        upload: sendWaitingMedia,
        addRef: (markerId, ref) => {
          triedToAttach = true;
          if (cancelled) return false;
          let attached = false;
          // Read the result from the updater because the marker ref can lag.
          flushSync(() => updateSurveyMarkerNote(
            markerId,
            (prev) => {
              attached = true;
              return noteWithRef(prev, ref);
            },
            { requireExisting: true, lineAnswer: lineAnswerOf(ref) },
          ));
          return attached || 'gone';
        },
        onRemoved: deleteSurveyMediaOrQueue,
        onDropped: (item, error) => showToast(failureWords(`Couldn't upload "${item.name || 'a file'}".`, error), 'error'),
      });
      try {
        const result = await run();
        // A reopened rail can join a flush started by the rail that closed.
        if (result.attachmentPending && !triedToAttach && !cancelled) await run();
      } catch (error) {
        console.warn('[SurveySpacesRail] Could not attach queued media:', error);
      }
    };
    void flush();
    window.addEventListener('online', flush);
    // The signal can come back with no 'online' event (a dead Wi-Fi, a server
    // that did not answer).
    const again = window.setInterval(flush, UNSENT_CHECK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(again);
      window.removeEventListener('online', flush);
    };
  }, [pdfFile?.id, surveyMediaHydrationReady, updateSurveyMarkerNote, user?.id]);

  // Survey agent (KAL-527): the agent chat (survey_agent flag) and browser
  // agents (WebMCP) write through this panel's own writes, so an agent change
  // is the same change a tap makes.
  const [surveyAgentEnabled] = useState(isSurveyAgentEnabled);
  // One window (owner 2026-10-21): the mic starts and stops hands-free with
  // no window; the typing dots swap this panel for the chat and back. The
  // agent stays mounted once used, so it keeps listening and keeps its chat.
  const [surveyAgentMounted, setSurveyAgentMounted] = useState(false);
  const [surveyAgentView, setSurveyAgentView] = useState('hidden');
  const surveyAgentStepBackRef = useRef(null);
  const [surveyAgentAsk, setSurveyAgentAsk] = useState(0);
  const [surveyAgentActivity, setSurveyAgentActivity] = useState({ handsFree: false, phase: 'idle' });
  // Gold from the tap itself, while the agent gets ready (it is already
  // recording); off again if it can't start here.
  const [surveyAgentStarting, setSurveyAgentStarting] = useState(false);
  useEffect(() => {
    if (surveyAgentActivity.handsFree) setSurveyAgentStarting(false);
  }, [surveyAgentActivity.handsFree]);
  useEffect(() => {
    if (!surveyAgentStarting) return undefined;
    const t = setTimeout(() => setSurveyAgentStarting(false), 5000);
    return () => clearTimeout(t);
  }, [surveyAgentStarting]);
  // Leaving Survey or changing tabs unmounts the panel. A fresh panel
  // must never replay the last mic tap when it mounts again.
  const agentHasHost = Boolean(tabActive && showSurveyPanel && selectedTemplate);
  useEffect(() => {
    if (agentHasHost) return;
    setSurveyAgentAsk(0);
    setSurveyAgentMounted(false);
    setSurveyAgentView('hidden');
    setSurveyAgentActivity({ handsFree: false, phase: 'idle' });
    setSurveyAgentStarting(false);
  }, [agentHasHost]);
  const [surveyRailEl, setSurveyRailEl] = useState(null);
  // The camera can be asked for by voice with the panel shut: showing the chat opens it.
  const showSurveyAgentChat = useCallback(() => { setSurveyAgentMounted(true); setSurveyAgentView('chat'); setSurveyAgentStarting(false); setIsSurveyPanelCollapsed(false); }, []);
  const hideSurveyAgentChat = useCallback(() => setSurveyAgentView('hidden'), []);
  // The panel's element, so the chat can be drawn inside it.
  const surveyRailRef = useCallback((el) => {
    (mobileMode ? surveySheetFocusRef : sideOccluderRef)(el);
    railPanelElRef.current = el;
    setSurveyRailEl(el);
  }, [mobileMode, surveySheetFocusRef, sideOccluderRef]);
  const surveyAgentCategoryOf = (marker) => {
    const moduleId = marker?.moduleId || selectedModuleId;
    const modules = selectedTemplate?.modules || selectedTemplate?.spaces || [];
    const module = modules.find((m) => m.id === moduleId);
    const category = (module?.categories || []).find((c) => c.id === marker?.categoryId)
      || modules.flatMap((m) => m.categories || []).find((c) => c.id === marker?.categoryId)
      || null;
    return { moduleId, category };
  };
  {
    surveyAgentBridge.current = {
      template: showSurveyPanel ? selectedTemplate || null : null,
      markers: surveyMarkers || {},
      documentId: pdfFile?.id || null,
      // The project the drawing is in: what the agent learns is kept per project.
      projectId: pdfFile?.projectId || null,
      // Which document a message waiting for signal belongs to: the cloud
      // id, or name and size for a local file (as its markers are kept).
      waitKey: pdfFile ? (pdfFile.id || getPDFId(pdfFile)) : null,
      canEdit: canEditSurveyMarkers !== false,
      // KAL-529: the agent may offer a new line or category only to someone
      // who can change this template (not one shared with them to use only).
      // Nor on a plan without templates (Free): the save is refused there, so
      // the line stayed only in this document and the "template updated"
      // prompt came back on every open (#2287).
      canEditTemplate: canEditSurveyMarkers !== false && Boolean(selectedTemplate)
        && !(selectedTemplate.sharedFrom && !selectedTemplate.sharedFrom.canEdit) && planCanEditTemplates
        && typeof addChecklistItemToCurrentTemplate === 'function',
      // Why not, when it is the plan: the agent says so plainly.
      templatePlanBlocked: !planCanEditTemplates,
      addChecklistLine: (moduleId, categoryId, text) => addChecklistItemToCurrentTemplate?.(moduleId, categoryId, text),
      addCategory: (moduleId, name) => addCategoryToCurrentTemplate?.(moduleId, name),
      selectedMarkerId: Object.keys(expandedSurveyMarkers || {}).find((id) => expandedSurveyMarkers[id] && surveyMarkers?.[id]) || null,
      // The module open in the panel ("we're in installation").
      currentModuleId: selectedModuleId || null,
      setAnswers: (annotationId, answers) => {
        const marker = surveyMarkers?.[annotationId];
        if (!marker) return;
        const { moduleId, category } = surveyAgentCategoryOf(marker);
        let responses = { ...(marker.checklistResponses || {}) };
        for (const { checklistItemId, value } of answers) {
          applyChecklistResponseSelection(annotationId, moduleId, category, marker.name || '', checklistItemId, value, responses);
          responses = { ...responses, [checklistItemId]: { ...responses[checklistItemId], selection: value } };
        }
      },
      setEntity: (annotationId, entityId) => {
        const marker = surveyMarkers?.[annotationId];
        if (!marker) return;
        const { moduleId, category } = surveyAgentCategoryOf(marker);
        // The person asked for it, so it counts as their pick (remembered
        // for the next marker), same as a tap.
        applyEntitySelectionForMarker(annotationId, moduleId, category, entityId);
      },
      updateNote: (annotationId, updater) => updateSurveyMarkerNote(annotationId, updater, { requireExisting: true }),
      // KAL-532: an item's photos, oldest first, and one photo's file.
      photosOf: (annotationId) => normalizeNoteMedia(surveyMarkers?.[annotationId]?.note).filter((m) => m?.kind === 'photo' && !m.unavailable),
      readMedia: async (ref) => {
        const url = await getSurveyMediaUrl(ref);
        if (!url) return null;
        const res = await fetch(url);
        return res.ok ? res.blob() : null;
      },
      uploadMedia: (annotationId, file, kind) => uploadSurveyMedia({ documentId: pdfFile?.id || null, markerId: annotationId, file, kind }),
      addMediaRefs: (annotationId, refs) => updateSurveyMarkerNote(
        annotationId,
        (prev) => buildNoteWithMedia(prev, [...normalizeNoteMedia(prev), ...refs]),
        { requireExisting: true },
      ),
      restoreMarker: (annotationId, snapshot) => {
        const marker = surveyMarkers?.[annotationId];
        if (!marker) return;
        setSurveyMarkers((prev) => (prev?.[annotationId]
          ? { ...prev, [annotationId]: { ...prev[annotationId], checklistResponses: snapshot.checklistResponses, note: snapshot.note } }
          : prev));
        if ((marker.entityId || null) !== (snapshot.entityId || null)) {
          const { moduleId, category } = surveyAgentCategoryOf(marker);
          applyEntitySelectionForMarker(annotationId, moduleId, category, snapshot.entityId || null, { automatic: true });
        }
      },
      showMarker: (annotationId) => {
        const marker = surveyMarkers?.[annotationId];
        if (!marker) return;
        setExpandedSurveyMarkers({ [annotationId]: true });
        if (marker.pageNumber && marker.bounds) handleLocateItemOnPDF({ ...marker, id: annotationId });
      },
      // Phase 2: tags on the plan, and adding them as items (PDFViewer's handle).
      findOnPlan: (text) => findTagInDocument(activeAgentDocument(), text),
      findAllOnPlan: (like, page) => findTagsLikeInDocument(activeAgentDocument(), like, page),
      // find_described: every sheet's words and the floor its title shows.
      readSheets: () => readDocumentSheets(activeAgentDocument(), sheetFloorOf),
      // read_scanned_pages: on-device text recognition of one scanned page.
      recognizePage: (page) => activeAgentDocument()?.recognizePageWords?.(page) ?? false,
      showPlace: (page, box) => handleLocateItemOnPDF({ pageNumber: page, bounds: box }),
      getCurrentPage: () => activeAgentDocument()?.getCurrentPage?.() || null,
      getPageSize: (page) => activeAgentDocument()?.getPageSize?.(page) || null,
      patchItem: (id, patch) => activeAgentDocument()?.patchSurveyMarker?.(id, patch),
      createItem: (spec) => activeAgentDocument()?.createSurveyMarker?.(spec) || null,
      deleteMarker: (annotationId) => handleDeleteSurveyMarkerItem(annotationId),
    };
  }
  useEffect(() => () => { surveyAgentBridge.current = null; }, []);
  const surveyAgentLive = surveyAgentActivity.phase !== 'idle' && surveyAgentActivity.phase !== 'listening';
  const surveyAgentButton = surveyAgentEnabled && selectedTemplate ? (
    <>
      <button
        type="button"
        data-survey-agent-dots=""
        className={`survey-agent-dots${mobileMode ? ' is-phone' : ''}${surveyAgentLive ? ' is-live' : ''}`}
        aria-label={surveyAgentView === 'chat' ? 'Back to Survey' : 'Open Survey agent chat'}
        aria-pressed={surveyAgentView === 'chat'}
        {...tip(surveyAgentView === 'chat' ? 'Back to Survey' : 'Survey agent chat', 'left')}
        onClick={() => (surveyAgentView === 'chat' ? hideSurveyAgentChat() : showSurveyAgentChat())}
      >
        <span className="survey-agent-dots__dot" aria-hidden="true" />
        <span className="survey-agent-dots__dot" aria-hidden="true" />
        <span className="survey-agent-dots__dot" aria-hidden="true" />
      </button>
      <SectionIconButton
        action="add"
        icon="mic"
        label={surveyAgentActivity.handsFree ? 'Stop hands-free' : 'Survey agent: talk hands-free'}
        phone={mobileMode}
        className={`survey-agent-mic${surveyAgentActivity.handsFree || surveyAgentStarting ? ' is-recording' : ''}`}
        aria-pressed={surveyAgentActivity.handsFree}
        onClick={() => {
          // A first tap opens the notice without requesting mic access or
          // queuing a recording to start after the notice is accepted.
          if (!surveyAgentActivity.handsFree && !hasAiConsent(authUser)) {
            showSurveyAgentChat();
            return;
          }
          unlockPlayback();
          // Recording starts now, inside the tap; hands-free takes it over.
          if (!surveyAgentActivity.handsFree) { warmUpHandsFreeMic(); setSurveyAgentStarting(true); } else setSurveyAgentStarting(false);
          setSurveyAgentMounted(true);
          setSurveyAgentAsk((n) => n + 1);
        }}
      />
    </>
  ) : null;

  // Photo and Signature lines keep their image on the marker's note media.
  const lineMediaProps = (annotationId) => ({
    note: surveyMarkers?.[annotationId]?.note,
    documentId: pdfFile?.id || null,
    markerId: annotationId,
    canEdit: canEditSurveyMarkers !== false,
    onUpdateNote: (updater, options) => updateSurveyMarkerNote(annotationId, updater, options),
  });
  const updateSurveyMarkerTracking = useCallback((annotationId, patch) => {
    if (!annotationId) return;
    setSurveyMarkers(prev => {
      const existing = prev?.[annotationId];
      if (!existing) return prev;
      const tracking = nextTracking(existing, patch, { by: user?.id || null });
      if (tracking === existing.tracking) return prev;
      const next = { ...existing };
      if (tracking) next.tracking = tracking;
      else delete next.tracking;
      if (pdfFile?.id) {
        const actorName = user?.user_metadata?.full_name || user?.name || user?.email?.split('@')[0] || 'Someone';
        const parts = [];
        if (patch && 'status' in patch) parts.push(`set status to ${tracking?.status || 'open'}`);
        if (patch && 'assigneeId' in patch) parts.push(tracking?.assigneeId ? 'updated assignee' : 'cleared assignee');
        if (patch && 'due' in patch) parts.push(tracking?.due ? `set due date to ${tracking.due}` : 'cleared due date');
        const change = parts.length ? parts.join(', ') : 'updated tracking';
        void recordAndNotifyDocumentHistoryEvent(buildSurveyMarkerUpdateHistoryRow({
          markerId: annotationId,
          marker: next,
          documentId: pdfFile.id,
          userId: user?.id || null,
          actorName,
          change,
          updatedAt: new Date().toISOString(),
        }));
      }
      return { ...prev, [annotationId]: next };
    });
  }, [pdfFile?.id, setSurveyMarkers, user]);
  const renderSurveyMarkerTracking = (annotationId, variant) => (trackingOn ? (
    <SurveyMarkerTracking
      key={`tracking-${annotationId}`}
      variant={variant}
      marker={surveyMarkers?.[annotationId]}
      people={trackingPeople}
      userId={user?.id || null}
      canEdit={canEditSurveyMarkers !== false}
      onChange={(patch) => {
        const marker = surveyMarkers?.[annotationId];
        if (nextTracking(marker, patch, {}) !== marker?.tracking) checkpointSurveyAnswer?.(annotationId, 'tracking');
        updateSurveyMarkerTracking(annotationId, patch);
      }}
      tip={tip}
    />
  ) : null);
  const renderSurveyMarkerTrackingBadge = (annotationId) => (trackingOn ? (
    <SurveyMarkerTrackingBadge marker={surveyMarkers?.[annotationId]} people={trackingPeople} userId={user?.id || null} tip={tip} />
  ) : null);
  const updateSurveyMarkerPlace = useCallback((annotationId, patch) => {
    if (!annotationId || !patch || typeof patch !== 'object') return;
    setSurveyMarkers(prev => {
      const existing = prev?.[annotationId];
      if (!existing) return prev;
      const next = { ...existing, changedDate: new Date().toISOString() };
      let changed = false;
      for (const field of ['building', 'wing', 'floor', 'location']) {
        if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
        const val = typeof patch[field] === 'string' && patch[field].trim() ? patch[field].trim() : null;
        if ((existing[field] || null) === val) continue;
        next[field] = val;
        changed = true;
      }
      if (!changed) return prev;
      return { ...prev, [annotationId]: next };
    });
  }, [setSurveyMarkers]);
  const renderSurveyMarkerPlace = (annotationId, variant) => (
    <SurveyMarkerPlace
      key={`place-${annotationId}`}
      variant={variant}
      marker={surveyMarkers?.[annotationId]}
      canEdit={canEditSurveyMarkers !== false}
      onChange={(patch) => {
        checkpointSurveyAnswer?.(annotationId, 'place');
        updateSurveyMarkerPlace(annotationId, patch);
      }}
    />
  );
  const renderSurveyMarkerNotes = (annotationId, variant) => (
    <SurveyMarkerNotes
      key={annotationId}
      variant={variant}
      note={surveyMarkers?.[annotationId]?.note}
      markerId={annotationId}
      documentId={pdfFile?.id || null}
      canEdit={canEditSurveyMarkers !== false}
      onUpdateNote={(updater, options) => {
        const note = markerNoteObject(surveyMarkers?.[annotationId]?.note);
        if ((updater(note)?.text || '') !== (note?.text || '')) checkpointSurveyAnswer?.(annotationId, 'note');
        updateSurveyMarkerNote(annotationId, updater, options);
      }}
      autoFocusNote={noteFocusRequestId === annotationId}
      onAutoFocused={clearNoteFocusRequest}
    />
  );

  // Item-row badges, shared by the phone and the desktop rows: checklist
  // progress ("2/3" answered of the category's active items) and whether the
  // Survey Marker has a note and how many photos / videos it carries.
  const getSurveyMarkerProgress = (annotationId, category) => {
    const responses = surveyMarkers?.[annotationId]?.checklistResponses || {};
    const active = shownLines(category, responses);
    const answered = active.filter((item) => Boolean(responses[item.id]?.selection)).length;
    // Lines whose answer is an issue: an N (a bad answer of the template's
    // own set), a red pick-many option, a number out of range. A typed text
    // line answered "N" (a direction, say) is not one. Same rule as the
    // auto Complete and the report's Issues table, so a marker never shows
    // green while the report lists its issue.
    const set = answerSetFor(selectedTemplate);
    const no = active.filter((item) => isItemIssue(item, set, responses[item.id]?.selection)).length;
    return { answered, total: active.length, no };
  };
  // The "answered/total" count. Owner 2026-10-01 (after a design debate):
  // green with a check only when every item is answered Y or N/A (the same
  // rule that marks the PDF marker Complete); red as soon as any item is N,
  // finished or not; grey otherwise. The check keeps "done" readable without
  // telling red from green.
  const renderSurveyMarkerProgress = ({ answered, total, no }) => {
    const done = total > 0 && answered === total && no === 0;
    const state = no > 0 ? ' is-no' : done ? ' is-done' : '';
    const label = done
      ? `All ${total} checklist items answered, complete`
      : `${answered} of ${total} checklist items answered${no > 0 ? `, ${no} with an issue` : ''}`;
    return (
      <span className={`survey-marker-progress${state}`} aria-label={label} {...tip(label, 'left')}>
        {done ? <Icon name="check" size={12} color="currentColor" /> : null}
        {answered}/{total}
      </span>
    );
  };
  const getSurveyMarkerNoteInfo = (annotationId) => {
    // A reloaded note can arrive as text (see markerNoteObject): read it the
    // same way, or the row loses its note badge after a reload.
    const note = markerNoteObject(surveyMarkers?.[annotationId]?.note);
    // Every photo, video and audio clip: stored refs (note.media) and any
    // legacy inline photos / videos.
    const mediaCount = normalizeNoteMedia(note).length;
    return { text: typeof note.text === 'string' ? note.text.trim() : '', mediaCount };
  };
  const needsPro = surveyNeedsProToast();
  // KAL-1005: devices of a walk or job whose Category is not in the Template.
  const waitingDevices = (
    <WaitingDevices
      markers={shownSurveyMarkers || surveyMarkers}
      phone={mobileMode}
      openIds={expandedSurveyMarkers}
      noteInfo={getSurveyMarkerNoteInfo}
      onToggle={(id, open) => setExpandedSurveyMarkers(open ? { [id]: true } : {})}
      onLocate={(marker) => {
        if (mobileMode) setSurveySheetDetent(SHEET_DETENT_STANDARD);
        handleLocateItemOnPDF(marker);
      }}
      renderDetail={(id) => (
        <>
          {renderSurveyMarkerPlace(id, mobileMode ? 'phone' : 'desktop')}
          {renderSurveyMarkerNotes(id, mobileMode ? 'phone' : 'desktop')}
        </>
      )}
    />
  );
  const renderSurveyMarkerBadges = (annotationId, category, className) => {
    const progress = getSurveyMarkerProgress(annotationId, category);
    const { total } = progress;
    const { text, mediaCount } = getSurveyMarkerNoteInfo(annotationId);
    return (
      <span className={className}>
        {renderSurveyMarkerTrackingBadge(annotationId)}
        {text ? (
          <span className="survey-marker-badge" aria-label="Has a note">
            <Icon name="note" size={12} color="currentColor" />
          </span>
        ) : null}
        {mediaCount > 0 ? (
          <span className="survey-marker-badge" aria-label={`${mediaCount} media attachment${mediaCount === 1 ? '' : 's'}`}>
            <Icon name="image" size={12} color="currentColor" />
            <span>{mediaCount}</span>
          </span>
        ) : null}
        {total > 0 ? renderSurveyMarkerProgress(progress) : null}
      </span>
    );
  };

  // Phone: a Survey Marker in the accordion - ONE line, the same line closed
  // and open (owner 2026-10-01: "Expanding 'Camera 1' changes too much ...
  // make it calm"):
  //   [entity dot (+ its menu chevron when open)] [name] [Locate] [3/3] [chevron]
  // - Closed, the whole line opens the marker; Locate is its own button.
  // - Open, only two things change: the entity's menu chevron appears beside
  //   the dot, and the name gets a field well behind it (it is now editable).
  //   The name keeps its x, size, weight and baseline; Locate, the count and
  //   the chevron keep their places. The line is 44px in both states.
  // - The checklist and the note slide open under it (MobileSurveyMarkerCollapse).
  // Locate is the original control restored (owner 2026-10-01: "its look
  // changed without being asked"): the magnifier, blue when the marker is on
  // the page (tap = go to it), orange when it is not (tap = place it).
  const renderMobileSurveyMarker = (surveyMarker, category, markerName, fallbackName, { isOpen, dotColor, onOpen, onClose, grip = null }) => {
    const annotationId = surveyMarker.id;
    const markerModuleId = surveyMarker.moduleId || selectedModuleId;
    const isPlaced = Boolean(surveyMarker.bounds && surveyMarker.pageNumber);
    let entityMenu = null;
    let entityLabel = '';
    let hasEntity = Boolean(dotColor);
    let body = null;
    if (isOpen) {
      const { moduleData } = findMarkerMatchingItem(annotationId, markerModuleId, category);
      const currentEntityId = surveyMarkers[annotationId]?.entityId || moduleData.entityId;
      const currentEntity = currentEntityId ? entitiesMap.get(currentEntityId) : null;
      const entityName = currentEntity?.name || surveyMarkers[annotationId]?.entityName || moduleData.entityName || 'None';
      hasEntity = Boolean(currentEntityId || entityName !== 'None');
      entityLabel = `Entity: ${hasEntity ? entityName : 'none'}. Choose Survey Marker entity`;
      const entityOptions = [
        { id: '', name: 'None', color: null },
        ...((selectedTemplate?.entities || []).map(entity => ({ id: entity.id, name: entity.name, color: entity.color })))
      ];
      if (mobileDetailDropdown === 'entity') {
        entityMenu = (
          <div className="mobile-survey-detail-menu mobile-survey-detail-entity-menu" role="listbox" aria-label="Entity">
            {entityOptions.map(option => {
              const isSelectedOption = (currentEntityId || '') === (option.id || '');
              return (
                <button
                  key={option.id || 'none'}
                  type="button"
                  role="option"
                  aria-selected={isSelectedOption}
                  className={isSelectedOption ? 'is-active' : ''}
                  onClick={() => {
                    applyEntitySelectionForMarker(annotationId, markerModuleId, category, option.id);
                    setMobileDetailDropdown(null);
                  }}
                >
                  <span
                    className="mobile-survey-detail-entity-dot"
                    style={{
                      background: option.color || 'transparent',
                      // UX: a USER colour gets the shared ink ring, no colour
                      // gets ordinary chrome.
                      borderColor: option.color ? 'var(--ink-ring-strong)' : 'var(--border-strong)'
                    }}
                  />
                  <span>{option.name}</span>
                  <span className="mobile-survey-detail-check" aria-hidden="true">
                    {isSelectedOption ? <Icon name="check" size={14} color="currentColor" /> : null}
                  </span>
                </button>
              );
            })}
          </div>
        );
      }
      const checklist = shownLines(category, surveyMarkers[annotationId]?.checklistResponses);
      body = (
        <>
          {/* The whole checklist, every row - no 4-row window scrolling inside
              a sheet that also scrolls. */}
          <div className="mobile-survey-detail-checklist">
            {checklist.length ? checklist.map(item => {
              const response = surveyMarkers[annotationId]?.checklistResponses?.[item.id]?.selection;
              // The picked answer's "means" line, under the question (no hover on a phone).
              const means = itemKind(item) === 'choice' ? answerMeans(answerSetFor(selectedTemplate), response) : '';
              return (
                <div key={item.id} className="mobile-survey-check-item">
                  <span className="mobile-survey-check-text">
                    {item.text}
                    {means && <span className="mobile-survey-check-means">{means}</span>}
                  </span>
                  {itemKind(item) !== 'choice' ? (
                    <TypedAnswerInput
                      phone
                      item={item}
                      disabled={canEditSurveyMarkers === false}
                      value={response}
                      media={lineMediaProps(annotationId)}
                      onCommit={(v) => applyChecklistResponseSelection(annotationId, markerModuleId, category, surveyMarker.name || '', item.id, v)}
                    />
                  ) : answerSetFor(selectedTemplate).length > CHOICE_BUTTONS_MAX ? (
                    <ChoiceSelect
                      phone
                      item={item}
                      disabled={canEditSurveyMarkers === false}
                      set={answerSetFor(selectedTemplate)}
                      value={response}
                      onCommit={(v) => applyChecklistResponseSelection(annotationId, markerModuleId, category, surveyMarker.name || '', item.id, v)}
                    />
                  ) : (
                  <div className="mobile-survey-check-group" role="group" aria-label={item.text || 'Checklist answer'}>
                    {answerSetFor(selectedTemplate).map(({ value: option, tone: answerToneName }) => (
                      <button
                        key={option}
                        type="button"
                        className={`mobile-survey-check-btn${sameAnswer(response, option) ? ` is-active is-${answerToneName === 'good' ? 'yes' : answerToneName === 'bad' ? 'no' : 'na'}` : ''}`}
                        aria-pressed={sameAnswer(response, option)}
                        aria-label={`${item.text} ${option}`}
                        disabled={canEditSurveyMarkers === false}
                        onClick={() => applyChecklistResponseSelection(annotationId, markerModuleId, category, surveyMarker.name || '', item.id, option)}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                  )}

                </div>
              );
            }) : (
              <div className="mobile-survey-detail-empty">No checklist items</div>
            )}
          </div>

          {/* NOTES / MEDIA SLOT: the note edited in place and the media strip
              (audit chunk B, owner 2026-10-01) - the same block the desktop
              row shows. */}
          {renderSurveyMarkerTracking(annotationId, 'phone')}
          {renderSurveyMarkerPlace(annotationId, 'phone')}
          <div className="mobile-survey-open-notes" data-slot="survey-notes-media">
            {renderSurveyMarkerNotes(annotationId, 'phone')}
          </div>
        </>
      );
    }
    const dotStyle = {
      background: dotColor || 'transparent',
      borderColor: dotColor ? 'var(--ink-ring-strong)' : 'var(--text-3)'
    };
    const lead = (
      <>
        <span className="mobile-survey-marker-dot mobile-survey-detail-entity-dot" style={dotStyle} />
        <span className="mobile-survey-marker-entity-chev" aria-hidden="true">
          <Icon name="chevronDown" size={10} color="currentColor" />
        </span>
      </>
    );

    return (
      <div
        className={`mobile-survey-marker${isOpen ? ' is-open' : ''}`}
        data-testid={isOpen ? 'mobile-survey-open-marker' : undefined}
      >
        <div className="mobile-survey-marker-line mobile-survey-detail-dropdown-wrap">
          {/* The reorder grip in the gutter, as on desktop (owner 2026-10-02). */}
          {grip}
          {/* Closed: the whole line is the open button (behind the controls). */}
          {!isOpen && (
            <button
              type="button"
              className="mobile-survey-marker-cover"
              aria-label={`Open ${markerName}`}
              aria-expanded={false}
              onClick={(e) => {
                e.stopPropagation();
                onOpen();
              }}
            />
          )}
          {isOpen ? (
            <button
              type="button"
              className={`mobile-survey-marker-lead mobile-survey-entity-chip${hasEntity ? '' : ' is-empty'}`}
              aria-label={entityLabel}
              aria-haspopup="listbox"
              aria-expanded={mobileDetailDropdown === 'entity'}
              onClick={() => setMobileDetailDropdown(prev => (prev === 'entity' ? null : 'entity'))}
            >
              {lead}
            </button>
          ) : (
            <span className={`mobile-survey-marker-lead${hasEntity ? '' : ' is-empty'}`} aria-hidden="true">
              {lead}
            </span>
          )}
          {/* The name is the SAME field closed and open, so its letters cannot
              move: closed it is read-only, out of the tab order and lets a tap
              through to the line's open button; open it is editable and its
              well shows. (A text span swapped for a field rode 1.3px off on
              the engine's own field centring.) */}
          <span className="mobile-survey-marker-field" aria-hidden={isOpen ? undefined : 'true'}>
            <input
              type="text"
              className="mobile-survey-marker-name mobile-survey-detail-name"
              defaultValue={markerName}
              key={`${annotationId}:${markerName}`}
              readOnly={!isOpen || canEditSurveyMarkers === false}
              tabIndex={isOpen ? undefined : -1}
              aria-label={`Rename ${markerName}`}
              placeholder="Name"
              onFocus={() => setMobileDetailDropdown(null)}
              onBlur={(e) => {
                if (!isOpen) return;
                const nextName = (e.currentTarget.value || '').trim() || fallbackName;
                e.currentTarget.value = nextName;
                commitSurveyMarkerName(annotationId, surveyMarker.categoryId, markerName, nextName, fallbackName);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  e.currentTarget.value = markerName;
                  e.currentTarget.blur();
                }
              }}
            />
          </span>
          <button
            type="button"
            className={`mobile-survey-locate${isPlaced ? '' : ' is-unplaced'}`}
            data-testid={isPlaced ? undefined : 'survey-marker-unplaced-tag'}
            aria-label={isPlaced ? 'Locate on page' : 'Not on the page. Place on page'}
            {...tip(isPlaced ? 'Locate on page' : 'Not on the page — tap to place', 'left')}
            onClick={(e) => {
              e.stopPropagation();
              if (isPlaced) {
                // Survey audit P1-5: lower the sheet to its standard height so
                // the page shows above it; the viewer then fits the marker in
                // that visible strip (PDFViewer handleLocateItemOnPDF).
                setSurveySheetDetent(SHEET_DETENT_STANDARD);
                handleLocateItemOnPDF(surveyMarker);
              } else {
                setPendingLocationItem(surveyMarker);
              }
            }}
          >
            <Icon name="search" size={15} color="currentColor" />
          </button>
          {renderSurveyMarkerBadges(annotationId, category, 'mobile-survey-item-badges')}
          <button
            type="button"
            className="mobile-survey-marker-toggle"
            aria-label={isOpen ? `Close ${markerName}` : `Open ${markerName}`}
            aria-expanded={isOpen}
            // Closed, the line itself is the open button; this is only the glyph.
            aria-hidden={isOpen ? undefined : 'true'}
            tabIndex={isOpen ? undefined : -1}
            onClick={(e) => {
              e.stopPropagation();
              if (isOpen) onClose(); else onOpen();
            }}
          >
            <Icon name="chevronDown" size={12} color="currentColor" />
          </button>
          {entityMenu}
        </div>
        <MobileSurveyMarkerCollapse open={isOpen}>{body}</MobileSurveyMarkerCollapse>
      </div>
    );
  };

  const toggleSurveyMarkerExpanded = (annotationId) => {
    if (!annotationId) return;
    setExpandedSurveyMarkers(prev => ({
      ...prev,
      [annotationId]: !prev[annotationId]
    }));
  };

  const getEntitySwatchStyle = (color) => {
    const exactColor = color || null;
    return {
      backgroundColor: '#fff',
      // UX: when the swatch carries a colour the USER picked, its hairline is
      // the shared ink ring — a neutral border would let a near-black entity
      // colour vanish. With no colour chosen it is ordinary chrome and takes
      // the identifying border instead.
      borderColor: exactColor ? 'var(--ink-ring-strong)' : 'var(--border-strong)',
      '--survey-marker-entity-swatch-color': exactColor || 'transparent'
    };
  };

  const restoreSurveyMarkerAfterDrag = useCallback((delayMs = 180) => {
    const restoreState = surveyMarkerDragRestoreRef.current;
    if (!restoreState?.annotationId) return;

    if (restoreState.fallbackTimer) {
      clearTimeout(restoreState.fallbackTimer);
    }
    if (restoreState.restoreTimer) {
      clearTimeout(restoreState.restoreTimer);
    }

    restoreState.restoreTimer = setTimeout(() => {
      const latestRestoreState = surveyMarkerDragRestoreRef.current;
      const annotationId = latestRestoreState?.annotationId;
      if (annotationId) {
        setExpandedSurveyMarkers(prev => (
          prev[annotationId] ? prev : { ...prev, [annotationId]: true }
        ));
      }
      surveyMarkerDragRestoreRef.current = null;
    }, delayMs);
  }, [setExpandedSurveyMarkers]);

  useEffect(() => () => {
    const restoreState = surveyMarkerDragRestoreRef.current;
    if (restoreState?.fallbackTimer) clearTimeout(restoreState.fallbackTimer);
    if (restoreState?.restoreTimer) clearTimeout(restoreState.restoreTimer);
  }, []);

  const markSurveyMarkerDragStarted = useCallback(() => {
    const restoreState = surveyMarkerDragRestoreRef.current;
    if (!restoreState) return;
    restoreState.dragStarted = true;
    if (restoreState.fallbackTimer) {
      clearTimeout(restoreState.fallbackTimer);
      restoreState.fallbackTimer = null;
    }
  }, []);

  const collapseSurveyMarkerBeforeDrag = useCallback((annotationId, { restoreAfterDrag = false } = {}) => {
    if (!annotationId) return;

    if (restoreAfterDrag) {
      const existingRestoreState = surveyMarkerDragRestoreRef.current;
      if (existingRestoreState?.fallbackTimer) clearTimeout(existingRestoreState.fallbackTimer);
      if (existingRestoreState?.restoreTimer) clearTimeout(existingRestoreState.restoreTimer);
      surveyMarkerDragRestoreRef.current = {
        annotationId,
        dragStarted: false,
        fallbackTimer: setTimeout(() => {
          const restoreState = surveyMarkerDragRestoreRef.current;
          if (restoreState?.annotationId === annotationId && !restoreState.dragStarted) {
            restoreSurveyMarkerAfterDrag(0);
          }
        }, 650),
        restoreTimer: null,
      };
    }

    setOpenEntityDropdownId(prev => (
      prev === `${annotationId}:entity` ? null : prev
    ));
    setExpandedSurveyMarkers(prev => {
      if (!prev[annotationId]) return prev;
      return {
        ...prev,
        [annotationId]: false
      };
    });
  }, [restoreSurveyMarkerAfterDrag, setExpandedSurveyMarkers]);

  const reorderSurveyMarkersInCategory = useCallback((orderedMarkers, activeId, overId) => {
    if (!Array.isArray(orderedMarkers) || !overId || activeId === overId) return;

    const reorderedMarkers = moveItemById(orderedMarkers, activeId, overId);
    if (reorderedMarkers === orderedMarkers) return;
    checkpointSurveyAnswer?.(activeId, 'reorder', reorderedMarkers.map((marker) => marker.id));

    setSurveyMarkers(prev => {
      let changed = false;
      const next = { ...prev };

      reorderedMarkers.forEach((marker, index) => {
        const markerId = marker.id;
        const existing = next[markerId];
        if (!existing) return;

        const nextOrder = index + 1;
        if (existing.surveyMarkerOrder !== nextOrder) {
          next[markerId] = {
            ...existing,
            surveyMarkerOrder: nextOrder
          };
          changed = true;
        }
      });

      return changed ? next : prev;
    });
  }, [checkpointSurveyAnswer, setSurveyMarkers]);

  /* Owner 2026-10-27: slide a category or Survey Marker row left for its
     actions - the same ones, rules and delete paths as its right-click menu.
     Both act at once with Undo on a toast: a Survey Marker delete is one
     Undo step; a category delete (with its markers) is undone by its toast
     (PDFViewer handleDeleteSurveyCategoriesWithUndo). */
  const categorySwipeActions = (category) => {
    const moduleCount = (selectedTemplate?.modules || selectedTemplate?.spaces || []).length;
    const markerIds = Object.entries(surveyMarkers || {})
      .filter(([, marker]) => marker.moduleId === selectedModuleId && marker.categoryId === category.id)
      .map(([id]) => id);
    return buildSwipeActions({
      onMove: () => setMovingCategoryIds([category.id]),
      onCopy: () => { setSelectedCategories({ [category.id]: true }); setShowSpaceSelection(true); },
      onDelete: () => deleteCategory(selectedModuleId, category.id),
      can: {
        move: (canEditSurveyCategories && moduleCount > 1) || 'Choose an editable document with another module',
        copy: markerIds.length > 0 || 'This category has no items to copy',
        delete: (canEditSurveyCategories && markerIds.every((id) => canModifySurveyMarkerItem?.(id) !== false))
          || 'Use the latest template in an editable document to delete categories',
      },
    });
  };
  // Keep a mixed selection intact. A partial delete would leave a toast
  // for a larger batch than the history entry can restore.
  const mayDeleteMarkers = (ids) => ids.every((id) => canModifySurveyMarkerItem?.(id) !== false);
  const canDeleteCopiedMarkers = !copyModeActive || mayDeleteMarkers(
    Object.keys(copiedItemSelection || {}).filter(id => copiedItemSelection[id]),
  );
  const deleteSurveyMarkersNow = async (ids, name) => {
    const list = [...new Set((ids || []).map(String))].filter(id => surveyMarkers?.[id]);
    if (!list.length) return;
    if (!mayDeleteMarkers(list)) {
      showToast('Deselect locked Survey Markers or ones you cannot delete.', 'warn');
      return;
    }
    const label = list.length === 1 ? (name || surveyMarkers[list[0]]?.name || 'Survey Marker') : `${list.length} Survey Markers`;
    if (deleteRailMarkers) {
      deleteRailMarkers(list, label);
      return;
    }
    if (await askConfirm({ title: `Delete ${label}?`, message: 'This action cannot be undone.', confirmLabel: 'Delete', danger: true })) {
      list.forEach(id => handleDeleteSurveyMarkerItem(id));
    }
  };
  const deleteSurveyMarkerNow = (id, name) => deleteSurveyMarkersNow([id], name);
  const surveyMarkerSwipeActions = (row, name) => {
    const marker = { ...row, ...(surveyMarkers?.[row.id] || {}), id: row.id };
    const canModify = canModifySurveyMarkerItem?.(marker.id) !== false;
    return buildSwipeActions({
      onDuplicate: duplicateSurveyMarker ? () => duplicateSurveyMarker(marker.id) : undefined,
      onMove: () => setMarkerTransfer({ mode: 'move', ids: [marker.id], categoryId: marker.categoryId ?? null }),
      onCopy: () => setMarkerTransfer({ mode: 'copy', ids: [marker.id], categoryId: marker.categoryId ?? null }),
      onDelete: () => deleteSurveyMarkerNow(marker.id, name),
      can: {
        duplicate: Boolean(marker.pageNumber) || 'Place it on a page first',
        move: canModify || 'This one is locked or not yours to move',
        delete: canModify || 'This one is locked or not yours to delete',
      },
    });
  };

  return (
          <>
            {mobileMode && !isSurveyPanelCollapsed && (
              <button
                type="button"
                className="mobile-pdf-sheet-backdrop is-survey"
                aria-label="Close Survey"
                // Slide down like a swipe, then collapse (owner 2026-09-30:
                // a tap outside is how a phone sheet closes).
                onClick={() => requestSurveySheetClose()}
                style={surveyBackdropStyle}
              />
            )}
            {/* Desktop: the Survey tab's rail - always on screen, the right-hand
                twin of the left rail (owner 2026-10-07, copied from Drawboard;
                scratchpad railDrawboard/DRAWBOARD-SIDEBAR.md). No collapse row
                and no chevron: the Survey tab opens the panel beside it, and
                pressed again while the panel is open it closes it. Closing the
                panel never leaves Survey - "Done" at the end of the survey bar
                does that (owner 2026-10-07, survey bar round). The zoom / page /
                fit footer AppShell draws at the bottom of this rail sits above
                it (same layer, later in the page). */}
            {!mobileMode && (
              <div className="survey-rail-strip" data-chrome-rail="true" style={{
                position: 'absolute',
                top: 0,
                right: 0,
                width: '48px',
                height: '100%',
                boxSizing: 'border-box',
                // Above the panel, which slides out from under it.
                zIndex: 2,
                display: 'flex',
                flexDirection: 'column',
                background: 'var(--panel-bg)',
                // The rail's edge, as the left rail's.
                borderLeft: '1px solid var(--border)',
                pointerEvents: 'none'
              }}>
                <div role="toolbar" aria-label="Survey panel" aria-orientation="vertical" style={{
                  display: 'flex',
                  flexDirection: 'column',
                  padding: '8px',
                  gap: '4px',
                  pointerEvents: 'auto'
                }}>
                  <div style={{ position: 'relative', width: '100%', display: 'flex', justifyContent: 'center' }}>
                    <button
                      type="button"
                      onClick={toggleDesktopSurveyPanel}
                      aria-label="Survey"
                      aria-expanded={!isSurveyPanelCollapsed}
                      aria-controls={isSurveyPanelCollapsed ? undefined : 'survey-rail-panel'}
                      {...tip('Survey', 'left')}
                      // UX 2026-09-16 (desktop sweep): the Survey tab is a rail
                      // TAB, so it takes the rail tab glyph (18) like Pages,
                      // Search, Bookmarks and Spaces in the left rail, in the
                      // same 40px tab box (padding 11/6).
                      style={{
                        background: 'transparent',
                        border: 'none',
                        /* UX 2026-09-22: resting chrome icon = --text-2, one
                           grey across both rails and the top bar. Gold while
                           Survey is on (the mode, not just the panel). */
                        color: showSurveyPanel ? 'var(--accent)' : 'var(--text-2)',
                        cursor: 'pointer',
                        padding: '11px 6px',
                        borderRadius: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        transition: 'background var(--state-time, 0.15s) var(--state-ease, ease)',
                        minWidth: '28px',
                        minHeight: '28px',
                        width: '100%'
                      }}
                      // Owner 2026-10-02: no hover plate (states.css section 5);
                      // the shared rail hint comes from the tip() spread above.
                    >
                      <Icon
                        name="survey"
                        size={RAIL_GLYPH}
                        color="currentColor"
                        style={{ width: `${RAIL_GLYPH}px`, height: `${RAIL_GLYPH}px`, flexShrink: 0 }}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* Panel */}
            {/* UX 2026-05-29: the right rail starts at the same y-coordinate as
                chrome-sub-toolbar-host. It overlays the right edge of that strip
                instead of pushing or sitting below it. Desktop (owner
                2026-10-07): the open panel stands beside the 48px Survey rail
                (right: 48px), so the Survey tab stays on screen to close it. */}
            <div
              id={mobileMode ? undefined : 'survey-rail-panel'}
              // Survey audit P1-5: the phone sheet is a bottom occluder (as the
              // phone Pages sheet is), so "Locate on page" fits the marker in
              // the page left above it.
              data-viewer-occluder={isSurveyPanelCollapsed ? undefined : (mobileMode ? 'sheet' : 'side')}
              // Phone: swipe down anywhere + the keyboard lift (owner 2026-09-30).
              {...(mobileMode ? surveySheetProps : null)}
              ref={surveyRailRef}
              data-rail-leaving={!mobileMode && railPanelLeaving ? 'true' : undefined}
              tabIndex={mobileMode && !isSurveyPanelCollapsed ? -1 : undefined}
              // KAL-66: the phone Survey sheet is a named region (not a
              // dialog: the viewer's key rules treat [role="dialog"] as a
              // modal that owns every key).
              role={mobileMode && !isSurveyPanelCollapsed ? 'region' : undefined}
              aria-label={mobileMode && !isSurveyPanelCollapsed ? 'Survey' : undefined}
              className={`${mobileMode ? 'mobile-pdf-sheet mobile-survey-sheet ' : 'survey-rail '}${mobileMode && surveySheetExpanded ? 'is-expanded ' : ''}${mobileMode && surveySheetFullscreen ? 'is-fullscreen ' : ''}${isSurveyPanelCollapsed ? 'is-collapsed' : ''}`}
              style={{
                // PASS 7 (DESIGN-SYSTEM.md, owner): every phone panel opens at
                // Standard - 448px plus the bottom safe area - so the tray does
                // not change height as you move between Pages, Search, Spaces and
                // Survey. Leaving --mobile-sheet-height unset is what lets
                // .is-expanded and .is-fullscreen set it on a pull-up, which an
                // inline value would have outranked.
                position: mobileMode ? 'fixed' : 'absolute',
                top: mobileMode ? 'auto' : 0,
                right: mobileMode ? 0 : '48px',
                bottom: mobileMode ? 0 : 'auto',
                left: mobileMode ? 0 : 'auto',
                height: mobileMode ? 'var(--mobile-sheet-height, var(--mobile-panel-standard))' : '100%',
                // A third of an iPad's screen (320px) can't hold the panel beside
                // this rail: it hung off the left edge, its first column gone.
                width: mobileMode ? '100%' : 'min(320px, calc(100vw - 48px))',
                background: 'var(--panel-bg)',
                borderLeft: mobileMode ? 'none' : '1px solid var(--border)',
                // Desktop: the hairline between the two is the Survey rail's own.
                boxSizing: mobileMode ? undefined : 'border-box',
                zIndex: mobileMode ? 6500 : 1,
                // Desktop: drawn while open, and for the 0.2s it slides back
                // under the rail after closing.
                display: (mobileMode || desktopSurveyPanelShown) ? 'flex' : 'none',
                pointerEvents: (!mobileMode && railPanelLeaving) ? 'none' : undefined,
                flexDirection: 'column',
                // Desktop motion (owner 2026-09-30: "the expand animation isn't
                // smooth"; 2026-10-07 Drawboard rail): the panel is laid out
                // ONCE at its 320px and slides out from under the Survey rail
                // (surveyRailExpand), and back under it on close
                // (surveyRailCollapse) - transforms only, 0.2s on the suite panel curve, so no row
                // re-wraps mid-motion. Both end in an animationend the viewer's
                // side-room measure listens for; off under prefers-reduced-motion
                // (styles.css). On the phone the sheet rises from the bottom
                // (useMobileSheetMotion), so no keyframe here.
                animation: mobileMode
                  ? 'none'
                  : (railPanelLeaving ? `surveyRailCollapse 0.2s ${PANEL_EASE} forwards` : `surveyRailExpand 0.2s ${PANEL_EASE}`),
                // Phone: the sheet hook's resize glide owns every height
                // change (2026-10-01), so no CSS height leg to fight it.
                transition: mobileMode ? 'none' : 'right 0.2s ease, top 0.2s ease, height 0.2s ease',
                // Phase F: finger-follow / spring-back / slide-down exit, plus
                // (2026-09-17) the slide-up entrance — one transform timeline.
                ...(mobileMode ? surveySheetMotionStyle : null)
              }}
            >
              {(!isSurveyPanelCollapsed || railPanelLeaving) && (
                <>
                  {/* Phone: the sheet's grab handle. Owner 2026-10-07: the
                      invisible "Collapse Survey panel" chevron that filled it is
                      gone (no collapse arrow anywhere); a swipe down, a tap
                      outside or the dock's Survey button closes the sheet. */}
                  {mobileMode && (
                    <div
                      ref={railMorphAnchorRef}
                      className="mobile-pdf-sheet__handle mobile-pdf-sheet__handle--wide"
                      aria-hidden="true"
                      style={{
                        height: '35px',
                        padding: '0 8px',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                        background: 'var(--panel-bg)',
                        flexShrink: 0
                      }}
                    />
                  )}

                  {accountNoteOpen ? (
                    <>
                      <div className="survey-rail__head">
                        <h2 className="survey-rail__title">Survey</h2>
                        <div className="survey-rail__head-actions">{desktopPanelClose}</div>
                      </div>
                      <div className="survey-rail__body">
                        <AccountNeededNote name="survey">
                          Survey tools need an account: your templates and checklists are kept there.
                        </AccountNeededNote>
                      </div>
                    </>
                  ) : selectedTemplate && showSurveyPanel ? (
                  <>
                  {/* The panel's top line (owner 2026-10-07: no collapse row
                      above it any more).
                      UX 2026-09-23 (owner: phone Survey panel integrated): on the
                      phone this is ONE slim 44px line - the template name as its
                      own switcher. The "SURVEY TEMPLATE" eyebrow and the round
                      plated buttons are gone; Exit Survey left the panel on
                      2026-10-07 (the survey bar's "Done" leaves Survey now).
                      UX 2026-09-23 (owner: desktop survey polish): desktop is one
                      40px line too, the Bookmarks / Spaces header - the template
                      name as a 13px title, then "Export" as a quiet glyph-and-word
                      (with a small caret for the linked workbook's actions) and the
                      close glyph. The 18px title and the gold EXPORT box are gone. */}
                  {/* Owner 2026-10-01 (template switcher, "hybrid" design):
                      - Phone, category list: the template name IS the sheet title,
                        a button with a bare chevron (no disc). A tap swaps the
                        category list for the list of templates (.is-switching):
                        the chevron turns up, Export gives its place to a quiet
                        Cancel.
                      - Phone, a category open (Full screen): "< Categories" stands
                        ALONE on the line (owner: "the back button must not be
                        inline with the template dropdown"); the template name is
                        not shown at that level.
                      - Desktop: the 13px rail title is a menu button; its menu
                        lists the templates (28px rows, the current one checked).
                        In category-select mode the title is the module's name and
                        the button is disabled. */}
                  <div className={mobileMode ? `mobile-survey-head${mobileAccordionOpen ? ' is-drilled' : ''}${isMobileTemplateSwitching ? ' is-switching' : ''}` : 'survey-rail__head'}>
                    {/* Phone, Full screen (owner 2026-10-01): the way back. Closes
                        everything in the accordion, which also returns the sheet
                        to Standard height. */}
                    {/* The two titles crossfade (owner 2026-12-02): the one
                        leaving stays a moment, out of the flow, and fades
                        (MotionPresence); the one arriving fades in. */}
                    <MotionPresence open={Boolean(mobileMode && mobileAccordionOpen)}>
                      {mobileMode && mobileAccordionOpen ? (
                        <button
                          type="button"
                          className="mobile-survey-back"
                          aria-label="Back to categories"
                          onClick={collapseMobileAccordion}
                        >
                          <Icon name="chevronLeft" size={20} color="currentColor" />
                          <span>Categories</span>
                        </button>
                      ) : null}
                    </MotionPresence>
                    <div
                      ref={mobileMode ? undefined : templateSelectorRef}
                      className={mobileMode ? 'mobile-survey-head-title' : undefined}
                      // Desktop (owner 2026-10-07, rail headers round): the
                      // title and what goes with it (the space chip) stay
                      // together on the left; the close glyph is at the right.
                      style={{ flex: mobileMode ? 1 : '0 1 auto', minWidth: 0 }}
                    >
                      {mobileMode ? (
                        <MotionPresence open={!mobileAccordionOpen}>
                        {!mobileAccordionOpen ? (
                          <button
                            type="button"
                            ref={templateTitleButtonRef}
                            className="mobile-survey-template-button"
                            aria-label={`Template: ${selectedTemplate.name || 'Survey'}. Switch template`}
                            aria-expanded={isMobileTemplateSwitching}
                            aria-controls={isMobileTemplateSwitching ? 'survey-template-list' : undefined}
                            onClick={() => {
                              // The category rows turn into the template rows
                              // and back (captureRailMorph).
                              captureRailMorph();
                              if (isMobileTemplateSwitching) closeTemplateSwitcher();
                              else setIsTemplateSelectorOpen(true);
                            }}
                          >
                            <span>{selectedTemplate.name || 'Survey'}</span>
                            <Icon name="chevronDown" size={14} color="currentColor" />
                          </button>
                        ) : null}
                        </MotionPresence>
                      ) : (
                        <h2 className="survey-rail__title">
                          <button
                            type="button"
                            ref={templateTitleButtonRef}
                            className="survey-rail__title-button"
                            aria-haspopup="menu"
                            aria-expanded={isTemplateSelectorOpen}
                            aria-controls={isTemplateSelectorOpen ? 'survey-rail-template-menu' : undefined}
                            aria-label={categorySelectModeActive
                              ? undefined
                              : `Template: ${selectedTemplate.name || 'Survey'}. Switch template`}
                            disabled={categorySelectModeActive}
                            onClick={() => {
                              if (isTemplateSelectorOpen) closeTemplateSwitcher({ focusTitle: false });
                              else setIsTemplateSelectorOpen(true);
                            }}
                          >
                            <span>
                              {categorySelectModeActive && selectedModuleId
                                ? ((selectedTemplate.modules || selectedTemplate.spaces || []).find(m => m.id === selectedModuleId)?.name || 'Survey')
                                : (selectedTemplate.name || 'Survey')}
                            </span>
                            {!categorySelectModeActive && <Icon name="chevronDown" size={10} color="currentColor" />}
                          </button>
                        </h2>
                      )}
                      {!mobileMode && isTemplateSelectorOpen && (
                        <div
                          id="survey-rail-template-menu"
                          ref={templateSwitchListRef}
                          className="survey-rail__template-menu"
                          role="menu"
                          aria-label="Switch template"
                          onKeyDown={handleTemplateMenuKeyDown}
                        >
                          <MenuGlide />
                          {availableSurveyTemplates.map((template) => {
                            const isCurrent = template.id === selectedTemplate.id;
                            const moduleCount = ((template.modules || template.spaces) || []).length;
                            return (
                              <button
                                key={template.id}
                                type="button"
                                role="menuitemradio"
                                aria-checked={isCurrent}
                                tabIndex={isCurrent ? 0 : -1}
                                className={`survey-rail__menu-item survey-rail__template-option${template.sharedFrom ? ' survey-rail__template-option--shared' : ''}`}
                                onClick={() => switchSurveyTemplate(template)}
                              >
                                <span className="survey-rail__template-option-name">{template.name || 'Untitled template'}</span>
                                {template.sharedFrom ? <SharedTemplateBadge sharedFrom={template.sharedFrom} size={16} /> : null}
                                <span className="survey-rail__template-option-meta">{moduleCount} module{moduleCount === 1 ? '' : 's'}</span>
                                <span className="survey-rail__template-option-check" aria-hidden="true">
                                  {isCurrent ? <Icon name="check" size={12} color="currentColor" /> : null}
                                </span>
                              </button>
                            );
                          })}
                          {customAnswersOn && onRequestCreateTemplate && (
                            <>
                              <div className="survey-rail__menu-separator" role="separator" />
                              <button
                                type="button"
                                role="menuitem"
                                tabIndex={-1}
                                className="survey-rail__menu-item survey-rail__template-edit"
                                onClick={() => {
                                  closeTemplateSwitcher({ focusTitle: false });
                                  onRequestCreateTemplate({ mode: 'open-editor', templateId: selectedTemplate.id });
                                }}
                              >
                                <Icon name="edit" size={13} color="currentColor" />
                                <span className="survey-rail__template-option-name">Edit template…</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                      {mobileMode && !categorySelectModeActive && selectedTemplate.linkedExcelPath && lastSyncMessage && (() => {
                        // Color the banner by the message's tone so warnings (close Excel,
                        // needs your choice, queued) and successes (synced/saved) no longer
                        // look identical to neutral info. See services/excelSyncStatus.
                        const tone = syncMessagePresentation(lastSyncMessage);
                        return (
                          <div style={{
                            marginTop: '6px',
                            fontSize: '11px',
                            color: tone.color,
                            padding: '4px 8px',
                            background: tone.background,
                            borderRadius: '4px',
                            border: tone.border
                          }}>
                            {lastSyncMessage}
                          </div>
                        );
                      })()}
                    </div>
                    {/* Spaces chunk B: the space new Survey Markers are tagged with. */}
                    {activeSpaceId && (spaces || []).some((s) => s?.id === activeSpaceId) && (
                      <span className="survey-active-space">{(spaces || []).find((s) => s?.id === activeSpaceId)?.name || 'Space'}</span>
                    )}
                    {!mobileMode && <span className="survey-rail__head-fill" aria-hidden="true" />}
                    <div className={mobileMode ? 'mobile-survey-head-actions' : 'survey-rail__head-actions'}>
                      {/* UX (mobile demo parity): 34px round export button in the sheet
                          header opening a 218px menu with 48px rows (demo
                          SurveySheet.tsx:324-348, styles.ts:2731-2775; accent gold, not
                          demo blue). Wires the SAME handlers as the desktop bottom
                          export bar: "Export Excel" = handleExportSurveyToExcel(),
                          "Sync Microsoft 365" = push to the linked workbook. */}
                      {/* Phone, choosing a template: Export steps aside for a quiet
                          Cancel (the Spaces sheet's action word, never gold). A tap
                          on a template is what switches; Cancel only leaves. */}
                      {isMobileTemplateSwitching && (
                        <button
                          type="button"
                          className="mobile-survey-cancel"
                          onClick={() => {
                            captureRailMorph();
                            closeTemplateSwitcher();
                          }}
                        >
                          Cancel
                        </button>
                      )}
                      {/* Owner 2026-10-07 (DEBATE.md): no "Exit Survey" in the
                          panel any more, on either platform. Survey is left
                          with "Done" at the right end of the survey bar
                          (desktop and phone), with an Undo toast; the
                          floating Survey chip that did it first is gone. */}
                      {mobileMode && (
                        <button
                          onClick={() => {
                            setIsSurveyPanelCollapsed(true);
                            requestAnimationFrame(() => { applyLayoutDrivenZoom(); });
                          }}
                          className="mobile-survey-close"
                          aria-label="Close Survey"
                        >
                          <Icon name="close" size={18} color="currentColor" />
                        </button>
                      )}
                      {desktopPanelClose}
                    </div>
                  </div>
                  {/* Desktop: the Excel sync status is one quiet line under the
                      header in its tone's colour (it was a tinted box inside it). */}
                  {!mobileMode && !categorySelectModeActive && selectedTemplate.linkedExcelPath && lastSyncMessage && (
                    <div className="survey-rail__sync" style={{ color: syncMessagePresentation(lastSyncMessage).color }}>
                      {lastSyncMessage}
                    </div>
                  )}

                  {/* UX 2026-09-23 (owner: phone Survey panel integrated, "layout B -
                      one card, divided"): on the phone everything under the header -
                      the module tabs, the categories and their Survey Markers, or a
                      Survey Marker's detail - sits in ONE rounded lighter panel whose
                      rows are parted by hairlines that reach both edges, the same
                      object as the home Documents, Projects and Templates lists. No
                      card per row. On desktop this wrapper is display: contents, so
                      the rail's layout is exactly what it was. */}
                  {/* Phone, choosing a template (owner 2026-10-01, "hybrid"):
                      the templates take the category list's place in the sheet -
                      the entry picker's own rows, with a check column; the current
                      one is gold ink with a check. A tap switches and lands on
                      the new template's category list. A filter field only from
                      15 templates. The sheet keeps its height. */}
                  {/* Phone survey round (2026-10-13): from 15 templates the 3
                      used most recently sit on top under "Recent" (they stay
                      in "All templates" too), like the desktop template menu
                      (utils/surveyPickLists surveyTemplateSections). Typing in
                      the field lists the matches only. */}
                  {isMobileTemplateSwitching && (() => {
                    const query = templateSwitchQuery.trim().toLowerCase();
                    const showSearch = availableSurveyTemplates.length >= SURVEY_LIST_SEARCH_FROM;
                    const shown = showSearch && query
                      ? availableSurveyTemplates.filter((template) => (template.name || 'Untitled template').toLowerCase().includes(query))
                      : availableSurveyTemplates;
                    const byId = new Map(availableSurveyTemplates.map((template) => [String(template.id), template]));
                    const groups = showSearch && !query
                      ? surveyTemplateSections(availableSurveyTemplates, recentTemplateIds).map((section) => ({
                        id: section.id,
                        label: section.label,
                        templates: section.items.map((item) => byId.get(String(item.id))).filter(Boolean),
                      }))
                      : [{ id: 'all', label: null, templates: shown }];
                    const renderRow = (template, groupId) => {
                      const isCurrent = template.id === selectedTemplate.id;
                      const moduleCount = ((template.modules || template.spaces) || []).length;
                      return (
                        <button
                          key={`${groupId}:${template.id}`}
                          type="button"
                          className="mobile-survey-template-row"
                          aria-current={isCurrent ? 'true' : undefined}
                          onClick={() => switchSurveyTemplate(template)}
                        >
                          <span className="mobile-survey-template-name">{template.name || 'Untitled template'}</span>
                          {template.sharedFrom ? <SharedTemplateBadge sharedFrom={template.sharedFrom} size={18} /> : null}
                          <span className="mobile-survey-template-meta">
                            {moduleCount} module{moduleCount === 1 ? '' : 's'}
                          </span>
                          <span className="mobile-survey-switch-check" aria-hidden="true">
                            {isCurrent ? <Icon name="check" size={16} color="currentColor" /> : null}
                          </span>
                        </button>
                      );
                    };
                    return (
                      <div className="mobile-survey-picker-body mobile-survey-switch">
                        {showSearch && (
                          <label className="mobile-survey-switch-search">
                            <Icon name="search" size={14} color="currentColor" />
                            <input
                              type="search"
                              placeholder="Find a template"
                              aria-label="Find a template"
                              value={templateSwitchQuery}
                              onChange={(event) => setTemplateSwitchQuery(event.target.value)}
                            />
                          </label>
                        )}
                        <div
                          id="survey-template-list"
                          ref={templateSwitchListRef}
                          className="mobile-survey-card mobile-survey-template-list mobile-survey-switch-list"
                          role="group"
                          aria-label="Switch template"
                        >
                          {shown.length === 0 ? (
                            <div className="mobile-survey-switch-empty">No templates match</div>
                          ) : groups.map((group) => (
                            group.label ? (
                              <div key={group.id} className="mobile-survey-switch-group" role="group" aria-label={group.label} data-template-group={group.id}>
                                <div className="mobile-survey-switch-heading" aria-hidden="true">{group.label}</div>
                                {group.templates.map((template) => renderRow(template, group.id))}
                              </div>
                            ) : group.templates.map((template) => renderRow(template, group.id))
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                  <div
                    className={mobileMode ? 'mobile-survey-card' : undefined}
                    style={mobileMode ? undefined : { display: 'contents' }}
                    hidden={isMobileTemplateSwitching || undefined}
                  >
                  {/* Module navigator. Phone: a row of module TABS pinned to the top
                      of the panel (active = bright ink with a 2px ink bar, the home
                      template editor's tabs; no gold) instead of the old boxed
                      prev / pill / next navigator. Same selectSurveyModule handler. */}
                  {/* Desktop (owner 2026-10-26): the tabs that fit, then a "+N"
                      menu with the rest; drag a tab to reorder the modules. */}
                  {!mobileMode && surveyModuleOptions.length > 0 && (
                    <SurveyModuleTabs
                      modules={surveyModuleOptions}
                      activeId={selectedModuleId}
                      onSelect={selectSurveyModule}
                      onReorder={canEditSurveyCategories ? reorderSurveyModules : undefined}
                    />
                  )}
                  {mobileMode && surveyModuleOptions.length > 0 && (
                    <PhoneSurveyModuleTabs
                      modules={surveyModuleOptions}
                      activeId={selectedModuleId}
                      onSelect={selectSurveyModule}
                      onReorder={canEditSurveyCategories ? reorderSurveyModules : undefined}
                    />
                  )}

                  {/* KAL-292 — rows the linked Excel sent that couldn't be matched to a
                      Survey Marker. Sits above the panel content and collapses to nothing
                      when there are none. */}
                  <ExcelUnplacedRows
                    rows={surveyUnplacedRows?.rows}
                    batchTitle={surveyUnplacedRows?.batchTitle}
                    batchNotice={surveyUnplacedRows?.batchNotice}
                    onDismiss={onDismissUnplacedRow}
                    onDismissAll={onDismissAllUnplacedRows}
                  />
                  {waitingDevices}

                  {/* Panel content. Phone and desktop are the same tree (owner
                      2026-10-01): categories, their Survey Markers, and the open
                      Survey Marker inline - the phone's separate detail view is gone. */}
                  <div
                    ref={mobileMode ? mobileSurveyListRef : undefined}
                    className={mobileMode ? 'mobile-survey-list' : 'survey-rail__list'}
                    style={mobileMode ? undefined : { fontFamily: FONT_FAMILY }}
                    onScroll={mobileMode ? (event) => {
                      mobileListScrollRef.current = { top: event.currentTarget.scrollTop, key: mobileAccordionKey };
                    } : undefined}
                  >
                    {surveyModuleOptions.some((entry) => entry.id === selectedModuleId) ? (() => {
                      const module = surveyModuleOptions.find(m => m.id === selectedModuleId);

                      // Get surveyMarkers for this module, grouped by category
                      const surveyMarkersByCategory = {};
                      const trackingToday = todayKey();
                      let moduleHasMarkers = false;
                      // Categories with Survey Markers the filter buttons hide.
                      const filteredCategoryIds = new Set();
                      Object.entries(surveyMarkers).forEach(([annotationId, surveyMarker]) => {
                        const surveyMarkerModuleId = surveyMarker.moduleId;
                        if (surveyMarkerModuleId === selectedModuleId && surveyMarker.categoryId) moduleHasMarkers = true;
                        if (trackingOn && !passesTrackingFilter(surveyMarker, trackingFilter, { userId: user?.id || null, today: trackingToday })) {
                          if (surveyMarkerModuleId === selectedModuleId) filteredCategoryIds.add(surveyMarker.categoryId);
                          return;
                        }
                        if (surveyMarkerModuleId === selectedModuleId && surveyMarker.categoryId) {
                          if (!surveyMarkersByCategory[surveyMarker.categoryId]) {
                            surveyMarkersByCategory[surveyMarker.categoryId] = [];
                          }
                          // IMPORTANT: Always use the key from surveyMarkers as the authoritative ID
                          // This ensures consistency when selecting/looking up survey markers
                          surveyMarkersByCategory[surveyMarker.categoryId].push({
                            ...surveyMarker,
                            id: annotationId  // Use the key, not surveyMarker.id
                          });
                        }
                      });

                      // Sort surveyMarkers within each category by user order, then Excel row order.
                      Object.keys(surveyMarkersByCategory).forEach(categoryId => {
                        surveyMarkersByCategory[categoryId].sort(compareSurveyMarkersForOrder);
                      });

                      // Show categories list first (before surveyMarkers)
                      const hasSurveyMarkers = Object.keys(surveyMarkersByCategory).length > 0;

                      /* The "Categories" head line's actions: Select (then the
                         select-mode row: Done, All, Move, Copy, Delete) and Add
                         category. KAL-926 (owner 2026-12-12: the phone app matches
                         the web one to one): the phone's own head line carries the
                         same actions at phone size, so categories can be selected,
                         moved, copied and deleted in bulk there too. */
                      const renderCategoryHead = (phone) => {
                            const categoriesForModule = module.categories || [];
                            const selectedCategoryCount = Object.keys(selectedCategories).filter(id => selectedCategories[id]).length;
                            const hasSelectedCategories = selectedCategoryCount > 0;

                            const deleteSelectedCategories = () => {
                              const selectedCatIds = Object.keys(selectedCategories).filter(id => selectedCategories[id]);
                              if (selectedCatIds.length === 0) {
                                showToast('Please select at least one category to delete.', 'warn');
                                return;
                              }
                              // Owner ruling 2026-09-28: a locked survey item is never
                              // deleted — not by a category delete either.
                              const lockedInSelection = Object.values(surveyMarkers).some((h) => (
                                h?.moduleId === selectedModuleId
                                && selectedCatIds.includes(h?.categoryId)
                                && typeof h?.lockedBy === 'string' && h.lockedBy
                              ));
                              if (lockedInSelection) {
                                showToast('Some items in these categories are locked — unlock them first.', 'info');
                                return;
                              }
                              // All ticked categories in ONE call. One call per category
                              // let the last call win (each started from the same old
                              // template), so only the last category went away. It
                              // acts at once and takes their Survey Markers too; the
                              // toast's Undo brings both back (PDFViewer).
                              deleteCategory(selectedModuleId, selectedCatIds);

                              setCategorySelectModeActive(false);
                              setCategorySelectModeForCategory(null);
                              setSelectedCategories({});
                            };

                            /* The ONE "Categories" head line (owner 2026-10-02: works like
                               the Templates editor). Label left; on the right the shared
                               section icons (src/components/SectionIconButton.jsx):
                               [Select] [Add category]. Select turns the right side into
                               Done (list + check) then the shared select-mode row - All,
                               Move, Copy, Delete: the one order every select mode uses
                               (owner 2026-10-26). Same 28px hit /
                               16px glyph, hover and press as the Templates editor; no gold.
                               Move and Copy are two actions (owner: never one "Move/Copy"). */
                            const allCategoriesSelected = categoriesForModule.length > 0
                              && selectedCategoryCount === categoriesForModule.length;
                            const exitCategorySelect = () => {
                              setCategorySelectModeActive(false);
                              setCategorySelectModeForCategory(null);
                              setSelectedCategories({});
                            };
                            const headActions = (
                              <>
                                  {categorySelectModeActive ? (
                                    <>
                                      <SectionIconButton phone={phone} action="select" label="Done" active onClick={exitCategorySelect} />
                                      <SelectModeButtons
                                        phone={phone}
                                        count={selectedCategoryCount}
                                        allSelected={allCategoriesSelected}
                                        onToggleAll={() => {
                                          if (allCategoriesSelected) {
                                            setSelectedCategories({});
                                            return;
                                          }
                                          const newSelection = {};
                                          categoriesForModule.forEach(category => {
                                            newSelection[category.id] = true;
                                          });
                                          setSelectedCategories(newSelection);
                                        }}
                                        // Move preserves category and marker identities; the
                                        // destination picker rejects missing/conflicting modules.
                                        total={categoriesForModule.length}
                                        can={{
                                          delete: canEditSurveyCategories || 'Use the latest template in an editable document to delete categories',
                                          move: canEditSurveyCategories && ((selectedTemplate.modules || selectedTemplate.spaces || []).length > 1) || 'Choose an editable document with another module',
                                          // Copy copies the categories' Survey Markers, so a
                                          // selection with none has nothing to copy.
                                          copy: Object.values(surveyMarkers || {}).some((marker) => (
                                            marker?.moduleId === selectedModuleId && selectedCategories[marker?.categoryId]
                                          )) || 'The selected categories have no items to copy',
                                        }}
                                        onMove={() => {
                                          setMovingCategoryIds(Object.keys(selectedCategories).filter((id) => selectedCategories[id]));
                                        }}
                                        // The survey's copy flow: the "Select space" picker,
                                        // which copies the selected categories' Survey Markers.
                                        onCopy={() => setShowSpaceSelection(true)}
                                        onDelete={deleteSelectedCategories}
                                      />
                                    </>
                                  ) : (
                                    <>
                                      {surveyAgentButton}
                                      <SectionIconButton
                                        phone={phone}
                                        action="select"
                                        label="Select"
                                        nothingToSelect={categoriesForModule.length === 0}
                                        onClick={() => {
                                          setCategorySelectModeActive(true);
                                          setSelectedCategories({});
                                        }}
                                      />
                                      <SectionIconButton phone={phone} action="add" label="Add category" disabled={!canEditSurveyCategories} onClick={openCreateCategoryModal} />
                                    </>
                                  )}
                              </>
                            );
                            if (phone) {
                              return (
                                <SectionIconActions phone className="survey-rail__cats-actions">
                                  {headActions}
                                </SectionIconActions>
                              );
                            }
                            return (
                              <h3 className="survey-rail__cats-head">
                                <span>Categories</span>
                                <SectionIconActions className="survey-rail__cats-actions">
                                  {headActions}
                                </SectionIconActions>
                              </h3>
                            );
                      };

                      return (
                        <div>
                          {/* Select toggle button + compact Excel EXPORT (the
                              create-category plus button lives in the Categories
                              heading row below).
                              UX (mobile demo parity): the select/copy-mode admin
                              toolbars are desktop-only — the demo's survey sheet has
                              no category admin chrome, and these desktop-scaled
                              controls crowded the 392px mobile sheet. Guarded at the
                              JSX level (not CSS-hidden) so select/copy mode can never
                              engage on mobile. */}
                          {mobileMode ? null : !copyModeActive ? renderCategoryHead(false) : copyModeActive ? (
                            /* UX 2026-09-23 (desktop survey polish): copy mode's actions
                               are the head line of the list - a 32px line with a hairline
                               under it, like "Categories" - not a padded block. */
                            <div style={{
                              height: '32px',
                              boxSizing: 'border-box',
                              padding: '0 12px',
                              display: 'flex',
                              gap: '8px',
                              alignItems: 'center',
                              borderBottom: '1px solid var(--border)'
                            }}>
                              {/* Select All checkbox */}
                              {(() => {
                                // IMPORTANT: Use the key from surveyMarkers as the authoritative ID
                                const allSurveyMarkerIds = Object.entries(surveyMarkers)
                                  .filter(([annotationId, h]) => {
                                    const hModuleId = h.moduleId;
                                    return hModuleId === selectedModuleId;
                                  })
                                  .map(([annotationId, h]) => annotationId);  // Use the key, not h.id
                                const moduleSelectedCount = allSurveyMarkerIds.filter(id => copiedItemSelection[id] === true).length;
                                const moduleAllSelected = moduleSelectedCount === allSurveyMarkerIds.length && allSurveyMarkerIds.length > 0;

                                return (
                                  <label style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    cursor: 'pointer',
                                    userSelect: 'none'
                                  }}>
                                    <input
                                      type="checkbox"
                                      checked={moduleAllSelected}
                                      onChange={(e) => {
                                        const newSelection = { ...copiedItemSelection };
                                        allSurveyMarkerIds.forEach(id => {
                                          if (!moduleAllSelected) {
                                            newSelection[id] = true;
                                          } else {
                                            delete newSelection[id];
                                          }
                                        });
                                        setCopiedItemSelection(newSelection);
                                      }}
                                      style={{ cursor: 'pointer' }}
                                    />
                                    <span style={{ color: 'var(--text-2)', fontSize: '13px', fontWeight: '400' }}>
                                      Select all
                                    </span>
                                  </label>
                                );
                              })()}

                              <div style={{ width: '1px', height: '16px', background: 'var(--surface-3)' }} />

                              {/* Copy to Spaces button */}
                              <button
                                onClick={() => {
                                  const selectedIds = Object.keys(copiedItemSelection).filter(id => copiedItemSelection[id]);
                                  selectedIds.forEach(id => {
                                  });
                                  if (selectedIds.length === 0) return;
                                  setShowSpaceSelection(true);
                                }}
                                disabled={!Object.values(copiedItemSelection).some(Boolean)}
                                style={{
                                  padding: 0,
                                  background: 'transparent',
                                  border: 'none',
                                  color: Object.values(copiedItemSelection).some(Boolean) ? 'var(--text-3)' : 'var(--text-disabled)',
                                  fontSize: '13px',
                                  fontWeight: '400',
                                  cursor: Object.values(copiedItemSelection).some(Boolean) ? 'pointer' : 'not-allowed'
                                }}
                                onMouseEnter={(e) => {
                                  if (Object.values(copiedItemSelection).some(Boolean)) {
                                    e.currentTarget.style.color = 'var(--text-2)';
                                  }
                                }}
                                onMouseLeave={(e) => {
                                  if (Object.values(copiedItemSelection).some(Boolean)) {
                                    e.currentTarget.style.color = 'var(--text-3)';
                                  }
                                }}
                              >
                                Copy to Spaces
                              </button>

                              {/* Delete button */}
                              <button
                                onClick={() => {
                                  const selectedIds = Object.keys(copiedItemSelection).filter(id => copiedItemSelection[id]);
                                  if (selectedIds.length === 0) return;

                                  // Act first (owner rule): one Undo step, Undo on the toast.
                                  deleteSurveyMarkersNow(selectedIds);

                                  // Leave copy mode once nothing is left in this space.
                                  if (selectedSpaceId) {
                                    const selectedSet = new Set(selectedIds);
                                    const left = Object.entries(surveyMarkers || {})
                                      .some(([id, h]) => h.spaceId === selectedSpaceId && !selectedSet.has(id));
                                    if (!left) setCopyModeActive(false);
                                  }
                                  // Clear selection (copy mode will be automatically exited if all items in space are deleted)
                                  setCopiedItemSelection({});
                                }}
                                disabled={!Object.values(copiedItemSelection).some(Boolean) || !canDeleteCopiedMarkers}
                                aria-description={canDeleteCopiedMarkers ? undefined : 'Some of these are locked or not yours to delete'}
                                style={{
                                  padding: 0,
                                  background: 'transparent',
                                  border: 'none',
                                  padding: '2px 6px',
                                  borderRadius: 4,
                                  color: canDeleteCopiedMarkers && Object.values(copiedItemSelection).some(Boolean) ? 'var(--danger-text)' : 'var(--text-disabled)',
                                  fontSize: '13px',
                                  fontWeight: '400',
                                  cursor: canDeleteCopiedMarkers && Object.values(copiedItemSelection).some(Boolean) ? 'pointer' : 'not-allowed'
                                }}
                                /* UX 2026-09-22: this is a WORD, so it takes the
                                   label red. It used to rest on --danger-press
                                   (4.45:1) and brighten to --danger (4.05:1) —
                                   both under the 4.5:1 a label needs, which is
                                   why tokens.css says "--danger IS A FILL, NOT A
                                   LABEL". --danger-text is 4.82:1 at its worst.
                                   Because the label is now already the brightest
                                   red available, the pointer is answered by the
                                   control's FILL instead: --danger-soft is the
                                   token's own "hover wash on a small remove or
                                   delete control", and the small padding above
                                   gives that wash something to sit in. */
                                onMouseEnter={(e) => {
                                  if (Object.values(copiedItemSelection).some(Boolean)) {
                                    e.currentTarget.style.background = 'var(--danger-soft)';
                                  }
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.background = 'transparent';
                                }}
                              >
                                Delete
                              </button>

                              <div style={{ marginLeft: 'auto' }} />

                              {/* Cancel button */}
                              <button
                                onClick={() => {
                                  setCopyModeActive(false);
                                  setCopiedItemSelection({});
                                }}
                                style={{
                                  padding: 0,
                                  background: 'transparent',
                                  border: 'none',
                                  color: 'var(--text-3)',
                                  fontSize: '13px',
                                  fontWeight: '400',
                                  cursor: 'pointer'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.color = 'var(--text-2)'}
                                onMouseLeave={(e) => e.currentTarget.style.color = 'var(--text-3)'}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : null}

                          {trackingOn && trackingFiltersOn && moduleHasMarkers ? (
                            <div
                              className={`survey-tracking-filters${mobileMode ? ' survey-tracking-filters--phone' : ''}`}
                              role="group"
                              aria-label="Show items"
                              data-testid="survey-tracking-filters"
                            >
                              {[['mine', 'Assigned to me'], ['dueSoon', 'Due soon'], ['overdue', 'Late'], ['hideDone', 'Hide done']].map(([key, label]) => (
                                <button
                                  key={key}
                                  type="button"
                                  className="survey-tracking-chip"
                                  aria-pressed={trackingFilter[key] === true}
                                  data-tracking-filter={key}
                                  onClick={() => setTrackingFilter((f) => ({ ...f, [key]: !f[key] }))}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          ) : null}

                          {/* Categories List */}
                          <div>
                            {/* Phone: its own "Categories" head line. Desktop: the head line
                                is rendered above (with Select and +); only copy mode, which
                                swaps that line for its own actions, shows this plain one. */}
                            {/* Phone: an h2 (owner 2026-10-02, UI consistency audit) - the
                                sheet's first heading under the page's h1, which skipped
                                from h1 to h3 for screen readers. Its look is the class's. */}
                            {/* KAL-863: on the phone the head line folds shut (grid rows,
                                --motion-collapse) while a category is open, with the
                                category's own fold, instead of display: none shoving
                                the list up 36px in one frame (mobileSurveyPanel.css). */}
                            {mobileMode ? (
                              <div className="mobile-survey-categories-fold" {...(mobileAccordionOpen ? { 'aria-hidden': 'true', inert: true } : {})}>
                                <div className="mobile-survey-categories-fold__inner">
                                  <CategoriesHeadingTag className="mobile-survey-categories-heading">
                                    {/* Owner 2026-10-01: no "Tap category to place" hint on the
                                        phone any more - a tap opens the category, and each row
                                        carries its own "+ Place". */}
                                    <span className="mobile-survey-categories-word">Categories</span>
                                    {renderCategoryHead(true)}
                                  </CategoriesHeadingTag>
                                </div>
                              </div>
                            ) : copyModeActive && (
                            <CategoriesHeadingTag className="survey-rail__cats-head">
                              <span>Categories</span>
                              <SectionIconActions className="survey-rail__cats-actions">
                                <SectionIconButton action="add" label="Add category" disabled={!canEditSurveyCategories} onClick={openCreateCategoryModal} />
                              </SectionIconActions>
                            </CategoriesHeadingTag>
                            )}

                            {module.categories && module.categories.length > 0 ? (
                              <SortableRearrangeList
                                ids={module.categories.map((category) => category.id)}
                                onReorder={(activeId, overId) => handleReorderSurveyCategories(selectedModuleId, activeId, overId)}
                                variableHeight
                                gap={0}
                                dropSettleMs={160}
                                suppressDropTransforms
                              >
                                {module.categories.map(category => {
                                  const categorySurveyMarkers = surveyMarkersByCategory[category.id] || [];
                                  const surveyMarkerCount = categorySurveyMarkers.length;
                                  const isExpanded = expandedCategories[category.id];
                                  const isArrowActive = isExpanded || selectedCategoryId === category.id;

                                  // Calculate category checkbox state for copy mode
                                  const categorySelectedCount = categorySurveyMarkers.filter(h => copiedItemSelection[h.id] === true).length;
                                  const categoryAllSelected = categorySelectedCount === categorySurveyMarkers.length && categorySurveyMarkers.length > 0;

                                  // Category-level selection state
                                  const isCategorySelected = selectedCategories[category.id] === true;
                                  const isCategorySelectModeActive = categorySelectModeActive;
                                  const isCategoryActive = (isCategorySelectModeActive && isCategorySelected) || selectedCategoryId === category.id;
                                  // The ARMED category - what a touch on the page will do now - has
                                  // no look of its own at rest (owner, after bf3888e: no fill, bar
                                  // or ring): arming plays its row's press and disarming plays it
                                  // backwards (playCategoryArmPress). .is-armed stays as a hook;
                                  // the survey bar's chip is what says which category is armed.
                                  // Only a category ticked in select mode brightens its count.
                                  const isCategoryArmed = armedCategoryId === category.id;
                                  const buttonTextColor = 'var(--text-1)';
                                  const buttonSubTextColor = isCategorySelectModeActive && isCategorySelected ? 'var(--text-2)' : 'var(--text-3)';

                                  // Item-level selection state
                                  const isItemSelectModeActiveForCategory = itemSelectModeActive[category.id] === true;
                                  const selectedItemsForCategory = selectedItemsInCategory[category.id] || {};
                                  const itemSelectedCount = Object.values(selectedItemsForCategory).filter(Boolean).length;

                                  return (
                                    <SortableRearrangeRow
                                      key={category.id}
                                      id={category.id}
                                      // Lift the whole category above the ones after it while
                                      // one of its Survey Markers has the Entity menu open, so
                                      // the menu is never painted under the next category.
                                      wrapperStyle={{
                                        overflow: 'visible',
                                        ...(categorySurveyMarkers.some((marker) => openEntityDropdownId === `${marker.id}:entity`) ? { position: 'relative', zIndex: 40 } : {})
                                      }}
                                    >
                                      {({ attributes, listeners, isDragging }) => {
                                        const isCategorySelectable = copyModeActive || isCategorySelectModeActive;
                                        const isCategorySelectionSelected = isCategorySelectModeActive
                                          ? isCategorySelected
                                          : categoryAllSelected;
                                        const toggleCategorySelection = () => {
                                          if (isCategorySelectModeActive) {
                                            setSelectedCategories(prev => ({
                                              ...prev,
                                              [category.id]: !prev[category.id]
                                            }));
                                            return;
                                          }

                                          if (copyModeActive) {
                                            const newSelection = { ...copiedItemSelection };
                                            categorySurveyMarkers.forEach(h => {
                                              if (!categoryAllSelected) {
                                                newSelection[h.id] = true;
                                              } else {
                                                delete newSelection[h.id];
                                              }
                                            });
                                            setCopiedItemSelection(newSelection);
                                          }
                                        };

                                        return (
                                    <div
                                      className={`survey-marker-category-card${isCategoryActive ? ' is-active' : ''}${isCategoryArmed ? ' is-armed' : ''}`}
                                      data-survey-category-id={category.id}
                                      style={{
                                        transition: isDragging ? 'none' : undefined
                                      }}
                                    >
                                      <SwipeActionsRow
                                        label={category.name || 'Untitled category'}
                                        disabled={isCategorySelectable || isItemSelectModeActiveForCategory || isDragging}
                                        actions={categorySwipeActions(category)}
                                      >
                                      <div
                                        data-drag-rearrange-row
                                        className="survey-marker-category-row"
                                        data-held-menu=""
                                        onContextMenu={(event) => { const point = listMenuPointFrom(event, { mobileMode }); if (point) setListContextMenu({ type: 'category', id: category.id, name: category.name, ...point }); }}
                                      >
                                        {/* Owner 2026-10-02 (phone = desktop): the grip shows on
                                            both platforms wherever a row can be reordered. The
                                            select circle stays a desktop affordance. */}
                                        {/* KAL-926: in Select mode the phone shows it too. */}
                                        {(mobileMode ? isCategorySelectModeActive : isCategorySelectable) ? (
                                          <SurveyMarkerLeadingSelect
                                            selected={isCategorySelectionSelected}
                                            category
                                            onClick={toggleCategorySelection}
                                            title={isCategorySelectionSelected ? 'Deselect category' : 'Select category'}
                                            ariaLabel={`${isCategorySelectionSelected ? 'Deselect' : 'Select'} ${category.name || 'Untitled category'}`}
                                          />
                                        ) : (
                                          <DragRearrangeHandle
                                            {...attributes}
                                            {...listeners}
                                            isDragging={isDragging}
                                            title="Drag category to rearrange"
                                            style={{ width: undefined, height: undefined, marginLeft: 0, color: 'var(--text-3)' }}
                                          />
                                        )}

                                        <div className="survey-marker-category-body">
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                // Phone (owner 2026-10-01): the row opens the
                                                // category, like desktop's accordion; placing is
                                                // the row's own "+ Place" button.
                                                if (mobileMode) {
                                                  // KAL-926: in Select mode a tap picks it, as on desktop.
                                                  if (isCategorySelectModeActive) toggleCategorySelection();
                                                  else toggleMobileCategory(category.id);
                                                  return;
                                                }
                                                if (isCategorySelectModeActive) {
                                                  toggleCategorySelection();
                                                  return;
                                                }
                                                if (copyModeActive) {
                                                  // In copy mode, don't change category selection or hide panel
                                                  return;
                                                }

                                                // Set selected category
                                                setSelectedCategoryId(category.id);
                                                // Minimize survey panel
                                                setIsSurveyPanelCollapsed(true);
                                                // Switch to surveyMarker tool
                                                setActiveTool('survey-marker');
                                              }}
                                              className="survey-marker-category-main"
                                              aria-expanded={mobileMode && !isCategorySelectModeActive ? Boolean(isExpanded) : undefined}
                                              aria-label={mobileMode ? `${category.name || 'Untitled category'}, ${surveyMarkerCount} Survey Marker${surveyMarkerCount === 1 ? '' : 's'}` : undefined}
                                              style={{
                                                // A resting category name is the bright row ink of
                                                // the home lists, on the phone and (2026-09-23,
                                                // desktop survey polish) on desktop too.
                                                color: !isCategoryActive ? 'var(--text-1)' : buttonTextColor,
                                              }}
                                            >
                                              <span className="survey-marker-category-main-label">
                                                {category.name || 'Untitled category'}
                                              </span>
                                              <span
                                                className="survey-marker-category-main-count"
                                                style={{ color: buttonSubTextColor }}
                                              >
                                                {surveyMarkerCount}
                                              </span>
                                              {mobileMode && (
                                                <span
                                                  className="mobile-survey-category-chevron"
                                                  aria-hidden="true"
                                                  style={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                                                >
                                                  <Icon name="chevronDown" size={14} color="currentColor" />
                                                </span>
                                              )}
                                            </button>
                                            {mobileMode && !isCategorySelectModeActive && !isItemSelectModeActiveForCategory && (
                                              <button
                                                type="button"
                                                className="mobile-survey-place"
                                                aria-label={`Place a Survey Marker in ${category.name || 'Untitled category'}`}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  placeMobileSurveyMarker(category.id);
                                                }}
                                              >
                                                <Icon name="plus" size={13} color="currentColor" />
                                                <span>Place</span>
                                              </button>
                                            )}
                                            {/* Owner 2026-10-26 ("show those icons, like other edit modes do"):
                                                an open category's Select swaps in place for its select-mode
                                                loadout - All, Move, Copy, Delete, Done - on the category's own row,
                                                not on a new line under it. */}
                                            {/* KAL-926: the phone shows it too, on an open category. */}
                                            {isExpanded && surveyMarkerCount > 0 && !copyModeActive && !categorySelectModeActive && (() => {
                                              // The count left of the loadout glides with it (owner 2026-10-28).
                                              const glideCount = (from) => glideAcrossNextChange(
                                                from?.closest?.('.survey-marker-category-row')?.querySelector('.survey-marker-category-main-count'),
                                              );
                                              const exitItemSelect = (event) => {
                                                glideCount(event?.currentTarget);
                                                setItemSelectModeActive(prev => {
                                                  const updated = { ...prev };
                                                  delete updated[category.id];
                                                  return updated;
                                                });
                                                setSelectedItemsInCategory(prev => {
                                                  const updated = { ...prev };
                                                  delete updated[category.id];
                                                  return updated;
                                                });
                                              };
                                              const allItemsSelected = categorySurveyMarkers.length > 0
                                                && categorySurveyMarkers.every(h => selectedItemsForCategory[h.id] === true);
                                              return (
                                                <SectionIconActions
                                                  phone={mobileMode}
                                                  className="survey-marker-category-select-actions"
                                                  role={isItemSelectModeActiveForCategory ? 'toolbar' : undefined}
                                                  aria-label={isItemSelectModeActiveForCategory ? 'Item selection actions' : undefined}
                                                  onClick={(e) => e.stopPropagation()}
                                                >
                                                  {isItemSelectModeActiveForCategory ? (
                                                    <>
                                                      <SectionIconButton phone={mobileMode} action="select" label="Done" active onClick={exitItemSelect} />
                                                      <SelectModeButtons
                                                        phone={mobileMode}
                                                        count={itemSelectedCount}
                                                        total={categorySurveyMarkers.length}
                                                        allSelected={allItemsSelected}
                                                        onToggleAll={() => {
                                                          const newSelection = {};
                                                          if (!allItemsSelected) {
                                                            categorySurveyMarkers.forEach(h => {
                                                              newSelection[h.id] = true;
                                                            });
                                                          }
                                                          setSelectedItemsInCategory(prev => ({
                                                            ...prev,
                                                            [category.id]: newSelection
                                                          }));
                                                        }}
                                                        can={{
                                                          move: Object.keys(selectedItemsForCategory)
                                                            .filter((id) => selectedItemsForCategory[id])
                                                            .every((id) => canModifySurveyMarkerItem?.(id) !== false)
                                                            || 'Some of these are locked or not yours to move',
                                                          delete: mayDeleteMarkers(Object.keys(selectedItemsForCategory).filter(id => selectedItemsForCategory[id]))
                                                            || 'Some of these are locked or not yours to delete',
                                                        }}
                                                        // Owner 2026-10-26: Move and Copy pick a template, a
                                                        // module in it, then a category in that module.
                                                        onMove={() => setMarkerTransfer({ mode: 'move', ids: Object.keys(selectedItemsForCategory).filter((id) => selectedItemsForCategory[id]), categoryId: category.id })}
                                                        onCopy={() => setMarkerTransfer({ mode: 'copy', ids: Object.keys(selectedItemsForCategory).filter((id) => selectedItemsForCategory[id]), categoryId: category.id })}
                                                        onDelete={() => {
                                                          const selectedItemIds = Object.keys(selectedItemsForCategory).filter(id => selectedItemsForCategory[id]);
                                                          if (selectedItemIds.length === 0) {
                                                            showToast('Please select at least one item to delete.', 'warn');
                                                            return;
                                                          }
                                                          // Act first (owner rule): one Undo step, Undo on the toast.
                                                          deleteSurveyMarkersNow(selectedItemIds);

                                                          // Clear selection and exit item select mode if no items left
                                                          const selectedSet = new Set(selectedItemIds);
                                                          const remainingItems = categorySurveyMarkers.filter(h => !selectedSet.has(h.id));
                                                          if (remainingItems.length === 0) {
                                                            setItemSelectModeActive(prev => {
                                                              const updated = { ...prev };
                                                              delete updated[category.id];
                                                              return updated;
                                                            });
                                                            setSelectedItemsInCategory(prev => {
                                                              const updated = { ...prev };
                                                              delete updated[category.id];
                                                              return updated;
                                                            });
                                                          } else {
                                                            setSelectedItemsInCategory(prev => {
                                                              const updated = { ...prev };
                                                              updated[category.id] = {};
                                                              return updated;
                                                            });
                                                          }
                                                        }}
                                                      />
                                                    </>
                                                  ) : (
                                                    <SectionIconButton
                                                      phone={mobileMode}
                                                      action="select"
                                                      className="survey-marker-category-select"
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        glideCount(e.currentTarget);
                                                        setItemSelectModeActive(prev => ({
                                                          ...prev,
                                                          [category.id]: true
                                                        }));
                                                        setSelectedItemsInCategory(prev => ({
                                                          ...prev,
                                                          [category.id]: {}
                                                        }));
                                                      }}
                                                      label={`Select Survey Markers in ${category.name || 'category'}`}
                                                      tooltip="Select"
                                                    />
                                                  )}
                                                </SectionIconActions>
                                              );
                                            })()}
                                            {!mobileMode && surveyMarkerCount > 0 && (
                                              <button
                                                className="survey-marker-category-arrow"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setExpandedCategories(prev => ({
                                                    ...prev,
                                                    [category.id]: !prev[category.id]
                                                  }));
                                                }}
                                                aria-label={isExpanded ? `Hide Survey Markers in ${category.name || 'category'}` : `Show Survey Markers in ${category.name || 'category'}`}
                                                style={{
                                                  // Calm gold: an open chevron is neutral ink.
                                                  color: isArrowActive ? 'var(--text-2)' : 'var(--text-3)'
                                                }}
                                              >
                                                <span
                                                  style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                                    transition: 'transform 0.2s ease'
                                                  }}
                                                >
                                                  {/* UX 2026-09-16 (desktop sweep): the shared
                                                      <Icon name="chevronDown" />, not a hand-written
                                                      <svg>. The path data was already byte-identical
                                                      to the shared chevron, but it drew at stroke 2.5
                                                      on the 24 grid — 167% of the house 1.5 — so the
                                                      SAME chevron painted at two weights in one app
                                                      (the Width and Line-style dropdowns render the
                                                      shared one). Same shape, house weight. */}
                                                  <Icon name="chevronDown" size={14} color="currentColor" />
                                                </span>
                                              </button>
                                            )}
                                          </div>
                                      </div>
                                      </SwipeActionsRow>

                                      {/* Expanded surveyMarkers list. KAL-863: an empty
                                          category's "No Survey Markers yet" folds open and
                                          shut like a full one (it appeared at full height in
                                          one frame, shoving the rows below 40px). */}
                                      {mobileMode && (
                                        <MobileSurveyMarkerCollapse open={Boolean(isExpanded && surveyMarkerCount === 0)}>
                                          {isExpanded && surveyMarkerCount === 0 && (
                                            <div className="mobile-survey-item-empty">{filteredCategoryIds.has(category.id) ? 'No Survey Markers match the filters above' : 'No Survey Markers yet'}</div>
                                          )}
                                        </MobileSurveyMarkerCollapse>
                                      )}
                                      <MobileSurveyMarkerCollapse
                                        open={Boolean(isExpanded && surveyMarkerCount > 0)}
                                        className={mobileMode ? 'mobile-survey-marker-body' : 'survey-rail__fold'}
                                      >
                                      {isExpanded && surveyMarkerCount > 0 && (
                                        <div className={mobileMode ? 'mobile-survey-item-list' : 'survey-rail__marker-list'}>
                                          {/* UX (mobile demo parity): the inline item Select /
                                              All / Copy / Delete toolbar is desktop-only admin
                                              chrome — not part of the demo's mobile sheet. */}

                                          <SortableRearrangeList
                                            ids={categorySurveyMarkers.map((surveyMarker) => surveyMarker.id)}
                                            onReorder={(activeId, overId) => reorderSurveyMarkersInCategory(categorySurveyMarkers, activeId, overId)}
                                            onDragStart={markSurveyMarkerDragStarted}
                                            onDragEnd={() => restoreSurveyMarkerAfterDrag()}
                                            onDragCancel={() => restoreSurveyMarkerAfterDrag()}
                                            variableHeight
                                            gap={0}
                                            dropSettleMs={160}
                                            suppressDropTransforms
                                          >
                                          {categorySurveyMarkers.map((surveyMarker, surveyMarkerIndex) => {
                                            const annotationId = surveyMarker.id;
                                            const isSurveyMarkerExpanded = expandedSurveyMarkers[annotationId];
                                            const baseCategoryName = category?.name?.trim() || 'Untitled Category';
                                            const fallbackName = `${baseCategoryName} ${surveyMarkerIndex + 1}`;
                                            const surveyMarkerName = surveyMarkers[annotationId]?.name || surveyMarker.name || fallbackName;
                                            const entityDropdownId = `${annotationId}:entity`;
                                            const isEntityDropdownOpenForMarker = openEntityDropdownId === entityDropdownId;
                                            const reviewMessage = surveyReviewByMarkerId[annotationId] || '';
                                            const reviewConflict = surveyConflictByMarkerId[annotationId] || null;

                                            return (
                                              <SortableRearrangeRow
                                                key={surveyMarker.id}
                                                id={surveyMarker.id}
                                                wrapperStyle={{
                                                  overflow: 'visible',
                                                  ...(isEntityDropdownOpenForMarker ? { zIndex: 30 } : {})
                                                }}
                                              >
                                                {({ attributes, listeners, isDragging }) => {
                                                  const prepareSurveyMarkerDrag = (anchorElement = null) => {
                                                    if (!isSurveyMarkerExpanded && !isEntityDropdownOpenForMarker) return;
                                                    preserveElementViewportY(anchorElement, () => {
                                                      flushSync(() => {
                                                        collapseSurveyMarkerBeforeDrag(annotationId, {
                                                          restoreAfterDrag: isSurveyMarkerExpanded
                                                        });
                                                      });
                                                    });
                                                  };
                                                  const dragListeners = {
                                                    ...(listeners || {}),
                                                    onPointerDown: (event) => {
                                                      prepareSurveyMarkerDrag(event.currentTarget);
                                                      listeners?.onPointerDown?.(event);
                                                    },
                                                    onKeyDown: (event) => {
                                                      if (event.key === ' ' || event.key === 'Enter') {
                                                        prepareSurveyMarkerDrag();
                                                      }
                                                      listeners?.onKeyDown?.(event);
                                                    }
                                                  };
                                                  const isMarkerSelectable = copyModeActive || isItemSelectModeActiveForCategory;
                                                  const isMarkerSelected = isItemSelectModeActiveForCategory
                                                    ? selectedItemsForCategory[annotationId] === true
                                                    : copiedItemSelection[annotationId] === true;
                                                  const toggleMarkerSelection = () => {
                                                    const nextSelected = !isMarkerSelected;
                                                    if (isItemSelectModeActiveForCategory) {
                                                      setSelectedItemsInCategory(prev => ({
                                                        ...prev,
                                                        [category.id]: {
                                                          ...(prev[category.id] || {}),
                                                          [annotationId]: nextSelected
                                                        }
                                                      }));
                                                      return;
                                                    }

                                                    setCopiedItemSelection(prev => {
                                                      const newSelection = { ...prev };
                                                      if (nextSelected) {
                                                        newSelection[annotationId] = true;
                                                      } else {
                                                        delete newSelection[annotationId];
                                                      }
                                                      return newSelection;
                                                    });
                                                  };
                                                  return (
                                              <SwipeActionsRow
                                                label={surveyMarkerName || fallbackName || 'Survey Marker'}
                                                disabled={isMarkerSelectable || isSurveyMarkerExpanded || isEntityDropdownOpenForMarker || isDragging || (mobileMode && annotationId === mobileDetailMarkerId)}
                                                actions={surveyMarkerSwipeActions({ ...surveyMarker, id: annotationId }, surveyMarkerName || fallbackName)}
                                              >
                                              <div
                                                id={`highlight-item-${surveyMarker.id}`}
                                                data-held-menu=""
                                                onContextMenu={(event) => { const point = listMenuPointFrom(event, { mobileMode }); if (point) setListContextMenu({ type: 'marker', id: surveyMarker.id, fieldId: annotationId, name: surveyMarker.name, ...point }); }}
                                                data-drag-rearrange-row
                                                style={{
                                                // Phone (2026-09-23, layout B): a Survey Marker is a
                                                // line in the panel, no box; its hairline is drawn by
                                                // mobileSurveyPanel.css on the sortable wrapper.
                                                // Desktop (2026-09-23, desktop survey polish): the same -
                                                // a line, no box; surveyRailPanel.css draws its hairline.
                                                // A carried one takes the app's one picked-up look
                                                // from its sortable wrapper (data-drag-lifted,
                                                // states.css; owner 2026-10-01: no focus ring).
                                                background: 'transparent',
                                                border: 0,
                                                borderRadius: 0,
                                                overflow: (isEntityDropdownOpenForMarker || reviewMessage) ? 'visible' : 'hidden',
                                                flexShrink: 0,
                                                boxShadow: 'none',
                                                transition: isDragging ? 'none' : 'background 0.15s ease, opacity 0.15s ease, box-shadow 0.15s ease'
                                              }}>
                                                {/* Phone (owner 2026-10-01): an item row is the desktop
                                                    row's content at phone size - entity dot, name, note /
                                                    media badges and checklist progress ("2/3") - and a tap
                                                    opens it INLINE below, one at a time. The desktop inline
                                                    controls below stay desktop-only. */}
                                                {mobileMode && (() => {
                                                  const { moduleData } = findMarkerMatchingItem(annotationId, selectedModuleId, category);
                                                  const rowEntityId = surveyMarkers[annotationId]?.entityId || moduleData.entityId;
                                                  const dotColor = (rowEntityId ? entitiesMap.get(rowEntityId)?.color : null)
                                                    || surveyMarkers[annotationId]?.entityColor
                                                    || moduleData.entityColor
                                                    || null;
                                                  const isOpenOnPhone = annotationId === mobileDetailMarkerId;
                                                  return renderMobileSurveyMarker(surveyMarker, category, surveyMarkerName, fallbackName, {
                                                    isOpen: isOpenOnPhone && !isMarkerSelectable,
                                                    dotColor,
                                                    // KAL-926: in the category's Select mode a tap picks
                                                    // the Survey Marker (the select circle in the grip's
                                                    // gutter), as on desktop; it doesn't open.
                                                    grip: isMarkerSelectable ? (
                                                      <SurveyMarkerLeadingSelect
                                                        selected={isMarkerSelected}
                                                        onClick={toggleMarkerSelection}
                                                        title={isMarkerSelected ? 'Deselect item' : 'Select item'}
                                                        ariaLabel={`${isMarkerSelected ? 'Deselect' : 'Select'} ${surveyMarkerName}`}
                                                      />
                                                    ) : (
                                                      <DragRearrangeHandle
                                                        {...attributes}
                                                        {...listeners}
                                                        isDragging={isDragging}
                                                        title="Drag to rearrange"
                                                        style={{ width: undefined, height: undefined, marginLeft: 0, color: 'var(--text-3)' }}
                                                      />
                                                    ),
                                                    onOpen: isMarkerSelectable ? toggleMarkerSelection : () => {
                                                      setMobileDetailDropdown(null);
                                                      // One open Survey Marker at a time.
                                                      setExpandedSurveyMarkers({ [annotationId]: true });
                                                    },
                                                    onClose: () => {
                                                      setMobileDetailDropdown(null);
                                                      setExpandedSurveyMarkers({});
                                                    },
                                                  });
                                                })()}
                                                {/* Owner 2026-10-01 (second pass) - ONE line per Survey
                                                    Marker, open or not, the phone's open line too:
                                                    [grip in the gutter] [entity dot = the entity menu]
                                                    [name] [media / progress] [Locate] [open chevron].
                                                    - The grip sits in the 28px gutter the category grips
                                                      use and the dot follows it, so the name starts one
                                                      12px step in from the category's name (2026-10-02,
                                                      surveyRailPanel.css --sv-item-x).
                                                    - The separate "Entity [● Subcontractor]" line is gone:
                                                      the dot IS the entity menu (its full name in the menu,
                                                      the tooltip and the label).
                                                    - No "Add item notes" button: the open marker's note
                                                      field is the way to add a note.
                                                    - Locate: the magnifier, blue when the marker is on the
                                                      page, orange when it is not (click to place). */}
                                                {!mobileMode && (() => {
                                                  const surveyMarkerData = surveyMarkers[annotationId];
                                                  const { moduleData } = findMarkerMatchingItem(annotationId, selectedModuleId, category);
                                                  // r5b #16: the marker's own status (shared, what the plan
                                                  // draws) wins over this person's item copy, which a
                                                  // collaborator's change doesn't reach.
                                                  const currentEntityId = surveyMarkerData?.entityId || moduleData.entityId || '';
                                                  const currentEntity = currentEntityId ? entitiesMap.get(currentEntityId) : null;
                                                  const selectedEntityColor = currentEntity?.color || surveyMarkerData?.entityColor || moduleData.entityColor || null;
                                                  const selectedEntityName = currentEntity?.name || surveyMarkerData?.entityName || moduleData.entityName || '';
                                                  const isEntityDropdownOpen = openEntityDropdownId === entityDropdownId;
                                                  const entityOptions = [
                                                    { id: '', name: 'None', color: null },
                                                    ...((selectedTemplate?.entities || []).map(entity => ({ id: entity.id, name: entity.name, color: entity.color })))
                                                  ];
                                                  const isPlaced = Boolean(surveyMarker.bounds && surveyMarker.pageNumber);
                                                  const progress = getSurveyMarkerProgress(annotationId, category);
                                                  const { text: noteTextValue, mediaCount } = getSurveyMarkerNoteInfo(annotationId);
                                                  const entityLabel = selectedEntityName ? `Entity: ${selectedEntityName}` : 'Entity: none';
                                                  return (
                                                <div className={`survey-rail__marker-line${isSurveyMarkerExpanded ? ' is-open' : ''}`}>
                                                  {isMarkerSelectable ? (
                                                    <SurveyMarkerLeadingSelect
                                                      selected={isMarkerSelected}
                                                      onClick={toggleMarkerSelection}
                                                      title={isMarkerSelected ? 'Deselect item' : 'Select item'}
                                                      ariaLabel={`${isMarkerSelected ? 'Deselect' : 'Select'} ${surveyMarkerName}`}
                                                    />
                                                  ) : (
                                                    <DragRearrangeHandle
                                                      {...attributes}
                                                      {...dragListeners}
                                                      isDragging={isDragging}
                                                      title="Drag to rearrange"
                                                      style={{ width: undefined, height: undefined, marginLeft: 0, color: 'var(--text-3)' }}
                                                    />
                                                  )}

                                                  <div className="survey-rail__marker-main">
                                                      <div className="survey-rail__entity-wrap">
                                                        <button
                                                          type="button"
                                                          className="survey-rail__entity-btn"
                                                          aria-haspopup="listbox"
                                                          aria-expanded={isEntityDropdownOpen}
                                                          aria-label={`${entityLabel}. Change entity`}
                                                          disabled={canEditSurveyMarkers === false}
                                                          {...tip(selectedEntityName || 'No entity', 'below')}
                                                          onClick={(e) => {
                                                            e.stopPropagation();
                                                            setOpenEntityDropdownId(isEntityDropdownOpen ? null : entityDropdownId);
                                                          }}
                                                        >
                                                          <span
                                                            className={`survey-rail__entity-dot${selectedEntityColor ? '' : ' is-empty'}`}
                                                            style={selectedEntityColor ? { background: selectedEntityColor } : undefined}
                                                          />
                                                        </button>
                                                        {isEntityDropdownOpen && (
                                                          <div
                                                            className="survey-marker-entity-options survey-rail__entity-menu"
                                                            role="listbox"
                                                            aria-label="Entity"
                                                            onClick={(e) => e.stopPropagation()}
                                                          >
                                                            {entityOptions.map(option => {
                                                              const optionValue = option.id || '';
                                                              const isSelectedOption = currentEntityId === optionValue;
                                                              return (
                                                                <button
                                                                  key={optionValue || 'none'}
                                                                  type="button"
                                                                  className={`survey-marker-entity-option${isSelectedOption ? ' is-selected' : ''}`}
                                                                  role="option"
                                                                  aria-selected={isSelectedOption}
                                                                  onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    applyEntitySelectionForMarker(annotationId, selectedModuleId, category, optionValue);
                                                                    setOpenEntityDropdownId(null);
                                                                  }}
                                                                >
                                                                  <span
                                                                    className="survey-marker-entity-option-swatch"
                                                                    style={getEntitySwatchStyle(option.color)}
                                                                  />
                                                                  <span className="survey-marker-entity-option-label">
                                                                    {option.name}
                                                                  </span>
                                                                  <span className="survey-rail__entity-check" aria-hidden="true">
                                                                    {isSelectedOption ? <Icon name="check" size={12} color="currentColor" /> : null}
                                                                  </span>
                                                                </button>
                                                              );
                                                            })}
                                                          </div>
                                                        )}
                                                      </div>
                                                      <span className="survey-marker-name-fit" data-value={surveyMarkerName || ' '}>
                                                        <input
                                                          type="text"
                                                          size={1}
                                                          className="survey-marker-name-inline"
                                                          data-survey-marker-name-input={annotationId}
                                                          defaultValue={surveyMarkerName}
                                                          key={`${annotationId}:${surveyMarkerName}`}
                                                          {...(({ onFocus, onMouseEnter, onPointerEnter, ...renameTip }) => ({
                                                            // Owner 2026-10-01: a just-placed marker's name field is
                                                            // focused, and its "Rename" chip sat over the Entity
                                                            // control (onBlur below never hid it). No chip while
                                                            // the field is focused; focusing hides a hover chip.
                                                            ...renameTip,
                                                            onFocus: renameTip.onMouseLeave,
                                                            onMouseEnter: (e) => {
                                                              if (e.currentTarget !== e.currentTarget.ownerDocument.activeElement) onMouseEnter?.(e);
                                                            },
                                                            // KAL-65: the chip now also follows the mouse pointer;
                                                            // same rule - nothing while the field has the caret.
                                                            onPointerEnter: (e) => {
                                                              if (e.currentTarget !== e.currentTarget.ownerDocument.activeElement) onPointerEnter?.(e);
                                                            },
                                                          }))(tip(canEditSurveyMarkers === false ? '' : 'Rename Survey Marker', 'below'))}
                                                          aria-label={`Rename ${surveyMarkerName}`}
                                                          readOnly={canEditSurveyMarkers === false}
                                                          onClick={(e) => e.stopPropagation()}
                                                          onDoubleClick={(e) => e.currentTarget.select()}
                                                          onInput={(e) => {
                                                            if (justPlacedSurveyMarkerIdRef.current === String(annotationId)) {
                                                              justPlacedSurveyMarkerIdRef.current = null;
                                                            }
                                                            if (e.currentTarget.parentElement) {
                                                              e.currentTarget.parentElement.dataset.value = e.currentTarget.value || ' ';
                                                            }
                                                          }}
                                                          onBlur={(e) => {
                                                            if (justPlacedSurveyMarkerIdRef.current === String(annotationId)) {
                                                              justPlacedSurveyMarkerIdRef.current = null;
                                                            }
                                                            const nextName = (e.currentTarget.value || '').trim() || fallbackName;
                                                            e.currentTarget.value = nextName;
                                                            if (e.currentTarget.parentElement) {
                                                              e.currentTarget.parentElement.dataset.value = nextName || ' ';
                                                            }
                                                            commitSurveyMarkerName(annotationId, category.id, surveyMarkerName, nextName, fallbackName);
                                                          }}
                                                          onKeyDown={(e) => {
                                                            if (e.key === 'Enter') {
                                                              e.currentTarget.blur();
                                                            } else if (e.key === 'Escape') {
                                                              // A Survey Marker just placed, name untouched:
                                                              // Escape takes the placement back (one Undo step).
                                                              if (
                                                                justPlacedSurveyMarkerIdRef.current === String(annotationId)
                                                                && e.currentTarget.value === surveyMarkerName
                                                                && typeof undoSurveyMarkerPlacement === 'function'
                                                              ) {
                                                                justPlacedSurveyMarkerIdRef.current = null;
                                                                e.preventDefault();
                                                                e.stopPropagation();
                                                                if (undoSurveyMarkerPlacement(annotationId)) return;
                                                              }
                                                              e.currentTarget.value = surveyMarkerName;
                                                              if (e.currentTarget.parentElement) {
                                                                e.currentTarget.parentElement.dataset.value = surveyMarkerName || ' ';
                                                              }
                                                              e.currentTarget.blur();
                                                            }
                                                          }}
                                                        />
                                                      </span>
                                                      <div
                                                        className="survey-marker-expand-spacer"
                                                        aria-hidden="true"
                                                        onClick={(e) => {
                                                          e.stopPropagation();
                                                          toggleSurveyMarkerExpanded(annotationId);
                                                        }}
                                                      />
                                                  </div>

                                                  <SurveyMarkerReviewIndicator
                                                    markerId={annotationId}
                                                    message={reviewMessage}
                                                    conflict={reviewConflict}
                                                    onKeepApp={(e) => {
                                                      e.stopPropagation();
                                                      onResolveExcelConflict && onResolveExcelConflict(annotationId, 'app');
                                                    }}
                                                    onUseExcel={(e) => {
                                                      e.stopPropagation();
                                                      onResolveExcelConflict && onResolveExcelConflict(annotationId, 'excel');
                                                    }}
                                                  />

                                                  {/* A note that exists is a small glyph on the CLOSED
                                                      line (an indicator, not a button); media count and
                                                      checklist progress as on the phone row. */}
                                                  {(noteTextValue && !isSurveyMarkerExpanded) || mediaCount > 0 || progress.total > 0 || (trackingOn && surveyMarker.tracking) ? (
                                                    <span className="survey-rail__marker-badges">
                                                      {renderSurveyMarkerTrackingBadge(annotationId)}
                                                      {noteTextValue && !isSurveyMarkerExpanded ? (
                                                        <span className="survey-marker-badge" aria-label="Has a note" {...tip('Has a note', 'left')}>
                                                          <Icon name="note" size={12} color="currentColor" />
                                                        </span>
                                                      ) : null}
                                                      {mediaCount > 0 ? (
                                                        <span className="survey-marker-badge" aria-label={`${mediaCount} media attachment${mediaCount === 1 ? '' : 's'}`}>
                                                          <Icon name="image" size={12} color="currentColor" />
                                                          <span>{mediaCount}</span>
                                                        </span>
                                                      ) : null}
                                                      {progress.total > 0 ? renderSurveyMarkerProgress(progress) : null}
                                                    </span>
                                                  ) : null}

                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      if (isPlaced) handleLocateItemOnPDF(surveyMarker);
                                                      else setPendingLocationItem(surveyMarker);
                                                    }}
                                                    className={`survey-rail__marker-action survey-rail__locate${isPlaced ? '' : ' is-unplaced'}`}
                                                    data-testid={isPlaced ? undefined : 'survey-marker-unplaced-tag'}
                                                    {...tip(isPlaced ? 'Locate on page' : 'Not on the page \u2014 click to place', 'below')}
                                                    aria-label={isPlaced ? 'Locate on page' : 'Not on the page. Place on page'}
                                                  >
                                                    {/* The original Locate (restored, owner 2026-10-01):
                                                        the magnifier, blue on the page / orange not
                                                        placed (surveyRailPanel.css). */}
                                                    <Icon name="search" size={14} color="currentColor" />
                                                  </button>

                                                  <button
                                                    type="button"
                                                    className="survey-rail__marker-action survey-rail__marker-toggle"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      toggleSurveyMarkerExpanded(annotationId);
                                                    }}
                                                    aria-expanded={Boolean(isSurveyMarkerExpanded)}
                                                    aria-label={isSurveyMarkerExpanded ? 'Collapse marker details' : 'Expand marker details'}
                                                  >
                                                    <Icon name="chevronDown" size={14} color="currentColor" />
                                                  </button>
                                                </div>
                                                  );
                                                })()}

                                                {/* The open marker's detail folds open and shut
                                                    (owner 2026-12-02), and at once when it is
                                                    folded to be dragged. */}
                                                {!mobileMode && (
                                                <MobileSurveyMarkerCollapse
                                                  open={Boolean(isSurveyMarkerExpanded)}
                                                  className="survey-rail__fold"
                                                  instant={surveyMarkerDragRestoreRef.current?.annotationId === annotationId}
                                                >
                                                {isSurveyMarkerExpanded ? (
                                                <>
                                                {/* Expanded checklist items — active items only.
                                                    KAL-44: archived items are rendered separately
                                                    below so new markers don't see them as active
                                                    prompts, but old responses still surface. */}
                                                {
                                                  !mobileMode && isSurveyMarkerExpanded && category.checklist && shownLines(category, surveyMarkers[annotationId]?.checklistResponses).map(item => {
                                                    const response = surveyMarkers[annotationId]?.checklistResponses?.[item.id] || {};
                                                    const isSelected = response.selection;
                                                    // Y / N / N/A: one grey well, the answers are words and
                                                    // the chosen one is lit on a plate of its hue (Yes
                                                    // green, No red, N/A gold; owner 2026-10-01) - the
                                                    // phone's rule.
                                                    return (
                                                      <div key={item.id} className="survey-rail__detail-line">
                                                        <span className="survey-rail__detail-text">
                                                          {item.text}
                                                        </span>
                                                        {itemKind(item) !== 'choice' ? (
                                                          <TypedAnswerInput
                                                            item={item}
                                                            disabled={canEditSurveyMarkers === false}
                                                            value={isSelected}
                                                            media={lineMediaProps(annotationId)}
                                                            onCommit={(v) => applyChecklistResponseSelection(annotationId, selectedModuleId, category, surveyMarker.name || '', item.id, v)}
                                                          />
                                                        ) : answerSetFor(selectedTemplate).length > CHOICE_BUTTONS_MAX ? (
                                                          <ChoiceSelect
                                                            item={item}
                                                            disabled={canEditSurveyMarkers === false}
                                                            set={answerSetFor(selectedTemplate)}
                                                            value={isSelected}
                                                            onCommit={(v) => applyChecklistResponseSelection(annotationId, selectedModuleId, category, surveyMarker.name || '', item.id, v)}
                                                          />
                                                        ) : (
                                                        <div className="survey-rail__answers" role="group" aria-label={item.text || 'Checklist answer'}>
                                                          {answerSetFor(selectedTemplate).map(({ value: option, tone: answerToneName, means }) => {
                                                            const isAnswer = sameAnswer(isSelected, option);
                                                            const tone = answerToneName === 'good' ? 'is-yes' : answerToneName === 'bad' ? 'is-no' : 'is-na';
                                                            return (
                                                              <button
                                                                key={option}
                                                                type="button"
                                                                aria-pressed={isAnswer}
                                                                className={`survey-rail__answer${isAnswer ? ` is-active ${tone}` : ''}`}
                                                                disabled={canEditSurveyMarkers === false}
                                                                {...(means ? tip(`${option}: ${means}`, 'below') : {})}
                                                                onClick={(e) => {
                                                                  e.stopPropagation();
                                                                  // Shared with the mobile detail view — see
                                                                  // applyChecklistResponseSelection above (verbatim
                                                                  // re-housing of the old inline handler).
                                                                  applyChecklistResponseSelection(annotationId, selectedModuleId, category, surveyMarker.name || '', item.id, option);
                                                                }}
                                                              >
                                                                {option}
                                                              </button>
                                                            );
                                                          })}
                                                        </div>
                                                        )}
                                                      </div>
                                                    );
                                                  })
                                                }

                                                {/* KAL-44 — Archived items section.
                                                    Items that were archived from the template
                                                    after this marker recorded a response. The
                                                    response payload stays intact under its
                                                    original item id; we render the last-known
                                                    label in a quiet section so the data is
                                                    still inspectable but isn't an active prompt
                                                    for new markers (new markers won't have a
                                                    response under that id, so this section is
                                                    empty for them). */}
                                                {/* UX (mobile demo parity): archived-checklist admin is
                                                    desktop-only — read-only historical data has no surface
                                                    in the demo's mobile sheet and crowded the 392px window.
                                                    Data stays intact; inspect on desktop. */}
                                                {
                                                  !mobileMode && isSurveyMarkerExpanded && (() => {
                                                    const responses = surveyMarkers[annotationId]?.checklistResponses || {};
                                                    const archivedItems = (category.checklist || []).filter(it => it && it.archived === true);
                                                    const archivedWithResponses = archivedItems.filter(it => Object.prototype.hasOwnProperty.call(responses, it.id));
                                                    if (archivedWithResponses.length === 0) return null;
                                                    return (
                                                      <div
                                                        data-testid={`archived-checklist-${annotationId}`}
                                                        className="survey-rail__archived"
                                                      >
                                                        <div style={{
                                                          fontSize: '10px',
                                                          color: 'var(--text-3)',
                                                          marginBottom: '4px',
                                                          fontWeight: 600,
                                                        }}>
                                                          Archived ({archivedWithResponses.length})
                                                        </div>
                                                        {archivedWithResponses.map(item => {
                                                          const response = responses[item.id] || {};
                                                          const sel = response.selection;
                                                          const selTone = answerTone(answerSetFor(selectedTemplate), sel);
                                                          const label = item.lastKnownLabel || item.text || 'Archived item';
                                                          return (
                                                            <div
                                                              key={item.id}
                                                              data-archived-response-id={item.id}
                                                              style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '8px',
                                                                padding: '3px 0',
                                                                opacity: 0.78,
                                                              }}
                                                            >
                                                              <span
                                                                {...tip(`Archived${item.archivedAt ? ` ${new Date(item.archivedAt).toLocaleString()}` : ''} — read-only historical response`, 'below')}
                                                                style={{
                                                                  color: 'var(--text-3)',
                                                                  fontSize: '12px',
                                                                  flex: 1,
                                                                  fontStyle: 'italic',
                                                                  textDecoration: 'line-through',
                                                                  textDecorationColor: 'var(--text-disabled)',
                                                                }}
                                                              >
                                                                {label}
                                                              </span>
                                                              <span
                                                                style={{
                                                                  minWidth: '28px',
                                                                  padding: '2px 6px',
                                                                  fontSize: '10px',
                                                                  fontWeight: 600,
                                                                  borderRadius: '3px',
                                                                  /* Same chips as the chosen Y / N / N/A answer above
                                                                     (KAL-1079): Excel's preset cells, line inside the edge. */
                                                                  background: selTone === 'good'
                                                                    ? 'var(--success-plate)'
                                                                    : selTone === 'bad'
                                                                      ? 'var(--danger-plate)'
                                                                      : selTone === 'neutral'
                                                                        ? 'var(--neutral-plate)'
                                                                        : 'var(--surface-3)',
                                                                  color: selTone === 'good'
                                                                    ? 'var(--on-success-plate)'
                                                                    : selTone === 'bad'
                                                                      ? 'var(--on-danger-plate)'
                                                                      : selTone === 'neutral'
                                                                        ? 'var(--on-neutral-plate)'
                                                                        : 'var(--text-3)',
                                                                  boxShadow: selTone === 'good'
                                                                    ? 'inset 0 0 0 1px var(--success-plate-line)'
                                                                    : selTone === 'bad'
                                                                      ? 'inset 0 0 0 1px var(--danger-plate-line)'
                                                                      : selTone === 'neutral'
                                                                        ? 'inset 0 0 0 1px var(--neutral-plate-line)'
                                                                        : undefined,
                                                                  textAlign: 'center',
                                                                }}
                                                              >
                                                                {sel || '—'}
                                                              </span>
                                                            </div>
                                                          );
                                                        })}
                                                      </div>
                                                    );
                                                  })()
                                                }

                                                {/* Notes and media, inline (owner 2026-10-01,
                                                    replaces the 600px Note dialog) - the same
                                                    block the phone's open Survey Marker shows. */}
                                                {!mobileMode && isSurveyMarkerExpanded && renderSurveyMarkerTracking(annotationId, 'desktop')}
                                                {!mobileMode && isSurveyMarkerExpanded && renderSurveyMarkerPlace(annotationId, 'desktop')}
                                                {!mobileMode && isSurveyMarkerExpanded && renderSurveyMarkerNotes(annotationId, 'desktop')}
                                                </>
                                                ) : null}
                                                </MobileSurveyMarkerCollapse>
                                                )}
                                              </div>
                                              </SwipeActionsRow>
                                                  );
                                                }}
                                              </SortableRearrangeRow>
                                            );
                                          })}
                                          </SortableRearrangeList>
                                        </div>
                                      )
                                      }
                                      </MobileSurveyMarkerCollapse>
                                    </div>
                                        );
                                      }}
                                    </SortableRearrangeRow>
                                  );
                                })}
                              </SortableRearrangeList>
                            ) : (
                              <div style={{ color: 'var(--text-3)', fontSize: '14px', padding: '20px', textAlign: 'center' }}>
                                <div>No categories in this module.</div>
                                {selectedTemplate && selectedModuleId && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!selectedTemplate?.id || !selectedModuleId) {
                                        showToast('Please select a template and module before creating a category.', 'warn');
                                        return;
                                      }
                                      onRequestCreateTemplate?.({
                                        mode: 'edit',
                                        templateId: selectedTemplate.id,
                                        moduleId: selectedModuleId,
                                        startAddingCategory: true
                                      });
                                    }}
                                    style={{
                                      marginTop: '12px',
                                      padding: '10px 18px',
                                      borderRadius: '20px',
                                      /* UX: rests one surface step below its
                                         own hover so the pointer gets an
                                         answer on both properties - the fill
                                         lifts --surface-2 -> --surface-3 and
                                         the edge lifts --border-strong ->
                                         --text-3 (calm gold 2026-10-01: an
                                         empty state is not gold). */
                                      border: '1px solid var(--border-strong)',
                                      background: 'var(--surface-2)',
                                      color: 'var(--text-1)',
                                      fontSize: '13px',
                                      fontWeight: 500,
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: '6px',
                                      transition: 'background var(--state-time, 0.2s) var(--state-ease, ease), border-color var(--state-time, 0.2s) var(--state-ease, ease)'
                                    }}
                                    onMouseEnter={(event) => {
                                      event.currentTarget.style.background = 'var(--hover)';
                                      event.currentTarget.style.borderColor = 'var(--text-3)';
                                    }}
                                    onMouseLeave={(event) => {
                                      event.currentTarget.style.background = 'var(--surface-2)';
                                      event.currentTarget.style.borderColor = 'var(--border-strong)';
                                    }}
                                  >
                                    Create category
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })() : (
                      <SurveyEmpty
                        text={surveyModuleOptions.length ? 'Choose a module to see its categories.'
                          : 'This template has no modules yet. Add one, and the categories to check in it.'}
                        action={!surveyModuleOptions.length && planCanEditTemplates && !(selectedTemplate?.sharedFrom && !selectedTemplate.sharedFrom.canEdit) && onRequestCreateTemplate
                          ? { label: 'Edit template', onClick: () => onRequestCreateTemplate({ mode: 'open-editor', templateId: selectedTemplate.id }) } : null}
                      />
                    )}
                  </div>
                  </div>
                  {/* Owner 2026-10-01 ("the export button being so close to the X
                      close button for survey is just weird"): Export left the
                      header for the panel's foot - one quiet line at the bottom of
                      the Survey panel (desktop: just above the zoom / page footer;
                      phone: the sheet's last line, hidden while you type). The
                      header keeps only the template name and the X. "Export to
                      Excel" creates the workbook; with a linked workbook a "..."
                      beside it holds that workbook's actions. Same handlers. */}
                  {!isMobileTemplateSwitching && (() => {
                    // Owner 2026-10-06: Export is off while the survey has no
                    // items - there is nothing to put in the workbook yet.
                    const templateModuleIds = new Set(((selectedTemplate?.modules || selectedTemplate?.spaces) || []).map((module) => module.id));
                    const surveyHasItems = Object.values(surveyMarkers || {}).some((marker) => templateModuleIds.has(marker?.moduleId));
                    return (
                    <div className={mobileMode ? 'mobile-survey-foot' : 'survey-rail__foot'}>
                      <button
                        type="button"
                        className={mobileMode ? 'mobile-survey-foot__export' : 'survey-rail__foot-export'}
                        onClick={() => { if (proLocked('excel')) return; if (surveyHasItems) handleExportSurveyToExcel(); }}
                        disabled={isExporting || !surveyHasItems}
                        {...(mobileMode ? {} : tip(surveyHasItems ? 'Download this survey as a spreadsheet (.xlsx) for Excel, Google Sheets or Numbers' : 'Add a survey item to export', 'above'))}
                      >
                        {isExporting
                          ? <Spinner size={mobileMode ? 16 : 14} color="var(--text-1)" trackColor="var(--surface-3)" />
                          : <Icon name="excel" size={16} />}
                        <span>{isExporting ? 'Exporting\u2026' : 'Export data'}</span>
                      </button>
                      {surveyReportOn && (
                        <SurveyReportMenu
                          className={mobileMode ? 'mobile-survey-foot__export' : 'survey-rail__foot-export'}
                          phone={mobileMode}
                          disabled={!surveyHasItems}
                          busy={isReporting}
                          hint={surveyHasItems ? `Download a report (${reportKitOf().label}) as PowerPoint, PDF, Excel or CSV. Pick the layout in the template.` : 'Add a survey item to make a report'}
                          onPick={handleSurveyReport}
                        />
                      )}
                      {/* Shown as soon as the PDF is, even before it has its
                          account id, so it never pops in after Export data. */}
                      {sheetSyncOn && pdfFile && (
                        <SheetSyncButton
                          className={mobileMode ? 'mobile-survey-foot__export' : 'survey-rail__foot-export'}
                          phone={mobileMode}
                          documentId={pdfFile.id || null}
                          template={selectedTemplate}
                          markers={surveyMarkers}
                          documentName={pdfFile?.name || ''}
                        />
                      )}
                      {mobileMode ? (
                        // Updating the linked workbook needs the desktop app.
                        (selectedTemplate.linkedExcelPath && linkedExcelExists === true && typeof window !== 'undefined' && window.electronAPI) ? (
                          <div className="mobile-survey-sheet-export-wrap" ref={mobileExportMenuRef}>
                            <button
                              type="button"
                              className={`mobile-survey-foot__more${isMobileExportMenuOpen ? ' is-open' : ''}`}
                              aria-label="Linked workbook actions"
                              aria-haspopup="menu"
                              aria-expanded={isMobileExportMenuOpen}
                              disabled={isExporting}
                              onClick={() => { if (proLocked('excel')) return; setIsMobileExportMenuOpen((open) => !open); }}
                            >
                              <Icon name="moreHorizontal" size={18} color="currentColor" />
                            </button>
                            {isMobileExportMenuOpen && (
                              <div className="mobile-survey-sheet-export-menu" role="menu">
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={isExporting}
                                  onClick={() => {
                                    setIsMobileExportMenuOpen(false);
                                    handleExportSurveyToExcel(selectedTemplate.linkedExcelPath);
                                  }}
                                >
                                  <strong>Sync Microsoft 365</strong>
                                  <span>Update the shared workbook</span>
                                </button>
                              </div>
                            )}
                          </div>
                        ) : null
                      ) : (
                        <div ref={exportMenuRef} className="survey-rail__export">
                          {(selectedTemplate.linkedExcelPath && linkedExcelExists === true) && (
                            <button
                              type="button"
                              onClick={() => { if (proLocked('excel')) return; if (!isExporting) setShowExportMenu(!showExportMenu); }}
                              disabled={isExporting}
                              className="survey-rail__foot-more"
                              aria-label="Linked workbook actions"
                              aria-haspopup="menu"
                              aria-expanded={showExportMenu}
                              {...tip('Linked workbook', 'above')}
                            >
                              <Icon name="moreHorizontal" size={16} color="currentColor" />
                            </button>
                          )}
                                    {showExportMenu && (
                                      <div className="survey-marker-export-compact-menu">
                          <div
                            onClick={async () => {
                              const excelPath = selectedTemplate.linkedExcelPath;
                              const isOneDrive = selectedTemplate.isOneDrive;


                              if (!excelPath) {
                                showToast('No Excel file is linked to this survey.', 'error');
                                setShowExportMenu(false);
                                return;
                              }

                              // Check if the path is actually a local file path (even if isOneDrive flag is set)
                              // Local paths start with / and contain /Users/ or /Library/ or drive letters on Windows
                              const isLocalFilePath = excelPath.startsWith('/Users/') ||
                                excelPath.startsWith('/Library/') ||
                                excelPath.match(/^[A-Za-z]:[\\/]/) || // Windows drive letter
                                excelPath.includes('/CloudStorage/'); // OneDrive sync folder

                              // For OneDrive API paths (like /Documents/file.xlsx), try to construct local sync folder path
                              if (isOneDrive && !isLocalFilePath && window.electronAPI) {
                                try {
                                  // Get home directory and find OneDrive folders
                                  const homeDir = await window.electronAPI.getHomeDir();
                                  const cloudStoragePath = `${homeDir}/Library/CloudStorage`;


                                  // List CloudStorage directory to find OneDrive folders
                                  const cloudStorageContents = await window.electronAPI.listDir(cloudStoragePath);

                                  const oneDriveFolders = cloudStorageContents.filter(name =>
                                    name.startsWith('OneDrive') || name.includes('OneDrive')
                                  );

                                  // Build list of possible paths
                                  const possibleLocalPaths = [];

                                  // Add CloudStorage OneDrive folders
                                  for (const folder of oneDriveFolders) {
                                    possibleLocalPaths.push(`${cloudStoragePath}/${folder}${excelPath}`);
                                  }

                                  // Also try legacy OneDrive locations in home directory
                                  possibleLocalPaths.push(`${homeDir}/OneDrive${excelPath}`);
                                  possibleLocalPaths.push(`${homeDir}/OneDrive - Personal${excelPath}`);


                                  let localPathFound = null;
                                  for (const localPath of possibleLocalPaths) {
                                    try {
                                      const exists = await window.electronAPI.fileExists(localPath);
                                      if (exists) {
                                        localPathFound = localPath;
                                        break;
                                      }
                                    } catch {
                                      // Continue trying other paths
                                    }
                                  }

                                  if (localPathFound) {
                                    // Open the local file directly
                                    const result = await window.electronAPI.openPath(localPathFound);
                                    if (result) {
                                      showToast(`Failed to open Excel file:\n${result}`, 'error');
                                    }
                                    setShowExportMenu(false);
                                    return;
                                  }

                                  // If local file not found, fall through to web approach
                                } catch {
                                  // Fall through to web approach
                                }
                              }

                              // Handle OneDrive API files - try desktop Excel first, fall back to web
                              if (isOneDrive && !isLocalFilePath) {
                                try {
                                  // Get the file's web URL from OneDrive
                                  if (graphClient) {
                                    const driveItem = await graphClient.api(`/me/drive/root:${excelPath}`).get();

                                    // Graph download links can grant direct access. Keep them out of logs.
                                    const webUrl = driveItem?.webUrl;
                                    const downloadUrl = driveItem?.['@microsoft.graph.downloadUrl'];
                                    if (!webUrl && downloadUrl) {
                                      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
                                      setShowExportMenu(false);
                                      return;
                                    }

                                    if (webUrl) {

                                      // In Electron, use shell.openExternal to open the URL
                                      // This will open in the default browser and Excel Online can handle it
                                      if (window.electronAPI?.openExternal) {
                                        try {
                                          await window.electronAPI.openExternal(webUrl);
                                        } catch {
                                          // Fallback to window.open
                                          window.open(webUrl, '_blank', 'noopener,noreferrer');
                                        }
                                      } else {
                                        // Not in Electron, just open in new tab
                                        window.open(webUrl, '_blank', 'noopener,noreferrer');
                                      }
                                    } else {
                                      showToast('Could not get the OneDrive file URL. Please open the file manually from OneDrive.', 'error');
                                    }
                                  } else {
                                    showToast('Please sign in to Microsoft to open OneDrive files.', 'warn');
                                  }
                                } catch {
                                  showToast('Could not open the workbook. Check your OneDrive access and try again.', 'error');
                                }
                                setShowExportMenu(false);
                                return;
                              }

                              // Handle local files
                              if (window.electronAPI) {
                                try {
                                  // Check if file exists first
                                  const exists = await window.electronAPI.fileExists(excelPath);

                                  if (!exists) {
                                    showToast(`Excel file not found at:\n${excelPath}\n\nThe file may have been moved or deleted.`, 'error');
                                    setShowExportMenu(false);
                                    return;
                                  }

                                  const result = await window.electronAPI.openPath(excelPath);
                                  if (result) {
                                    // shell.openPath returns an error string if it fails, empty string on success
                                    console.error('Failed to open Excel file:', result);
                                    showToast(`${failureWords('Couldn’t open the Excel file', result, { alwaysSay: true })}\n\nPath: ${excelPath}`, 'error');
                                  }
                                } catch (err) {
                                  console.error('Error opening Excel file:', err);
                                  showToast(`${failureWords('Couldn’t open the Excel file', err, { alwaysSay: true })}\n\nPath: ${excelPath}`, 'error');
                                }
                              } else {
                                showToast('This feature is only available in the desktop app.', 'error');
                              }
                              setShowExportMenu(false);
                            }}
                            role="menuitem"
                            className="survey-rail__menu-item"
                            {...keyboardControlProps(null, { role: 'menuitem' })}
                          >
                            <Icon name="excel" size={16} />
                            Open Excel
                          </div>
                          {/* Push and Pull read and write the linked file, which only the
                              desktop app can do (Live Sync too: its pull reads the file there). */}
                          {window.electronAPI && (
                          <div
                            onClick={() => {
                              handleExportSurveyToExcel(selectedTemplate.linkedExcelPath);
                              setShowExportMenu(false);
                            }}
                            role="menuitem"
                            className="survey-rail__menu-item"
                            {...keyboardControlProps(null, { role: 'menuitem' })}
                          >
                            <Icon name="upload" size={14} color="currentColor" />
                            Push to Excel
                          </div>
                          )}
                          {/* "Pull from Excel" reads the last SAVED copy from disk, which on
                              a local file open in Excel is stale and overlaps the automatic
                              import-on-save — so it's only offered for OneDrive workbooks. */}
                          {selectedTemplate?.isOneDrive && window.electronAPI && (
                          <div
                            onClick={() => {
                              handleSyncFromExcel();
                              setShowExportMenu(false);
                            }}
                            role="menuitem"
                            className="survey-rail__menu-item"
                            {...keyboardControlProps(null, { role: 'menuitem' })}
                          >
                            <Icon name="download" size={14} color="currentColor" />
                            Pull from Excel
                          </div>
                          )}
                          {selectedTemplate?.isOneDrive && window.electronAPI && (() => {
                            // Amendment (b) capability gate: a refused verdict keeps the
                            // toggle visible but inert-with-reason. Clicking re-checks
                            // (retry); the plain-English reason comes from the shared
                            // excelSyncStatus vocabulary — never an inline literal here.
                            const gateRefused = !liveSyncEnabled && liveSyncGate && !liveSyncGate.allowed
                              && liveSyncGate.reasonCode !== 'checking';
                            const gateChecking = !liveSyncEnabled && liveSyncGate?.reasonCode === 'checking';
                            return (
                            <div
                              onClick={() => {
                                if (liveSyncSupported === false) return;
                                if (typeof onLiveSyncToggle === 'function') onLiveSyncToggle();
                              }}
                              role="menuitem"
                              className="survey-rail__menu-item"
                              {...keyboardControlProps(null, { role: 'menuitem' })}
                              style={{
                                // Calm gold (2026-10-01): a live link is the house
                                // "ok" green, beside warning amber and error red.
                                color: liveSyncEnabled && liveSyncStatus === 'connected'
                                  ? 'var(--success-text)'
                                  : liveSyncStatus === 'connecting' || gateChecking
                                    ? 'var(--warning)'
                                    : liveSyncStatus === 'error' || liveSyncSupported === false
                                      ? 'var(--danger-text)'
                                      : 'var(--text-2)',
                                cursor: liveSyncSupported === false ? 'not-allowed' : 'pointer'
                              }}
                              {...tip(
                                liveSyncSupported === false
                                  ? 'Live sync requires Microsoft 365 Business account'
                                  : gateRefused || gateChecking
                                    ? liveSyncGateStatus(liveSyncGate.reasonCode).label
                                    : liveSyncEnabled && liveSyncStatus === 'connected'
                                      ? 'Live sync is active - changes sync in real-time'
                                      : liveSyncStatus === 'connecting'
                                        ? 'Connecting to Excel...'
                                        : liveSyncStatus === 'error'
                                          ? 'Live sync error - click to retry'
                                          : 'Enable live sync for real-time Excel updates',
                                'below'
                              )}
                            >
                              <span style={{ width: '14px', textAlign: 'center', fontSize: '12px' }}>
                                {liveSyncStatus === 'connecting' || gateChecking
                                  ? '...'
                                  : liveSyncEnabled && liveSyncStatus === 'connected'
                                    ? '●'
                                    : '○'}
                              </span>
                              Live Sync
                            </div>
                            );
                          })()}
                          {selectedTemplate?.isOneDrive && (() => {
                            // Slice 4 — guided "Verify Live Sync": a READ-ONLY,
                            // step-by-step check of the whole live-sync path. The
                            // verdict (and the running state) comes from the shared
                            // excelSyncStatus vocabulary — never an inline literal.
                            const verifying = liveSyncVerify?.state === 'checking';
                            const verdict = liveSyncVerify?.state === 'done'
                              ? liveSyncVerifyStatus(liveSyncVerify.verdictCode)
                              : null;
                            const verdictColor = verdict ? SYNC_TONE_COLORS[verdict.tone]?.color : null;
                            return (
                            <div
                              onClick={() => {
                                if (verifying) return;
                                if (typeof onVerifyLiveSync === 'function') onVerifyLiveSync();
                              }}
                              role="menuitem"
                              className="survey-rail__menu-item"
                              {...keyboardControlProps(null, { role: 'menuitem' })}
                              style={{
                                color: verifying ? 'var(--warning)' : (verdictColor || 'var(--text-2)'),
                                cursor: verifying ? 'wait' : 'pointer'
                              }}
                              {...tip(
                                verifying
                                  ? liveSyncVerifyStatus('verifying').label
                                  : verdict
                                    ? verdict.label
                                    : liveSyncVerifyStatus('idle').label,
                                'below'
                              )}
                            >
                              <span style={{ width: '14px', textAlign: 'center', fontSize: '12px' }}>
                                {verifying ? '...' : verdict ? (liveSyncVerify.ready ? <Icon name="check" size={14} /> : '!') : '○'}
                              </span>
                              Verify Live Sync
                            </div>
                            );
                          })()}
                                      </div>
                                    )}
                        </div>
                      )}
                    </div>
                    );
                  })()}
                  </>
                  ) : (
                    <div ref={templatePickerRef} style={{
                      flex: 1,
                      minHeight: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      // Owner 2026-10-01 ("one panel colour"): flat on the
                      // panel colour, the same on both platforms.
                      background: 'transparent',
                      fontFamily: FONT_FAMILY
                    }}>
                      {/* UX 2026-09-23 (owner: phone Survey panel integrated): the
                          phone header is one slim line - a one-line title, Exit
                          Survey as a quiet red word, and the standard close glyph -
                          where it was an eyebrow, an 18px title and a round plated X.
                          UX 2026-09-23 (owner: desktop survey polish, "these two
                          massive cards should not be so big. Polish it like bookmarks
                          and spaces"): desktop is the same one-line 40px header as
                          Bookmarks and Spaces, a 13px title where it was 18px. */}
                      <div className={mobileMode ? 'mobile-survey-head mobile-survey-head--picker' : 'survey-rail__head'}>
                        {mobileMode ? (
                          /* Owner 2026-10-07: title on the left, 600, as on desktop. */
                          <h2 className="mobile-survey-head-title">{features?.waitingOnly ? 'Survey' : 'Choose a survey template'}</h2>
                        ) : (
                          /* Owner 2026-10-07 (rail headers round): one rule for
                             every panel title row - the title on the left, the
                             close glyph at the right end (it was centred,
                             2026-10-02, with nothing beside it). */
                          <h2 className="survey-rail__title">{features?.waitingOnly ? 'Survey' : 'Choose a survey template'}</h2>
                        )}
                        {/* Owner 2026-10-07 (DEBATE.md): no "Exit Survey" here -
                            closing the picker without choosing a template
                            (a swipe, a tap outside, the Survey tab or dock
                            button again) leaves Survey on its own. */}
                        {mobileMode && (
                          <div className="mobile-survey-head-actions">
                          <button
                            type="button"
                            className="mobile-survey-close"
                            aria-label="Close Survey"
                            onClick={() => {
                              setIsSurveyPanelCollapsed(true);
                              requestAnimationFrame(() => { applyLayoutDrivenZoom(); });
                            }}
                          >
                            <Icon name="close" size={18} color="currentColor" />
                          </button>
                          </div>
                        )}
                        {!mobileMode && (
                          <div className="survey-rail__head-actions">
                            {desktopPanelClose}
                          </div>
                        )}
                      </div>
                      {waitingDevices}
                      <div className={mobileMode ? 'mobile-survey-picker-body' : 'survey-rail__body'}>
                        {features?.waitingOnly ? (
                          // Someone who can only look has no template to pick, so no plan to buy.
                          features.viewOnly
                            ? <SurveyEmpty text="Their checklists show here once the owner picks a template." />
                            : <SurveyEmpty text={`A template gives each device its checklist. ${needsPro.message}`}
                              action={needsPro.options.action} />
                        ) : availableSurveyTemplates.length === 0 ? (
                          <div style={{
                            minHeight: '160px',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '10px',
                            color: 'var(--text-3)',
                            textAlign: 'center'
                          }}>
                            <Icon name="survey" size={26} color="var(--text-3)" />
                            <div style={{ color: 'var(--text-2)', fontSize: '13px', fontWeight: 600 }}>
                              No templates yet
                            </div>
                            {/* KAL-771: a new account's first Survey had no way on. */}
                            <div style={{ fontSize: '12px', maxWidth: '240px', lineHeight: 1.45 }}>
                              A template lists the things you check and what to check on each one.
                            </div>
                            {onRequestCreateTemplate && (
                              <button
                                type="button"
                                className="btn btn-primary btn-md"
                                data-survey-new-template
                                style={{ marginTop: '4px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                onClick={() => onRequestCreateTemplate({ mode: 'new-template' })}
                              >
                                <Icon name="plus" size={12} />New template
                              </button>
                            )}
                          </div>
                        ) : (
                          /* UX 2026-09-23 (owner: "I don't think the templates should be
                             these different cards"): on the phone the templates are
                             lines in ONE panel - name, then its module count and a
                             chevron on the right - parted by hairlines, like the home
                             Templates list. Desktop (2026-09-23, desktop survey polish):
                             the same lines, 32px, with the hairline reaching both edges
                             of the rail - no card, no clipboard icon. */
                          <div
                            className={mobileMode ? 'mobile-survey-card mobile-survey-template-list' : undefined}
                          >
                            {availableSurveyTemplates.map(template => {
                              const modules = (template.modules || template.spaces) || [];
                              const moduleCount = modules.length;

                              return (
                                <button
                                  key={template.id}
                                  type="button"
                                  /* Phone: a 44px line with a :active pressed fill — hover
                                     styling is a dead affordance on touch, so the mouse
                                     handlers are desktop-only. */
                                  className={mobileMode ? 'mobile-survey-template-row' : 'survey-rail__template-row'}
                                  onClick={() => {
                                    // The picker's rows turn into the
                                    // template's rows (captureRailMorph).
                                    captureRailMorph();
                                    onSelectSurveyTemplate?.(template);
                                  }}
                                >
                                  <span className={mobileMode ? 'mobile-survey-template-name' : 'survey-rail__template-name'}>{template.name || 'Untitled template'}</span>
                                  {/* Owner 2026-10-07: a template shared with you wears its owner's face. */}
                                  {template.sharedFrom ? <SharedTemplateBadge sharedFrom={template.sharedFrom} size={mobileMode ? 18 : 16} /> : null}
                                  <span className={mobileMode ? 'mobile-survey-template-meta' : 'survey-rail__template-meta'}>
                                    {moduleCount} module{moduleCount === 1 ? '' : 's'}
                                  </span>
                                  <Icon name="chevronRight" size={mobileMode ? 14 : 12} color="currentColor" />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}


                </>
              )}

              {/* Microsoft Reconnect Banner */}
              {!isSurveyPanelCollapsed && msNeedsReconnect && selectedTemplate?.isOneDrive && (
                <div style={{
                  padding: '10px 12px',
                  borderTop: '1px solid var(--border)',
                  background: COLORS.modal.panel,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px'
                }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: COLORS.modal.textPrimary, fontSize: '12px', fontWeight: 600, marginBottom: '2px', fontFamily: FONT_FAMILY }}>
                      Microsoft session expired
                    </div>
                    <div style={{ color: COLORS.modal.textMuted, fontSize: '11px', fontFamily: FONT_FAMILY }}>
                      Reconnect to sync with OneDrive
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => msLogin().catch(() => showToast('Failed to reconnect to Microsoft.', 'error'))}
                    style={{
                      background: COLORS.modal.primaryButton,
                      border: `1px solid ${COLORS.modal.borderActive}`,
                      color: COLORS.modal.textPrimary,
                      fontSize: '11px',
                      fontWeight: 600,
                      padding: '6px 12px',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      fontFamily: FONT_FAMILY
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = COLORS.modal.primaryButtonHover;
                      e.currentTarget.style.boxShadow = COLORS.modal.hoverGlow;
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = COLORS.modal.primaryButton;
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                  >
                    Reconnect
                  </button>
                </div>
              )}

            </div>
            {/* Desktop-only Create Category modal (opened by the heading-row
                plus button). Duplicate-name data comes straight from props the
                rail already receives: the selected module's categories and the
                app template list. */}
            {listContextMenu && <ListItemContextMenu
              point={listContextMenu}
              onClose={() => setListContextMenu(null)}
              items={listContextMenu.type === 'category' ? [
                { label: 'Move', disabled: !canEditSurveyCategories || (selectedTemplate?.modules || selectedTemplate?.spaces || []).length < 2, onClick: () => setMovingCategoryIds([listContextMenu.id]) },
                { label: 'Copy Survey Markers', disabled: !Object.values(surveyMarkers || {}).some((marker) => marker.moduleId === selectedModuleId && marker.categoryId === listContextMenu.id), onClick: () => { setSelectedCategories({ [listContextMenu.id]: true }); setShowSpaceSelection(true); } },
                { label: 'Delete', danger: true, disabled: !canEditSurveyCategories || Object.entries(surveyMarkers || {}).some(([id, marker]) => marker.moduleId === selectedModuleId && marker.categoryId === listContextMenu.id && !canModifySurveyMarkerItem?.(id)), onClick: () => deleteCategory(selectedModuleId, listContextMenu.id) },
              ] : [
                // Owner 2026-11-12: the menu offers Rename too (the name
                // field on the row is the same one a click types in).
                canModifySurveyMarkerItem?.(listContextMenu.id) && { label: 'Rename', onClick: () => { const id = String(listContextMenu.fieldId ?? listContextMenu.id); afterMenuCloses(() => { const field = document.querySelector(`[data-survey-marker-name-input="${CSS.escape(id)}"]`); field?.focus({ preventScroll: true }); field?.select(); }); } },
                { label: 'Duplicate', disabled: canEditSurveyMarkers === false || !surveyMarkers[listContextMenu.id]?.pageNumber, onClick: () => duplicateSurveyMarker?.(listContextMenu.id) },
                { label: 'Move to…', disabled: !canModifySurveyMarkerItem?.(listContextMenu.id), onClick: () => setMarkerTransfer({ mode: 'move', ids: [listContextMenu.id], categoryId: surveyMarkers[listContextMenu.id]?.categoryId ?? null }) },
                { label: 'Copy to…', disabled: canEditSurveyMarkers === false, onClick: () => setMarkerTransfer({ mode: 'copy', ids: [listContextMenu.id], categoryId: surveyMarkers[listContextMenu.id]?.categoryId ?? null }) },
                { label: 'Delete', danger: true, disabled: !canModifySurveyMarkerItem?.(listContextMenu.id), onClick: () => deleteSurveyMarkerNow(listContextMenu.id, listContextMenu.name) },
              ]}
            />}
            {markerTransfer && <SurveyMarkerTransferDialog
              mode={markerTransfer.mode}
              count={markerTransfer.ids.length}
              currentTemplate={selectedTemplate}
              templates={availableSurveyTemplates.map((template) => surveyTemplateVersionForDocument?.(template) || template)}
              from={{ templateId: selectedTemplate?.id ?? null, moduleId: selectedModuleId, categoryId: markerTransfer.categoryId }}
              onConfirm={(target) => {
                const result = transferSurveyMarkers?.({ mode: markerTransfer.mode, ids: markerTransfer.ids, ...target });
                if (result?.ok) {
                  // Leave select mode in the category the markers came from.
                  setItemSelectModeActive((prev) => { const next = { ...prev }; delete next[markerTransfer.categoryId]; return next; });
                  setSelectedItemsInCategory((prev) => { const next = { ...prev }; delete next[markerTransfer.categoryId]; return next; });
                }
                return result || { ok: false };
              }}
              onClose={() => setMarkerTransfer(null)}
            />}
            {movingCategoryIds && <SurveyCategoryMoveDialog
        modules={selectedTemplate?.modules || selectedTemplate?.spaces || []}
        sourceId={selectedModuleId}
        count={movingCategoryIds.length}
        onMove={(destinationId) => handleMoveSurveyCategories?.(movingCategoryIds, destinationId)}
        onClose={() => setMovingCategoryIds(null)}
      />}
            {/* KAL-930: the phone's head line has Add category too. There the
                rail lives in the survey sheet (a transformed, clipped layer), so
                the dialog goes to <body> above it, as the confirm dialog does. */}
            {(() => {
              const createCategoryElement = (
      <CreateCategoryModal
                isOpen={isCreateCategoryModalOpen}
                onClose={() => setIsCreateCategoryModalOpen(false)}
                onConfirm={handleCreateCategoryConfirm}
                moduleName={activeSurveyModule?.name || ''}
                templateName={selectedTemplate?.name || ''}
                existingCategoryNames={(activeSurveyModule?.categories || []).map((category) => category?.name).filter(Boolean)}
                existingTemplateNames={availableSurveyTemplates.map((template) => template?.name).filter(Boolean)}
                templateId={selectedTemplate?.supabaseId || selectedTemplate?.id || null}
                currentSurveyId={pdfFile?.id || null}
              />
              );
              return mobileMode && typeof document !== 'undefined'
                ? createPortal(<div style={{ position: 'relative', zIndex: 10003 }}>{createCategoryElement}</div>, document.body)
                : createCategoryElement;
            })()}

            {/* KAL-57: themed confirm dialog for the rail's three bulk-delete
                actions, replacing native confirm(). Rendered unconditionally
                (including mobile) so any delete path can await it; it renders
                nothing until a handler opens it. On the phone the rail lives in
                the survey sheet (z 6500), which hid the dialog (z 1300) and left a
                long-press Delete unconfirmable, so there it goes to <body> above
                the sheet, like the long-press menu itself. */}
            {mobileMode && typeof document !== 'undefined'
              ? createPortal(<div style={{ position: 'relative', zIndex: 10003 }}>{confirmDialogElement}</div>, document.body)
              : confirmDialogElement}
            {/* A hidden tab's agent is put away (it stops listening), as it was
                when switching tabs rebuilt this rail. */}
            {surveyAgentMounted && agentHasHost && surveyAgentEnabled && (
              <SurveyAgentPanel
                mobileMode={mobileMode}
                host={surveyRailEl}
                view={surveyAgentView}
                inSight={surveyAgentView === 'chat' && !isSurveyPanelCollapsed}
                stepBackRef={surveyAgentStepBackRef}
                handsFreeAsk={surveyAgentAsk}
                onShowChat={showSurveyAgentChat}
                onClose={hideSurveyAgentChat}
                onActivity={setSurveyAgentActivity}
              />
            )}
          </>
  );
};

export default SurveySpacesRail;
