/**
 * PDFSidebar.jsx — the left rail for the PDF viewer: a 48px icon column that
 * stays on screen, with the open tab's panel beside it (desktop), or the
 * phone's bottom sheet.
 *
 * Default-export forwardRef component that hosts the Pages / Search Text /
 * Bookmarks / Spaces tab panels plus a Version History panel, and anchors the
 * collaboration footer (SyncStatusChip + PresenceAvatars) at the bottom.
 * Publishes its width for the storage notice (utils/chromeInsets.js); exposes an
 * `openSearchPanel` imperative handle. Rendered by App into the chrome host.
 */
import React, { useContext, useState, useCallback, useImperativeHandle, useMemo, useSyncExternalStore, lazy, Suspense } from 'react';
import Icon from './Icons';
import { afterExit } from './utils/safariFirstFrames.js';
import { isFeatureOn } from './featureFlags.js';
import { PinIcon, getPinnedToolsStore, usePinnedTools } from './pinnedTools/pinnedToolsShared.jsx';
import { ToolbarsGlyph, ToolbarsMenu } from './components/ToolbarsMenu.jsx';
import { applyLayerFocusCss, layerFocusCss, useLayerFocus } from './utils/layerFocus.js';
import PagesPanel from './sidebar/PagesPanel';
import { canFetchChunksNow } from './utils/preloadedComponent.js';
import { safeLazyPanel, SidebarPanelErrorBoundary } from './sidebar/lazyPanel.jsx';
// Lazy so pdf.js (statically imported by SearchTextPanel for text-layer rendering)
// stays out of the first-paint bundle (#1819). It is fetched a moment after the
// rail is up, so Ctrl+F puts the first letter typed in the box, not on the page.
const SearchTextPanel = safeLazyPanel(() => import('./sidebar/SearchTextPanel'), 'Search');
const SEARCH_PANEL_WARM_MS = 1500;
import BookmarksPanel from './sidebar/BookmarksPanel';
import SpacesPanel from './sidebar/SpacesPanel';
import LayersPanel from './sidebar/LayersPanel';
// Beta 'mark-library' (Survey Nightly): loads only when the flag is on.
const MarkLibraryPanel = safeLazyPanel(() => import('./markLibrary/MarkLibraryPanel'), 'Mark library');
import CommentsPanel from './sidebar/CommentsPanel';
import MarkupsPanel from './sidebar/MarkupsPanel';
import { OPEN_MARK_COMMENTS_EVENT, takePendingMarkCommentsFocus } from './services/markCommentsFocus.js';
import SyncStatusChip from './components/SyncStatusChip';
import PresenceAvatars from './components/PresenceAvatars';
import { presencePeopleRows, withDevFakePresence } from './components/presenceIdentity.js';
import { HubChromeContext, ProfileMenu } from './home/HubShell.jsx';
import RevisionsPanel from './components/revisions/RevisionsPanel';
import { DEVICE_ACTOR_ID, isDeviceDocumentId } from './services/deviceFiles.js';
import AccountNeededNote from './sidebar/AccountNeededNote.jsx';
import { useMobileSheetMotion } from './mobile/useMobileSheetMotion';
import { SheetSegmented } from './mobile/SheetSegmented.jsx';
import { slideTab, tabDirection } from './mobile/tabSlide';
import { useSheetFocus } from './mobile/useSheetFocus';
import { useTooltip } from './components/Tooltip';
import { CHROME_GLYPH, RAIL_FOOT_BUTTON, RAIL_GLYPH } from './viewerShared';
import { useViewerSideOccluderRef } from './utils/viewerSideOverlay.js';
import { publishChromeInset } from './utils/chromeInsets.js';
import SectionIconButton from './components/SectionIconButton.jsx';
import { openKeyboardShortcuts } from './utils/keyboardShortcuts.js';
import { readSearchTextAhead } from './utils/pdfSearchText.js';
import { holdViewersForLayoutMotion } from './utils/viewerMotion.js';
import RailFootFlip from './sidebar/RailFootFlip.jsx';
import {
  DEFAULT_PANEL_LAYOUT,
  browserStorage,
  getSideRoom,
  leftPanelWidth,
  readPanelLayout,
  requestRightPanelYield,
  resolveNarrowPanelYield,
  subscribeSideRoom,
  writePanelLayout,
} from './sidebar/panelLayoutStore.js';

// The face of a person with no account: Home's name, so Home's colour too.
const GUEST_FACE = { id: 'Guest', name: 'Guest', email: null };
const FONT_FAMILY = 'var(--font-ui)';

// Module scope so it keeps a stable component identity across PDFSidebar renders.
// Owner 2026-10-07 (Drawboard rail): History is a rail control like the tabs
// above it - it opens its panel, and pressed again while that panel is open it
// closes it (onClick is the sidebar's togglePanel('history')).
const HistoryButton = ({ isActive, onClick, round = false }) => {
  // KAL-65: sidebar controls use the app's instant shared tooltip, never a
  // native title= (the OS tooltip takes ~1.5s and is OS-styled, so mixing the
  // two showed users two different tooltips on the same control).
  const tip = useTooltip();
  return (
  <button
    type="button"
    {...tip('History', 'right')}
    aria-label="History"
    aria-expanded={isActive}
    aria-controls={isActive ? 'left-rail-panel' : undefined}
    className={`chrome-icon-btn${isActive ? ' is-active' : ''}`}
    onClick={onClick}
    // UX 2026-09-16 (desktop sweep): the shared rail control box and glyph. It
    // was a 17px glyph in a 28px box, so the one button in the left rail's
    // collaboration footer used a size nothing else in that rail used — a 48px
    // column showing 14, 16, 17 and 18 at once.
    // Owner 2026-10-07: the rail no longer opens into a wide one-row footer, so
    // the round "face-sized" History variant that row used is gone.
    // Owner 2026-10-07 (rail headers round): "When the left rail is expanded,
    // the user annotation history and syncing should still assume the
    // horizontal position" - with a panel open the footer is the one-row band
    // again (faces, sync, History), and there History is the face-sized
    // circle it was in that row (owner 2026-09-23).
    style={{
      width: round ? '24px' : `${RAIL_FOOT_BUTTON}px`,
      height: round ? '24px' : `${RAIL_FOOT_BUTTON}px`,
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'transparent',
      border: 0,
      color: isActive ? 'var(--accent)' : 'var(--text-2)',
      borderRadius: round ? '50%' : '6px',
      cursor: 'pointer',
      fontSize: '12px',
      fontFamily: FONT_FAMILY,
      fontWeight: 500,
      padding: 0,
      whiteSpace: 'nowrap'
    }}
  >
    {round ? (
      /* The circle is a child, not the button's own background, so the app's
         glyph-only press rule shrinks the whole circle instead of wiping its
         fill; filled and edged like the sync pill beside it. */
      <span className="history-round-plate" style={{
        width: '24px',
        height: '24px',
        boxSizing: 'border-box',
        borderRadius: '50%',
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}>
        <Icon name="history" size={14} color="currentColor" />
      </span>
    ) : (
      <Icon name="history" size={CHROME_GLYPH} color="currentColor" />
    )}
  </button>
  );
};

// Owner 2026-10-07 ("study how Drawboard does its collapsible sidebar ... let's
// just copy that"; scratchpad railDrawboard/DRAWBOARD-SIDEBAR.md): the desktop
// rail is ALWAYS its 48px icon column. A tab opens its panel beside the rail,
// the open tab pressed again closes it, another tab swaps the panel in place.
// There is no collapse row and no chevron any more, open or closed.
const LEFT_RAIL_W = 48;
// The foot stack (a line, 10px, History 28, 10px, your picture 24, 8px) is
// taller than the band that takes its place under an open panel (41px). The
// rail keeps the difference, so no icon over it moves as a panel opens or
// closes: RailFootFlip measures it, and these stand in until it has
// (SUITE-RULES, "The sizes of the bars and rails"; KAL-1023).
const RAIL_FOOT_KEEPS = 40;
const RAIL_FOOT_KEEPS_NO_HISTORY = 2;
// Owner 2026-10-14: every panel is one fixed width (260px, chosen so all the
// tabs fit; sidebar/panelLayoutStore.js) - no drag edge, no remembered width.
// Opening and closing (Chunk D, 2026-10-13) slide the panel with a
// transform (200ms, Drawboard's side-panel slide) instead of tweening the
// rail's width, so nothing is laid out again on each frame: the rail takes
// its open width once as a panel opens, and gives it back once the closing
// slide has finished.
const PANEL_SLIDE_MS = 200;
// The phone hub tab fade, on the panel time (SUITE-RULES Motion, --motion-panel).
const HUB_TAB_FADE_MS = 200;
// The phone's Annotations tab holds two lists: the marks, and the comments on them.
const ANNOTATION_VIEWS = Object.freeze(['markups', 'comments']);
const HUB_STANDALONE_TABS = new Set(['spaces', 'history']);

const prefersReducedMotion = () => {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};
const PANEL_TITLES = {
  pages: 'Pages',
  search: 'Search text',
  bookmarks: 'Bookmarks',
  spaces: 'Spaces',
  history: 'History',
  layers: 'Layers',
  library: 'Library',
  comments: 'Comments',
  markups: 'Annotations',
};

const PDFSidebar = React.forwardRef(({
  pdfDoc,
  pdfDocumentKey,
  numPages,
  pageNum,
  onNavigateToPage,
  onNavigateToMatch,
  onFindTextMatches,
  onClearTextSearch,
  searchResults,
  currentMatchIndex,
  onSearchResultsChange,
  onCurrentMatchIndexChange,
  onDuplicatePage,
  onInsertBlankPage,
  onInsertSizedPage,
  onInsertTemplatePage,
  onDeletePage,
  onCutPage,
  onCopyPage,
  onPastePage,
  clipboardPage,
  clipboardType,
  onRotatePage,
  onMirrorPage,
  onResetPage,
  onReorderPages,
  pageTransformations,
  pageLocations,
  getThumbnail,
  bookmarks,
  onBookmarkCreate,
  onBookmarkUpdate,
  onBookmarkDelete,
  spaces,
  onSpaceCreate,
  onSpaceUpdate,
  onSpaceDelete,
  activeSpaceId,
  onSetActiveSpace,
  onExitSpaceMode,
  onRequestRegionEdit,
  onCancelRegionEdit,
  onSpaceAssignPages,
  onSpaceRenamePage,
  onSpaceRemovePage,
  onSpaceTransferRegion,
  onNavigateToSpacePage = null,
  onReorderSpaces,
  onExportSpaceCSV,
  onExportSpacePDF,
  isRegionSelectionActive,
  regionSelectionPage = null,
  shouldShowPage,
  activeSpacePages,
  scale,
  tabId,
  onPageDrop,
  onToggleCollapse,
  features,
  canManageSpaces = false,
  getCanvasAnnotationVisibilityState = null,
  onToggleCanvasAnnotations = null,
  getSurveyAnnotationVisibilityState = null,
  onToggleSurveyAnnotations = null,
  selectedSpaceId = null,
  onToggleRegionOverlay = null,
  getRegionOverlayEnabled = null,
  isRegionOverlayToggleEnabled = null,
  showSurveyPanel = false,
  selectedModuleId = null,
  // 2026-04-25 — Collaboration footer at the bottom of the rail. The chip
  // and presence pile used to live in the top-right corner but the toolbar
  // they sat in scrolls with the PDF area, so they vanished on page change.
  // The sidebar rail stays put, so anchoring them here keeps them visible
  // for every page.
  cloudSyncStatus = null,
  cloudSyncQueueSize = 0,
  cloudSyncEnabled = false,
  cloudSyncOnRetry = null,
  presence = [],
  currentUserId = null,
  currentUserEmail = null,
  currentUserDisplayName = null,
  documentId = null,
  user = null,
  onRestoreHistoryActivity = null,
  onCascadeRestoreRegion = null,
  onRestoreHistoryContext = null,
  // w55: false for viewers / a locked document — History hides Restore.
  canRestoreHistory = false,
  // RULED 2026-09-28 owner: History option A — viewer hooks for the feed
  // (which marks exist now, where one is now, zoom to it).
  getHistoryMarkIndex = null,
  locateHistoryMark = null,
  focusHistoryMark = null,
  selectHistoryMark = null,
  mobileMode = false,
  // False while another tab is in front (AppShell keeps every open tab's rail
  // mounted, TabChromeSlot): a hidden rail leaves the shared page settings and
  // the panel-room rules to the front tab's rail.
  tabActive = true,
  onPanelStateChange = null,
  // Layers panel ('layers' flag). layersEnabled false = no tab, no panel.
  layersEnabled = false,
  layerState = null,
  activeLayerId = null,
  onLayersChange = null,
  onActiveLayerChange = null,
  canEditLayers = true,
  // Locked or view-only: the Pages panel offers no page change (KAL-975).
  canEditPages = true,
  // Comments: an editor's rights, or a Commenter's (owner 2026-11-24).
  canWriteComments = null,
  // Mark library tab ('mark-library' flag, beta). false = no tab, no panel.
  markLibraryEnabled = false,
  // Comments panel ('mark-comments' flag, Nightly). Needs a cloud document.
  commentsEnabled = false,
  // Markups list ('markup-list' flag, Nightly): the live page lists and how
  // to open one mark (go to it and pick it).
  markupListEnabled = false,
  annotationsByPage = null,
  pageMarksByPage = null,
  surveyMarkerCount = 0,
  onOpenMarkup = null,
  pdfDisplayName = '',
}, ref) => {
  const commentsOn = Boolean(commentsEnabled && documentId);
  React.useEffect(() => {
    const warm = window.setTimeout(() => { if (canFetchChunksNow()) SearchTextPanel.load().catch(() => {}); }, SEARCH_PANEL_WARM_MS);
    return () => window.clearTimeout(warm);
  }, []);
  // Flags load async: read them at mount, never at module level.
  // The phone keeps saved marks in the Stamp drawer (its Saved tab, KAL-1064).
  const [savedInStamp] = useState(() => mobileMode && isFeatureOn('stamp-tool'));
  const [toolbarSettingsOn] = useState(() => isFeatureOn('toolbar-settings'));
  const [pinnedToolsOn] = useState(() => isFeatureOn('pinned-tools'));
  // Nightly 'pinned-tools' (owner 2026-11-15): hidden, the pinned tools bar
  // leaves its pin here in the rail, so it is one press to bring it back.
  const pinnedTools = usePinnedTools();
  const showPinnedToolsInRail = pinnedToolsOn && !mobileMode && !pinnedTools.visible;
  // Nightly 'layer-focus': the rail is always mounted beside the viewer, so
  // it keeps the focus stylesheet in step with the active layer even while
  // the Layers panel is closed.
  const [layerFocusOn] = useState(() => isFeatureOn('layer-focus'));
  // KAL-819 (Nightly, with the suite look): a closing panel stops covering the
  // page at once, so the page glides back while the panel slides away, as the
  // Survey panel on the right already does. Without the flag the page waits for
  // the slide to end.
  const [panelLeavesAtOnce] = useState(() => isFeatureOn('one-look'));
  const layerFocus = useLayerFocus();
  React.useEffect(() => {
    if (!layerFocusOn) return undefined;
    applyLayerFocusCss(layerFocusCss(layerFocus, activeLayerId, layerState));
    return () => applyLayerFocusCss('');
  }, [layerFocusOn, layerFocus, activeLayerId, layerState]);
  // Chunk D (owner 2026-10-13): the desktop rail comes back as it was left -
  // which panel and whether it was open - per user
  // (sidebar/panelLayoutStore.js). The phone's sheet always starts closed.
  const layoutUserKey = currentUserId || user?.id || null;
  const layoutDocumentKey = documentId || tabId || pdfDocumentKey || 'unbound';
  const initialLayoutRef = React.useRef(null);
  if (initialLayoutRef.current === null) {
    const stored = mobileMode ? DEFAULT_PANEL_LAYOUT : readPanelLayout(browserStorage(), layoutUserKey, layoutDocumentKey);
    initialLayoutRef.current = (stored.panel === 'history' && !documentId) || (stored.panel === 'layers' && !layersEnabled)
      || (stored.panel === 'library' && !markLibraryEnabled)
      || (stored.panel === 'comments' && !commentsOn)
      || (stored.panel === 'markups' && !markupListEnabled)
      ? { ...stored, panel: 'pages' }
      : stored;
  }
  const [isCollapsed, setIsCollapsed] = useState(() => !initialLayoutRef.current.open);
  const [activeTab, setActiveTab] = useState(() => initialLayoutRef.current.panel); // 'pages' | 'search' | 'bookmarks' | 'spaces' | 'history'
  // Phone hub tabs (Pages / Search / Bookmarks): the new panel fades in where
  // the old one was, as a dock switch does (data-sheet-swap), instead of
  // swapping in one frame (owner 2026-12-02: nothing pops or gets shoved).
  const hubPanelBodyRef = React.useRef(null);
  const hubTabShownRef = React.useRef(activeTab);
  React.useLayoutEffect(() => {
    const previous = hubTabShownRef.current;
    if (previous === activeTab) return;
    hubTabShownRef.current = activeTab;
    // Only a switch inside the hub's tab row: Spaces and History stand alone,
    // and a dock switch to or from them already fades the sheet (data-sheet-swap).
    if (HUB_STANDALONE_TABS.has(previous) || HUB_STANDALONE_TABS.has(activeTab)) return;
    const body = hubPanelBodyRef.current;
    if (!mobileMode || !body || typeof body.animate !== 'function' || prefersReducedMotion()) return;
    body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: HUB_TAB_FADE_MS, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' });
  }, [activeTab, mobileMode]);
  const [searchPanelMounted, setSearchPanelMounted] = useState(() => initialLayoutRef.current.panel === 'search');
  React.useEffect(() => {
    if (activeTab === 'search' && !searchPanelMounted) {
      setSearchPanelMounted(true);
    }
  }, [activeTab, searchPanelMounted]);
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1440));
  // Speed: read the document's text for search in idle time a moment after it
  // opens, so a search finds it ready (front tab only; shared per document).
  React.useEffect(() => {
    if (!pdfDoc || !tabActive) return undefined;
    return readSearchTextAhead(pdfDoc, numPages);
  }, [pdfDoc, numPages, tabActive]);
  React.useEffect(() => {
    if (mobileMode || typeof window === 'undefined') return undefined;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [mobileMode]);
  // What covers the window's right side (the right rail, the Survey panel)
  // and, in Survey, the survey bar's centre spot: on a small window the panel
  // stops short of both (panelLayoutStore.js leftPanelWidth).
  const sideRoom = useSyncExternalStore(subscribeSideRoom, getSideRoom, getSideRoom);
  // The open panel's width: the one fixed width (260), the same for every
  // tab; only a window too small for it narrows it.
  const panelWidth = leftPanelWidth(viewportWidth, sideRoom);
  // Desktop/tablet pass 2026-10-21 (item 1): on a window too narrow for this
  // panel AND the Survey panel, the one opened last stays and the other
  // closes, so the page keeps a usable slot instead of a 200px strip.
  const wasCollapsedRef = React.useRef(isCollapsed);
  React.useEffect(() => {
    const leftJustOpened = wasCollapsedRef.current && !isCollapsed;
    wasCollapsedRef.current = isCollapsed;
    if (mobileMode || !tabActive) return;
    const yieldSide = resolveNarrowPanelYield({
      viewportWidth,
      room: sideRoom,
      leftOpen: !isCollapsed,
      leftJustOpened,
    });
    if (yieldSide === 'left') setIsCollapsed(true);
    else if (yieldSide === 'right') requestRightPanelYield();
  }, [isCollapsed, mobileMode, sideRoom, viewportWidth, tabActive]);
  // Desktop (owner 2026-10-07, Drawboard rail): a closed panel stays drawn for
  // the slide that carries it back under the rail, instead of vanishing in
  // one frame. A timer, not animationend, ends it, so reduced motion (no
  // animation: it leaves at once) cannot strand it on screen.
  const [panelLeaving, setPanelLeaving] = useState(false);
  const panelWasOpenRef = React.useRef(false);
  const heldForCollapsedRef = React.useRef(null);
  React.useLayoutEffect(() => {
    if (mobileMode) return undefined;
    // The panel's slide and the page's glide beside it get the frames: text
    // layers and thumbnails wait, and the page's scroll bars stay hidden
    // (utils/viewerMotion.js). Not on the first render.
    if (heldForCollapsedRef.current !== isCollapsed) {
      // Not in a tab behind (its viewers aren't the ones on screen), and not
      // under reduced motion: nothing glides then, so nothing need wait.
      if (heldForCollapsedRef.current !== null && tabActive !== false && !prefersReducedMotion()) holdViewersForLayoutMotion();
      heldForCollapsedRef.current = isCollapsed;
    }
    if (!isCollapsed) {
      panelWasOpenRef.current = true;
      setPanelLeaving(false);
      return undefined;
    }
    if (!panelWasOpenRef.current) return undefined;
    panelWasOpenRef.current = false;
    if (prefersReducedMotion()) {
      setPanelLeaving(false);
      return undefined;
    }
    setPanelLeaving(true);
    // The slide's clock starts on the frame that first draws it: a close that
    // also re-fits the page (Fit width) can hold the main thread past 200 ms
    // before that frame, and a timer started here then took the panel away
    // with its slide still at 0 ms (Codex, Dec 3: 390 wide, one-look on).
    let callOff = () => {};
    const frame = window.requestAnimationFrame(() => {
      callOff = afterExit(() => setPanelLeaving(false), PANEL_SLIDE_MS);
    });
    return () => { window.cancelAnimationFrame(frame); callOff(); };
  }, [isCollapsed, mobileMode]);
  // Desktop: the rail is laid out open from the moment a panel opens until
  // its closing slide ends - the one width change at each end of the motion.
  const layoutOpen = !mobileMode && (!isCollapsed || panelLeaving);
  const layoutCollapsed = mobileMode ? isCollapsed : !layoutOpen;
  // 2026-04-29: publish the live sidebar width so the
  // StorageFailureBanner overlay can anchor inside the PDF area without
  // running over the sidebar's vertical tool rail (Pages / Search /
  // Bookmarks / Spaces).
  // (Published for the notice only, chromeInsets.js: a custom property on :root
  // restyled the whole document on every change.)
  React.useEffect(() => {
    if (!tabActive) return;
    publishChromeInset('left', mobileMode ? '44px' : `${layoutOpen ? LEFT_RAIL_W + panelWidth : LEFT_RAIL_W}px`);
  }, [layoutOpen, panelWidth, mobileMode, tabActive]);
  // Remember the layout (desktop). A user arriving after the first render
  // (sign-in resolves late) gets their own saved layout - the rail's open
  // state too, unless it has been used in the meantime.
  const userTouchedLayoutRef = React.useRef(false);
  // The Annotations tab comes back to the list it was left on.
  const lastAnnotationViewRef = React.useRef('markups');
  React.useEffect(() => { if (ANNOTATION_VIEWS.includes(activeTab)) lastAnnotationViewRef.current = activeTab; }, [activeTab]);
  const [annotationCounts, setAnnotationCounts] = useState({ markups: 0, comments: 0 });
  const [countMarks, countComments] = useMemo(() => ANNOTATION_VIEWS.map((id) => (n) => {
    setAnnotationCounts((prev) => (prev[id] === n ? prev : { ...prev, [id]: n }));
  }), []);
  const loadedLayoutKeyRef = React.useRef(layoutUserKey);
  const persistLayoutKeyRef = React.useRef(layoutUserKey);
  React.useEffect(() => {
    if (mobileMode || loadedLayoutKeyRef.current === layoutUserKey) return;
    loadedLayoutKeyRef.current = layoutUserKey;
    const stored = readPanelLayout(browserStorage(), layoutUserKey, layoutDocumentKey);
    if (!userTouchedLayoutRef.current) {
      setIsCollapsed(!stored.open);
      setActiveTab((stored.panel === 'history' && !documentId) || (stored.panel === 'layers' && !layersEnabled)
        || (stored.panel === 'library' && !markLibraryEnabled) || (stored.panel === 'comments' && !commentsOn) || (stored.panel === 'markups' && !markupListEnabled) ? 'pages' : stored.panel);
    }
    // documentId is read once, as the stored layout lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutUserKey, mobileMode]);
  React.useEffect(() => {
    if (mobileMode) return;
    // The render the user changed in still holds the previous user's layout:
    // never write it under the new user's key.
    if (persistLayoutKeyRef.current !== layoutUserKey) {
      persistLayoutKeyRef.current = layoutUserKey;
      return;
    }
    writePanelLayout(browserStorage(), layoutUserKey, { open: !isCollapsed, panel: activeTab }, layoutDocumentKey);
  }, [isCollapsed, activeTab, mobileMode, layoutUserKey, layoutDocumentKey]);
  const accountChrome = useContext(HubChromeContext);
  // With no account your picture is the Guest face, as on Home (KAL-1001).
  const accountUser = accountChrome.user || (accountChrome.guest ? GUEST_FACE : null);
  const footerPresence = withDevFakePresence({ presence, currentUserId, currentUserEmail, currentUserDisplayName });
  const tip = useTooltip();
  // RULED 2026-09-23 (coordinator: auto refits keep the view; fits use the
  // band between panels): the open desktop panel covers the left 260px of the
  // PDF; fits size and centre the page beside it (utils/viewerSideOverlay.js).
  const sideOccluderRef = useViewerSideOccluderRef();
  // The desktop rail's own box, for the foot's glide (RailFootFlip).
  const railRootRef = React.useRef(null);
  const setDesktopRailRoot = useCallback((element) => {
    railRootRef.current = element;
    sideOccluderRef(element);
  }, [sideOccluderRef]);
  const [searchFocusRequestToken, setSearchFocusRequestToken] = useState(0);
  // Owner 2026-10-07 (rail headers round): "the title row should be centered
  // when there are options, like in bookmarks and spaces to export or create.
  // Those should be in line with the title, but on the left." Desktop: the
  // title row holds a slot per panel that has actions; Bookmarks, Spaces and
  // History draw their header actions into it (a portal) instead of a second
  // row of their own. The phone keeps each panel's own header.
  const [bookmarksHeadHost, setBookmarksHeadHost] = useState(null);
  const [spacesHeadHost, setSpacesHeadHost] = useState(null);
  const [historyHeadHost, setHistoryHeadHost] = useState(null);
  const [commentsHeadHost, setCommentsHeadHost] = useState(null);
  const [layersHeadHost, setLayersHeadHost] = useState(null);
  const [libraryHeadHost, setLibraryHeadHost] = useState(null);
  const [searchSelectOnFocus, setSearchSelectOnFocus] = useState(true);
  const [mobileSpacesPageRows, setMobileSpacesPageRows] = useState(0);
  // 2026-07-12 (demo parity defect #4): the spaces sheet follows its REAL
  // rendered content height (measured by SpacesPanel) instead of predicting
  // row heights that drifted from the restyled desktop rows. Null until the
  // first measurement lands; the predicted formula is the fallback.
  const [mobileSpacesContentHeight, setMobileSpacesContentHeight] = useState(null);
  const onToggleCollapseRef = React.useRef(onToggleCollapse);

  React.useEffect(() => {
    onToggleCollapseRef.current = onToggleCollapse;
  }, [onToggleCollapse]);

  // The viewer hears about the rail when its layout changes: as a panel opens,
  // and once a closing panel has slid away (Chunk D) - so a fit refits once,
  // at the end, not while the panel is still on screen. The width is the open
  // panel's, for the survey bar to keep clear of (PDFViewer).
  React.useEffect(() => {
    if (typeof onToggleCollapseRef.current === 'function') {
      onToggleCollapseRef.current(layoutCollapsed, panelWidth);
    }
  }, [layoutCollapsed, panelWidth]);

  const openPanel = useCallback((panelId = 'pages', { focus = panelId === 'search', select = true } = {}) => {
    const validPanel = ['pages', 'search', 'bookmarks', 'spaces', 'history'].includes(panelId)
      || (panelId === 'layers' && layersEnabled)
      || (panelId === 'library' && markLibraryEnabled && !savedInStamp)
      || (panelId === 'comments' && commentsOn)
      || (panelId === 'markups' && markupListEnabled)
      ? panelId
      : 'pages';
    userTouchedLayoutRef.current = true;
    setIsCollapsed(false);
    setActiveTab(validPanel);
    if (validPanel === 'search' && focus) {
      setSearchSelectOnFocus(Boolean(select));
      setSearchFocusRequestToken((prev) => prev + 1);
    }
  }, [layersEnabled, markLibraryEnabled, savedInStamp, commentsOn, markupListEnabled]);

  const closePanel = useCallback(() => {
    userTouchedLayoutRef.current = true;
    setIsCollapsed(true);
  }, []);
  // Owner 2026-10-01 (iPhone: closing from the dock was abrupt): on the phone a
  // close asked for from outside the sheet - its dock button pressed again,
  // another panel opening, Spaces' Done - slides the sheet down behind the dock
  // exactly like a swipe or a tap outside, then collapses it. The hook's
  // requestClose lands in this ref below. `{ handover: true }` (AppShell, when
  // the dock is opening Survey in its place) lets the next panel take over in
  // place instead (useMobileSheetMotion, PANEL TO PANEL).
  const mobileSheetCloseRef = React.useRef(null);
  const closePanelSmoothly = useCallback((closeOptions) => {
    if (mobileMode && mobileSheetCloseRef.current) {
      mobileSheetCloseRef.current(closeOptions?.handover === true ? { handover: true } : undefined);
      return;
    }
    closePanel();
  }, [closePanel, mobileMode]);

  const handleMobileSpacesMetricsChange = useCallback(({ expandedPageRows = 0, contentHeight = null } = {}) => {
    setMobileSpacesPageRows(expandedPageRows);
    setMobileSpacesContentHeight(
      Number.isFinite(contentHeight) && contentHeight > 0 ? Math.ceil(contentHeight) : null
    );
  }, []);

  const togglePanel = useCallback((panelId, options = {}) => {
    if (!isCollapsed && activeTab === panelId) {
      closePanelSmoothly();
      return;
    }
    openPanel(panelId, options);
  }, [activeTab, closePanelSmoothly, isCollapsed, openPanel]);

  // Spaces chunk A (phone): Edit areas draws on the page, so the Spaces sheet
  // and its backdrop leave while the region tool is on (the backdrop swallowed
  // the first touch and every drag), and the sheet comes back - with the space
  // that was being edited still open - on Confirm / Cancel.
  const regionEditHidSheetRef = React.useRef(false);
  // Spaces chunk B: which spaces are open survives the panel closing (the
  // phone sheet unmounts SpacesPanel each time it closes).
  const spacesExpandedStoreRef = React.useRef(null);
  const [regionEditReturnSpaceId, setRegionEditReturnSpaceId] = useState(null);
  React.useEffect(() => {
    if (!mobileMode) return;
    const spacesSheetOpen = !isCollapsed && activeTab === 'spaces';
    if (isRegionSelectionActive) {
      if (spacesSheetOpen) {
        regionEditHidSheetRef.current = true;
        setRegionEditReturnSpaceId(activeSpaceId || null);
        closePanel();
      }
    } else if (regionEditHidSheetRef.current) {
      regionEditHidSheetRef.current = false;
      openPanel('spaces');
    }
    // Only the region tool turning on / off moves the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRegionSelectionActive, mobileMode]);

  useImperativeHandle(ref, () => ({
    openPanel,
    closePanel: closePanelSmoothly,
    togglePanel,
    openSearchPanel: ({ focus = true, select = true } = {}) => {
      openPanel('search', { focus, select });
    }
  }), [closePanelSmoothly, openPanel, togglePanel]);

  React.useEffect(() => {
    if (!mobileMode || typeof onPanelStateChange !== 'function') return;
    onPanelStateChange({ isOpen: !isCollapsed, activePanel: activeTab });
  }, [activeTab, isCollapsed, mobileMode, onPanelStateChange]);

  // 2026-04-25 (revised) — Survey is back in the top toolbar; this rail
  // owns the four navigation tabs only. The collaboration footer below the
  // tab content carries the sync status chip + live presence row instead.
  const tabs = [
    { id: 'pages', label: 'Pages', icon: 'pages' },
    { id: 'search', label: mobileMode ? 'Search' : 'Search text', icon: 'search' },
    { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmark' },
    { id: 'spaces', label: 'Spaces', icon: 'spaces' },
    ...(layersEnabled ? [{ id: 'layers', label: 'Layers', icon: 'layers' }] : []),
    ...(markLibraryEnabled ? [{ id: 'library', label: 'Library', icon: 'library' }] : []),
    ...(commentsOn ? [{ id: 'comments', label: 'Comments', icon: 'comment' }] : []),
    ...(markupListEnabled ? [{ id: 'markups', label: 'Annotations', icon: 'annotations' }] : []),
  ];

  const toggleHistoryPanel = useCallback(() => {
    // The stack's button leaves with the stack and the band's comes (and back):
    // focus goes with it.
    const hadFocus = document.activeElement?.closest?.('[data-rail-flip=history]');
    togglePanel('history');
    if (hadFocus) window.requestAnimationFrame(() => railRootRef.current?.querySelector('[data-rail-flip=history] button')?.focus({ preventScroll: true }));
  }, [togglePanel]);

  // The selection bar's Comment button, or a link to a comment, opens the
  // Comments panel on the tab in front (OPEN_MARK_COMMENTS_EVENT).
  const [commentsFocusRequest, setCommentsFocusRequest] = useState(null);
  React.useEffect(() => {
    if (!commentsOn || !tabActive || typeof window === 'undefined') return undefined;
    const onOpen = (event) => {
      const detail = event?.detail || {};
      if (detail.documentId && detail.documentId !== documentId) return;
      takePendingMarkCommentsFocus(documentId);
      openPanel('comments');
      setCommentsFocusRequest({ ...detail, at: Date.now() });
    };
    const pending = takePendingMarkCommentsFocus(documentId);
    if (pending) onOpen({ detail: pending });
    window.addEventListener(OPEN_MARK_COMMENTS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_MARK_COMMENTS_EVENT, onOpen);
  }, [commentsOn, tabActive, documentId, openPanel]);

  // Phase F (motion & feel): finger-follow drag + velocity dismiss (dy>82 or
  // vy>0.65) + spring-back + slide-down exit, replacing the old flat 48px
  // touchend delta. Demo SurveySetupSheet.tsx:51-96 / inv-demo §17.
  const mobileStandalonePanel = mobileMode && activeTab === 'spaces'
    ? { label: 'Spaces', icon: 'spaces' }
    : mobileMode && activeTab === 'history'
      ? { label: 'History', icon: 'history' }
      : null;
  // PASS 7 (2026-09-21, DESIGN-SYSTEM.md "Phone bottom panels"): the browse
  // panels are the ones with content that can run long, so they are the ones
  // that can be pulled taller: Pages, Search and Bookmarks (the hub tray) and
  // Spaces. Each opens at Standard and has one taller height, Full (owner
  // 2026-10-01: two heights, "the small one and the big one"): a pull up goes
  // there, a pull down comes back. History (a long feed since option A,
  // 2026-09-28) opts in too.
  // 2026-09-17: the hook also owns the slide-UP entrance (the CSS keyframe that
  // used to do it fought this transform), so it needs the sheet's open state —
  // this element stays mounted and only toggles .is-collapsed.
  // RULED 2026-09-28 owner: History option A — History is a long feed now,
  // so it can be pulled taller like the other browse panels.
  const browsePanel = mobileMode;
  const {
    motionStyle: sheetMotionStyle,
    backdropStyle: sheetBackdropStyle,
    sheetProps,
    requestClose: requestSheetClose,
    fullscreen: sheetFullscreen,
  } = useMobileSheetMotion(closePanel, {
      expandable: browsePanel,
      open: mobileMode && !isCollapsed,
      // Owner 2026-10-01: a dock switch between the hub, Spaces and History
      // keeps the sheet up and fades the new panel in. The hub's own three
      // tabs are one panel here, so flipping them inside the sheet stays as
      // it was.
      contentKey: activeTab === 'spaces' || activeTab === 'history' ? activeTab : 'hub',
    });
  mobileSheetCloseRef.current = mobileMode ? requestSheetClose : null;
  // KAL-66 / KAL-460: with its dimmed backdrop up (every tab but History,
  // which leaves the page live) the phone sheet is modal - focus goes in, Tab
  // stays in, Escape slides it away, and focus comes back after.
  const sheetFocusRef = useSheetFocus(
    mobileMode && !isCollapsed && activeTab !== 'history',
    requestSheetClose,
    sheetProps.ref,
  );
  // The phone hub's five named tabs (KAL-1064; Spaces has its own dock button).
  // Comments is a second list inside Annotations, and saved marks sit under
  // Saved in the Stamp drawer, so neither takes a tab here.
  const annotationViews = ANNOTATION_VIEWS.filter((id) => (id === 'comments' ? commentsOn : markupListEnabled));
  const annotationsTabOpen = ANNOTATION_VIEWS.includes(activeTab);
  const expandedNavigationTabs = [
    ...tabs.filter((tab) => tab.id !== 'spaces' && !ANNOTATION_VIEWS.includes(tab.id) && (tab.id !== 'library' || !savedInStamp)),
    ...(annotationViews.length ? [{ id: 'annotations', label: 'Annotations', icon: 'annotations' }] : []),
  ];
  const hubTabIds = expandedNavigationTabs.map((tab) => tab.id);
  const openHubTabId = annotationsTabOpen ? 'annotations' : activeTab;
  // The list slides in from the pressed side (tabSlide.js), so it starts in
  // the press, before the tab changes.
  const openHubTab = (id) => {
    if (id === openHubTabId) return;
    slideTab(hubPanelBodyRef.current, tabDirection(hubTabIds, openHubTabId, id));
    setActiveTab(id === 'annotations'
      ? (annotationViews.includes(lastAnnotationViewRef.current) ? lastAnnotationViewRef.current : annotationViews[0])
      : id);
  };
  const openAnnotationView = (id) => {
    slideTab(hubPanelBodyRef.current, tabDirection(annotationViews, activeTab, id));
    setActiveTab(id);
  };
  // RULED CHANGE 2026-09-21 (pass 7 / DESIGN-SYSTEM.md "Standard is the starting
  // height for every current phone panel"): ONE height for every tab, and it is
  // the shared Standard token. This supersedes every per-tab number that used to
  // live here — Pages/Search/Bookmarks 310, Version history 264, and Spaces
  // measured off its own rows — each of which made the tray a different size
  // depending on which panel was in it. Every panel inside is flex:1, so the one
  // height simply lets each fill the tray and its empty state centre itself (see
  // .mobile-bookmark-empty / .mobile-search-empty). A long list is what the
  // Full height above is for.
  const MOBILE_PANEL_STANDARD = 'var(--mobile-panel-standard)';
  // The open panel's frame: a column beside the desktop rail (owner
  // 2026-10-07, Drawboard rail); none on the phone, where the hub tabs and the
  // panel are the sheet's own children.
  const PanelFrame = mobileMode ? React.Fragment : 'div';
  const panelFrameProps = mobileMode ? {} : {
    // While it fades out after closing it is no longer the tabs' panel.
    id: isCollapsed ? undefined : 'left-rail-panel',
    role: isCollapsed ? undefined : 'region',
    'aria-label': isCollapsed ? undefined : PANEL_TITLES[activeTab],
    'aria-hidden': isCollapsed ? 'true' : undefined,
    // Chunk D (owner 2026-10-13, Drawboard audit): the panel slides out from
    // under the rail as it opens and back under it as it closes - a transform
    // only (200ms, styles.css .left-rail__panel; none under reduced motion),
    // so the page under it is never laid out again mid-slide.
    className: `left-rail__panel${isCollapsed ? ' is-leaving' : ''}`,
    style: {
      position: 'relative',
      pointerEvents: isCollapsed ? 'none' : 'auto',
      width: 'var(--left-panel-w)',
      flex: '0 0 var(--left-panel-w)',
      minWidth: 0,
      display: 'flex',
      flexDirection: 'column',
      background: 'var(--panel-bg)',
      // The hairline between the rail and the panel is the rail column's own
      // right edge (it stays when the panel slides away under it).
      // Owner 2026-10-07 (rail headers round): "they should have a border on
      // the inside, where the canvas is. The right rail seems to have it, but
      // the left rail does not." The rail's own right edge sat under this
      // panel, so the panel draws the canvas-side hairline itself - the same
      // 1px var(--border) the Survey panel draws on its canvas side.
      borderRight: '1px solid var(--border)',
      boxSizing: 'border-box',
    },
  };

  const MainFrame = mobileMode ? React.Fragment : 'div';
  const mainFrameProps = mobileMode ? {} : {
    className: 'left-rail__main',
    style: {
      flex: '1 1 auto',
      minHeight: 0,
      display: 'flex',
      flexDirection: 'row',
    },
  };
  // Dev only: `?fakePeers=N` fills the presence row with N fake people
  // (presenceIdentity.js) and shows the footer without cloud sync.
  // Your picture is always here when you are signed in, with or without cloud
  // sync: it is the document's only way to Settings and Sign out (KAL-999).
  const showFooter = !mobileMode && (cloudSyncEnabled || footerPresence.fake || Boolean(accountUser));
  const syncFooter = cloudSyncEnabled || footerPresence.fake;
  // A second face makes the rail's foot taller: RailFootFlip glides it there.
  const hasCompany = presencePeopleRows(footerPresence.presence, { currentUserId: footerPresence.currentUserId || accountUser?.id }).length > 1;
  const accountMenu = accountUser ? (face, people) => (
    <div className="survey-hub doc-account-menu">
      <ProfileMenu showShortcuts face={face} people={people} sideways={isCollapsed} />
    </div>
  ) : null;

  return (
    <>
    {/* w64 (owner 2026-09-29): with History open, tapping a mark on the page
        shows that mark's history, so the History sheet leaves the page
        above it live (no dim, no tap-to-close cover — like a Maps sheet).
        It closes with a swipe down anywhere on it (owner 2026-09-30: no
        close X on a phone sheet). */}
    {mobileMode && !isCollapsed && activeTab !== 'history' && (
      <button
        type="button"
        className="mobile-pdf-sheet-backdrop"
        aria-label="Close document panel"
        onClick={requestSheetClose}
        style={sheetBackdropStyle}
      />
    )}
    <div
      // Text search centres a picked match in the part of the PDF you can see,
      // so the open panel marks itself as covering the viewer: a side panel on
      // desktop, a bottom sheet on the phone (see utils/searchMatchNavigation).
      // Desktop: while the panel is laid out (open, or still sliding closed);
      // with panelLeavesAtOnce, only while it is open.
      data-viewer-occluder={mobileMode ? (isCollapsed ? undefined : 'sheet') : ((panelLeavesAtOnce ? !isCollapsed : layoutOpen) ? 'side' : undefined)}
      // Phone: swipe down anywhere on the sheet + the keyboard lift (owner
      // 2026-09-30, see useMobileSheetMotion). The ref is set after the
      // spread below (sheetFocusRef also feeds the sheet motion's ref).
      {...(mobileMode ? sheetProps : null)}
      ref={mobileMode ? sheetFocusRef : setDesktopRailRoot}
      tabIndex={mobileMode && !isCollapsed ? -1 : undefined}
      // KAL-66: on the phone this bottom sheet is a named region (VoiceOver
      // reads "Pages", "Spaces"...). Not role="dialog": several viewer key
      // and press rules treat [role="dialog"] as "a modal owns this" (the
      // History tab leaves the page live). The desktop rail has its own
      // region inside.
      role={mobileMode && !isCollapsed ? 'region' : undefined}
      aria-label={mobileMode && !isCollapsed ? PANEL_TITLES[activeTab] : undefined}
      className={`${mobileMode ? 'mobile-pdf-sheet ' : 'left-rail '}${mobileMode && sheetFullscreen ? 'is-fullscreen ' : ''}${isCollapsed ? 'is-collapsed' : ''}`} style={{
      // The two heights (owner 2026-10-01: "the small one and the big one").
      // Full has to be written here, not only from the stylesheet: this inline
      // custom property always wins over a non-important rule.
      '--mobile-sheet-height': mobileMode
        ? (sheetFullscreen ? 'var(--mobile-panel-full)' : MOBILE_PANEL_STANDARD)
        : undefined,
      // Desktop (owner 2026-10-07, Drawboard rail): the 48px icon column, plus
      // the open panel beside it (one fixed width, 2026-10-14). The width
      // changes once as a panel opens and once after it has slid closed -
      // never per frame.
      '--left-panel-w': mobileMode ? undefined : `${panelWidth}px`,
      width: mobileMode
        ? (isCollapsed ? '0px' : '100%')
        : (layoutOpen ? `calc(${LEFT_RAIL_W}px + var(--left-panel-w))` : `${LEFT_RAIL_W}px`),
      height: '100%',
      // Desktop: the rail column, the panel and the footer paint themselves;
      // the frame is see-through and takes no presses, so the strip a closing
      // panel has already slid out of shows (and passes clicks to) the page.
      background: mobileMode ? 'var(--panel-bg)' : 'transparent',
      pointerEvents: mobileMode ? undefined : 'none',
      borderRight: 'none',
      display: 'flex',
      // Desktop (owner 2026-10-07, rail headers round): the rail and its
      // panel side by side, and - while a panel is open - the one-row
      // collaboration footer across both under them.
      flexDirection: 'column',
      // Phone: every height change (detents, the keyboard) is the sheet
      // hook's resize glide now (2026-10-01), so no CSS height leg here - a
      // second engine on the same property would fight it.
      // Desktop (Chunk D): no width tween - the panel slides by transform.
      transition: 'none',
      flexShrink: 0,
      // Phase F: finger-follow / spring-back / slide-down exit (mobile only).
      ...(mobileMode ? sheetMotionStyle : null)
    }}>
      {!mobileMode && (
        <RailFootFlip watch={isCollapsed} also={`${showPinnedToolsInRail} ${hasCompany}`} enabled={tabActive !== false} rootRef={railRootRef} railWidth={LEFT_RAIL_W} />
      )}
      {/* Phone: the sheet's grab handle - a swipe down anywhere closes it, as
          does a tap outside or its dock button again. Owner 2026-10-07: the
          invisible "Collapse sidebar" chevron that used to fill this row is
          gone (no collapse arrow anywhere), and so is the line it drew under the
          handle: no other sheet has one, and Drawboard has none. */}
      {mobileMode && (
        <div className="mobile-pdf-sheet__handle" aria-hidden="true" />
      )}

      {/* Desktop: the rail itself - always on screen. Owner 2026-10-07
          ("get rid of the collapse sidebar row and arrow entirely ... if they
          want to go to it, they just click on one of the tabs"), copied from
          Drawboard (scratchpad railDrawboard/DRAWBOARD-SIDEBAR.md): a tab
          opens its panel, the open tab pressed again closes it, another tab
          swaps the panel in place. The tabs start at the top of the rail, where
          the collapse row used to be. */}
      {/* Desktop: the icon column and the open panel, side by side. Phone: no
          wrapper - the sheet's children stay as they were. */}
      <MainFrame {...mainFrameProps}>
      {!mobileMode && (
        <div className="left-rail__column" style={{
          width: `${LEFT_RAIL_W}px`,
          flex: `0 0 ${LEFT_RAIL_W}px`,
          minWidth: 0,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--panel-bg)',
          // The rail's edge: beside the page when no panel is open, between
          // the rail and the panel when one is.
          borderRight: '1px solid var(--border)',
          pointerEvents: 'auto',
          // Above the panel, which slides out from under it.
          position: 'relative',
          zIndex: 1
        }}>
        <div data-chrome-rail="true" role="toolbar" aria-label="Document panels" aria-orientation="vertical" style={{
          display: 'flex',
          flexDirection: 'column',
          padding: '8px',
          gap: '4px',
          background: 'var(--panel-bg)',
          position: 'relative',
          // 2026-04-25 — flex:1 lets the collaboration footer at the bottom
          // sit at the actual bottom of the rail instead of stacking right
          // below the last icon.
          flex: 1
        }}>
          {tabs.concat(
            typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.()
              ? [{ id: '__savelog', label: 'Save log', icon: 'infoCircle' }]
              : []
          ).map(tab => {
            // KAL-65: the shared instant tooltip, to the right of the rail.
            const tabTip = tip(tab.label, 'right');
            const isOpenTab = !isCollapsed && activeTab === tab.id;
            const isPanelTab = tab.id !== '__savelog';
            return (
            <div
              key={tab.id}
              style={{
                position: 'relative'
              }}
            >
              <button
                type="button"
                {...tabTip}
                aria-label={tab.label}
                // A tab is a disclosure for its panel: it says whether its
                // panel is the one showing.
                aria-expanded={isPanelTab ? isOpenTab : undefined}
                // It opens a panel, so it works at once while you type (R3,
                // docs/DISMISS-RULES.md): the press ends the typing too.
                data-dismiss-opener="true"
                aria-controls={isOpenTab ? 'left-rail-panel' : undefined}
                // The open tab is marked like an armed tool - gold glyph, no
                // plate (src/styles/states.css section 5).
                className={`chrome-icon-btn${isOpenTab ? ' is-active' : ''}`}
                onClick={() => {
                  if (tab.id === '__savelog') {
                    // UX 2026-04-22: Save Log fires its banner without
                    // switching panels.
                    const buf = window.__consoleLogBuffer;
                    const consoleText = Array.isArray(buf) && buf.length > 0
                      ? buf.join('\n')
                      : '(no console output captured)';
                    window.dispatchEvent(new CustomEvent('save-log-banner-start', {
                      detail: { consoleText }
                    }));
                    return;
                  }
                  togglePanel(tab.id);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: isOpenTab ? 'var(--accent)' : 'var(--text-2)',
                  borderRadius: 'var(--chrome-radius, 6px)',
                  // UX 2026-09-16 (desktop sizing pass): a 40px tab around the
                  // shared 18px chrome glyph, padding split so the glyph fits.
                  padding: 'var(--rail-tab-pad-y, 11px) 6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: '28px',
                  minHeight: '28px',
                  width: '100%'
                }}
              >
                {/* UX 2026-09-22 (desktop critic round): ONE grey for a
                    resting chrome icon, and it is --text-2 - the left rail,
                    the right rail and the top bar are one tier of chrome. Gold
                    marks the open one. */}
                <Icon
                  name={tab.icon}
                  size={RAIL_GLYPH}
                  color="currentColor"
                  style={{ width: `${RAIL_GLYPH}px`, height: `${RAIL_GLYPH}px`, flexShrink: 0 }}
                />
              </button>
            </div>
            );
          })}
        </div>

        {/* KAL-444: the way into the keyboard shortcuts sheet for someone who
            does not know its key yet. Drawboard keeps help at the foot of its
            left rail; here it sits at the foot of the tabs, above the
            collaboration footer, outside the "Document panels" toolbar since
            it opens a sheet, not a panel. The tooltip carries the key ("?"),
            the same "name  key" chip the tool buttons use, so one visit is
            enough to learn it. */}
        {/* With a panel open the footer below is one row, not a stack: the rail
            keeps the stack's room (RailFootFlip), so these buttons hold still. */}
        <div data-chrome-rail="true" style={{ padding: `0 8px ${showFooter && !isCollapsed ? `calc(8px + var(--rail-foot-hold, ${documentId ? RAIL_FOOT_KEEPS : RAIL_FOOT_KEEPS_NO_HISTORY}px))` : '8px'}`, background: 'var(--panel-bg)' }}>
          {/* First, on top: the foot stands on the rail's end, so the others
              hold still when it comes and goes. */}
          {showPinnedToolsInRail && (
            <button
              type="button"
              {...tip('Show pinned tools', 'right')}
              aria-label="Show pinned tools"
              data-pinned-tools-show="rail"
              data-rail-flip="pins"
              className="chrome-icon-btn"
              onClick={() => getPinnedToolsStore().setVisible(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-2)',
                borderRadius: 'var(--chrome-radius, 6px)',
                padding: 'var(--rail-tab-pad-y, 11px) 6px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: '28px',
                minHeight: '28px',
                width: '100%'
              }}
            >
              <PinIcon size={RAIL_GLYPH} />
            </button>
          )}
          {/* Nightly 'toolbar-settings' (Drawboard VT-33): Show/hide
              toolbars, above the shortcuts button like Drawboard's. */}
          {toolbarSettingsOn && (
            <ToolbarsMenu
              pinnedToolsOn={pinnedToolsOn}
              panelState={{ open: !isCollapsed, panel: activeTab }}
              onApplyPanel={(next) => (next.open ? openPanel(next.panel, { focus: false }) : closePanel())}
              renderButton={({ open, ref, onClick, on }) => (
                <button
                  ref={ref}
                  type="button"
                  {...tip(open ? undefined : 'Show or hide toolbars', 'right')}
                  aria-label="Toolbars"
                  aria-haspopup="dialog"
                  aria-expanded={open}
                  data-toolbars-toggle="true"
                  data-rail-flip="toolbars"
                  className="chrome-icon-btn"
                  onClick={onClick}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: on || open ? 'var(--text-1)' : 'var(--text-2)',
                    borderRadius: 'var(--chrome-radius, 6px)',
                    padding: 'var(--rail-tab-pad-y, 11px) 6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minWidth: '28px',
                    minHeight: '28px',
                    width: '100%'
                  }}
                >
                  <ToolbarsGlyph size={RAIL_GLYPH} />
                </button>
              )}
            />
          )}
          <button
            type="button"
            {...tip('Keyboard shortcuts  ?', 'right')}
            aria-label="Keyboard shortcuts"
            aria-haspopup="dialog"
            data-rail-flip="shortcuts"
            className="chrome-icon-btn"
            onClick={openKeyboardShortcuts}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-2)',
              borderRadius: 'var(--chrome-radius, 6px)',
              padding: 'var(--rail-tab-pad-y, 11px) 6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: '28px',
              minHeight: '28px',
              width: '100%'
            }}
          >
            <Icon
              name="keyboard"
              size={RAIL_GLYPH}
              color="currentColor"
              style={{ width: `${RAIL_GLYPH}px`, height: `${RAIL_GLYPH}px`, flexShrink: 0 }}
            />
          </button>
        </div>
        {/* 2026-04-25 — Collaboration footer (sync chip, History, presence)
            anchored at the bottom of the rail. Lives here so it stays on
            screen for every page. Hidden entirely when cloud sync is disabled
            (free tier or no PDF). This is the vertical stack while no panel
            is open; with a panel open the footer is the one-row band across
            the rail and the panel (below, owner 2026-10-07 rail headers). */}
        {showFooter && isCollapsed && (
          <div data-chrome-rail="true" data-presence-footer="collapsed" style={{
            position: 'relative',
            borderTop: '1px solid transparent',
            // 8 under your picture, as in the band: it keeps its spot as a panel opens.
            padding: '10px 6px 8px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
            background: 'var(--panel-bg)'
          }}>
            {/* The line over the foot, apart so it glides with the buttons. */}
            <span data-rail-flip="line" aria-hidden="true" style={{ position: 'absolute', top: '-1px', left: 0, right: 0, height: '1px', background: 'var(--border)' }} />
            {/* Owner 2026-12-08: no sync chip of its own. Your picture's
                dot below carries the save state (PresenceAvatars ownBadge). */}
            {documentId && (
              <span data-rail-flip="history" style={{ display: 'inline-flex' }}>
                <HistoryButton isActive={false} onClick={toggleHistoryPanel} />
              </span>
            )}
            <span data-rail-flip="presence" style={{ display: 'inline-flex' }}>
              <PresenceAvatars
                presence={footerPresence.presence}
                currentUserId={footerPresence.currentUserId || accountUser?.id}
                currentUserEmail={footerPresence.currentUserEmail || accountUser?.email}
                currentUserDisplayName={footerPresence.currentUserDisplayName || (accountUser === GUEST_FACE ? GUEST_FACE.name : null)}
                enabled
                compact
                accountMenu={accountMenu}
                ownBadge={syncFooter && (
                  <SyncStatusChip
                    status={cloudSyncStatus}
                    queueSize={cloudSyncQueueSize}
                    enabled
                    badge
                    badgeSide="right"
                    onRetry={cloudSyncOnRetry}
                  />
                )}
                ownBadgeRow={syncFooter && (
                  <SyncStatusChip
                    status={cloudSyncStatus}
                    queueSize={cloudSyncQueueSize}
                    enabled
                    listRow
                    onRetry={cloudSyncOnRetry}
                  />
                )}
              />
            </span>
          </div>
        )}
        </div>
      )}

      {(!isCollapsed || (!mobileMode && panelLeaving)) && (
        // Desktop: the open panel, a column beside the rail. Phone: no frame -
        // the hub tabs and the panel stay the sheet's own children, which its
        // panel-to-panel fade animates one by one (mobilePdfViewer.css).
        <PanelFrame {...panelFrameProps}>
          {/* Desktop: the open panel says what it is, where Drawboard puts its
              panel title ("Pages", "Search"...); the rail's gold tab is the
              other half of that answer. The same 40px band as the Survey
              panel's header on the right. */}
          {/* Owner 2026-10-07 (rail headers round): the title row is exactly
              the sub-toolbar's height (--chrome-bar-h, styles.css), and reads
              [title + the panel's actions] ... [close]. */}
          {!mobileMode && (
            <div className="left-rail__head">
              <h2 className="left-rail__title">{PANEL_TITLES[activeTab]}</h2>
              <div ref={setBookmarksHeadHost} className="left-rail__head-actions" hidden={activeTab !== 'bookmarks'} />
              <div ref={setSpacesHeadHost} className="left-rail__head-actions" hidden={activeTab !== 'spaces'} />
              <div ref={setCommentsHeadHost} className="left-rail__head-actions" hidden={activeTab !== 'comments'} />
              <div ref={setLayersHeadHost} className="left-rail__head-actions" hidden={activeTab !== 'layers'} />
              <div ref={setLibraryHeadHost} className="left-rail__head-actions" hidden={activeTab !== 'library'} />
              <div ref={setHistoryHeadHost} className="left-rail__head-actions left-rail__head-actions--grow" hidden={activeTab !== 'history'} />
              <span className="left-rail__head-fill" aria-hidden="true" />
              <SectionIconButton
                icon="close"
                className="left-rail__close"
                data-rail-panel-close=""
                label={`Close ${PANEL_TITLES[activeTab]}`}
                tooltip="Close"
                // Exactly the open tab pressed again (owner: "an exit button to
                // close out the window"). From the keyboard, focus goes back to
                // that tab, since this button leaves with the panel.
                onClick={(event) => {
                  const fromKeyboard = event.detail === 0;
                  const tabLabel = activeTab === 'search' ? 'Search text' : PANEL_TITLES[activeTab];
                  const railEl = event.currentTarget.closest('.left-rail');
                  togglePanel(activeTab);
                  if (fromKeyboard) {
                    window.requestAnimationFrame(() => {
                      railEl?.querySelector(`.left-rail__column button[aria-label="${tabLabel}"]`)?.focus();
                    });
                  }
                }}
              />
            </div>
          )}
          {/* Owner 2026-09-30: no close X on a phone sheet. History closes with
              a swipe down (anywhere on it); it has no tap-outside cover, so a
              tap on the page still picks a mark (w64). */}
          {/* Phone: the hub's tab row (Pages / Search / Bookmarks). Desktop has
              no tab row any more - the rail beside the panel is the tabs
              (owner 2026-10-07). */}
          {(!mobileMode || mobileStandalonePanel) ? null : (
          <div className="mobile-pdf-hub-tabs phone-tab-line" style={{
            '--tab-count': expandedNavigationTabs.length,
            '--tab-at': Math.max(0, hubTabIds.indexOf(openHubTabId)),
            display: 'flex',
            borderBottom: '1px solid var(--border)',
            background: 'var(--panel-bg)',
            overflow: 'hidden',
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
            width: '100%',
            boxSizing: 'border-box'
          }}>
            {expandedNavigationTabs.map(tab => {
              const isActive = tab.id === 'annotations' ? annotationsTabOpen : activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`mobile-pdf-hub-tab${isActive ? ' is-active' : ''}`}
                  {...tip(tab.label, 'below')}
                  aria-label={tab.label}
                  aria-pressed={isActive}
                  onClick={() => openHubTab(tab.id)}
                  style={{
                    flex: '1 1 0',
                    minWidth: 0,
                    maxWidth: 'none',
                    padding: '10px 2px',
                    background: isActive ? 'var(--surface-2)' : 'transparent',
                    border: 'none',
                    borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
                    boxSizing: 'border-box',
                    overflow: 'hidden',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    color: isActive ? 'var(--text-1)' : 'var(--text-2)',
                    fontWeight: isActive ? '500' : '400',
                    fontFamily: FONT_FAMILY,
                    transition: 'var(--state-all, all 0.15s ease)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <Icon
                    name={tab.icon}
                    size={22}
                    color={isActive ? 'var(--accent)' : 'var(--text-2)'}
                  />
                  <span style={{
                    maxWidth: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap'
                  }}>{tab.label}</span>
                </button>
              );
            })}
            {/* Owner 2026-09-30: the row holds only the tabs; the sheet
                closes by a tap outside it or a swipe down. */}
          </div>
          )}
          {mobileMode && annotationsTabOpen && annotationViews.length > 1 && (
            <div className="mobile-pdf-hub-views">
              <SheetSegmented
                kind="tab"
                ariaLabel="Annotations"
                value={activeTab}
                options={annotationViews.map((id) => ({
                  value: id,
                  label: (
                    <>
                      {id === 'comments' ? 'Comments' : 'Marks'}
                      {annotationCounts[id] > 0 && <span className="mobile-pdf-hub-views__count">{annotationCounts[id]}</span>}
                    </>
                  ),
                }))}
                onChange={openAnnotationView}
              />
            </div>
          )}

          {/* Panel Content */}
          {/* The desktop panel's arrival (fade + 6px slide from the rail) is
              on the frame above, so the title and the body move together. */}
          <div ref={hubPanelBodyRef} style={{
            flex: 1,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--panel-bg)'
          }}>
            {/* Persistence: Keep all panels mounted but hide inactive ones using display: none */}

            {/* Pages Panel */}
            <div style={{ display: activeTab === 'pages' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              <PagesPanel
                pdfDoc={pdfDoc}
                annotationsByPage={pageMarksByPage || annotationsByPage}
                isActive={activeTab === 'pages' && !isCollapsed}
                numPages={numPages}
                pageNum={pageNum}
                onNavigateToPage={onNavigateToPage}
                onDuplicatePage={canEditPages ? onDuplicatePage : undefined}
                onInsertBlankPage={canEditPages ? onInsertBlankPage : undefined}
                onInsertSizedPage={canEditPages ? onInsertSizedPage : undefined}
                onInsertTemplatePage={canEditPages ? onInsertTemplatePage : undefined}
                onDeletePage={canEditPages ? onDeletePage : undefined}
                onCutPage={canEditPages ? onCutPage : undefined}
                onCopyPage={onCopyPage}
                onPastePage={canEditPages ? onPastePage : undefined}
                clipboardPage={clipboardPage}
                clipboardType={clipboardType}
                onRotatePage={canEditPages ? onRotatePage : undefined}
                onMirrorPage={canEditPages ? onMirrorPage : undefined}
                onResetPage={canEditPages ? onResetPage : undefined}
                onReorderPages={canEditPages ? onReorderPages : undefined}
                pageTransformations={pageTransformations}
                pageLocations={pageLocations}
                getThumbnail={getThumbnail}
                shouldShowPage={shouldShowPage}
                activeSpacePages={activeSpacePages}
                scale={scale}
                tabId={tabId}
                onPageDragStart={onPageDrop ? () => { } : undefined}
                mobileMode={mobileMode}
              />
            </div>

            {/* Search Panel — deferred until Search is opened (#1819) so opening
                Pages/Layers never eagerly loads the Search chunk. */}
            {(searchPanelMounted || activeTab === 'search') && (
              <div style={{ display: activeTab === 'search' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                <SidebarPanelErrorBoundary label="Search">
                  <Suspense fallback={null}>
                    <SearchTextPanel
                      pdfDoc={pdfDoc}
                      pdfDocumentKey={pdfDocumentKey}
                      numPages={numPages}
                      onNavigateToPage={onNavigateToPage}
                      onNavigateToMatch={onNavigateToMatch}
                      onFindTextMatches={onFindTextMatches}
                      onClearTextSearch={onClearTextSearch}
                      searchResults={searchResults}
                      currentMatchIndex={currentMatchIndex}
                      onSearchResultsChange={onSearchResultsChange}
                      onCurrentMatchIndexChange={onCurrentMatchIndexChange}
                      isActive={activeTab === 'search'}
                      focusRequestToken={isCollapsed ? 0 : searchFocusRequestToken}
                      selectOnFocus={searchSelectOnFocus}
                      mobileMode={mobileMode}
                      onRequestSheetClose={mobileMode ? requestSheetClose : undefined}
                    />
                  </Suspense>
                </SidebarPanelErrorBoundary>
              </div>
            )}

            {layersEnabled && (
              <div style={{ display: activeTab === 'layers' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                <LayersPanel
                  layerState={layerState}
                  activeLayerId={activeLayerId}
                  onLayersChange={onLayersChange}
                  onActiveLayerChange={onActiveLayerChange}
                  readOnly={!canEditLayers}
                  headActionsHost={mobileMode ? null : layersHeadHost}
                  phone={mobileMode}
                />
              </div>
            )}

            {markLibraryEnabled && activeTab === 'library' && (
              <div style={{ display: 'flex', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                <SidebarPanelErrorBoundary label="Mark library">
                  <Suspense fallback={null}>
                    <MarkLibraryPanel phone={mobileMode} isActive={!isCollapsed} headActionsHost={mobileMode ? null : libraryHeadHost} onPlaced={mobileMode ? () => closePanelSmoothly() : undefined} />
                  </Suspense>
                </SidebarPanelErrorBoundary>
              </div>
            )}

            {commentsOn && (
              <div style={{ display: activeTab === 'comments' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                <CommentsPanel
                  documentId={documentId}
                  user={user}
                  isActive={activeTab === 'comments' && !isCollapsed}
                  pageNum={pageNum}
                  canWrite={canWriteComments ?? canEditLayers}
                  locateHistoryMark={locateHistoryMark}
                  focusHistoryMark={focusHistoryMark}
                  selectHistoryMark={selectHistoryMark}
                  onNavigateToPage={onNavigateToPage}
                  focusRequest={commentsFocusRequest}
                  headActionsHost={mobileMode ? null : commentsHeadHost}
                  onCount={mobileMode ? countComments : undefined}
                  onRequestSheetClose={mobileMode ? requestSheetClose : undefined}
                />
              </div>
            )}

            {markupListEnabled && (
              <div style={{ display: activeTab === 'markups' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                <MarkupsPanel
                  annotationsByPage={annotationsByPage}
                  surveyMarkerCount={surveyMarkerCount}
                  layerState={layersEnabled ? layerState : null}
                  showSurveyPanel={showSurveyPanel}
                  selectedModuleId={selectedModuleId}
                  viewerId={isDeviceDocumentId(documentId) ? DEVICE_ACTOR_ID : (currentUserId || user?.id || null)}
                  documentId={documentId}
                  documentName={pdfDisplayName}
                  isActive={activeTab === 'markups' && !isCollapsed}
                  onOpenMark={onOpenMarkup}
                  counting={mobileMode && annotationsTabOpen && !isCollapsed}
                  onCount={mobileMode ? countMarks : undefined}
                  onRequestSheetClose={mobileMode ? requestSheetClose : undefined}
                />
              </div>
            )}

            {/* Bookmarks Panel */}
            <div style={{ display: activeTab === 'bookmarks' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              <BookmarksPanel
                bookmarks={bookmarks}
                onBookmarkCreate={onBookmarkCreate}
                onBookmarkUpdate={onBookmarkUpdate}
                onBookmarkDelete={onBookmarkDelete}
                onNavigateToPage={onNavigateToPage}
                pageNum={pageNum}
                numPages={numPages}
                mobileMode={mobileMode}
                isActive={activeTab === 'bookmarks' && !isCollapsed}
                draftKey={pdfDocumentKey}
                headActionsHost={mobileMode ? null : bookmarksHeadHost}
              />
            </div>

            {/* Spaces Panel */}
            <div style={{ display: activeTab === 'spaces' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              <SpacesPanel
                spaces={spaces}
                activeSpaceId={activeSpaceId}
                onSpaceCreate={onSpaceCreate}
                onSpaceUpdate={onSpaceUpdate}
                onSpaceDelete={onSpaceDelete}
                onSetActiveSpace={onSetActiveSpace}
                onExitSpaceMode={onExitSpaceMode}
                onRequestRegionEdit={onRequestRegionEdit}
                onCancelRegionEdit={onCancelRegionEdit}
                onSpaceAssignPages={onSpaceAssignPages}
                onSpaceRenamePage={onSpaceRenamePage}
                onSpaceRemovePage={onSpaceRemovePage}
                onSpaceTransferRegion={onSpaceTransferRegion}
                initiallyExpandedSpaceId={mobileMode ? regionEditReturnSpaceId : null}
                expandedSpacesStoreRef={spacesExpandedStoreRef}
                onNavigateToPage={onNavigateToSpacePage}
                onReorderSpaces={onReorderSpaces}
                onExportSpaceCSV={onExportSpaceCSV}
                onExportSpacePDF={onExportSpacePDF}
                isRegionSelectionActive={isRegionSelectionActive}
                regionSelectionPage={regionSelectionPage}
                numPages={numPages}
                features={features}
                canManageSpaces={canManageSpaces}
                getCanvasAnnotationVisibilityState={getCanvasAnnotationVisibilityState}
                onToggleCanvasAnnotations={onToggleCanvasAnnotations}
                getSurveyAnnotationVisibilityState={getSurveyAnnotationVisibilityState}
                onToggleSurveyAnnotations={onToggleSurveyAnnotations}
                externalSelectedSpaceId={selectedSpaceId}
                onToggleRegionOverlay={onToggleRegionOverlay}
                getRegionOverlayEnabled={getRegionOverlayEnabled}
                isRegionOverlayToggleEnabled={isRegionOverlayToggleEnabled}
                showSurveyPanel={showSurveyPanel}
                selectedModuleId={selectedModuleId}
                mobileMode={mobileMode}
                headActionsHost={mobileMode ? null : spacesHeadHost}
                mobilePanelVisible={mobileMode && activeTab === 'spaces' && !isCollapsed}
                onMobilePanelMetricsChange={handleMobileSpacesMetricsChange}
                // Spaces chunk B: the phone header's neutral "Done" (it took
                // over from the red "Exit Spaces / Regions" link): leaves
                // Spaces mode and closes the sheet.
                onExitSpacesAction={mobileMode ? () => {
                  onExitSpaceMode?.();
                  closePanelSmoothly();
                } : null}
              />
            </div>

            {/* Version History Panel */}
            <div style={{ display: activeTab === 'history' ? 'flex' : 'none', flex: 1, flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              {/* A file opened with no account is not on the server, which
                  is where History is kept: say so, with the way to get it
                  (KAL-658). */}
              {isDeviceDocumentId(documentId) && (
                <AccountNeededNote name="history">
                  History starts once this file is in an account. Until then, Undo and Redo step through your changes.
                </AccountNeededNote>
              )}
              <RevisionsPanel
                documentId={isDeviceDocumentId(documentId) ? null : documentId}
                user={user}
                embedded
                mobileMode={mobileMode}
                isActive={activeTab === 'history' && !isCollapsed}
                onNavigateToPage={onNavigateToPage}
                onRestoreHistoryActivity={onRestoreHistoryActivity}
                onCascadeRestoreRegion={onCascadeRestoreRegion}
                onRestoreHistoryContext={onRestoreHistoryContext}
                canRestore={canRestoreHistory}
                getHistoryMarkIndex={getHistoryMarkIndex}
                locateHistoryMark={locateHistoryMark}
                focusHistoryMark={focusHistoryMark}
                headActionsHost={mobileMode ? null : historyHeadHost}
              />
            </div>
          </div>
        </PanelFrame>
      )}
      </MainFrame>

      {/* Owner 2026-10-07 (rail headers round): "When the left rail is
          expanded, the user annotation history and syncing should still assume
          the horizontal position with a bar going across as a divider" - with
          a panel open the collaboration footer is the one-row band across the
          rail and the panel (owner 2026-09-23 layout: faces on the left, sync
          in the middle, History on the right), under a full-width hairline.
          Closed, it is the rail's vertical stack above. */}
      {/* Closing: the band leaves with the panel instead of in one frame. An
          empty copy lies over the panel's foot (negative margin: no room
          taken, so the rail's own stack is already at its resting place) and
          RailFootFlip sizes it and pulls it back to the rail's edge as the
          panel slides under the rail; sync, History and the faces glide out of
          it into the rail. */}
      {showFooter && isCollapsed && !mobileMode && panelLeaving && (
        <div data-presence-footer="leaving" aria-hidden="true" inert style={{
          display: 'none',
          flex: '0 0 auto',
          pointerEvents: 'none',
          borderTop: '1px solid var(--border)',
          background: 'var(--panel-bg)',
          position: 'relative',
          zIndex: 1,
        }} />
      )}
      {showFooter && !isCollapsed && (
        <div data-chrome-rail="true" data-presence-footer="expanded" style={{
          flex: '0 0 auto',
          pointerEvents: 'auto',
          borderTop: '1px solid var(--border)',
          // The picture stays where the closed rail has it (it sat 2px lower
          // with a panel open): same 8px foot, same left edge.
          padding: '8px 12px 8px 11.5px',
          display: 'grid',
          // The side columns never go narrower than what they hold, so the
          // faces never run under the sync pill; the pill's label trims.
          gridTemplateColumns: 'minmax(max-content, 1fr) minmax(max-content, 1fr)',
          alignItems: 'center',
          columnGap: '8px',
          background: 'var(--panel-bg)',
          position: 'relative',
          zIndex: 1
        }}>
          <div data-rail-flip="presence" style={{ justifySelf: 'start', minWidth: 0, display: 'flex', alignItems: 'center' }}>
            <PresenceAvatars
              presence={footerPresence.presence}
              currentUserId={footerPresence.currentUserId || accountUser?.id}
              currentUserEmail={footerPresence.currentUserEmail || accountUser?.email}
              currentUserDisplayName={footerPresence.currentUserDisplayName || (accountUser === GUEST_FACE ? GUEST_FACE.name : null)}
              enabled
              row
              accountMenu={accountMenu}
              ownBadge={syncFooter && (
                <SyncStatusChip
                  status={cloudSyncStatus}
                  queueSize={cloudSyncQueueSize}
                  enabled
                  badge
                  badgeSide="up"
                  onRetry={cloudSyncOnRetry}
                />
              )}
              ownBadgeRow={syncFooter && (
                <SyncStatusChip
                  status={cloudSyncStatus}
                  queueSize={cloudSyncQueueSize}
                  enabled
                  listRow
                  onRetry={cloudSyncOnRetry}
                />
              )}
            />
          </div>
          <div style={{ justifySelf: 'end', display: 'flex', alignItems: 'center' }}>
            {documentId && (
              <span data-rail-flip="history" style={{ display: 'inline-flex' }}>
                <HistoryButton round isActive={activeTab === 'history'} onClick={toggleHistoryPanel} />
              </span>
            )}
          </div>
        </div>
      )}

    </div>
    </>
  );
});

PDFSidebar.displayName = 'PDFSidebar';

export default PDFSidebar;
