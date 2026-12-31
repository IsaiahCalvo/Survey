import CloudBumpInput from './components/CloudBumpInput.jsx';
import CounterSeriesMenu, { counterSeriesMenuWidth } from './components/CounterSeriesMenu.jsx';
import { nextCounterSeriesLabel } from './utils/counterNumbering.js';
// AppShell — application root: tab management, auth/entity state, chrome host
// divs, the top-right zoom/page pill (reads bottomToolbarApi), and the router
// between Dashboard (home) and PDFViewer (open document).
//
// Extracted from App.jsx. Imports PDFViewer + shared module helpers from
// ./App (one-directional — App.jsx never imports AppShell, so no cycle).
// The entry point (main.jsx) and DevTestRoute import the default from here.
//
// AppShell RECEIVES the rail/toolbar handler bundles that PDFViewer publishes
// (setLeftRailApi / setRightRailApi / setBottomToolbarApi). The 2026-05-13
// identity-churn guard that prevents a max-update-depth render loop (compare
// next vs previous; treat function-only identity changes as "unchanged") lives
// in PDFViewer's publisher effects, not here — preserve that contract.
// (Note: CLAUDE.md still says the guard lives in AppShell; that line is stale.)

import { registerAgentDocumentOpener } from './agent/agentDocumentOpener.js';
import PageGridToggle, { PageGridGlyph } from './components/PageGridToggle';
import DarkPagesToggle, { DarkPagesGlyph } from './components/DarkPagesToggle';
import { applyDarkPages, loadDarkPages } from './utils/darkPages';
import { applyPageGrid, loadPageGrid } from './utils/pageGrid';
import { applyThinLines, ensureThinLinesFilters, loadThinLines } from './utils/thinLines';
import './styles/thinLines.css';
import './styles/darkPages.css';
import DocumentVersionsButton, { DocumentVersionsDialogs, useDocumentVersions } from './components/DocumentVersionsButton.jsx';
import { DOCUMENT_VERSIONS_CHANGED_EVENT, chainLinksAfter, isFileSuperseded, isFileUnreachable, openCopyInArchive, withChainLinks } from './services/documentVersionService.js';
import DriveSyncButton, { DriveSyncDialogs } from './components/DriveSyncButton.jsx';
import { useDriveSyncBack } from './hooks/useDriveSyncBack.js';
import OlderVersionBar from './components/OlderVersionBar.jsx';
import { requestMarkCommentsFocus } from './services/markCommentsFocus.js';
import { onDocumentLink, readDocumentLink, showDocumentPage } from './utils/documentLink.js';
import { archivedLinkWords, whereDocumentIs } from './utils/linkedDocument.js';
import { failureWords } from './utils/failureWords.js';
import { OPEN_VIEWER_SHARE_EVENT } from './utils/viewerShare.js';
import { OPEN_EXPORT_PDF_EVENT, PRINT_DOCUMENT_EVENT } from './utils/exportPdfModes.js';
import { printOnPhone } from './utils/printOnPhone.js';
import { shareMenuRows } from './utils/shareMenuRows.js';
import { surveyTemplateForShare } from './utils/surveyForShare.js';
import { surveyMemoryDocumentKey } from './utils/surveyLastTemplate.js';
import { askForSheetPanel } from './services/sheetPanelRequest.js';
import { driveIcon, drivePlace } from './utils/driveLinks.js';
import { PageGridMenu } from './components/PageGridSettings';
import { PaperOverlayGlyph, PaperOverlayMenu } from './components/PaperOverlayMenu.jsx';
import ViewStripMenu from './components/ViewStripMenu.jsx';
import { ThinLinesGlyph, ThinLinesMenu } from './components/ThinLinesMenu.jsx';
import { applyToolBarCompact, applyToolBarHidden, useToolBarCompact, useToolBarHidden } from './utils/toolBarVisibility';
import { cancelToolBarFold, foldToolBar } from './utils/toolBarFold.js';
import './styles/toolBarVisibility.css';
import RailFlyout from './components/RailFlyout.jsx';
import { setPageContinuous, setPageDirection, setPageSpreadMode, usePageContinuous, usePageDirection, usePageSpreadMode } from './utils/pageSpreadSetting.js';
import { GRID_COLUMN_CHOICES, isGridMode } from './utils/pageSpreads.js';
import { PinFilterMenu } from './components/pins/PinControls.jsx';
import MenuGlide from './components/MenuGlide.jsx';
import SnappingToggle, { SnappingGlyph, SnappingMenu, snappingLabel, useSnappingShortcut } from './components/SnappingToggle.jsx';
import Dashboard from './Dashboard';
import { createTabChromeCache } from './utils/tabChromeCache.js';
import { captureTabSource, isCurrentTabSource } from './utils/tabSourceIdentity.js';
import DocumentLockBanner from './components/DocumentLockBanner.jsx';
import Icon from './Icons';
import SurveyMarkerModeTools from './survey/SurveyMarkerModeTools.jsx';
import KeyboardShortcutsOverlay from './components/KeyboardShortcutsOverlay';
import SaveLogBanner from './components/SaveLogBanner';
import QuietLoading, { openingLabel } from './components/QuietLoading';
import ToastHost from './components/ToastHost';
import AnnotationSizeControl, { ANNOTATION_SIZE_PRESETS } from './components/AnnotationSizeControl';
import AnnotationDropdown from './components/AnnotationDropdown';
import TextAlignGrid, { TextAlignGlyph } from './components/TextAlignGrid.jsx';
import { textAlignButtonLabel } from './utils/textAlignGrid.js';
import { lastInputWasKeyboard } from './utils/keyboardModality.js';
import { StrokeSample } from './components/StrokeStyleCards';
import { QuickColourDots, QuickPaintSwatch } from './components/QuickStyleControls';
import { isPaintSelectionMixed } from './utils/paintSelectionMixed.js';
import BodyPortal from './components/BodyPortal.js';
import AnchoredPopover from './components/AnchoredPopover';
import { pickedMarkSpace } from './utils/markMenuPlacement.js';
import ExportMenu from './components/ExportMenu.jsx';
import ToolbarOverflowMenu from './components/ToolbarOverflowMenu';
import LoadoutOverflowMenu from './components/LoadoutOverflowMenu.jsx';
import useLoadoutOverflow from './hooks/useLoadoutOverflow.js';
import useResponsiveToolbar from './hooks/useResponsiveToolbar.js';
import usePhoneLayout from './hooks/usePhoneLayout.js';
import { hasTouchInput, isElectronApp } from './utils/layoutMode.js';
import useLoadoutTransition, { useDropInRow, useLeavingRow, useRowCrossfade } from './hooks/useLoadoutTransition.js';
import useSurveyRowExit from './hooks/useSurveyRowExit.js';
import { LOADOUT_MOTION } from './utils/loadoutTransition.js';
import { placeUnderOpenerAvoiding, slotDefinition, TEXT_ROW_CAPTION_ROOM, TEXT_ROW_PARTS, textRowLook, TIGHT_SPACING } from './utils/responsiveToolbar.js';
import { recentPressedControl, registerLightPopover } from './components/dismissRules.js';
import { COUNTER_SIZE_MAX, COUNTER_SIZE_MIN, ANNOTATION_WIDTH_DECIMALS } from './utils/annotationSize';
// The two document rails (PDFSidebar, SurveySpacesRail) load with the viewer,
// not with the home screen - see loadPDFViewerModule below. Their stylesheets
// stay here, in the same place in the cascade they always had.
import './surveyRailStyles.js';
import ActiveSpaceChip from './sidebar/ActiveSpaceChip';
import SurveyModeChip from './components/SurveyModeChip';
import MotionPresence from './components/MotionPresence.jsx';
import TabBar from './TabBar';
import { manageSelectionBlock, shareBlockReason } from './home/documentPermissions.js';
import { OPEN_SETTINGS_EVENT, setDocumentShown } from './home/openSettings.js';
import { RenameModal } from './home/BulkModals';
import { DOCUMENT_NAME_MAX } from './home/documentNameRules.js';
import { HubChromeContext } from './home/HubShell.jsx';
import { expectDocumentOverHome, setHomeCovered } from './home/rowsInTurn.js';
import { useConfirmDialog } from './components/dialogPrompts';
import { DISCARD_LOCAL_DRAFT_EVENT, FINISH_DRAFTS_EVENT, LOCAL_FILE_BEHIND_EVENT, MARKS_ONLY_IN_TAB_EVENT, RENAME_OPEN_DOCUMENT_EVENT, SAVE_LOCAL_FILES_EVENT, canRenameTab, closeConfirmFor, hasMarksOnlyInOpenTab, keepsMarksInSurvey, persistableDocumentId, pickActiveTabAfterClose, stripInSavedOrder, tabIdsForCloseAction, tabIdsToDiscardOnClose, unsavedLocalTabs } from './tabs/tabStrip.js';
import { useTabSession } from './tabs/useTabSession.js';
import { useVisitorDocument } from './tabs/useVisitorDocument.js';
import {
  MobilePdfViewerDock,
  MobilePdfViewerHeader,
  MobilePdfViewerToolRail,
} from './mobile/MobilePdfViewerChrome';
import { createKeyboardViewportController } from './mobile/keyboardViewport';
import { SheetPreview } from './mobile/MobileToolSheetControls';
import { toolStylePreview } from './utils/toolStylePreview.js';
import { getLineEndingDefaults, parsePickedLineEnds } from './utils/lineEndingDefaults.js';
import { ARROWHEAD_MENU_ORDER, ARROWHEAD_SHORT_LABELS } from './components/Callout/types';
import { AuthModal } from './components/AuthModal';
import { guestTokenFrom } from './services/guestLinkToken.js';
import { supabase as guestSupabase } from './supabaseClient';
import { FORM_TOOL_IDS } from './components/formDesignerTools';
import { ZOOM_MODES } from './utils/zoomController';
import { createPortal } from 'react-dom';
import { getNetworkLogSnapshot } from './utils/networkLogger';
import { sanitizeConsoleLogText } from './utils/consoleLogFilter';
import { showToast } from './utils/toast';
import { notifyLibraryChanged } from './hooks/libraryChangeBus';
import { randomUUID } from './utils/randomUUIDPolyfill';
import { getDocumentOpenKey, isSameDocumentTab } from './utils/documentTabIdentity.js';
import { schedulePdfViewerPrefetch } from './utils/pdfViewerPrefetch';
import { canFetchChunksNow, preloadedComponent, retryingLazy } from './utils/preloadedComponent.js';
import { behindTabPropsEqual } from './utils/behindTabProps.js';
import { shouldWarnBeforeUnloadForTab } from './utils/beforeUnloadGuard.js';
import { anyFileOnlyInTab } from './services/uploadUntilStored.js';
import { getSelectFamilyLabel, getSelectModeIconName, isSelectFamilyTool, isSelectModeActive, SELECT_MODE_OPTIONS } from './utils/selectModes.js';
import { computeTextMarkupPickerPosition } from './utils/pdfTextMarkup.js';
import { getLiveZoomViewerId, isLiveZoomEventForViewer, LIVE_ZOOM_EVENT } from './utils/liveZoomEvents.js';
import { useAuth } from './contexts/AuthContext';
import { supabase, isSupabaseAvailable } from './supabaseClient';
import { storageDownloads } from './services/storageDownloads.js';
import { pdfByteCache } from './services/pdfByteCache.js';
import { remotePdfFileDescriptor } from './utils/pageOpSync.js';
import { renameRows, subscribeDocumentNames } from './hooks/documentNameBus.js';
import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { lateDialog, latePanel, warmLater } from './utils/lateWindow.js';
import useStableHandler from './hooks/useStableHandler.js';
import useFileDropZone from './hooks/useFileDropZone.js';
import useViewerReturnQuiet from './hooks/useViewerReturnQuiet.js';
import useActiveOnlyCounter from './hooks/useActiveOnlyCounter.js';
import TabChromeSlot from './components/TabChromeSlot.jsx';
import { publishChromeInset } from './utils/chromeInsets.js';
import { tabWrapperHiding } from './utils/tabBehind.js';
import FileDropOverlay from './components/FileDropOverlay.jsx';
import { useMSGraph } from './contexts/MSGraphContext';
import { rememberVisitorChoice, startsInSignUp, useOptionalAuth } from './components/OptionalAuthPrompt';
import { FREE_TOOL_RESULT_PARAM, noteFreeToolResultFromLink } from './tools/funnel.js';
import { useStorage, useTemplates } from './hooks/useDatabase';
import { markDeviceTemplatesAsked, readDeviceTemplates } from './services/deviceTemplates.js';
import { composeTextColor, splitTextColor } from './utils/textColorOpacity';

import { CHROME_GLYPH, FONT_FAMILY, RAIL_CARET, RAIL_CONTROL, RAIL_CONTROL_GLYPH, RAIL_SPLIT_CONTROL_W, REVIEW_TOOL_IDS, ZOOM_MODE_OPTIONS, appDebug, coerceScrollMode, ensureRgbaOpacity, getWindowTrackpadInteractionDebugSavePayload, hexToRgba, writeSaveLogExtraFiles } from './viewerShared';
// Owner 2026-09-22: undo/redo draw at 14 (the phone's HISTORY_GLYPH) - see MobilePdfViewerChrome.
const HISTORY_GLYPH = 14;
// After a tab switch, the Survey mode chip shows or goes with no motion for
// this long (the new tab's viewer publishes its state a frame or two later).
const CHIP_TAB_SWITCH_STILL_MS = 400;
// Marks its element, for its whole life, with whether it came in on a tab
// switch: then its entry animation is off (styles.css). Kept from mount, so a
// later render can't flip the animation on and replay it. Every other prop
// (MotionPresence's closing state, aria-hidden, inert) goes on to the span,
// so the exit still plays.
function MountMotionFlag({ instant, children, ...rest }) {
  const [atMount] = useState(Boolean(instant));
  return <span {...rest} data-motion-instant={atMount ? 'true' : undefined}>{children}</span>;
}
import { TooltipChipHost, TooltipContext, TooltipProvider, makeTooltipBinding } from './components/Tooltip';
import { measureStripRect, useViewerTopOverlayRef, subscribeViewerTopOverlays } from './utils/viewerTopOverlay.js';
import DismissBarrier from './components/DismissBarrier.jsx';
import PencilModeControl from './components/PencilModeControl.jsx';
import { PinIcon, getPinnedToolsStore, usePinnedTools } from './pinnedTools/pinnedToolsShared.jsx';
import { OPEN_TOOL_SETTINGS_EVENT, showToolSettingsRow } from './pinnedTools/toolSettingsEvent.js';
import { FLAGS_CHANGED_EVENT, isFeatureOn } from './featureFlags.js';
import { quickColoursForTool } from './utils/quickStylePresets.js';
import { installHomeBack, installViewerBack, useBackLayer } from './utils/backNavigation.js';
import { slideBackFromHistory } from './mobile/screenSlide.js';
import { steppedTabId, tabStepForKey } from './utils/tabKeys.js';
import { setMarksHidden, useMarksHidden } from './utils/marksHidden.js';
import MarksHiddenChip from './components/MarksHiddenChip.jsx';
import { enterBrowserFullscreen, isFocusModeKey, leaveBrowserFullscreen } from './utils/focusMode.js';
import EyeGlyph from './components/EyeGlyph.jsx';
import './styles/marksHidden.css';
import './styles/pdfOpenFailure.css';
import { isTypingTarget } from './utils/typingTarget.js';
import { usePolylineCurve } from './hooks/usePolylineCurve.js';
import { POLYLINE_CURVE_SET_EVENT } from './utils/polySpline.js';
import { isDimensionMeasure } from './utils/measure/dimensionLine.js';
import { getMeasureKind } from './utils/measure/measureScale.js';
import { sanitizeZoomInput } from './utils/pageNavigationMath.js';
import { showsColourRule, showsPaintSwatch, showsQuickColourDots } from './utils/toolbarColourGroup.js';
import { FIVE_GROUP_SHAPE_IDS, isAreaEditing, REGION_TOOLBAR_OPENING_STATE, resolveToolBarGroup, showsFormatRow, showsSurveyRow } from './utils/toolbarRows.js';
import { LINE_STYLE_SAMPLE_ICONS, lineStyleOptionsWith } from './utils/lineStyleOptions.js';
import './viewerCardStyles.js';
import PropertiesPanelDockHost from './components/PropertiesPanelDockHost.jsx';
import InsertImagePasteHost, { dropImageFiles } from './components/InsertImage.jsx';
import { pageElementAt, placingBlockedReason } from './markLibrary/markLibraryPlacement.js';
import { isPictureDrag } from './utils/fileDrop.js';
import { LineEndingsMenu } from './components/LineEndingsPicker.jsx';
import { PenTypeMenu, loadPenTypeParts } from './components/penTypeParts.js';
import OpacityMenu from './components/OpacityMenu.jsx';
import { OPACITY_LABELS, suiteOpacityPills } from './utils/suiteOpacity.js';
import { isToolGroupPressed } from './utils/toolbarToolPressed.js';
import { isGroupButtonLit } from './utils/toolSetupStep.js';
import { viewToggleWord } from './utils/viewCardLayout.js';
import { pendingInviteRedirect } from './utils/pendingInvite.js';
import { useProLock } from './hooks/useProLock.js';
import { ASK_SIGN_IN_EVENT, isNativeApp } from './utils/proLock.js';
import { formatPageTotal } from './utils/pageTotalLabel.js';
import { requestTemplateEditor } from './home/templateEditorRequest';
import SheetSetBar from './sheets/SheetSetBar.jsx';
import { recordDocumentOpened } from './home/homeLibraryData.js';
import { steppedVersion, versionStepForKey } from './utils/drawboardKeys.js';
import SheetSetView from './sheets/SheetSetView.jsx';
import SpotlightOverlay from './spotlight/SpotlightOverlay.jsx';
import useSpotlight from './spotlight/useSpotlight.js';
import { clearSpotlightGo, setSpotlightDocument, setSpotlightIdentity } from './services/annotationSpotlight.js';
import { SHEET_VIEW_EVENT, narrowSheets, onSheetBarButton, parseGridColumns, projectSheets, sheetStepForKey, steppedSheet, storedProjectOrder } from './sheets/sheetSet.js';
import { openDeviceFile, renameDeviceFile, replaceDeviceFilePages } from './home/deviceFileActions.js';
import { DOCUMENT_GONE_EVENT } from './services/documentGone.js';
import { DEVICE_ACTOR_ID, DEVICE_FILE_LEAVE_EVENT, isDeviceDocumentId } from './services/deviceFiles.js';
import { fileIsThere, lateFileOf, mayReloadForLateFile } from './utils/lateFile.js';
import { newerBuildIsOut } from './utils/newerBuild.js';
import { canReachServer } from './utils/serverReachable.js';

// Nightly 'page-spreads': Drawboard's View settings names (pageSpreads.js).
const PAGE_SPREAD_OPTIONS = Object.freeze([
  { id: 'single', label: 'Single' },
  { id: 'double', label: 'Double' },
  { id: 'cover', label: 'Cover' },
  { id: 'grid', label: 'Grid' },
]);

// The dot between the current page and the page total in the right-rail
// footer: a drawn 2px circle in the total's grey (see the rail audit note at
// its use — a font glyph's metrics put it off-centre). The half-pixel drop
// matches the digits' ink, which the browser snaps ~0.5-1px below their box
// centre: measured at 2x, the ink gap is 9.5px above the dot and 10px below.
const RAIL_PAGE_DOT_STYLE = Object.freeze({
  display: 'block',
  width: '2px',
  height: '2px',
  borderRadius: '50%',
  background: 'var(--text-3)',
  flexShrink: 0,
  transform: 'translateY(0.5px)',
});

function RailLiveZoomText({ fallback, viewerId, children }) {
  // The live value belongs to the viewer that sent it. After a tab switch the
  // previous tab's value is never drawn, not even for the one frame before an
  // effect could clear it (it used to show the old tab's zoom for a frame).
  const [live, setLive] = useState(null);

  useEffect(() => {
    setLive(null);
    const onLiveZoom = (event) => {
      if (!isLiveZoomEventForViewer(event?.detail, viewerId)) return;
      const percentage = Number(event?.detail?.percentage);
      if (Number.isFinite(percentage)) setLive({ viewerId, percentage });
    };
    window.addEventListener(LIVE_ZOOM_EVENT, onLiveZoom);
    return () => window.removeEventListener(LIVE_ZOOM_EVENT, onLiveZoom);
  }, [viewerId]);

  return children(live?.viewerId === viewerId ? live.percentage : fallback);
}

// Owner 2026-10-02 (footer lock: "these numbers need to be able to add digits
// and decrease digits without shifting anything around"): every number in the
// rail footer sits in a box as wide as its widest real value, so a value
// gaining or losing a digit never moves the buttons beside it. The widest
// value is laid down invisibly in the same grid cell as the real one - the box
// is then exactly that wide in whatever font the platform draws, with
// tabular figures so every digit is the same width. The value is centred in
// it. An edit field passed as `field` fills the same box, so opening it does
// not move anything either.
// Desktop zoom tops out at 4000% (PdfjsViewerContainer MAX_SCALE 40).
const FOOTER_ZOOM_WIDEST = '4000%';
function FooterSlot({ widest, field = null, children = null }) {
  return (
    <span data-footer-slot style={{ position: 'relative', display: 'inline-grid', flexShrink: 0, alignSelf: 'stretch', alignItems: 'center', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
      {[].concat(widest).map((text) => (
        <span key={text} aria-hidden="true" style={{ gridArea: '1 / 1', visibility: 'hidden' }}>{text}</span>
      ))}
      {field || <span style={{ gridArea: '1 / 1', justifySelf: 'center' }}>{children}</span>}
    </span>
  );
}
const footerSlotFieldStyle = { position: 'absolute', inset: 0, width: '100%', boxSizing: 'border-box' };

// Two Survey Nightly betas render only with their flag on, so their code stays
// off the first load: the chunk is fetched when AppShell mounts with the flag
// on (see the effect beside pinnedToolsEnabled), well before it is needed.
const PinnedToolsDockChunk = preloadedComponent(() => import('./components/PinnedToolsDock.jsx'));
const PinnedToolsDock = PinnedToolsDockChunk.Component;
const ExportPdfDialogChunk = lateDialog(() => import('./components/ExportPdfDialog'), 'Export PDF');
const ExportPdfDialog = ExportPdfDialogChunk.Component;
const SurveyReportDialogChunk = lateDialog(() => import('./components/SurveyReportDialog.jsx'), 'Export survey report');
const SurveyReportDialog = SurveyReportDialogChunk.Component;
// What an export runs, so a PDF can also be exported with no internet.
warmLater(() => import('./utils/exportPdfModes.js'), () => import('./utils/exportPdfBytes.js'), () => import('./utils/exportFilters.js'), () => import('./utils/pdfAnnotationsPdfLib'), () => import('./utils/pdfOutline.js'), () => import('./utils/exportMarkAuthors.js'));
// Share from inside a document (Nightly 'viewer-share'): the Home share dialogs.
const ShareModalChunk = lateDialog(() => import('./home/ShareModal'), 'Share');
const ShareModal = ShareModalChunk.Component;
const AccessManagementModalChunk = lateDialog(() => import('./home/AccessManagementModal'), 'Share');
const AccessManagementModal = AccessManagementModalChunk.Component;

// Lazy boundary: the dashboard paints without pulling in the viewer (and its
// fabric / annotation / Excel weight). The viewer chunk fetches the first time
// a PDF tab is opened (or earlier, from the idle prefetch).
// The left and right document rails only appear once the viewer has published
// their APIs, so they travel with it: the viewer resolves only after both rail
// chunks are in memory, and the rails then render without an empty frame.
const PDFSidebarChunk = preloadedComponent(() => import('./PDFSidebar'));
const PDFSidebar = PDFSidebarChunk.Component;
const SurveySpacesRailChunk = preloadedComponent(() => import('./SurveySpacesRail'));
// Memoised: its props come from the published rightRailApi plus a few stable
// values, so a page change while scrolling no longer re-renders the Survey rail.
const SurveySpacesRail = memo(SurveySpacesRailChunk.Component);
// Memoised for the same reason: every open tab keeps its own left rail, and a
// hidden tab's rail holds still while the shell re-renders for the front tab.
const MemoPDFSidebar = memo(PDFSidebar);
// One tab's Survey rail. The shell's phone requests ("open / close the Survey
// sheet") are counters; only the front tab's rail hears a bump.
function RightRailForTab({ api, active, mobileMode, onUndoLastChange, expandRequestKey, collapseRequestKey, onCollapseChange }) {
  const expandBumps = useActiveOnlyCounter(expandRequestKey, active);
  const collapseBumps = useActiveOnlyCounter(collapseRequestKey, active);
  return (
    <SurveySpacesRail
      {...api}
      tabActive={active}
      mobileMode={mobileMode}
      onUndoLastChange={onUndoLastChange}
      expandRequestKey={(api.expandRequestKey || 0) + expandBumps}
      collapseRequestKey={collapseBumps}
      onCollapseChange={onCollapseChange}
    />
  );
}
// The hidden home screen and the desktop tab strip skip re-rendering when App
// re-renders for viewer reasons (page number, zoom, tool state): their props
// are kept stable below with useStableHandler. Before this, every page change
// while scrolling re-rendered the whole (hidden) home screen.
const MemoDashboard = memo(Dashboard);
const MemoTabBar = memo(TabBar);
// No props: these only change from their own state and window events.
const MemoSaveLogBanner = memo(SaveLogBanner);
const MemoToastHost = memo(ToastHost);
// The bar over a picked mark, the Properties panel and the Stamp and Signature
// cards are only ever seen in a document, so they load with it too. Their
// stylesheets stay in the main one (viewerCardStyles.js).
const SelectionQuickBarChunk = preloadedComponent(() => import('./components/SelectionQuickBar.jsx'));
const SelectionQuickBar = SelectionQuickBarChunk.Component;
const SelectionPropertiesPanelChunk = preloadedComponent(() => import('./components/SelectionPropertiesPanel.jsx'));
const SelectionPropertiesPanel = SelectionPropertiesPanelChunk.Component;
const StampPickerCardChunk = preloadedComponent(() => import('./components/StampPickerCard.jsx'));
const StampPickerCard = StampPickerCardChunk.Component;
const SignatureCardChunk = preloadedComponent(() => import('./components/SignatureCard.jsx'));
const SignatureCard = SignatureCardChunk.Component;
const VIEWER_CARDS = [SelectionQuickBarChunk, SelectionPropertiesPanelChunk, StampPickerCardChunk, SignatureCardChunk];
// A rail chunk that fails to download (offline, stale deploy) must not stop the
// viewer opening: its area just stays empty (and asks again when it next mounts).
const loadPDFViewerModule = () => Promise.all([
  import('./PDFViewer'),
  PDFSidebarChunk.load().catch(() => null),
  SurveySpacesRailChunk.load().catch(() => null),
  ...VIEWER_CARDS.map((chunk) => chunk.load().catch(() => null)),
  loadPenTypeParts().catch(() => null),
]).then(([viewerModule]) => viewerModule);
// If the viewer chunk itself fails, one quiet line sits where the document
// would be instead of the app's crash screen (plain React.lazy kept the
// failure and rethrew it on every open). Pressing it reloads the page: Chromium
// and WebKit both remember a failed module download for the life of the page
// and never ask the network again (checked 2026-10-06), so retrying in place
// cannot succeed there. In a production build main.jsx's vite:preloadError
// handler usually reloads once on its own before this is even seen.
const viewerLoadFailedStyle = {
  position: 'absolute', inset: 0, width: '100%', border: 0, margin: 0, padding: 16,
  background: 'var(--surface-0)', color: 'var(--text-3)', font: 'inherit',
  fontSize: 13, lineHeight: '18px', cursor: 'pointer',
};
function ViewerLoadFailed({ error }) {
  // 2026-10-07 (phone loading): the page reloads by itself instead of waiting
  // for the press - at once when the device is online (shares main.jsx's
  // once-per-20 s guard), otherwise as soon as the connection comes back.
  // "Online" with no real signal waits too (KAL-977). Right after an update the
  // file may still be on its way (KAL-1053): then it asks for the file every
  // two seconds and reloads once it is there, a few times at most.
  useEffect(() => {
    let live = true;
    let timer = 0;
    const file = lateFileOf(error);
    const until = Date.now() + 120000;
    const reload = async () => {
      clearTimeout(timer);
      let since;
      try {
        since = Date.now() - (Number(window.sessionStorage.getItem('__vite_preload_reloaded_at')) || 0);
      } catch {
        // Storage unavailable: the guard can't be recorded, so an automatic
        // reload could loop. Leave it to the press below.
        return;
      }
      const there = Boolean(file) && since > 3000 && await fileIsThere(file);
      const ready = there || (since >= 20000 && await canReachServer(import.meta.env.VITE_SUPABASE_URL, { timeoutMs: 4000 })
        && (!file || await newerBuildIsOut()));
      if (!live) return;
      if (ready && mayReloadForLateFile(window.sessionStorage)) {
        window.sessionStorage.setItem('__vite_preload_reloaded_at', String(Date.now()));
        window.location.reload();
      } else if (!ready && Date.now() < until) timer = setTimeout(reload, since < 20000 ? 2000 : 5000);
    };
    window.addEventListener('online', reload);
    reload();
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener('online', reload);
    };
  }, [error]);
  return (
    <button type="button" onClick={() => window.location.reload()} style={viewerLoadFailedStyle}>
      Couldn&rsquo;t open this file yet. Survey keeps trying. Press to try now.
    </button>
  );
}
// A tab behind skips the renders its parent does for the front tab.
const PDFViewer = retryingLazy(
  () => loadPDFViewerModule().then((m) => ({ default: memo(m.PDFViewer, behindTabPropsEqual) })),
  ViewerLoadFailed,
);
// The lazy viewer entry keeps YDocProvider and Yjs off Home startup.
const YDocProvider = retryingLazy(
  () => loadPDFViewerModule().then((m) => ({ default: m.YDocProvider })),
  ViewerLoadFailed,
);
// Lazy boundary: the compact color picker only renders deep inside the bottom
// toolbar when a rich-text or annotation color picker is explicitly opened.
const CompactColorPicker = latePanel(() => import('./components/CompactColorPicker'), 'the color picker');
// Guest links (Nightly): the join card and badge load only for a guest link
// or a guest session, never on a normal first load.
const GuestLinkGate = lazy(() => import('./guest/GuestLinkGate.jsx'));
const AccountSettings = lateDialog(() => import('./components/AccountSettings'), 'Settings', (m) => m.AccountSettings).Component;
const GuestBadge = lazy(() => import('./guest/GuestLinkGate.jsx').then((m) => ({ default: m.GuestBadge })));

/* Dev build stamp (git hash · dev-server start time, injected by vite.config's
   __BUILD_STAMP__ define). It used to render as a fixed chip in the bottom-left
   corner; the owner removed it 2026-08-07 — "any time I want to know what build
   I'm in, I should be able to just see my console logs", and on mobile the chip
   collided with the left rail. The information still matters (a stale tab served
   by a dead dev server once burned an entire bug hunt), so it is logged ONCE at
   module load instead of occupying screen space. */
if (import.meta.env.DEV && typeof __BUILD_STAMP__ !== 'undefined' && __BUILD_STAMP__) {
  console.info(`[build] ${__BUILD_STAMP__}`);
}

/**
 * The colour channel the tool-properties colour controls write to, and the one
 * function that writes it.
 *
 * UX 2026-09-17 (quick styles): the quick colour dots and the swatch's picker
 * are two ways into the SAME paint, so they resolve it here rather than each
 * working it out for itself. Press a dot and you change exactly what the
 * picker's current tab would have changed; the dot the gold ring sits on is
 * always the colour the picker would open showing. Before this, the picker's
 * rules (the shape fill/border tab, the text-markup palette's own handler, the
 * "one side of a shape must stay visible" rule) lived inside the picker's own
 * render block, where a second caller could not reach them without copying
 * them — and a copy is how the two would eventually disagree.
 */
const resolveAnnotationPaint = (bottomToolbarApi, colorPickerTab) => {
  if (!bottomToolbarApi) return null;
  const tool = bottomToolbarApi.contextTool;
  const isShape = (tool === 'rect' || tool === 'ellipse' || tool === 'polygon' || tool === 'text' || tool === 'callout' || tool === 'counter')
    && !!bottomToolbarApi.handleFillColorChange;
  const isTextMarkupPalette = ['text-markup', 'text-select'].includes(bottomToolbarApi.contextTool);
  const onFillTab = isShape && colorPickerTab === 'fill';
  // 2026-05-25: rectangle / ellipse / polygon keep one side visible — either
  // the fill or the border may be transparent, never both at once.
  const shapeOneVisibleRule = tool === 'rect' || tool === 'ellipse' || tool === 'polygon';

  // One channel — the fill side or the stroke side — with the colour it holds,
  // the opacity it holds, and the write that changes it.
  const channel = (useFill) => ({
    // The picker tab this channel IS, so the swatch can open the picker on the
    // channel the dots act on without a second copy of the rule below.
    tab: useFill ? 'fill' : 'border',
    color: useFill ? (bottomToolbarApi.fillColor || '#ff0000') : bottomToolbarApi.strokeColor,
    opacity: useFill ? ((bottomToolbarApi.fillOpacity ?? 100) / 100) : ((bottomToolbarApi.strokeOpacity ?? 100) / 100),
    // `meta` is the picker's drag phase (CompactColorPicker, UX 2026-09-23):
    // { phase: 'preview' } while a slider is dragged, { phase: 'commit' } on
    // release, undefined for a click or key press. One picker change is up to
    // three writes below, and a drag must land as ONE undo step, so every
    // write but the LAST is sent as 'settle' (saved and remembered as the
    // tool's setting, but no undo step) and only the last one carries the
    // commit — which records the whole drag, from the value it started on, in
    // one step.
    apply: (hex, alpha, meta) => {
      const leading = meta?.phase === 'commit' ? { phase: 'settle' } : meta;
      if (isTextMarkupPalette && bottomToolbarApi.handleTextMarkupPaintChange) {
        bottomToolbarApi.handleTextMarkupPaintChange(hex, Math.round(alpha * 100), meta);
        return;
      }
      if (useFill) {
        const otherAlpha = (bottomToolbarApi.strokeOpacity ?? 100) / 100;
        if (shapeOneVisibleRule && alpha <= 0 && otherAlpha <= 0) {
          bottomToolbarApi.handleStrokeOpacityChange(100, leading);
        }
        bottomToolbarApi.handleFillColorChange(hex, leading);
        bottomToolbarApi.handleFillOpacityChange(Math.round(alpha * 100), meta);
      } else {
        const otherAlpha = (bottomToolbarApi.fillOpacity ?? 100) / 100;
        if (shapeOneVisibleRule && alpha <= 0 && otherAlpha <= 0) {
          bottomToolbarApi.handleFillOpacityChange(100, leading);
        }
        bottomToolbarApi.handleStrokeColorChange(hex, leading);
        bottomToolbarApi.handleStrokeOpacityChange(Math.round(alpha * 100), meta);
      }
    },
  });

  const picker = channel(onFillTab);
  // UX 2026-09-17: WHICH COLOUR A QUICK DOT CHANGES. The dots change the paint
  // you can see, which for every tool but one is the line: the stroke of a pen
  // or an arrow, the border of a rectangle, ellipse, polygon, text box or
  // callout. That is also the paint the two controls standing beside them act
  // on — the line width and the line type — so the whole quick cluster reads
  // as one idea. The counter is the exception and takes the fill, because a
  // pin's colour IS its fill and its stroke is only the number printed on it.
  // Deliberately NOT the picker's current tab: a tab defaulting to Fill would
  // have pointed the dots at a new rectangle's fill, which is white at 0%
  // opacity, so every dot press would have been invisible and the row would
  // have read as a dead control. The traffic runs the other way instead — the
  // picker OPENS on this channel's tab (quick.tab, applied where the tab state
  // lives) and the swatch beside the dots SHOWS this channel, so the dots, the
  // gold ring and the swatch are three views of one colour.
  const quick = tool === 'counter' && isShape ? channel(true) : channel(false);

  return {
    isShape,
    isTextMarkupPalette,
    onFillTab,
    shapeOneVisibleRule,
    color: picker.color,
    opacity: picker.opacity,
    apply: picker.apply,
    quick,
    // The fill side on its own (the properties panel's Fill colour row).
    fill: isShape ? channel(true) : null,
    // A Counter's number (the properties panel's Number row).
    number: tool === 'counter' && isShape ? channel(false) : null,
  };
};

/**
 * The two colours the ONE combined swatch shows (the tool bar's, and the
 * selection quick bar's). The swatch previews the paint the next mark will
 * carry, or the selected mark's own paint when one is picked — the same two
 * sources every other preview in the bar reads, with the same per-tool
 * fallbacks the hand-drawn swatches used. A counter rings in its PIN colour and
 * centres its NUMBER colour; every other shape rings in its BORDER and centres
 * its FILL.
 */
const resolvePaintSwatch = (bottomToolbarApi) => {
  const isCounter = bottomToolbarApi.contextTool === 'counter';
  const pinColour = bottomToolbarApi.selectedFillColor ?? ensureRgbaOpacity(bottomToolbarApi.fillColor || '#ef4444', (bottomToolbarApi.fillOpacity ?? 100) / 100);
  const numberColour = bottomToolbarApi.selectedStrokeColor ?? ensureRgbaOpacity(bottomToolbarApi.strokeColor || '#ffffff', (bottomToolbarApi.strokeOpacity ?? 100) / 100);
  const borderColour = bottomToolbarApi.selectedStrokeColor ?? ensureRgbaOpacity(bottomToolbarApi.strokeColor || '#000000', (bottomToolbarApi.strokeOpacity ?? 100) / 100);
  const fillColour = bottomToolbarApi.selectedFillColor ?? ensureRgbaOpacity(bottomToolbarApi.fillColor || '#ffffff', (bottomToolbarApi.fillOpacity ?? 100) / 100);
  return {
    isCounter,
    pinColour,
    numberColour,
    borderColour,
    fillColour,
    variant: isCounter ? 'counter' : 'shape',
    ring: isCounter ? pinColour : borderColour,
    center: isCounter ? numberColour : fillColour,
  };
};

/**
 * PASS 7 (board 12): the ONE source the text-formatting bar reads and writes.
 *
 * The bar has two jobs, and they are the same job: while a text box is open for
 * editing it formats THAT text, and while the text box or callout tool is merely
 * armed it formats the text the NEXT one will carry. Both are a `{ state, api }`
 * pair with the same field names, so the bar is written once and neither case is
 * a special case.
 *
 * UX 2026-09-23: with ONE text box or callout selected (context tool 'text' /
 * 'callout' too), PDFViewer publishes that object's own text style in
 * `textStyleDefaults` and writes the change back to it, so the bar formats the
 * selection, never the next box (utils/selectedTextFormatting.js).
 *
 * Returns null when neither applies, which is every other tool.
 */
const resolveTextFormatting = (api) => {
  if (!api) return null;
  // A live editor already publishes exactly this shape (PDFViewer's rich-text
  // bridge), and it wins: what is on screen is what the user is looking at.
  if (api.richTextEditor) return api.richTextEditor;
  const armed = api.contextTool === 'text' || api.contextTool === 'callout';
  if (!armed || typeof api.onTextStyleDefaultsChange !== 'function') return null;
  const defaults = api.textStyleDefaults;
  if (!defaults) return null;
  // `meta` is the colour picker's drag phase; PDFViewer uses it when the
  // source is a SELECTED text box or callout (one undo step per drag). The
  // third argument is ONLY what this control changed: a picked mark is
  // patched with that alone, so this render's (possibly stale) other fields
  // never overwrite a collaborator's newer size / bold / font.
  const patch = (fields, meta) => api.onTextStyleDefaultsChange({ ...defaults, ...fields }, meta, fields);
  const toggle = (key) => () => patch({ [key]: !defaults[key] });
  return {
    state: defaults,
    api: {
      setFontColor: (hex, meta) => patch({ fontColor: hex }, meta),
      setFontFamily: (family) => patch({ fontFamily: family }),
      setFontSize: (size) => patch({ fontSize: size }),
      toggleBold: toggle('bold'),
      toggleItalic: toggle('italic'),
      toggleUnderline: toggle('underline'),
      toggleStrike: toggle('strike'),
      setTextAlign: (value) => patch({ textAlign: value }),
      setVerticalAlign: (value) => patch({ verticalAlign: value }),
      // Both at once: one pick, one undo step.
      setAlign: ({ textAlign, verticalAlign }) => patch({ textAlign, verticalAlign }),
    },
  };
};

// The four LINE STYLES and their drawings live in utils/lineStyleOptions.js,
// shared with the selection quick bar's Line popover.

/*
 * PASS 7 (board 15): the six ARROWHEADS the boards offer, in board order, each
 * drawn as the head it will put on the line. The app carries three more styles
 * (open triangle, diamond, slash) that only ever arrive from an imported PDF;
 * the list below prepends whichever of those is live so the pill never lies
 * about a mark the user has selected.
 */
/* The words come from the shared ARROWHEAD_SHORT_LABELS, which the phone's arrow
   sheet reads too, so the same head is never "Solid" on one screen and
   "Solid Triangle" on the other. Only the drawing is the bar's own. */
const ARROWHEAD_MENU_ICONS = Object.freeze({
  none: 'arrowheadNone',
  solidTriangle: 'arrowheadSolid',
  vShape: 'arrowheadOpen',
  openCircle: 'arrowheadCircle',
  square: 'arrowheadSquare',
  horizontalLine: 'arrowheadBar',
});

const ARROWHEAD_MENU_OPTIONS = Object.freeze(ARROWHEAD_MENU_ORDER.map((value) => Object.freeze({
  value,
  label: ARROWHEAD_SHORT_LABELS[value],
  icon: ARROWHEAD_MENU_ICONS[value],
})));

/*
 * PASS 7 (2026-09-22, owner ruling): a text mark's BLEND — the one setting the
 * highlight tools carry beyond colour and it was the last native <select> left
 * in the desktop chrome: a grey 62x28 browser widget sitting among 20px pills,
 * reading "Layered / Uniform", which are the file-format words, not the user's.
 *
 *   See-through ('layered') — every mark keeps its own paint, so two that cross
 *                             deepen where they overlap. Stays an editable
 *                             native PDF highlight.
 *   Solid       ('uniform')  — one strength across the whole mark, crossing or
 *                             not. Exports as a flat mask so other PDF readers
 *                             match Survey.
 *
 * The sample on the left of the pill says the same thing without words: two
 * overlapping translucent squares for See-through, one opaque square for Solid.
 * Drawn here rather than in the icon set because it is a STATE glyph made of
 * the swatch shapes the chrome already uses, like the chosen-state check in
 * QuickStyleControls — the shared icon set is one stroke weight and cannot show
 * a fill at two opacities.
 */
const BLEND_SAMPLE_SEE_THROUGH = (size) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
    <rect x="1.5" y="3.5" width="8" height="8" rx="1.5" fill="currentColor" opacity="0.45" />
    <rect x="6.5" y="3.5" width="8" height="8" rx="1.5" fill="currentColor" opacity="0.45" />
  </svg>
);

const BLEND_SAMPLE_SOLID = (size) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
    <rect x="1.5" y="3.5" width="13" height="8" rx="1.5" fill="currentColor" opacity="0.9" />
  </svg>
);

const BLEND_MODE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'layered', label: 'See-through' }),
  Object.freeze({ value: 'uniform', label: 'Solid' }),
]);

const BLEND_MODE_SAMPLES = Object.freeze({
  layered: BLEND_SAMPLE_SEE_THROUGH,
  uniform: BLEND_SAMPLE_SOLID,
});

// The phone hub's panels: the dock's middle button names and lights the one
// that is open (beta panels show in the hub's tab row when their flag is on).
const MOBILE_HUB_PANELS = Object.freeze(['pages', 'search', 'bookmarks', 'layers', 'library', 'comments', 'markups']);

const readVisitorFile = (id) => openDeviceFile({ id });

export default function App({ devPreviewReturnTab = null }) {
  useEffect(() => schedulePdfViewerPrefetch(loadPDFViewerModule), []);

  const { replaceDocument, startOpenSource, fileStamp } = useStorage();

  // Microsoft Graph authentication hook
  const { graphClient, isAuthenticated: isMSAuthenticated, login: msLogin, account: msAccount, needsReconnect: msNeedsReconnect, ensureFreshToken, getAuthSignals: msGetAuthSignals } = useMSGraph();

  // UX 2026-04-22: Global Save Log handler — subscribes to the File menu /
  // Cmd+Shift+L shortcut from the outermost App level so it works on the
  // dashboard, template view, auth flow, or any other screen (not only
  // inside the PDF viewer). Dumps the console buffer to the local 1.log
  // file and pushes to the GitHub logs branch; toast event fires for both
  // success and failure so the user always gets visible confirmation.
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const buildAnnotationDomSnapshot = () => {
      try {
        const query = (selector, root = document) => Array.from(root.querySelectorAll(selector));
        const overlays = query('[data-overlay-page]');
        const svgWrappers = query('[data-diag-svg-wrapper]');
        const drawables = query('svg path, svg rect, svg circle, svg line, svg polygon, svg polyline, svg text, svg foreignObject');
        return {
          url: window.location?.href || null,
          appOwnedOverlayRootCount: query('[data-betasafe-app-owned-overlay-root]').length,
          pdfjsPageDivCount: query('.survey-pdfjs-page-div, [id*="_pageDiv_"]').length,
          overlayCount: overlays.length,
          overlays: overlays.slice(0, 12).map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              page: element.getAttribute('data-overlay-page'),
              children: element.childElementCount,
              connected: element.isConnected,
              sourceConnected: element.getAttribute('data-source-page-connected'),
              rect: {
                top: Math.round(rect.top),
                left: Math.round(rect.left),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              },
            };
          }),
          svgWrapperCount: svgWrappers.length,
          svgWrappers: svgWrappers.slice(0, 12).map((element) => ({
            page: element.getAttribute('data-diag-svg-wrapper'),
            visibility: window.getComputedStyle(element).visibility,
            display: window.getComputedStyle(element).display,
            children: element.childElementCount,
            hydrationGated: element.getAttribute('data-annotation-hydration-gated'),
          })),
          svgCount: query('svg').length,
          drawableCount: drawables.length,
          activeHydrationGateCount: query('[data-annotation-visual-cover-active="true"], [data-annotation-hydration-gated="true"]').length,
        };
      } catch (error) {
        return { error: error?.message || String(error) };
      }
    };
    // UX 2026-04-22: Always-on keyboard listener so the shortcut works on
    // iOS Simulator (hardware keyboard) and the Android emulator where
    // there is no Electron File menu. Desktop runs BOTH this and the menu
    // subscription — the menu fires the same event, so behavior is
    // identical whether the user clicks the menu item or hits the keys.
    const keyHandler = (event) => {
      const isShortcut = (event.metaKey || event.ctrlKey)
        && event.shiftKey
        && (event.key === 'L' || event.key === 'l');
      if (!isShortcut) return;
      event.preventDefault();
	      const buf = window.__consoleLogBuffer;
	      const rawConsoleText = Array.isArray(buf) && buf.length > 0
	        ? buf.join('\n')
	        : '(no console output captured)';
	      const builtConsoleText = typeof window.__buildSaveLogConsoleText === 'function'
	        ? window.__buildSaveLogConsoleText(rawConsoleText)
	        : rawConsoleText;
	      const consoleText = sanitizeConsoleLogText(builtConsoleText, window);
      // 2026-04-29 — Cmd+Shift+L now also writes a dated local snapshot under
      // <project>/Logs/ alongside the GitHub push. Snapshot includes console
      // text + a network trace + a small summary block. Best-effort — if the
      // electron bridge isn't there (web build) we silently skip.
      try {
        const api = window.electronAPI;
        if (api && typeof api.saveLogSnapshot === 'function') {
          const trackpadSave = getWindowTrackpadInteractionDebugSavePayload();
          api.saveLogSnapshot({
            consoleText,
            network: getNetworkLogSnapshot(),
            extraFiles: trackpadSave.extraFiles,
            summary: {
              triggeredBy: 'cmd-shift-l',
              userAgent: navigator?.userAgent || null,
              screen: { w: window.innerWidth, h: window.innerHeight },
              consoleLineCount: Array.isArray(buf) ? buf.length : 0,
              overlayPerformance: typeof window.pdfOverlayRecorder?.summary === 'function'
                ? window.pdfOverlayRecorder.summary()
                : null,
              overlayRecorderStatus: typeof window.pdfOverlayRecorder?.status === 'function'
                ? window.pdfOverlayRecorder.status()
                : null,
              trackpadInteractionDebug: trackpadSave.dump?.summary || null,
              trackpadInteractionDebugDump: trackpadSave.dump || null,
              annotationDomSnapshot: buildAnnotationDomSnapshot(),
            },
          }).then(async (res) => {
            if (res?.ok) {
              await writeSaveLogExtraFiles(api, res.dir, trackpadSave.extraFiles);
              console.log('[SaveLog] local snapshot saved at', res.dir);
            }
            else console.warn('[SaveLog] local snapshot failed', res?.error);
          }).catch((err) => console.warn('[SaveLog] local snapshot threw', err?.message || err));
        }
      } catch (snapErr) {
        console.warn('[SaveLog] snapshot trigger error', snapErr?.message || snapErr);
      }
      window.dispatchEvent(new CustomEvent('save-log-banner-start', {
        detail: { consoleText }
      }));
    };
    window.addEventListener('keydown', keyHandler);

    if (!window.electronAPI?.onSaveLogMenu) {
      return () => window.removeEventListener('keydown', keyHandler);
    }
    const unsubscribe = window.electronAPI.onSaveLogMenu(async () => {
      appDebug('[SaveLog] global menu trigger — capturing console buffer');
	      const api = window.electronAPI;
	      const buf = window.__consoleLogBuffer;
	      const rawConsoleText = Array.isArray(buf) && buf.length > 0
	        ? buf.join('\n')
	        : '(no console output captured)';
	      const builtConsoleText = typeof window.__buildSaveLogConsoleText === 'function'
	        ? window.__buildSaveLogConsoleText(rawConsoleText)
	        : rawConsoleText;
	      const consoleText = sanitizeConsoleLogText(builtConsoleText, window);

      // 2026-06-04 — BUG#1 fix: the menu path is the one that actually runs for
      // the saved bundle, but it was building console text purely from the
      // fragile in-page buffer (`buf`), which gets reset by navigations
      // (engine toggle, sign-out, PDF-open chunk re-eval). The Electron main
      // process keeps a continuous log of EVERY renderer console message across
      // the whole session, so prefer that here (exactly like the main.jsx
      // bulletproof keydown handler) and fall back to the in-page buffer only
      // when the continuous file is empty/unavailable. Best-effort + try/catch
      // so logging can never break the save.
      let finalConsoleText = consoleText;
      let finalLineCount = Array.isArray(buf) ? buf.length : 0;
      let consoleSource = 'in-page-buffer';
      try {
        if (typeof api?.readContinuousLog === 'function') {
          const mainRes = await api.readContinuousLog().catch(() => null);
          const mainText = (mainRes && mainRes.ok && typeof mainRes.text === 'string') ? mainRes.text : '';
          if (mainText && mainText.length) {
            const builtMain = typeof window.__buildSaveLogConsoleText === 'function'
              ? window.__buildSaveLogConsoleText(mainText)
              : mainText;
            finalConsoleText = sanitizeConsoleLogText(builtMain, window);
            finalLineCount = finalConsoleText
              ? finalConsoleText.split('\n').filter((l) => l.length > 0).length
              : 0;
            consoleSource = 'main-process-continuous';
          }
        }
      } catch (_e) { /* fall back to the in-page buffer text */ }

      // Local save first so a failed GitHub push still leaves the user with a
      // copy on disk.
      if (typeof api?.writeFile === 'function') {
        try {
          const ts = new Date().toISOString();
          const header = `===== SaveLog (global) @ ${ts} =====\n`;
          await api.writeFile(
            '/Users/isaiahcalvo/Desktop/Survey-BetaSafeS2/1.log',
            header + finalConsoleText + '\n'
          );
          console.log(`[SaveLog] wrote ${finalLineCount} lines locally (source: ${consoleSource})`);
        } catch (wErr) {
          console.warn('[SaveLog] local write failed:', wErr?.message || wErr);
        }
      }

      // 2026-04-29 — same dated-snapshot save as the keyboard path.
      if (api && typeof api.saveLogSnapshot === 'function') {
        try {
          const trackpadSave = getWindowTrackpadInteractionDebugSavePayload();
          const res = await api.saveLogSnapshot({
            consoleText: finalConsoleText,
            network: getNetworkLogSnapshot(),
            extraFiles: trackpadSave.extraFiles,
            summary: {
              triggeredBy: 'menu',
              userAgent: navigator?.userAgent || null,
              screen: { w: window.innerWidth, h: window.innerHeight },
              consoleLineCount: finalLineCount,
              consoleSource,
              overlayPerformance: typeof window.pdfOverlayRecorder?.summary === 'function'
                ? window.pdfOverlayRecorder.summary()
                : null,
              overlayRecorderStatus: typeof window.pdfOverlayRecorder?.status === 'function'
                ? window.pdfOverlayRecorder.status()
                : null,
              trackpadInteractionDebug: trackpadSave.dump?.summary || null,
              trackpadInteractionDebugDump: trackpadSave.dump || null,
              annotationDomSnapshot: buildAnnotationDomSnapshot(),
            },
          });
          if (res?.ok) {
            await writeSaveLogExtraFiles(api, res.dir, trackpadSave.extraFiles);
            console.log('[SaveLog] local snapshot saved at', res.dir);
          }
          else console.warn('[SaveLog] local snapshot failed', res?.error);
        } catch (snapErr) {
          console.warn('[SaveLog] snapshot trigger error', snapErr?.message || snapErr);
        }
      }

      // UX 2026-04-22: Hand off to SaveLogBanner. The banner owns the 5-second
      // countdown + optional description entry + GitHub push so the user has
      // a chance to explain what broke before the Issue is opened. Local save
      // already finished above, so cancelling only skips the GitHub push.
      if (typeof api?.pushLogToGithub === 'function') {
        window.dispatchEvent(new CustomEvent('save-log-banner-start', {
          detail: { consoleText: finalConsoleText }
        }));
      } else {
        // Web build / no Electron shell — local save wasn't possible either.
        window.dispatchEvent(new CustomEvent('save-log-toast', {
          detail: { type: 'error', message: 'Save log unavailable outside desktop app' }
        }));
      }
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
      window.removeEventListener('keydown', keyHandler);
    };
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  const [currentView, setCurrentView] = useState('dashboard');
  const currentViewRef = useRef(currentView);
  currentViewRef.current = currentView;
  const [selectedPDF, setSelectedPDF] = useState(null);
  const [documents, setDocuments] = useState(() => {
    if (
      import.meta.env.DEV
      && typeof window !== 'undefined'
      && Array.isArray(window.__documentDeepLinkE2EDocuments)
    ) {
      const seededDocuments = window.__documentDeepLinkE2EDocuments;
      window.__documentDeepLinkE2EDocuments = null;
      return seededDocuments;
    }
    return [];
  });
  // Whose library `documents` holds (the Dashboard stamps it with each load).
  // After an account switch without a reload the old library lingers until
  // the new one arrives; the tab restore waits for the signed-in user's own.
  const [documentsUserId, setDocumentsUserId] = useState(null);
  const deepLinkDocumentIdRef = useRef(
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('docId'),
  );
  const dashboardRef = useRef(null);

  // UX 2026-05-13: App-level top toolbar state. The chrome strip lives at the
  // app shell so it stays mounted across PDF tab switches
  // and renders instantly on cold open. The active PDFViewer publishes its
  // undo/redo state and click handlers into this object via the
  // onTopToolbarApiChange callback. When the user is on the home tab the chrome
  // host is hidden, so a stale api object here is harmless.
  const [topToolbarApi, setTopToolbarApi] = useState({
    canUndo: false,
    canRedo: false,
    onUndo: null,
    onRedo: null
  });

  // UX 2026-05-14: right-rail page number editing state. By default the
  // current page renders as a plain accent-colored number (Walkthrough
  // style); double-clicking swaps it for an editable input so the user
  // can jump to a page directly. On blur or Enter we flip back.
  const [isEditingRailPage, setIsEditingRailPage] = useState(false);

  // UX 2026-05-14: right-rail zoom percentage editing state. Same pattern
  // as the page number — plain "100%" by default, click to swap to an
  // input. Typing is clamped to 1-4000 (the PDF engine's zoom range).
  const [isEditingRailZoom, setIsEditingRailZoom] = useState(false);

  // Phone layout or desktop layout (owner 2026-10-13): the SCREEN decides —
  // its short side under 600 CSS px is a phone, upright or sideways. Touch
  // never decides (an iPad or a touchscreen laptop gets the desktop layout),
  // and a desktop window dragged narrow stays desktop. One rule for the code
  // and the stylesheets: utils/layoutMode.js.
  const isNarrowShell = usePhoneLayout();

  // UX 2026-05-13: App-level bottom toolbar state. The chrome-bottom host
  // mounts with final rail dimensions as soon as a PDF tab is active; the active
  // PDFViewer will publish the live toolbar API into this object in the next
  // wiring step.
  const [bottomToolbarApi, setBottomToolbarApi] = useState(null);
  // UX 2026-09-23 (owner: right rail audit): a click OUTSIDE the rail's page
  // or zoom field (e.g. on the PDF) leaves the field and commits what you
  // typed — the house "first click out of a field only dismisses the field"
  // rule (DismissBarrier). The PDF canvas swallows mousedown focus changes,
  // so the field used to stay open, still holding your typed page, until you
  // clicked some other chrome. Escape is left to the field itself (cancel).
  // Dismiss rules (2026-09-23, src/components/dismissRules.js): this is R3 —
  // a TYPING barrier, so it ends the typing on the first outside press and is
  // never mistaken for an open popover by the bare-page guard (R2).
  const railFieldRefs = useMemo(
    () => [bottomToolbarApi?.pageInputRef, bottomToolbarApi?.zoomInputRef].filter(Boolean),
    [bottomToolbarApi?.pageInputRef, bottomToolbarApi?.zoomInputRef]
  );
  const dismissRailFields = useCallback(() => {
    setIsEditingRailPage(false);
    setIsEditingRailZoom(false);
  }, []);
  // Same rule for the Fit menu: PDFViewer closes it on a document mousedown,
  // which never fires over the PDF (the canvas cancels pointerdown, and with
  // it the mousedown), so a click on the page left the menu open.
  const railFitMenuRefs = useMemo(
    () => [bottomToolbarApi?.zoomMenuRef].filter(Boolean),
    [bottomToolbarApi?.zoomMenuRef]
  );

  // PASS 7 (board 14, owner ruling 2026-09-22): the Select tool has NO caret and
  // NO selection-mode pop-up on either platform. Clicking Select arms the family
  // and the three modes are picked in the Box / Lasso / Text segmented toggle the
  // bar shows beside it, so the anchor state, the outside-click watcher and the
  // Escape handler this button used to need are all gone with the menu.

  // UX 2026-07-14: every top-bar control gets the app's instant tooltip
  // (the floating chip PDFViewer renders from setTooltip), not just the
  // category buttons. Native title= tooltips take ~1.5s and look
  // OS-styled, so users read the mixed behavior as "most tools have no
  // tooltip". Spread chromeTip('Label') onto a control to opt it in;
  // reference behavior matched: the Draw/Shapes/Text category buttons.
  //
  // UX 2026-08-19 (KAL-65): a control gets chromeTip OR a native title=, never
  // both. Carrying both made the zoom and page-navigation buttons show the
  // instant chip and then fade the OS tooltip in on top of it ~1.5s later —
  // two tooltips, same words, two different styles. Controls with no visible
  // text carry an aria-label so dropping title= costs no accessible name.
  // Built from the ONE shared implementation in components/Tooltip.jsx
  // (placement geometry, styling and focus handling all live there), and
  // published to the whole viewer tree via TooltipContext below so rails and
  // sidebar panels can opt in without prop-drilling a setter.
  // With no document open the viewer's chip is not mounted; the shell's own
  // host below paints instead, so a control outside the viewer (a banner, a
  // toast, a dialog) still gets the same chip.
  const shellTooltipSetterRef = useRef(null);
  const chromeTip = useMemo(
    () => makeTooltipBinding(
      bottomToolbarApi?.setTooltip || ((next) => shellTooltipSetterRef.current?.(next)),
    ),
    [bottomToolbarApi?.setTooltip],
  );
  // drawboardAudit C2: the right rail's Pencil-only switch (shown once a pen
  // has been used on this device).

  // UX 2026-07-14 (rail-footer redesign): page-fit mode glyphs shared by the
  // rail footer's fit trigger and its popup options. Hoisted to component
  // scope so the collapsed (vertical) and expanded (horizontal) footer
  // variants render identical icons from one source — previously duplicated
  // in the top-right pill and the retired vertical strip. `m` is a
  // ZOOM_MODES id; anything that isn't fit-width/fit-height (incl. MANUAL)
  // falls back to the fit-page glyph.
  // UX 2026-09-17 (desktop sweep): the glyph keeps its own square, whatever the
  // label beside it does. The footer's Fit control is a flex row of glyph +
  // variable-length label, and an <svg> is a flex item with flex-shrink 1 and
  // min-width auto, so a long label squeezed the icon horizontally and nothing
  // else: measured at 1280x800 with the label "Manual 88%", the 14x14 glyph
  // rendered 12.34 x 14.00 — 12% narrower than it is tall, the only glyph in the
  // app that changed aspect ratio with content. Same guard the rail tab already
  // carries (PDFSidebar.jsx). Applied here, at the one place all three Fit call
  // sites share, so the menu rows and the right-edge strip cannot pick it up
  // later either.
  // A pressed B / I / U / S toggle (see the text format row): the
  // phone's filled segment, a --surface-3 plate under --text-1 ink. The plate
  // is a background IMAGE because states.css section 5 wipes every chrome
  // glyph button's background-COLOR on hover and press (!important), which
  // would flash the plate away under the pointer.
  const textToggleStyle = (on) => (on
    ? { color: 'var(--text-1)', backgroundImage: 'linear-gradient(var(--surface-3), var(--surface-3))' }
    : { color: 'var(--text-2)' });

  const renderFitIcon = (m, size = 15) => {
    const squared = { width: `${size}px`, height: `${size}px`, minWidth: `${size}px`, flexShrink: 0 };
    if (m === ZOOM_MODES.FIT_WIDTH) {
      return <Icon name="fitWidth" size={size} style={squared} />;
    }
    if (m === ZOOM_MODES.FIT_HEIGHT) {
      return <Icon name="fitHeight" size={size} style={squared} />;
    }
    return <Icon name="fitPage" size={size} style={squared} />;
  };

  // 2026-05-25: Arrowhead picker — opens below the trigger and shows every
  // option at once (no native select scroll). Closed on outside click.
  const [openAnnotationDropdown, setOpenAnnotationDropdown] = useState(null);
  const setDropdownOpen = useCallback((key, next) => {
    setOpenAnnotationDropdown((current) => {
      const isOpen = current === key;
      const shouldOpen = typeof next === 'function' ? next(isOpen) : next;
      if (shouldOpen) return key;
      return isOpen ? null : current;
    });
  }, []);
  const showArrowheadMenu = openAnnotationDropdown === 'arrowhead';
  const setShowArrowheadMenu = useCallback((next) => setDropdownOpen('arrowhead', next), [setDropdownOpen]);
  const showFontFamilyMenu = openAnnotationDropdown === 'font-family';
  const setShowFontFamilyMenu = useCallback((next) => setDropdownOpen('font-family', next), [setDropdownOpen]);
  const showFontSizeMenu = openAnnotationDropdown === 'font-size';
  const setShowFontSizeMenu = useCallback((next) => setDropdownOpen('font-size', next), [setDropdownOpen]);
  const showStyleMenu = openAnnotationDropdown === 'style';
  const setShowStyleMenu = useCallback((next) => setDropdownOpen('style', next), [setDropdownOpen]);
  const showCounterSeriesMenu = openAnnotationDropdown === 'counter-series';
  const setShowCounterSeriesMenu = useCallback((next) => setDropdownOpen('counter-series', next), [setDropdownOpen]);
  // PASS 7 (2026-09-22): the text-mark BLEND pill — the last native <select> in
  // the desktop chrome, now the same dropdown every other setting uses.
  const showBlendMenu = openAnnotationDropdown === 'blend';
  const setShowBlendMenu = useCallback((next) => setDropdownOpen('blend', next), [setDropdownOpen]);
  // 2026-05-25: Color picker active tab for shapes (rectangle / ellipse).
  // 'fill' swaps the picker to read/write fillColor; 'border' swaps to strokeColor.
  // UX 2026-09-17: it opens on 'border', not 'fill', because that is the channel
  // the four quick dots beside it act on (see resolveAnnotationPaint). It used
  // to open on Fill while the dots set the border, so two neighbouring controls
  // showed two different colours of the same shape — and on a fresh rectangle
  // the tab showed white at 0% opacity, i.e. nothing at all.
  const [colorPickerTab, setColorPickerTab] = useState('border');
  const annotationColorPickerRef = useRef(null);
  // w42 (2026-09-26): the controls the two desktop colour pickers open UNDER —
  // the rainbow "custom colour" disc of the quick colours, or the combined
  // swatch of a two-colour tool. Looked up when the picker is placed, so a
  // re-rendered swatch keeps its picker.
  const fontColorGroupRef = useRef(null);
  // The shape/stroke picker can be opened from the tool bar's colours or from
  // a paint button on the text-selection bar below it, so the control whose
  // press opened it is remembered for as long as it stays open (the same
  // "opener" the dismiss rules use to make a second press a toggle).
  const colourPickerOpenerRef = useRef(null);
  const getAnnotationColourAnchor = useCallback(() => {
    if (!colourPickerOpenerRef.current?.isConnected) {
      const pressed = recentPressedControl();
      // The selection quick bar's colour controls open this same picker.
      colourPickerOpenerRef.current = pressed?.closest?.('#chrome-top-host, #chrome-sub-toolbar-host, [data-selection-quick-bar]') ? pressed : null;
    }
    if (colourPickerOpenerRef.current?.isConnected) return colourPickerOpenerRef.current;
    // w44: the colours live in the formatting row (row 2) now.
    const bar = document.querySelector('[data-chrome-format-row]') || document.getElementById('chrome-top-host');
    return bar?.querySelector('[data-quick-colour-custom], [data-quick-paint-swatch]')
      || bar?.querySelector('[data-quick-colours]')
      || bar?.querySelector('[data-chrome-settings-holder]')
      || null;
  }, []);
  useEffect(() => {
    if (!bottomToolbarApi?.showAnnotationColorPicker) colourPickerOpenerRef.current = null;
  }, [bottomToolbarApi?.showAnnotationColorPicker]);
  // The text-mark palette's measured size, for placing it under its opener.
  const [textMarkupPickerSize, setTextMarkupPickerSize] = useState(null);
  const textMarkupPaletteOpen = !!bottomToolbarApi?.showAnnotationColorPicker
    && ['text-markup', 'text-select'].includes(bottomToolbarApi?.contextTool);
  useLayoutEffect(() => {
    const node = annotationColorPickerRef.current;
    if (!textMarkupPaletteOpen || !node) return undefined;
    const measure = () => setTextMarkupPickerSize((current) => (
      current && current.width === node.offsetWidth && current.height === node.offsetHeight
        ? current
        : { width: node.offsetWidth, height: node.offsetHeight }
    ));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [textMarkupPaletteOpen]);
  const getFontColourAnchor = useCallback(() => (
    fontColorGroupRef.current?.querySelector('[data-quick-colour-custom]')
      || fontColorGroupRef.current
      || null
  ), []);
  // The one resolved paint the colour controls in the tool-properties row all
  // read and write: the quick colour dots, the swatch's ring, and the picker
  // itself. See resolveAnnotationPaint above.
  const annotationPaint = resolveAnnotationPaint(bottomToolbarApi, colorPickerTab);
  // The custom colour disc and the combined swatch (tool bar and selection
  // quick bar alike) open the picker on the channel they show, or close it.
  const toggleAnnotationColourPicker = () => {
    if (!annotationPaint || !bottomToolbarApi) return;
    setColorPickerTab(annotationPaint.isShape ? 'fill' : annotationPaint.quick.tab);
    bottomToolbarApi.setShowAnnotationColorPicker(!bottomToolbarApi.showAnnotationColorPicker);
  };
  // PASS 7 (board 12): the THIRD BAR is shown while the text box or callout tool
  // is merely ARMED, not only once a text box is open for editing. Board 12 is
  // the text-box tool's board and it draws three bars; the formatting a mark is
  // about to be created with is as worth seeing as the formatting it already has,
  // and the user used to have to draw a box and double-click into it to find out
  // what font the next one would use.
  // Owner 2026-10-26: a picked or armed text box / callout shows its REGULAR
  // settings (colour, width, style) first; "Aa" swaps the text settings into
  // the same row in their place, and swaps them back out. So the bar starts
  // hidden, and goes back to hidden whenever text leaves the row or a
  // different text box / callout is picked.
  const [showTextFormatBar, setShowTextFormatBar] = useState(false);
  const textFormatSource = resolveTextFormatting(bottomToolbarApi);
  const textFormatTargetKey = bottomToolbarApi?.textFormatTargetKey ?? null;
  const hasTextFormatSource = !!textFormatSource;
  const lastTextFormatTargetRef = useRef(null);
  useEffect(() => {
    if (!hasTextFormatSource) {
      lastTextFormatTargetRef.current = null;
      setShowTextFormatBar(false);
      return;
    }
    // Opening the picked box for typing drops the key (the editor takes
    // over); only a NEW pick resets the row.
    if (textFormatTargetKey && textFormatTargetKey !== lastTextFormatTargetRef.current) {
      if (lastTextFormatTargetRef.current !== null) setShowTextFormatBar(false);
      lastTextFormatTargetRef.current = textFormatTargetKey;
    }
  }, [hasTextFormatSource, textFormatTargetKey]);
  // UX 2026-09-23 (owner: text colour opacity everywhere text colour is
  // picked). The text colour carries its own opacity (utils/textColorOpacity):
  // the picker edits both, and a quick dot changes the colour but keeps the
  // opacity, the way a highlight's dots keep its strength.
  const textColorParts = splitTextColor(textFormatSource?.state?.fontColor || '#1e293b');
  // The bar is the live editor's whenever there is one; armed, it is the tool's
  // defaults and the "Aa" button decides whether it is on screen.
  // w43 (2026-09-26, owner report): the "Aa" button is the ONLY switch for
  // this bar, in every state - armed, selected AND while a box is open for
  // typing. It used to be forced on during an edit (the Aa went gold and
  // inert), and clicking it then closed the editor instead. Now the bar shows
  // exactly when the user last asked for it; the editor keeps the caret.
  const showTextFormatting = !!textFormatSource && showTextFormatBar;
  // PASS 7: the cluster's own chosen mark is the shared one now — a preset disc
  // rings in its OWN colour, and when the colour is not one of the three the
  // rainbow disc wears the mark instead (QuickColourDots works that out for
  // itself from the value it is given). The combined swatch carries no mark at
  // all, because boards 9, 11 and 12 draw none on it: it IS the current colour.
  // The old `quickColourOnSwatch` flag, which put the mark on the legacy swatch,
  // went with that swatch.
  // UX 2026-09-17: and it goes back to that channel's tab whenever the armed
  // tool changes which channel the dots act on — Counter takes the fill (a
  // pin's colour IS its fill), every other tool takes the border. Only that
  // switch resets it: a user who reaches for the Fill tab on a rectangle keeps
  // Fill while they stay on shapes.
  // Owner 2026-10-02 (Test 16): the picker always OPENS on its left tab —
  // Fill for a shape — because people read left to right. The quick dots
  // still act on quick.tab (the border); only the opening tab changed.
  const quickPaintTab = annotationPaint?.isShape ? 'fill' : annotationPaint?.quick?.tab;
  useEffect(() => {
    if (quickPaintTab) setColorPickerTab(quickPaintTab);
  }, [quickPaintTab]);

  const [showFontColorPicker, setShowFontColorPicker] = useState(false);
  useEffect(() => {
    if (!openAnnotationDropdown) return;
    setShowFontColorPicker(false);
    bottomToolbarApi?.setShowAnnotationColorPicker?.(false);
  }, [bottomToolbarApi?.setShowAnnotationColorPicker, openAnnotationDropdown]);

  useEffect(() => {
    if (!showFontColorPicker) return;
    setOpenAnnotationDropdown(null);
    bottomToolbarApi?.setShowAnnotationColorPicker?.(false);
  }, [bottomToolbarApi?.setShowAnnotationColorPicker, showFontColorPicker]);

  useEffect(() => {
    if (!showFontColorPicker) return;
    const onDown = (e) => {
      if (e.target.closest && e.target.closest('[data-font-color-picker]')) return;
      setShowFontColorPicker(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [showFontColorPicker]);

  useEffect(() => {
    if (!bottomToolbarApi?.richTextEditor) {
      setShowFontColorPicker(false);
      setShowFontFamilyMenu(false);
      setShowFontSizeMenu(false);
    }
  }, [bottomToolbarApi?.richTextEditor]);

  const [counterSeriesContextMenu, setCounterSeriesContextMenu] = useState(null);
  const counterSeriesMenuTriggerRef = useRef(null);
  const counterSeriesContextTriggerRef = useRef(null);
  const counterSeriesContextMenuRef = useRef(null);
  useEffect(() => {
    if (bottomToolbarApi?.contextTool !== 'counter') {
      setShowCounterSeriesMenu(false);
      setCounterSeriesContextMenu(null);
    }
  }, [bottomToolbarApi?.contextTool]);

  useEffect(() => {
    if (showCounterSeriesMenu) return;
    setCounterSeriesContextMenu(null);
  }, [showCounterSeriesMenu]);

  useEffect(() => {
    if (!counterSeriesContextMenu) return;
    const liveSeries = (bottomToolbarApi?.counterSeriesList || []).find(
      (series) => series.seriesId === counterSeriesContextMenu.seriesId,
    );
    if (
      !liveSeries
      || liveSeries.count !== counterSeriesContextMenu.count
      || liveSeries.label !== counterSeriesContextMenu.label
    ) {
      setCounterSeriesContextMenu(null);
    }
  }, [bottomToolbarApi?.counterSeriesList, counterSeriesContextMenu]);

  useEffect(() => {
    if (!bottomToolbarApi?.showAnnotationColorPicker) return;
    setOpenAnnotationDropdown(null);
    setShowFontColorPicker(false);
    setCounterSeriesContextMenu(null);
  }, [bottomToolbarApi?.showAnnotationColorPicker]);

  useEffect(() => {
    if (!showCounterSeriesMenu || counterSeriesContextMenu) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      // An inline rename in the list keeps its Escape (drops the edit only).
      if (event.target?.closest?.('[data-own-escape]')) return;
      event.preventDefault();
      setShowCounterSeriesMenu(false);
      counterSeriesMenuTriggerRef.current?.focus?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [counterSeriesContextMenu, showCounterSeriesMenu]);

  useEffect(() => {
    if (!counterSeriesContextMenu) return undefined;
    const focusFirstItem = window.requestAnimationFrame(() => {
      counterSeriesContextMenuRef.current?.querySelector?.('[role="menuitem"]')?.focus?.();
    });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setCounterSeriesContextMenu(null);
        counterSeriesContextTriggerRef.current?.focus?.();
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = [...(counterSeriesContextMenuRef.current?.querySelectorAll?.('[role="menuitem"]') || [])];
      if (items.length === 0) return;
      event.preventDefault();
      const currentIndex = items.indexOf(document.activeElement);
      const nextIndex = event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowDown'
            ? (currentIndex + 1 + items.length) % items.length
            : (currentIndex - 1 + items.length) % items.length;
      items[nextIndex].focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFirstItem);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [counterSeriesContextMenu]);

  // Formatting popovers share one exclusive layer. Capture-phase dismissal
  // runs before trigger buttons stop propagation, so opening one control
  // reliably closes every peer and clicking the page closes them all.
  useEffect(() => {
    const onDown = (event) => {
      const target = event.target;
      const inside = (selector) => !!target?.closest?.(selector);
      const insideDropdown = inside('[data-annotation-size-control], [data-annotation-size-popover], .annotation-dropdown, [data-annotation-dropdown-popover], [data-counter-series-context-menu]');
      if (!insideDropdown) {
        setOpenAnnotationDropdown(null);
      }
      if (!inside('[data-annotation-color-trigger], [data-annotation-color-picker], .mobile-pdf-colorpicker-surface')) {
        bottomToolbarApi?.setShowAnnotationColorPicker?.(false);
      }
      if (!insideDropdown && !inside('[data-counter-series-menu], [data-counter-series-context-menu]')) {
        setShowCounterSeriesMenu(false);
        setCounterSeriesContextMenu(null);
      }
      if (!insideDropdown && !inside('[data-style-menu]')) setShowStyleMenu(false);
      if (!insideDropdown && !inside('[data-arrowhead-menu]')) setShowArrowheadMenu(false);
      if (!inside('[data-font-color-picker]')) setShowFontColorPicker(false);
      if (!insideDropdown && !inside('[data-font-family-menu]')) setShowFontFamilyMenu(false);
      if (!insideDropdown && !inside('[data-font-size-menu]')) setShowFontSizeMenu(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [bottomToolbarApi?.setShowAnnotationColorPicker]);

  // Dismiss rules R1–R6 (owner 2026-09-23; src/components/dismissRules.js,
  // docs/DISMISS-RULES.md). The handler above is R1 already: it closes the
  // formatting popovers and never consumes, so the same press opens the other
  // dropdown, switches tool or selects the annotation. Registering the open
  // layer adds R2 (a press on the bare page only closes it — no stray stroke)
  // and R5 (Escape closes the topmost popover only: the series context menu
  // before its series menu).
  const formattingPopoverOpen = !!openAnnotationDropdown
    || showFontColorPicker
    || !!counterSeriesContextMenu
    || !!bottomToolbarApi?.showAnnotationColorPicker;
  useEffect(() => {
    if (!formattingPopoverOpen) return undefined;
    return registerLightPopover({
      contains: (target) => Boolean(target?.closest?.('[data-annotation-size-control], [data-annotation-size-popover], .annotation-dropdown, [data-annotation-dropdown-popover], [data-counter-series-menu], [data-counter-series-context-menu], [data-annotation-color-trigger], [data-annotation-color-picker], [data-font-color-picker], [data-style-menu], [data-arrowhead-menu], [data-arrow-ends-menu], [data-font-family-menu], [data-font-size-menu]')),
      close: (_event, reason) => {
        if (reason === 'escape' && counterSeriesContextMenu) {
          setCounterSeriesContextMenu(null);
          counterSeriesContextTriggerRef.current?.focus?.();
          return;
        }
        setOpenAnnotationDropdown(null);
        setShowFontColorPicker(false);
        setCounterSeriesContextMenu(null);
        bottomToolbarApi?.setShowAnnotationColorPicker?.(false);
      },
    });
  }, [bottomToolbarApi?.setShowAnnotationColorPicker, counterSeriesContextMenu, formattingPopoverOpen]);

  // Keyboard/tool-driven selection changes do not necessarily produce a page
  // click. Treat any context change as leaving the previous popover layer.
  useEffect(() => {
    bottomToolbarApi?.setShowAnnotationColorPicker?.(false);
    setOpenAnnotationDropdown(null);
    setShowCounterSeriesMenu(false);
    setCounterSeriesContextMenu(null);
    setShowStyleMenu(false);
    setShowArrowheadMenu(false);
  }, [bottomToolbarApi?.contextTool]);

  /*
   * LeftRail/PDFSidebar API audit (UX 2026-05-13 chrome lift)
   *
   * Ref:
   * - pdfSidebarRef
   *
   * Props currently passed to PDFSidebar:
   * - features, pdfDoc, numPages, pageNum
   * - onNavigateToPage, onNavigateToMatch
   * - searchResults, currentMatchIndex, onSearchResultsChange, onCurrentMatchIndexChange
   * - onDuplicatePage, onDeletePage, onCutPage, onCopyPage, onPastePage
   * - clipboardPage, clipboardType
   * - onRotatePage, onMirrorPage, onResetPage, onReorderPages, pageTransformations, getThumbnail
   * - bookmarks, onBookmarkCreate, onBookmarkUpdate, onBookmarkDelete
   * - spaces, onSpaceCreate, onSpaceUpdate, onSpaceDelete
   * - activeSpaceId, onSetActiveSpace, onExitSpaceMode
   * - onRequestRegionEdit, onCancelRegionEdit
   * - onSpaceAssignPages, onSpaceRenamePage, onSpaceRemovePage, onReorderSpaces
   * - onExportSpaceCSV, onExportSpacePDF
   * - isRegionSelectionActive, shouldShowPage, activeSpacePages
   * - scale, tabId, onPageDrop
   * - getCanvasAnnotationVisibilityState, onToggleCanvasAnnotations
   * - getSurveyAnnotationVisibilityState, onToggleSurveyAnnotations
   * - selectedSpaceId, onToggleRegionOverlay, getRegionOverlayEnabled, isRegionOverlayToggleEnabled
   * - showSurveyPanel, selectedModuleId
   * - cloudSyncStatus, cloudSyncQueueSize, cloudSyncEnabled, cloudSyncOnRetry
   * - presence, currentUserId, currentUserEmail, currentUserDisplayName
   * - onToggleCollapse
   *
   * Loading-state sidebar currently passes inert defaults for the subset needed
   * to keep the rail, sync chip, and presence row visible before the PDF loads.
   */
  const [leftRailApi, setLeftRailApi] = useState(null);
  const [rightRailApi, setRightRailApi] = useState(null);
  const [mobileSurveyRequestKey, setMobileSurveyRequestKey] = useState(0);
  const [mobileSurveyCollapseRequestKey, setMobileSurveyCollapseRequestKey] = useState(0);
  const [mobileSurveyPanelOpen, setMobileSurveyPanelOpen] = useState(false);
  const pendingMobilePanelRequestRef = useRef(null);
  const [mobileDocumentPanelState, setMobileDocumentPanelState] = useState({ isOpen: false, activePanel: 'pages' });
  const [mobileAuxPanel, setMobileAuxPanel] = useState(null);

  // Tab management state
  const HOME_TAB_ID = 'home-tab';
  const [tabs, setTabs] = useState([{ id: HOME_TAB_ID, name: 'Home', file: null, isHome: true }]); // Array of { id, name, file, isHome? }
  const [activeTabId, setActiveTabId] = useState(HOME_TAB_ID);
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const chromeCache = useMemo(() => createTabChromeCache(id => activeTabIdRef.current === id && currentViewRef.current === 'viewer'), []);
  const chromeSetters = useMemo(() => ({
    top: setTopToolbarApi, bottom: setBottomToolbarApi,
    left: setLeftRailApi, right: setRightRailApi,
  }), []);
  useLayoutEffect(() => {
    chromeCache.retain(tabs.filter(tab => !tab.isHome).map(tab => tab.id));
  }, [tabs, chromeCache]);
  useLayoutEffect(() => {
    chromeCache.activate(activeTabId, chromeSetters);
  }, [activeTabId, currentView, chromeCache, chromeSetters]);
  const [documentLockedByTab, setDocumentLockedByTab] = useState({});
  // Track PDFs that are currently being opened to prevent duplicate opens
  const openingPdfsRef = useRef(new Set());
  // 2026-10-07 (phone loading): a document tapped on the home whose PDF is
  // still downloading ({ name } while it does). The screen shows the one quiet
  // "Opening <file>…" from the tap on, and the viewer's own opening state takes
  // over the same words without a blink (QuietLoading keeps one clock).
  const [pendingDocumentOpen, setPendingDocumentOpen] = useState(null);

  // Template management state
  const [appTemplates, setAppTemplates] = useState(() => (
    import.meta.env.DEV
    && typeof window !== 'undefined'
    && Array.isArray(window.__surveyTransitionE2ETemplates)
      ? window.__surveyTransitionE2ETemplates
      : []
  ));

  // A shared template's own Excel layout (Nightly 'own-excel-layouts') rides
  // in the template, so everyone who opens it exports in that layout.
  // Loaded only when a template carries one, to keep it off the first load.
  useEffect(() => {
    if (!appTemplates.some((t) => t?.ownExportKit)) return undefined;
    let off = null;
    let gone = false;
    import('./services/exportFormats/ownKits.js')
      .then(({ registerTemplateKits }) => { if (!gone) off = registerTemplateKits(appTemplates); })
      .catch(() => {});
    return () => { gone = true; off?.(); };
  }, [appTemplates]);

  const handleTemplatesChange = useCallback((nextTemplates) => {
    const normalized = Array.isArray(nextTemplates) ? nextTemplates : [];
    setAppTemplates(normalized);
  }, []);

  const [entities, setEntities] = useState(() => [
    { id: `entity-${Date.now()}-1`, name: 'GC', color: '#E3D1FB' },
    { id: `entity-${Date.now()}-2`, name: 'Subcontractor', color: '#FFF5C3' },
    { id: `entity-${Date.now()}-3`, name: 'My Company', color: '#CBDCFF' },
    { id: `entity-${Date.now()}-4`, name: '100% Complete', color: '#B2FFB2' },
    // A real hex grey: a CSS variable cannot be read by hexToRgba, the page's
    // marker fill or the Excel export (survey audit 2026-10-01).
    { id: `entity-${Date.now()}-5`, name: 'Removed', color: '#959eae' }
  ].map(entity => ({
    ...entity,
    color: hexToRgba(entity.color, 0.2)
  })));

  // Authentication state
  const { user, tier: accountTier, isAuthenticated, loading: authLoading, signOut: authSignOut } = useAuth();
  const accountTierRef = useRef(accountTier);
  accountTierRef.current = accountTier;
  // The account menu on your picture at the foot of an open document's left
  // rail (PDFSidebar; owner 2026-12-24, KAL-999: never at the top right).
  // Settings opens over the document from here, since Home's own Settings
  // sits under the viewer.
  const [docSettingsOpen, setDocSettingsOpen] = useState(false);
  const [docSettingsTab, setDocSettingsTab] = useState(null);
  // Guest links (flag 'guest-links'): /?guest=<secret>
  // opens one shared document without an account (guest/GuestLinkGate.jsx).
  const [guestLinksEnabled, setGuestLinksEnabled] = useState(() => isFeatureOn('guest-links'));
  const [guestLinkToken] = useState(() => (typeof window === 'undefined' ? null : guestTokenFrom(window.location.href)));
  // A guest usually opens the link in a browser that has never been to Survey,
  // so the server's flag answers are not saved yet (flags are read once at
  // load). Hold the sign-in card for a moment and open the guest card as soon
  // as main.jsx's first flag refresh says the flag is on.
  const [guestFlagWait, setGuestFlagWait] = useState(() => Boolean(guestLinkToken) && !guestLinksEnabled);
  useEffect(() => {
    if (guestLinksEnabled || !guestLinkToken) return undefined;
    const check = () => {
      if (!isFeatureOn('guest-links')) return;
      setGuestLinksEnabled(true);
      setGuestFlagWait(false);
    };
    check();
    window.addEventListener(FLAGS_CHANGED_EVENT, check);
    const giveUp = window.setTimeout(() => setGuestFlagWait(false), 4000);
    return () => {
      window.removeEventListener(FLAGS_CHANGED_EVENT, check);
      window.clearTimeout(giveUp);
    };
  }, [guestLinksEnabled, guestLinkToken]);
  // "I have an account" on the guest card hands over to the normal sign-in.
  const [guestChoseSignIn, setGuestChoseSignIn] = useState(false);
  const guestJoinPending = Boolean(guestLinksEnabled && guestLinkToken && !user && !guestChoseSignIn);
  const proLocked = useProLock();
  const { showAuthModal, setShowAuthModal, handleDismiss, signInReason } = useOptionalAuth({ documentOpen: activeTabId !== HOME_TAB_ID });
  const docAccountChrome = useMemo(() => ({
    user: user?.id && !user.is_anonymous ? { id: user.id, name: user.user_metadata?.full_name || user.name || user.email, email: user.email } : null,
    onSettings: () => { setDocSettingsTab(null); setDocSettingsOpen(true); },
    onConnectedStorage: () => dashboardRef.current?.openConnectedStorage(),
    onSignOut: () => { setDocSettingsOpen(false); return authSignOut && authSignOut(); },
    // No account (KAL-1001): the Guest face and its menu stand here too, as on
    // Home. Not while the saved sign-in is still being read, and not for a
    // person on a guest link, who has a badge of their own.
    guest: !user && !authLoading,
    onSignIn: () => { setDocSettingsOpen(false); setShowAuthModal(true); },
  }), [user, authLoading, authSignOut, setShowAuthModal]);

  // Template refetch for PDFViewer
  const { refetch: refetchTemplates } = useTemplates();

  // Survey media files whose removal failed earlier (offline, storage hiccup)
  // are retried at start and whenever the device comes back online
  // (services/surveyMediaDeleteQueue.js). Loaded lazily: it is only needed
  // once someone is signed in.
  const signedInUserId = user?.id || null;
  useEffect(() => {
    if (!signedInUserId) return undefined;
    let stop = null;
    let cancelled = false;
    import('./services/surveyMediaDeleteQueue')
      .then(({ startSurveyMediaDeleteRetry }) => {
        if (!cancelled) stop = startSurveyMediaDeleteRetry(signedInUserId);
      })
      .catch(() => { /* retried on a later start */ });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [signedInUserId]);

  // A rename shows everywhere at once (hooks/documentNameBus.js): the open
  // tabs of that document (tab, tooltip, overflow list, phone header, the
  // viewer's export and print names) and the shell's library list, whether
  // the rename came from the Documents tab, a tab menu or another screen.
  useEffect(() => subscribeDocumentNames((rename) => {
    setTabs((prev) => {
      let changed = false;
      const next = prev.map((tab) => {
        if (persistableDocumentId(tab) !== rename.id || tab.name === rename.name) return tab;
        changed = true;
        return { ...tab, name: rename.name };
      });
      return changed ? next : prev;
    });
    setDocuments((prev) => renameRows(prev, rename));
  }), []);
  // Projects, documents, templates and marks made with no connection reach
  // the server without being opened again (services/offlineLibrarySender.js,
  // offlineMarksSender.js): at the start, right after one is made, when
  // the network comes back, and every half minute while some are waiting (a
  // Wi-Fi with no internet gives no 'online' event when it starts to work).
  useEffect(() => {
    if (!signedInUserId || !isSupabaseAvailable()) return undefined;
    let cancelled = false;
    let stop = null;
    import('./services/offlineLibraryStart')
      .then(({ startOfflineSending }) => {
        if (cancelled) return;
        stop = startOfflineSending({
          client: supabase, userId: signedInUserId, tier: () => accountTierRef.current, fileStamp,
          onNote: (text) => showToast(text, 'info', { duration: 12000 }),
        });
      })
      .catch(() => { /* sent on a later start */ });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [signedInUserId, fileStamp]);
  // Renames made on another device, window or by the owner of a shared
  // document arrive over Realtime (services/documentNameRealtime.js).
  useEffect(() => {
    if (!signedInUserId || !isSupabaseAvailable()) return undefined;
    let stop = null;
    let cancelled = false;
    import('./services/documentNameRealtime')
      .then(({ subscribeDocumentRenames }) => {
        if (!cancelled) stop = subscribeDocumentRenames(supabase, signedInUserId);
      })
      .catch(() => { /* local renames still show; others on the next read */ });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [signedInUserId]);

  // Old display copies of marks that filled the browser's store (KAL-1028).
  useEffect(() => {
    if (!signedInUserId || !isSupabaseAvailable()) return undefined;
    const timer = setTimeout(() => {
      import('./services/renderCopyCheck')
        .then(({ checkOldRenderCopies }) => checkOldRenderCopies({ client: supabase }))
        .catch(() => { /* asked again at the next start */ });
    }, 2000);
    return () => clearTimeout(timer);
  }, [signedInUserId]);

  // Clean up any old localStorage data that might be causing issues
  useEffect(() => {
    // Remove old document data to prevent quota issues
    localStorage.removeItem('pdfDocuments');
  }, []);

  // Clear preferences and settings for non-authenticated users on app load
  // Non-authenticated users should not have their preferences persisted
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      // Clear user preferences and settings
      localStorage.removeItem('dashboardViewMode');
      localStorage.removeItem('projects');
      localStorage.removeItem('templates');
      localStorage.removeItem('pdfViewerZoomPreference');
      // Note: We keep PDF-specific data (pdfData_*, surveyMarkers_*, pdfSidebar_*)
      // as they're needed for the current session, but they won't persist across sessions
      // for non-authenticated users since they're tied to specific PDF files
      // Templates made here with no account come back; the next sign-in may ask about them.
      setAppTemplates(readDeviceTemplates());
      markDeviceTemplatesAsked(null);
    } else if (!authLoading) {
      // An account's list never holds them until it takes them in (Dashboard).
      const onDevice = new Set(readDeviceTemplates().map((t) => t.id));
      if (onDevice.size) setAppTemplates((list) => list.filter((t) => t?.supabaseId || !onDevice.has(t?.id)));
    }
  }, [authLoading, isAuthenticated]);

  // Generate unique tab ID
  const generateTabId = () => `tab-${randomUUID()}`;

  const handleDocumentSelect = (file, filePath = null, options = undefined) => {
    setPendingDocumentOpen(null);
    if (!file) {
      console.error('No file provided to handleDocumentSelect');
      return;
    }

    const pdfKey = getDocumentOpenKey(file, filePath);

    // Check if this PDF is already being opened (prevents duplicate opens when app is slow)
    if (openingPdfsRef.current.has(pdfKey)) {
      return;
    }

    // Check if this file is already open in a tab (excluding home tab).
    // replaceOpen comes from a toast's Undo, whose callback holds the tabs of
    // an older render (the deleted copy's tab still listed): read the
    // current ones, or Undo closed the only real tab (#2031 recheck).
    const openTabs = options?.replaceOpen ? (tabsRef.current || tabs) : tabs;
    const existingTab = openTabs.find(tab => isSameDocumentTab(tab, file, filePath));
    // replaceOpen (a deleted open version, or its Undo): the copy that takes
    // its place gets the open tab, so the strip never shows two tabs of one
    // file (#2031). Already open elsewhere: the gone copy's tab closes.
    const replaceOpenTabId = options?.replaceOpen && activeTabIdRef.current !== HOME_TAB_ID
      ? activeTabIdRef.current
      : null;
    if (existingTab && replaceOpenTabId && existingTab.id !== replaceOpenTabId) {
      setTimeout(() => closeTabsNowRef.current?.([replaceOpenTabId]), 0);
    }

    if (existingTab) {
      // Clear the opening flag in case it was set (shouldn't happen, but just in case)
      openingPdfsRef.current.delete(pdfKey);
      // KAL-46: when the user re-selects a document via the upload flow, a
      // previous failed parse can leave the tab's file in a stuck transient
      // state (mutated to a rewritten Blob carrying __rewrittenForParse: true,
      // or simply the original failed reference). Re-mounting the viewer
      // with that stale reference will NOT re-fire the PDF load effect and
      // the viewer hangs on the loading spinner. To make same-document
      // reopen deterministic in those cases, replace the tab's file with the
      // freshly-selected reference. For healthy already-loaded tabs we keep
      // the existing reference to preserve scroll position / in-flight work.
      const previousFile = existingTab.file;
      const previousLoadFailed = previousFile?.__rewrittenForParse === true
        || previousFile?.__pdfLoadFailed === true;
      if (previousLoadFailed) {
        setTabs(prev => prev.map(tab =>
          tab.id === existingTab.id ? { ...tab, file: file, filePath: filePath ?? tab.filePath } : tab
        ));
        setSelectedPDF(file);
      } else if (selectedPDF !== previousFile) {
        setSelectedPDF(previousFile);
      }
      setActiveTabId(existingTab.id);
      setCurrentView('viewer');
      return;
    }

    // Mark this PDF as being opened
    openingPdfsRef.current.add(pdfKey);
    // Open speed: ask for the cloud file's access check and signed URL now,
    // while the viewer chunk loads (services/openSourceHeadStart.js).
    if (typeof file.arrayBuffer !== 'function' && file.filePath) startOpenSource(file.filePath);

    // Create new tab
    const newTab = {
      id: generateTabId(),
      name: file.name,
      file: file,
      filePath: filePath, // Store file path in tab
      documentId: file?.id != null ? String(file.id) : (file?.documentId != null ? String(file.documentId) : null),
      projectId: file?.projectId ?? file?.project_id ?? null,
      isHome: false,
      viewState: null // Initialize view state
    };

    // Sheet set view: a step to the next sheet takes the open sheet's place
    // in the strip instead of adding a tab.
    // Decided on the newest strip (not this render's), so overlapping opens
    // never replace a tab that is already gone.
    const replaceTabId = options?.replaceTabId || replaceOpenTabId;
    setTabs(prev => (replaceTabId && replaceTabId !== HOME_TAB_ID && prev.some((tab) => tab.id === replaceTabId)
      ? prev.map((tab) => (tab.id === replaceTabId ? newTab : tab))
      : [...prev, newTab]));
    setActiveTabId(newTab.id);
    setSelectedPDF(file);
    setCurrentView('viewer');

    // Clear the opening flag after a short delay to allow the tab to be created
    // This ensures that if the same PDF is clicked again, it will find the existing tab
    setTimeout(() => {
      openingPdfsRef.current.delete(pdfKey);
    }, 100);
  };

  // DEV-ONLY: Auto-open test PDF when loaded via dev test route
  useEffect(() => {
    if (import.meta.env.DEV && (window.__devTestPdf || window.__devTestPdfs)) {
      const files = window.__devTestPdfs || [window.__devTestPdf];
      window.__devTestPdf = null;
      window.__devTestPdfs = null;
      files.forEach((file) => handleDocumentSelect(file));
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The free PDF tools (/tools) hand their result over as ?open=tools: the
  // file waits in this browser's IndexedDB (src/tools/handoff.js) and opens
  // in a tab here, signed in or not.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('open') !== 'tools') return;
    const toolFile = url.searchParams.get('toolFile');
    url.searchParams.delete('open');
    url.searchParams.delete('toolFile');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    import('./tools/handoff.js')
      .then(async ({ takeHandoff }) => {
        if (!toolFile) return takeHandoff();
        const { isToolHandoffId } = await import('./tools/surveyHandoff.js');
        return isToolHandoffId(toolFile) ? takeHandoff(toolFile) : null;
      })
      .then((file) => { if (file) handleDocumentSelect(file); })
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A free tool (/tools) used before signing in or signing up: report which
  // one, once, now that analytics can take the event (src/tools/funnel.js).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has(FREE_TOOL_RESULT_PARAM)) {
      noteFreeToolResultFromLink(url.searchParams.get(FREE_TOOL_RESULT_PARAM));
      url.searchParams.delete(FREE_TOOL_RESULT_PARAM);
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    if (!user?.id) return;
    Promise.all([import('./tools/funnel.js'), import('./utils/surveyAnalytics')])
      .then(([{ takeFreeToolFunnel }, { trackSurveyAnalyticsEvent }]) => {
        const report = takeFreeToolFunnel(user);
        if (report) trackSurveyAnalyticsEvent(report.event, report.properties);
      })
      .catch(() => {});
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A link on one drawing to another opens it in a tab, not in the browser (KAL-1055).
  useEffect(() => onDocumentLink(({ documentId, pageNumber }) => {
    const doc = documents.find((entry) => String(entry?.id) === documentId);
    if (doc) {
      handleDocumentSelect(doc, doc.filePath || doc.file_path || null);
      recordDocumentOpened(doc.id, { userId: user?.id });
      return true;
    }
    if (!user?.id || documentsUserId !== user.id || !supabase) return false;
    void followLinkedDocument(documentId, { pageNumber });
    return true;
  }));

  // A link to a document that isn't in the list: it has a newer version, it is
  // in Archive, or it is gone. Ask the server, then open it or say which.
  const followLinkedDocument = async (documentId, { pageNumber = 1, commentId = null, stopped = () => false } = {}) => {
    let found;
    try { found = await whereDocumentIs(supabase, documentId); } catch (error) {
      if (!stopped()) showToast(failureWords('Couldn’t open that document', error, { alwaysSay: true }), 'error');
      return false;
    }
    if (stopped()) return false;
    const { state, row } = found;
    const open = () => {
      showDocumentPage({ documentId: row.id, pageNumber });
      if (commentId && isFeatureOn('mark-comments')) requestMarkCommentsFocus({ documentId: String(row.id), commentId });
      stableDocumentSelect({ ...row, filePath: row.file_path, supabaseFilePath: row.file_path }, row.file_path);
      recordDocumentOpened(row.id, { userId: user?.id });
    };
    if (state === 'here') {
      open();
      return true;
    }
    setHomeCovered(false);
    if (state === 'gone') {
      showToast('This document can’t be opened. It may have been deleted, or it isn’t shared with this account.', 'error', { duration: 12000 });
      return true;
    }
    const { words, canRestore } = archivedLinkWords(row, user?.id);
    showToast(words, 'info', { duration: 12000, ...(canRestore ? { action: { label: 'Restore and open', id: `linked-restore:${row.id}`, onClick: async () => {
      const { restoreDocument } = await import('./services/documentArchiveService');
      const restored = await restoreDocument(row.id);
      if (!restored.success) { showToast(restored.error, 'error'); return; }
      notifyLibraryChanged();
      open();
    } } } : {}) });
    return true;
  };

  // Someone who opened an invite link while signed out comes back here after
  // signing in; send them on to the invite page so the invite is accepted.
  useEffect(() => {
    if (!user?.id) return;
    let storage = null;
    try { storage = window.localStorage; } catch (_e) { /* private mode */ }
    const destination = pendingInviteRedirect(window.location, storage);
    if (destination) window.location.replace(destination);
  }, [user?.id]);

  // Existing-user share emails and accepted invites land on ?docId=<id>.
  // Wait for the authenticated document list, then use the exact same open
  // path as clicking that document in the dashboard.
  useEffect(() => {
    const deepLinkDocumentId = deepLinkDocumentIdRef.current;
    if (!deepLinkDocumentId) return;
    const documentToOpen = documents.find(
      (document) => String(document?.id) === String(deepLinkDocumentId),
    );
    if (!documentToOpen) return;

    deepLinkDocumentIdRef.current = null;
    const fileToOpen = (
      import.meta.env.DEV
      && documentToOpen.__localFile instanceof File
    )
      ? documentToOpen.__localFile
      : documentToOpen;
    handleDocumentSelect(
      fileToOpen,
      documentToOpen.filePath || documentToOpen.file_path || null,
    );
    // Last opened (Nightly 'home-columns') counts a share link's open too.
    recordDocumentOpened(documentToOpen.id, { userId: user?.id });

    const url = new URL(window.location.href);
    const pageLink = readDocumentLink(url.href);
    if (pageLink) showDocumentPage(pageLink);
    // A mention email links to one comment (Nightly, 'mark-comments').
    const commentId = url.searchParams.get('comment');
    if (commentId && isFeatureOn('mark-comments')) {
      requestMarkCommentsFocus({ documentId: String(documentToOpen.id), commentId });
    }
    url.searchParams.delete('comment');
    url.searchParams.delete('page');
    url.searchParams.delete('docId');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, [documents]); // eslint-disable-line react-hooks/exhaustive-deps

  // A link to a document that isn't in the list opens its newest version, or
  // says where it is instead of leaving them on Home with no word (#2595).
  useEffect(() => {
    const documentId = deepLinkDocumentIdRef.current;
    if (!documentId || !user?.id || documentsUserId !== user.id || !supabase) return undefined;
    let stopped = false;
    const url = new URL(window.location.href);
    void followLinkedDocument(documentId, {
      pageNumber: readDocumentLink(url.href)?.pageNumber,
      commentId: url.searchParams.get('comment'),
      // The list may bring it first: then the effect above opens it.
      stopped: () => stopped || deepLinkDocumentIdRef.current !== documentId,
    }).then((answered) => {
      if (!answered) return;
      deepLinkDocumentIdRef.current = null;
      const here = new URL(window.location.href);
      for (const key of ['comment', 'page', 'docId']) here.searchParams.delete(key);
      window.history.replaceState({}, '', `${here.pathname}${here.search}${here.hash}`);
    });
    return () => { stopped = true; };
  }, [documentsUserId, user?.id]);

  const returnToDevHubPreview = () => {
    if (!import.meta.env.DEV || !devPreviewReturnTab) return false;
    const source = new URLSearchParams(window.location.search);
    const workflowE2E = source.get('workflowE2E') === '1';
    const params = new URLSearchParams({
      hubPreview: '1',
      tab: devPreviewReturnTab,
      mobileNav: workflowE2E ? 'tabs' : 'rail',
    });
    if (workflowE2E) {
      params.set('workflowE2E', '1');
      params.set('nativeShell', 'expo');
    } else {
      params.set('longDocs', '1');
    }
    window.location.assign(`/?${params.toString()}`);
    return true;
  };

  const handleTabClick = (tabId) => {
    const tab = tabs.find(t => t.id === tabId);
    if (tab) {
      // Exit selection mode when switching tabs
      if (dashboardRef.current?.exitSelectionMode) {
        dashboardRef.current.exitSelectionMode();
      }

      activeTabIdRef.current = tabId;
      setActiveTabId(tabId);
      if (tab.isHome) {
        if (returnToDevHubPreview()) return;
        // Home tab - show dashboard
        // setSelectedPDF(null); // Keep selectedPDF to prevent unmounting
        setCurrentView('dashboard');
      } else {
        // PDF tab - show viewer
        setSelectedPDF(tab.file);
        setCurrentView('viewer');
      }
    }
  };

  const handleViewStateChange = useCallback((viewState, targetTabId) => {
    setTabs(prev => {
      let changed = false;
      const floatEqual = (left, right) => Math.abs(Number(left) - Number(right)) < 0.0001;
      const nextTabs = prev.map(tab => {
        // Use targetTabId if provided, otherwise fallback to activeTabId (or checking against tab.id)
        // If targetTabId is provided, we only update that specific tab.
        const isTarget = targetTabId ? tab.id === targetTabId : tab.id === activeTabId;

        if (!isTarget) {
          return tab;
        }

        const previousViewState = tab.viewState;
        if (!previousViewState) {
          changed = true;
          return { ...tab, viewState };
        }

        const unchanged =
          Number(previousViewState.pageNum) === Number(viewState.pageNum) &&
          floatEqual(previousViewState.scale, viewState.scale) &&
          String(previousViewState.zoomMode) === String(viewState.zoomMode) &&
          String(coerceScrollMode(previousViewState.scrollMode)) === String(coerceScrollMode(viewState.scrollMode)) &&
          Number(previousViewState.scrollLeft) === Number(viewState.scrollLeft) &&
          Number(previousViewState.scrollTop) === Number(viewState.scrollTop);

        if (unchanged) {
          return tab;
        }

        changed = true;
        return { ...tab, viewState };
      });

      return changed ? nextTabs : prev;
    });
  }, [activeTabId]);

  // Memoized callback to track unsaved annotations - uses targetTabId to find the correct tab
  const handleUnsavedAnnotationsChange = useCallback((hasUnsaved, targetTabId) => {
    setTabs(prev => {
      // If targetTabId is provided, use it directly.
      // Fallback to finding by selectedPDF if for some reason targetTabId is missing (legacy behavior support)
      if (targetTabId) {
        return prev.map(tab =>
          tab.id === targetTabId ? { ...tab, hasUnsavedAnnotations: hasUnsaved } : tab
        );
      }

      const pdfTab = prev.find(t => t.file === selectedPDF && !t.isHome);
      if (!pdfTab) return prev;
      return prev.map(tab =>
        tab.id === pdfTab.id ? { ...tab, hasUnsavedAnnotations: hasUnsaved } : tab
      );
    });
  }, [selectedPDF]);

  // Track whether each tab has any annotations for tab UI and diagnostics.
  const handleAnnotationsExistChange = useCallback((hasAny, targetTabId) => {
    if (!targetTabId) return;
    setTabs(prev =>
      prev.map(tab =>
        tab.id === targetTabId ? { ...tab, hasAnyAnnotations: hasAny } : tab,
      ),
    );
  }, []);

  // Warn only for unsaved local edits. A successful Cmd/Ctrl+S clears the
  // tab's dirty bit, so a clean reload must not show a false data-loss prompt.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handler = (event) => {
      const activeTab = tabs.find((t) => t.id === activeTabId);
      if (!shouldWarnBeforeUnloadForTab(activeTab) && !tabs.some(hasMarksOnlyInOpenTab) && !anyFileOnlyInTab()) return undefined;
      // Modern browsers ignore the returned string and show their own
      // generic message; the truthy returnValue is what triggers the
      // confirm dialog.
      event.preventDefault();
      event.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [tabs, activeTabId]);

  // Memoized callback to update PDF file
  const handleUpdatePDFFile = useCallback(async (newFile, targetTabId) => {
    const origin = captureTabSource(targetTabId
      ? tabsRef.current.find(tab => tab.id === targetTabId)?.file
      : selectedPDF);
    const durablePath = newFile?.supabaseFilePath || newFile?.filePath || null;
    let saved = null;
    // A PDF unlocked with its password (utils/unlockPdfFile.js) is this tab's
    // copy only: the stored file keeps its password.
    if (newFile?.unlockedForThisTab) {
      if (!isCurrentTabSource(origin, tabsRef.current.find((tab) => tab.id === targetTabId)?.file)) return newFile;
    } else if (isDeviceDocumentId(newFile?.id)) {
      // A file opened with no account: the page change is kept in this
      // browser's copy. Its marks already follow the new pages, so a copy
      // that could not be written must undo the change (the throw does).
      if (!await replaceDeviceFilePages(newFile)) {
        throw new Error('This page change could not be kept on this device.');
      }
    } else if (newFile?.id && durablePath) {
      saved = await replaceDocument(newFile, durablePath, { documentId: newFile.id });
      // The row may now read its own object (its old one is shared with
      // another document) and has a new fingerprint. Carry both, so the next
      // page edit writes there and thumbnails key on the new bytes.
      if (saved.filePath !== durablePath) newFile.supabaseFilePath = saved.filePath;
      newFile.contentSha256 = saved.contentSha256;
    }
    const currentFile = targetTabId
      ? tabsRef.current.find(tab => tab.id === targetTabId)?.file
      : selectedPDF;
    // Storage already moved on (replaceDocument may have forked a new path).
    // Keep the dashboard row in sync even if the tab closed or swapped source
    // so a later open does not reload the previous object.
    setDocuments((prev) => prev.map((document) => (
      document?.id === newFile?.id && !newFile?.unlockedForThisTab
        ? {
          ...document,
          size: newFile.size,
          file_size: newFile.size,
          ...(saved ? { file_path: saved.filePath, content_sha256: saved.contentSha256 } : {}),
          updated_at: new Date().toISOString(),
        }
        : document
    )));
    if (!isCurrentTabSource(origin, currentFile)) return newFile;
    setTabs(prev => {
      if (targetTabId) {
        return prev.map(tab =>
          tab.id === targetTabId && isCurrentTabSource(origin, tab.file)
            ? { ...tab, file: newFile } : tab
        );
      }

      const pdfTab = prev.find(t => t.file === selectedPDF && !t.isHome);
      if (!pdfTab) return prev;
      return prev.map(tab =>
        tab.id === pdfTab.id ? { ...tab, file: newFile } : tab
      );
    });
    // Only update selectedPDF if the updated tab is the active one
    if (!targetTabId || targetTabId === activeTabIdRef.current) {
      setSelectedPDF(current => isCurrentTabSource(origin, current) ? newFile : current);
    }
    return newFile;
  }, [selectedPDF, activeTabId, replaceDocument]);

  // Another window saved new bytes for a document open here (a page change
  // there; Nightly 'page-op-sync', utils/pageOpSync.js). The tab gets a fresh
  // cloud file for them, so its viewer reloads the PDF; the marks already
  // came through the shared document.
  const handleRemotePdfVersion = useCallback((targetTabId, { filePath, contentSha256 } = {}) => {
    if (!targetTabId || !filePath) return;
    storageDownloads(supabase).invalidate(filePath);
    try { void Promise.resolve(pdfByteCache()?.removePath?.(filePath)).catch(() => {}); } catch { /* cache only */ }
    const current = tabsRef.current.find((tab) => tab.id === targetTabId)?.file;
    if (!current?.id) return;
    const next = remotePdfFileDescriptor(current, { filePath, contentSha256 });
    setTabs((prev) => prev.map((tab) => (tab.id === targetTabId && tab.file === current ? { ...tab, file: next } : tab)));
    setSelectedPDF((selected) => (selected === current ? next : selected));
    setDocuments((prev) => prev.map((document) => (
      document?.id === current.id
        ? { ...document, file_path: filePath, content_sha256: contentSha256 || null }
        : document
    )));
  }, []);

  // ---- Desktop tab strip: close, menu, rename, download, restore ----------
  // Drawboard shell audit, Chunk C (2026-10-13). Every close a person makes -
  // the X, a middle-click, the tab menu's Close tab / Close other tabs / Close
  // all tabs and the overflow list - goes through requestCloseTabs, so one
  // rule asks before work is lost: a local file with changes that are not
  // saved (the same rule as the reload warning, beforeUnloadGuard.js). Close
  // all asks once, like Drawboard ("Close all open documents (N)?").
  // closeTabsNow is the close itself; a viewer that failed to load still calls
  // it directly (onCloseAfterFailure): there is nothing to protect.
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const bottomToolbarApiRef = useRef(bottomToolbarApi);
  bottomToolbarApiRef.current = bottomToolbarApi;
  const [askTabConfirmDialog, tabConfirmDialog] = useConfirmDialog();
  // #2351: Save on a close confirm writes each unsaved file first (as Ctrl+S)
  // and the close goes on only if every one was written. A saved file then
  // has nothing for "Close without saving" below to drop.
  const askTabConfirm = async (confirm) => {
    const answer = await askTabConfirmDialog(confirm);
    if (answer === 'save') return saveLocalTabsRef.current(confirm.unsavedIds || []);
    return answer === true;
  };
  const [renameTabId, setRenameTabId] = useState(null);

  const closeTabsNow = (tabIds) => {
    const currentTabs = tabsRef.current;
    const closing = (tabIds || []).filter((id) => id !== HOME_TAB_ID && currentTabs.some((t) => t.id === id));
    if (!closing.length) return;
    const closingSet = new Set(closing);
    const currentActive = activeTabIdRef.current;
    // The tab to the right of the closed active one takes over, else the one
    // to its left, else Home (the old single close did the same).
    const nextActiveId = pickActiveTabAfterClose(currentTabs, closing, currentActive, HOME_TAB_ID);
    setTabs((prev) => prev.filter((t) => !closingSet.has(t.id)));
    if (nextActiveId === currentActive) return;
    if (nextActiveId === HOME_TAB_ID) {
      setActiveTabId(HOME_TAB_ID);
      setSelectedPDF(null);
      setCurrentView('dashboard');
      return;
    }
    const nextTab = currentTabs.find((t) => t.id === nextActiveId);
    setActiveTabId(nextActiveId);
    setSelectedPDF(nextTab?.file || null);
    setCurrentView('viewer');
  };

  const handleTabClose = (tabId) => closeTabsNow([tabId]);

  // device-files (Nightly): "Save to my account" moves a device file into the
  // cloud. Its open tabs close first, so no mark lands on the device copy
  // after its marks are carried over (home/deviceFileActions.js reopens the
  // cloud copy when a tab was open).
  const closeTabsNowRef = useRef(closeTabsNow);
  closeTabsNowRef.current = closeTabsNow;
  useEffect(() => {
    const onLeave = (event) => {
      const deviceId = event?.detail?.deviceId;
      if (!deviceId) return;
      const ids = tabsRef.current.filter((t) => t.file?.id === deviceId).map((t) => t.id);
      if (!ids.length) return;
      event.detail.closed = true;
      closeTabsNowRef.current(ids);
    };
    window.addEventListener(DEVICE_FILE_LEAVE_EVENT, onLeave);
    return () => window.removeEventListener(DEVICE_FILE_LEAVE_EVENT, onLeave);
  }, []);

  // Deleted forever from Archive: its tab has nothing left to show.
  useEffect(() => {
    const onGone = (event) => {
      const documentId = event?.detail?.documentId;
      if (documentId) closeTabsNowRef.current(tabsRef.current.filter((t) => t.file?.id === documentId).map((t) => t.id));
    };
    window.addEventListener(DOCUMENT_GONE_EVENT, onGone);
    return () => window.removeEventListener(DOCUMENT_GONE_EVENT, onGone);
  }, []);

  // A different account signed in on this page without a reload (the old
  // session was ended from another app or copy, then someone else signed in):
  // the old account's documents must not stay open. Left open, the new
  // account kept writing presence and marks to them and got 403s, and could
  // read what the old account had on screen. A session that only lapses
  // (no user, then the same user again) keeps its tabs.
  const lastSignedInUserIdRef = useRef(null);
  useEffect(() => {
    if (!signedInUserId) return;
    const previous = lastSignedInUserIdRef.current;
    lastSignedInUserIdRef.current = signedInUserId;
    if (!previous || previous === signedInUserId) return;
    const ids = tabsRef.current.filter((t) => t.id !== HOME_TAB_ID).map((t) => t.id);
    if (ids.length) closeTabsNowRef.current(ids);
  }, [signedInUserId]);

  // #2351: Save on a close confirm, or on the quit prompt: each tab's viewer
  // writes its file as Ctrl+S does. True only when every one was written; a
  // tab whose viewer did not answer has not been, so it never counts as saved.
  const saveLocalTabs = async (tabIds) => {
    const detail = { tabIds, waits: [] };
    window.dispatchEvent(new CustomEvent(SAVE_LOCAL_FILES_EVENT, { detail }));
    const results = await Promise.all(detail.waits.map((wait) => Promise.resolve(wait).catch(() => false)));
    return results.length === tabIds.length && results.every((saved) => saved === true);
  };
  const saveLocalTabsRef = useRef(saveLocalTabs);
  saveLocalTabsRef.current = saveLocalTabs;

  const requestCloseTabs = async (tabIds, action = 'close') => {
    const ids = (tabIds || []).filter((id) => id !== HOME_TAB_ID);
    if (!ids.length) return;
    const drafts = { tabIds: ids, finished: false };
    window.dispatchEvent(new CustomEvent(FINISH_DRAFTS_EVENT, { detail: drafts }));
    if (drafts.finished) await new Promise((done) => { setTimeout(done, 50); });
    const confirm = closeConfirmFor({ tabs: tabsRef.current, closingIds: ids, action });
    if (confirm && !(await askTabConfirm(confirm))) return;
    // "Close without saving": the closing viewers drop their unsaved local
    // copy first (they are still mounted), so a reload does not bring it back.
    for (const tabId of tabIdsToDiscardOnClose(tabsRef.current, ids)) {
      window.dispatchEvent(new CustomEvent(DISCARD_LOCAL_DRAFT_EVENT, { detail: { tabId } }));
    }
    closeTabsNow(ids);
  };

  const handleTabCloseRequest = (tabId) => requestCloseTabs([tabId], 'close');

  // #2351: desktop File > Close Document (Ctrl/Cmd+W) closes the document in
  // front the same way as its tab's x, never the whole app. On Home it does
  // nothing.
  const requestCloseTabsRef = useRef(requestCloseTabs);
  requestCloseTabsRef.current = requestCloseTabs;
  useEffect(() => {
    if (typeof window.electronAPI?.onCloseDocumentMenu !== 'function') return undefined;
    return window.electronAPI.onCloseDocumentMenu(() => {
      const tabId = activeTabIdRef.current;
      if (tabId && tabId !== HOME_TAB_ID) requestCloseTabsRef.current([tabId], 'close');
    });
  }, []);

  // #2351: a viewer says its document's PDF on this computer is behind its
  // marks (a Ctrl+O file); the close and quit prompts read it off the tab.
  useEffect(() => {
    const onBehind = (event) => {
      const { tabId, behind } = event?.detail || {};
      if (!tabId) return;
      setTabs((prev) => (prev.some((tab) => tab.id === tabId && (tab.localFileBehind === true) !== (behind === true))
        ? prev.map((tab) => (tab.id === tabId ? { ...tab, localFileBehind: behind === true } : tab))
        : prev));
    };
    // KAL-1052: the same for marks this device had no room to keep.
    const onOnlyOpen = (event) => {
      const { tabId, onlyOpen } = event?.detail || {};
      setTabs((prev) => (prev.some((tab) => tab.id === tabId && hasMarksOnlyInOpenTab(tab) !== (onlyOpen === true))
        ? prev.map((tab) => (tab.id === tabId ? { ...tab, marksOnlyInOpenTab: onlyOpen === true } : tab))
        : prev));
    };
    window.addEventListener(LOCAL_FILE_BEHIND_EVENT, onBehind);
    window.addEventListener(MARKS_ONLY_IN_TAB_EVENT, onOnlyOpen);
    return () => {
      window.removeEventListener(LOCAL_FILE_BEHIND_EVENT, onBehind);
      window.removeEventListener(MARKS_ONLY_IN_TAB_EVENT, onOnlyOpen);
    };
  }, []);

  // #2351: the desktop app asks before quitting with unsaved local files.
  // The main process asks which ones (names for its Save / Don't Save /
  // Cancel prompt), then says what was chosen: Save writes each file as
  // Ctrl+S does; Don't Save drops the marks as "Close without saving" does.
  useEffect(() => {
    const api = window.electronAPI;
    if (typeof api?.onQuitListUnsaved !== 'function' || typeof api?.onQuitDecision !== 'function') return undefined;
    let quitTabIds = [];
    const offList = api.onQuitListUnsaved(({ requestId } = {}) => {
      const unsaved = unsavedLocalTabs(tabsRef.current);
      quitTabIds = unsaved.map((tab) => tab.id);
      api.replyQuit?.({
        requestId,
        names: unsaved.map((tab) => tab.name || tab.file?.name || 'Untitled'),
        // Files whose marks stay in Survey either way: the prompt never says
        // their changes are lost.
        keptInSurvey: unsaved.filter(keepsMarksInSurvey).map((tab) => tab.name || tab.file?.name || 'Untitled'),
      });
    });
    const offDecision = api.onQuitDecision(async ({ requestId, decision } = {}) => {
      const tabIds = quitTabIds.filter((id) => tabsRef.current.some((tab) => tab.id === id));
      if (decision === 'discard') {
        for (const tabId of tabIds) {
          window.dispatchEvent(new CustomEvent(DISCARD_LOCAL_DRAFT_EVENT, { detail: { tabId } }));
        }
        api.replyQuit?.({ requestId, ok: true });
        return;
      }
      api.replyQuit?.({ requestId, ok: await saveLocalTabsRef.current(tabIds) });
    });
    return () => { offList?.(); offDecision?.(); };
  }, []);

  // Download from the tab menu = the viewer's own "Export annotated PDF" for
  // that document. A tab that is not in front is brought up first and its
  // export runs as soon as its viewer has the document; a restored tab that
  // was never opened gets a moment for its markup to load.
  const pendingTabDownloadRef = useRef(null);
  const tabDownloadTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(tabDownloadTimerRef.current), []);
  const downloadTab = (tabId) => {
    const tab = tabsRef.current.find((t) => t.id === tabId);
    if (!tab || tab.isHome) return;
    const api = bottomToolbarApiRef.current;
    const inFront = tabId === activeTabIdRef.current && currentView === 'viewer';
    if (inFront && typeof api?.exportAnnotatedPdf === 'function' && api.numPages > 0) {
      api.exportAnnotatedPdf();
      return;
    }
    pendingTabDownloadRef.current = {
      tabId,
      staleApi: inFront ? null : api,
      wasLoaded: !tab.restorePending,
      at: Date.now(),
    };
    if (!inFront) handleTabClick(tabId);
  };
  useEffect(() => {
    const pending = pendingTabDownloadRef.current;
    if (!pending) return;
    const pendingTabId = pending.tabId;
    if (Date.now() - pending.at > 30000 || !tabs.some((t) => t.id === pendingTabId)) {
      pendingTabDownloadRef.current = null;
      return;
    }
    if (activeTabId !== pendingTabId || currentView !== 'viewer') return;
    const api = bottomToolbarApi;
    if (!api || api === pending.staleApi || typeof api.exportAnnotatedPdf !== 'function' || !(api.numPages > 0)) return;
    pendingTabDownloadRef.current = null;
    clearTimeout(tabDownloadTimerRef.current);
    tabDownloadTimerRef.current = setTimeout(() => {
      if (activeTabIdRef.current !== pendingTabId) return;
      bottomToolbarApiRef.current?.exportAnnotatedPdf?.();
    }, pending.wasLoaded ? 0 : 1500);
  }, [bottomToolbarApi, activeTabId, currentView, tabs]);

  // Rename from the tab menu = the home's Rename (Dashboard's rename of the
  // document row). That rename announces the new name on the name bus, so
  // every tab and list shows it at once and goes back if the rename fails
  // (Dashboard shows the error toast).
  const renameTab = renameTabId ? tabs.find((t) => t.id === renameTabId) || null : null;
  const handleRenameTabConfirm = async (nextName) => {
    const tab = tabsRef.current.find((t) => t.id === renameTabId);
    const documentId = persistableDocumentId(tab);
    if (!tab || !documentId) return undefined;
    if (isDeviceDocumentId(documentId)) return renameDeviceFile({ id: documentId, name: tab.name }, nextName);
    const row = documents.find((d) => String(d?.id) === String(documentId)) || { id: documentId, name: tab.name };
    return dashboardRef.current?.renameDocument?.({ ...row, name: tab.name }, nextName);
  };

  const handleTabMenuAction = (action, tabId) => {
    if (action === 'close' || action === 'closeOthers' || action === 'closeAll') {
      requestCloseTabs(tabIdsForCloseAction(tabsRef.current, action, tabId), action);
    } else if (action === 'rename') {
      if (tabsRef.current.some((t) => t.id === tabId)) setRenameTabId(tabId);
    } else if (action === 'download') {
      downloadTab(tabId);
    }
  };

  // Open tabs come back after a reload (per signed-in user; tabs/useTabSession).
  // Restored tabs open through the same path as a share link (?docId=): the
  // library row is the file and the viewer downloads it. Only the tab that was
  // in front loads now; the others wait until they are first shown.
  const restoreActivateRef = useRef(null);
  const fileForRestoredRow = (row) => {
    // Dev seam, exactly as the share-link open uses it: a seeded row's local
    // copy, opened as a plain local file.
    if (import.meta.env.DEV && typeof File !== 'undefined' && row?.__localFile instanceof File) {
      return row.__localFile;
    }
    if (!(row?.file instanceof Blob)) return row;
    // An upload still held in memory: the same metadata the home's open
    // attaches to it.
    const local = row.file;
    if (row.id && !local.id) {
      local.id = row.id;
      local.projectId = row.projectId || row.project_id;
      local.user_id = row.user_id || row.userId || null;
    }
    return local;
  };
  const handleTabSessionRestore = (plan) => {
    const restored = plan.rows.map((row) => {
      const file = fileForRestoredRow(row);
      return {
        id: generateTabId(),
        name: row.name || file?.name || 'Document',
        file,
        filePath: row.filePath || row.file_path || null,
        documentId: String(row.id),
        projectId: row.projectId ?? row.project_id ?? null,
        isHome: false,
        viewState: null,
        // The page and zoom it was left at.
        startAt: plan.places?.[String(row.id)] || null,
        restorePending: true,
      };
    });
    setTabs((prev) => stripInSavedOrder([
      ...prev,
      ...restored.filter((t) => !prev.some((open) => isSameDocumentTab(open, t.file, t.filePath))),
    ], plan.order));
    const target = plan.activeDocumentId
      ? restored.find((t) => t.documentId === plan.activeDocumentId)
      : null;
    restoreActivateRef.current = target?.id || null;
  };
  useTabSession({
    userId: user?.id || null,
    documents,
    documentsUserId,
    tabs,
    activeTabId,
    onRestore: handleTabSessionRestore,
    // Keep the active drawing across reloads at phone width too (#1723);
    // tapping Back sets activeTabId to HOME_TAB_ID (saving active: null), so
    // reloading from Projects stays on Projects and leaving phone mode stays clean.
    enabled: true,
  });
  // The same with no account: the file a visitor had open comes back.
  const openVisitorId = tabs.find((t) => t.id === activeTabId)?.file?.id;
  useVisitorDocument({
    loading: authLoading,
    signedIn: Boolean(user?.id),
    documentId: isDeviceDocumentId(openVisitorId) ? openVisitorId : null,
    read: readVisitorFile,
    onReopen: (file) => handleDocumentSelect(file),
  });
  // Bring the restored front tab up - unless the person already moved on.
  useEffect(() => {
    const targetId = restoreActivateRef.current;
    if (!targetId || !tabs.some((t) => t.id === targetId)) return;
    restoreActivateRef.current = null;
    // A link to another document is still waiting for the newest list: that
    // one comes to the front, so this one is not loaded first (KAL-1053).
    if (deepLinkDocumentIdRef.current) return;
    if (activeTabIdRef.current !== HOME_TAB_ID || currentView !== 'dashboard') return;
    handleTabClick(targetId);
  }, [tabs]); // eslint-disable-line react-hooks/exhaustive-deps
  // A restored tab mounts its viewer the first time it comes to the front.
  useEffect(() => {
    if (!tabs.some((t) => t.id === activeTabId && t.restorePending)) return;
    setTabs((prev) => prev.map((t) => (t.id === activeTabId && t.restorePending ? { ...t, restorePending: false } : t)));
  }, [activeTabId, tabs]);

  const handleTabReorder = (reorderedTabs) => {
    // Ensure home tab is always first
    const homeTab = reorderedTabs.find(t => t.isHome);
    const otherTabs = reorderedTabs.filter(t => !t.isHome);
    if (homeTab) {
      setTabs([homeTab, ...otherTabs]);
    } else {
      setTabs(reorderedTabs);
    }
  };

  // A page dragged onto a tab used to show a placeholder toast (a stub).
  // Nothing in the app drags a page out any more (the Pages panel reorders
  // with pointer events), so the tab strip no longer takes such drops.

  const handleBack = () => {
    if (returnToDevHubPreview()) return;
    // Switch to home tab instead of closing all tabs
    setActiveTabId(HOME_TAB_ID);
    // setSelectedPDF(null); // Keep selectedPDF to prevent unmounting
    setCurrentView('dashboard');
  };

  const handleCreateTemplateRequest = (options) => {
    if (options?.mode === 'open-editor' && options.templateId) {
      // Survey bar "Edit template": the home Templates editor, that template open.
      requestTemplateEditor(options.templateId);
      setActiveTabId(HOME_TAB_ID);
      setCurrentView('dashboard');
    } else if (options?.mode === 'new-template') {
      // The survey panel's empty picker: Templates, a new template open.
      requestTemplateEditor(null, { create: true });
      setActiveTabId(HOME_TAB_ID);
      setCurrentView('dashboard');
    } else if (options?.mode === 'edit' && options.templateId) {
      dashboardRef.current?.openEditTemplateModal?.(options.templateId, {
        moduleId: options.moduleId,
        startAddingCategory: options.startAddingCategory
      });
    } else {
      dashboardRef.current?.openTemplateModal?.();
    }
  };

  // Stable identities for the memoised home screen and tab strip.
  const stableDocumentSelect = useStableHandler(handleDocumentSelect);
  const agentRailRef = useRef(rightRailApi);
  agentRailRef.current = rightRailApi;
  useEffect(() => registerAgentDocumentOpener(async (documentId, templateId, ctx, signal) => {
    if (templateId && !ctx.features?.some((feature) => feature === 'survey_tools' || feature === 'all')) {
      throw new Error('Survey templates require a plan with advanced Survey.');
    }
    const { data: drawing, error } = await supabase.from('documents')
      .select('*').eq('id', documentId).eq('archived', false)
      .is('user_archived_at', null).is('superseded_by', null).single();
    if (error || !drawing?.file_path) throw new Error('Could not open that drawing.');
    signal?.throwIfAborted();
    stableDocumentSelect({ ...drawing, filePath: drawing.file_path, supabaseFilePath: drawing.file_path }, drawing.file_path);
    if (!templateId) return;
    const deadline = Date.now() + 10000;
    let requested = false;
    while (Date.now() < deadline) {
      signal?.throwIfAborted();
      const rail = agentRailRef.current;
      if (rail?.pdfFile?.id === documentId) {
        const template = rail.surveyTemplates?.find((entry) => entry.id === templateId || entry.supabaseId === templateId);
        if (template && rail.selectedTemplate?.id === template.id && rail.showSurveyPanel) return;
        if (template && !requested) {
          rail.onSelectSurveyTemplate(template);
          requested = true;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('The drawing opened, but Survey mode could not start with that template.');
  }), [stableDocumentSelect]);

  const stableDocumentOpenStart = useStableHandler((doc) => {
    setPendingDocumentOpen({ name: doc?.name || '' });
  });
  const stableDocumentOpenEnd = useStableHandler(() => setPendingDocumentOpen(null));
  const stableBack = useStableHandler(handleBack);
  const stableShowAuthModal = useCallback(() => setShowAuthModal(true), [setShowAuthModal]);
  const stableContinueWithoutAccount = useStableHandler(handleDismiss);
  // A "Sign in" pressed far from here (a toast on a tool that needs an
  // account, the Comments or History panel of a file kept on this device).
  useEffect(() => {
    window.addEventListener(ASK_SIGN_IN_EVENT, stableShowAuthModal);
    return () => window.removeEventListener(ASK_SIGN_IN_EVENT, stableShowAuthModal);
  }, [stableShowAuthModal]);
  const stableTabClick = useStableHandler(handleTabClick);
  const stableTabClose = useStableHandler(handleTabClose);
  const stableTabReorder = useStableHandler(handleTabReorder);
  const stableTabCloseRequest = useStableHandler(handleTabCloseRequest);
  const stableTabMenuAction = useStableHandler(handleTabMenuAction);
  const stableRenameTabConfirm = useStableHandler(handleRenameTabConfirm);
  const closeRenameTab = useCallback(() => setRenameTabId(null), []);
  // Crash hunt 2026-10-07 (phone memory): every callback handed to PDFViewer
  // must keep one identity. PDFViewer folds some of them into the rail / tool
  // bar API objects it publishes back into this component's state, so a fresh
  // closure per render chained each published API to the one before it
  // (closure -> this render's scope -> the previous API -> its PDFViewer render
  // -> that render's undo snapshots -> ...). Nothing was ever freed: on a big
  // drawing set a few dozen undo / redo presses held over 1 GB.
  const stableCreateTemplateRequest = useStableHandler(handleCreateTemplateRequest);
  const stableUpdatePDFFile = useStableHandler(handleUpdatePDFFile);
  const stableRemotePdfVersion = useStableHandler(handleRemotePdfVersion);
  const stableUnsavedAnnotationsChange = useStableHandler(handleUnsavedAnnotationsChange);
  const stableAnnotationsExistChange = useStableHandler(handleAnnotationsExistChange);
  const stableViewStateChange = useStableHandler(handleViewStateChange);
  const stableTemplatesChange = useStableHandler(handleTemplatesChange);
  // useTemplates hands back a new refetch every render; a tab behind compares
  // its props to skip renders, so it gets one that keeps its identity.
  const stableRefetchTemplates = useStableHandler(refetchTemplates);
  // Each open tab keeps its own rails (TabChromeSlot). On the phone only the
  // front tab's rails exist: its sheets start closed for every document.
  const railTabs = useMemo(() => tabs.filter((tab) => !tab.isHome && (!isNarrowShell || tab.id === activeTabId)), [tabs, isNarrowShell, activeTabId]);
  // Whether each tab's Survey panel is shut, as its own rail last said, so the
  // shell's copy follows the front tab without the rail being built again.
  const railCollapsedByTabRef = useRef({});
  const railCollapseHandlersRef = useRef({});
  const railCollapseHandlerFor = (tabId) => {
    if (!railCollapseHandlersRef.current[tabId]) {
      railCollapseHandlersRef.current[tabId] = (collapsed) => {
        railCollapsedByTabRef.current[tabId] = collapsed;
        if (activeTabIdRef.current !== tabId) return;
        setMobileSurveyPanelOpen(!collapsed);
        chromeCache.peek(tabId, 'right')?.onCollapseChange?.(collapsed);
      };
    }
    return railCollapseHandlersRef.current[tabId];
  };
  useLayoutEffect(() => {
    const open = new Set(tabs.map((tab) => tab.id));
    for (const ref of [railCollapsedByTabRef, railCollapseHandlersRef]) {
      for (const id of Object.keys(ref.current)) if (!open.has(id)) delete ref.current[id];
    }
  }, [tabs]);
  useLayoutEffect(() => {
    if (activeTabId === HOME_TAB_ID) return;
    setMobileSurveyPanelOpen(railCollapsedByTabRef.current[activeTabId] === false);
  }, [activeTabId]);

  // Determine what to render based on active tab. Keep this before any
  // conditional return because hooks below depend on it.
  const activeTab = tabs.find(t => t.id === activeTabId);
  // "PDF tools…" in the viewer's export menus: the Documents dialog (Dashboard)
  // on the open document. A file that isn't saved to the account yet has no
  // stored copy for the tools to read, so Dashboard explains that instead.
  const openPdfToolsForActiveTab = async () => {
    const openTab = tabs.find((t) => t.id === activeTabId);
    const file = openTab?.file;
    // The pages and form answers as shown, not the upload (round 4 audit,
    // r4c #1-#3: Flatten and Lock gave blank forms, a turned page came out
    // flat). Falls back to the open file's bytes below.
    try {
      const seen = await leftRailApi?.getPdfForTools?.();
      if (seen?.byteLength > 0) {
        dashboardRef.current?.openPdfTools?.([{ id: file?.id || null, name: openTab?.name || file?.name, file_path: file?.supabaseFilePath || null, project_id: file?.projectId ?? null, blob: new Blob([seen], { type: 'application/pdf' }), asSeen: true }]);
        return;
      }
    } catch (err) {
      console.warn('[PdfTools] could not build the shown pages; using the open file', err);
    }
    // The open tab already holds the PDF, so the tools work offline too. A
    // streamed open (#1097) has no File, only the library row: take the bytes
    // from the viewer's loaded pdf.js document instead of downloading again.
    let blob = file instanceof Blob && file.size > 0 ? file : null;
    let readBytes = null;
    if (!blob) {
      try {
        const data = await leftRailApi?.pdfDoc?.getData?.();
        readBytes = data?.byteLength ?? null;
        if (data?.byteLength > 0) blob = new Blob([data], { type: 'application/pdf' });
      } catch (err) {
        console.warn('[PdfTools] could not read the open document', err);
      }
      if (!blob) {
        console.warn('[PdfTools] open tab has no bytes', JSON.stringify({
          file: file ? (file.constructor?.name || typeof file) : null,
          size: file?.size ?? null,
          rail: Boolean(leftRailApi),
          pdfDoc: leftRailApi?.pdfDoc ? (leftRailApi.pdfDoc.constructor?.name || typeof leftRailApi.pdfDoc) : null,
          getData: typeof leftRailApi?.pdfDoc?.getData,
          readBytes,
        }));
      }
    }
    dashboardRef.current?.openPdfTools?.([{ id: file?.id || null, name: openTab?.name || file?.name, file_path: file?.supabaseFilePath || null, project_id: file?.projectId ?? null, blob }]);
  };
  const openPdfToolsRef = useRef(openPdfToolsForActiveTab);
  openPdfToolsRef.current = openPdfToolsForActiveTab;
  // The phone viewer's More menu asks for it with an event.
  useEffect(() => {
    const open = () => openPdfToolsRef.current();
    window.addEventListener('survey-open-pdf-tools', open);
    return () => window.removeEventListener('survey-open-pdf-tools', open);
  }, []);
  // The phone viewer has no tab strip, so its More menu asks to rename the
  // open document with an event; the same dialog the tab menu opens.
  const signedInForRename = Boolean(user?.id);
  // Home's own rule for Rename (documentPermissions.js), for the open tabs.
  const notMineToRename = useMemo(() => new Set((documents || [])
    .filter((row) => row?.id && user?.id && manageSelectionBlock([row], user.id, 'rename'))
    .map((row) => String(row.id))), [documents, user?.id]);
  useEffect(() => {
    const rename = () => {
      const tab = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
      if (tab && !tab.isHome && canRenameTab(tab, signedInForRename, notMineToRename)) setRenameTabId(tab.id);
    };
    window.addEventListener(RENAME_OPEN_DOCUMENT_EVENT, rename);
    return () => window.removeEventListener(RENAME_OPEN_DOCUMENT_EVENT, rename);
  }, [signedInForRename, notMineToRename]);
  const isViewerVisible = activeTab && !activeTab.isHome && selectedPDF && currentView === 'viewer';
  // The parts seen only over a document are put in place with the first one, so
  // Home does not ask for their code as it starts. They stay after that.
  const [viewerWasShown, setViewerWasShown] = useState(false);
  if (isViewerVisible && !viewerWasShown) setViewerWasShown(true);
  // A See plans button over an open document (KAL-1046): Home is inert there,
  // so its own Settings would show but take no click. This one opens instead
  // (home/openSettings.js).
  const isDocumentOpen = Boolean(isViewerVisible);
  // Home draws the rest of a long list only while it is in front
  // (home/rowsInTurn.js).
  useLayoutEffect(() => {
    if (isDocumentOpen) setHomeCovered(true);
    else if (deepLinkDocumentIdRef.current) expectDocumentOverHome();
    else setHomeCovered(false);
  }, [isDocumentOpen]);
  useEffect(() => {
    if (!isDocumentOpen) return undefined;
    const onOpen = (event) => {
      setDocSettingsTab(event.detail?.tab || null);
      setDocSettingsOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen);
    setDocumentShown(true);
    return () => {
      setDocumentShown(false);
      window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen);
    };
  }, [isDocumentOpen]);
  // The rails stand from the first frame a document opens in: how they last
  // looked, until the viewer's own are there (public/rail-paint.js, KAL-999).
  const railsUp = Boolean(isViewerVisible);
  useLayoutEffect(() => {
    if (!railsUp) return undefined;
    window.railPaint?.show('doc');
    return () => window.railPaint?.hide();
  }, [railsUp]);
  // Hide all marks (Nightly, 'hide-marks'): an eye in the right rail and a
  // chip over the page while they are hidden (utils/marksHidden.js).
  const [hideMarksEnabled] = useState(() => isFeatureOn('hide-marks'));
  const [lineDashesOn] = useState(() => isFeatureOn('line-dashes'));
  const [eraserLookOn] = useState(() => isFeatureOn('eraser-look'));
  const [pinsOn] = useState(() => isFeatureOn('comment-pins'));
  // Nightly 'page-spreads': Single / Double / Cover rows in the Page fit card.
  const [pageSpreadsOn] = useState(() => isFeatureOn('page-spreads'));
  const pageSpread = usePageSpreadMode();
  const pageContinuous = usePageContinuous();
  const pageDirection = usePageDirection();
  const allMarksHidden = useMarksHidden();
  // Full screen (flag 'focus-mode'; utils/focusMode.js). Owner 2026-11-10:
  // "What is the point of full screen" when it took away the tabs, both rails
  // and with them Survey mode. It is now just the browser's full screen: the
  // tabs, both rails and the tool bar all stay; only the browser and OS
  // chrome go. The rail button, Ctrl/Cmd+Shift+F or Esc leave it.
  const [focusModeEnabled] = useState(() => isFeatureOn('focus-mode'));
  const [isFullscreen, setIsFullscreen] = useState(() => typeof document !== 'undefined' && Boolean(document.fullscreenElement));
  const toggleFocusMode = useCallback((next) => {
    const want = typeof next === 'boolean' ? next : !document.fullscreenElement;
    if (want) enterBrowserFullscreen();
    else leaveBrowserFullscreen();
  }, []);
  useEffect(() => {
    if (!focusModeEnabled) return undefined;
    const onFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => document.removeEventListener('fullscreenchange', onFullscreen);
  }, [focusModeEnabled]);
  useEffect(() => {
    // Only while a document is open: on Home the chord is the browser's own.
    if (!focusModeEnabled || !isViewerVisible) return undefined;
    const onKey = (event) => {
      if (!isFocusModeKey(event) || isTypingTarget(event.target)) return;
      // Capture, ahead of the viewer's Ctrl/Cmd+F (search) handler.
      event.preventDefault();
      event.stopImmediatePropagation();
      toggleFocusMode();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focusModeEnabled, toggleFocusMode, Boolean(isViewerVisible)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Alt+Shift+] / [ steps through the open documents (Nightly, 'tab-keys').
  const [tabKeysEnabled] = useState(() => isFeatureOn('tab-keys'));
  useEffect(() => {
    if (!tabKeysEnabled) return undefined;
    const onKey = (event) => {
      const step = tabStepForKey(event);
      if (!step || isTypingTarget(event.target)) return;
      const ids = tabsRef.current.filter((tab) => !tab.isHome).map((tab) => tab.id);
      const next = steppedTabId(ids, activeTabIdRef.current, step);
      if (!next || next === activeTabIdRef.current) return;
      event.preventDefault();
      stableTabClick(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tabKeysEnabled]); // eslint-disable-line react-hooks/exhaustive-deps
  // A project's sheets as one set (Nightly, 'sheet-set-view'): Drawboard
  // Projects' previous / next sheet, sheet picker, Shift+Left / Right, List
  // and Grid views. Stepping opens the sheet in the open sheet's tab.
  const [sheetSetEnabled] = useState(() => isFeatureOn('sheet-set-view'));
  const [spotlightEnabled] = useState(() => isFeatureOn('spotlight'));
  const [sheetView, setSheetView] = useState('single');
  const [sheetGridColumns, setSheetGridColumns] = useState(() => {
    try { return parseGridColumns(window.localStorage.getItem('survey.sheetGridColumns')); } catch (_e) { return parseGridColumns(null); }
  });
  // The sheets Open all chose (the list as it stood, or the ticked rows);
  // the set stays narrowed to them while one of them is open.
  const [sheetSetIds, setSheetSetIds] = useState(null);
  const sheetActiveTab = sheetSetEnabled ? tabs.find((tab) => tab.id === activeTabId && !tab.isHome) : null;
  const sheetActiveDocId = sheetActiveTab?.file?.id ?? null;
  const sheetSet = useMemo(() => {
    if (!sheetSetEnabled || sheetActiveDocId == null) return [];
    const row = documents.find((d) => String(d?.id) === String(sheetActiveDocId));
    const projectId = row?.project_id ?? sheetActiveTab?.file?.projectId ?? sheetActiveTab?.file?.project_id ?? null;
    // Home keeps each person's own Files order (Dashboard's project
    // preferences); stepping follows it, as Drawboard follows its list.
    let preferences = null;
    try { preferences = JSON.parse(window.localStorage.getItem(`survey-project-preferences:${user?.id || 'guest'}`) || 'null'); } catch (_e) { preferences = null; }
    const set = narrowSheets(projectSheets(documents, projectId, storedProjectOrder(preferences, projectId)), sheetSetIds, sheetActiveDocId);
    return set.length > 1 && set.some((d) => String(d.id) === String(sheetActiveDocId)) ? set : [];
  }, [sheetSetEnabled, sheetActiveDocId, documents, user?.id, sheetSetIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheetSetRef = useRef(sheetSet);
  sheetSetRef.current = sheetSet;
  // One sheet opens at a time. A step, pick or Spotlight "go" that comes
  // while another is still asking to close or loading waits, and only the
  // latest one waiting opens next (a presenter's last sheet always arrives).
  const sheetOpeningRef = useRef(false);
  const sheetWaitingRef = useRef(null);
  const openSheet = async (doc) => {
    if (!doc) return;
    if (sheetOpeningRef.current) { sheetWaitingRef.current = doc; return; }
    sheetOpeningRef.current = true;
    try {
      let next = doc;
      while (next) {
        sheetWaitingRef.current = null;
        const open = tabsRef.current.find((tab) => !tab.isHome && String(tab.file?.id) === String(next.id));
        if (open) stableTabClick(open.id);
        else await openSheetNow(next);
        next = sheetWaitingRef.current;
      }
    } finally {
      sheetOpeningRef.current = false;
    }
  };
  const openSheetNow = async (doc) => {
    const fromTabId = activeTabIdRef.current;
    const confirm = closeConfirmFor({ tabs: tabsRef.current, closingIds: [fromTabId], action: 'close' });
    if (confirm && !(await askTabConfirm(confirm))) return;
    for (const tabId of tabIdsToDiscardOnClose(tabsRef.current, [fromTabId])) {
      window.dispatchEvent(new CustomEvent(DISCARD_LOCAL_DRAFT_EVENT, { detail: { tabId } }));
    }
    // A presenter's followers hear "go" on this sheet's channel before the
    // tab is replaced and the channel closes (Nightly 'spotlight').
    if (spotlightEnabled) setSpotlightDocument(doc.id);
    await dashboardRef.current?.openDocument?.(doc, { replaceTabId: fromTabId });
  };
  const stepSheet = (step) => {
    const currentId = tabsRef.current.find((tab) => tab.id === activeTabIdRef.current)?.file?.id;
    const next = steppedSheet(sheetSetRef.current, currentId, step);
    if (next) openSheet(next);
  };
  const stableStepSheet = useStableHandler(stepSheet);
  const openSheetSingle = useStableHandler((doc) => { setSheetView('single'); openSheet(doc); });
  // A press in List / Grid makes that sheet the current one and stays there,
  // as Drawboard; a double press (or View single) shows it alone.
  const makeSheetCurrent = useStableHandler((doc) => { openSheet(doc); });
  const chooseSheetGridColumns = useStableHandler((n) => {
    const next = parseGridColumns(n);
    setSheetGridColumns(next);
    try { window.localStorage.setItem('survey.sheetGridColumns', String(next)); } catch (_e) { /* private mode */ }
  });
  const sheetSetShown = sheetSet.length > 1 && Boolean(isViewerVisible);
  // Leaving the set (Home, another tab, a loose file) goes back to the single
  // view, so the next sheet opened is not hidden behind an old List.
  const sheetSetWasShownRef = useRef(false);
  useEffect(() => {
    if (sheetSetWasShownRef.current && !sheetSetShown) { setSheetView('single'); setSheetSetIds(null); }
    sheetSetWasShownRef.current = sheetSetShown;
  }, [sheetSetShown]);
  // Open all asks for the List view for the sheet it opens. The view waits
  // until that sheet is in front with its set; an open that fails (or never
  // shows a set) leaves nothing behind for the next document.
  const pendingSheetViewRef = useRef(null);
  useEffect(() => {
    if (!sheetSetEnabled) return undefined;
    const onView = (event) => {
      const view = event?.detail?.view;
      if (view !== 'single' && view !== 'list' && view !== 'grid') return;
      const forDocId = event?.detail?.forDocId;
      if (forDocId == null) { setSheetView(view); return; }
      const ids = Array.isArray(event?.detail?.ids) ? event.detail.ids.map(String) : null;
      pendingSheetViewRef.current = { view, docId: String(forDocId), ids, at: Date.now() };
    };
    window.addEventListener(SHEET_VIEW_EVENT, onView);
    return () => window.removeEventListener(SHEET_VIEW_EVENT, onView);
  }, [sheetSetEnabled]);
  useEffect(() => {
    const pending = pendingSheetViewRef.current;
    if (!pending || !isViewerVisible || sheetActiveDocId == null) return;
    pendingSheetViewRef.current = null;
    // Only the sheet it was asked for, and only soon after (a slow open is
    // fine; a sheet opened much later is not the one Open all meant).
    if (String(sheetActiveDocId) === pending.docId && Date.now() - pending.at < 120_000) {
      setSheetSetIds(pending.ids);
      if (sheetSetShown) setSheetView(pending.view);
    }
  }, [sheetSetShown, sheetActiveDocId, Boolean(isViewerVisible)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sheetSetShown) return undefined;
    const onKey = (event) => {
      const step = sheetStepForKey(event);
      if (!step || (isTypingTarget(event.target) && !onSheetBarButton(event.target)) || event.target?.closest?.('[role="dialog"]')) return;
      // Shift+arrows also nudge a picked mark by 10; that handler claims the
      // key (preventDefault), so the sheet only changes when nothing else did.
      setTimeout(() => { if (!event.defaultPrevented) stableStepSheet(step); }, 0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetSetShown, stableStepSheet]);
  // Back (browser gesture, Android button) closes the open sheet, then the
  // document, instead of leaving Survey (Nightly, 'back-button').
  const [backButtonEnabled] = useState(() => isFeatureOn('back-button'));
  const [toolQuickColoursOn] = useState(() => isFeatureOn('tool-quick-colours'));
  const [toolStylePreviewOn] = useState(() => isFeatureOn('tool-style-preview'));
  useEffect(() => {
    if (!backButtonEnabled || !isViewerVisible) return undefined;
    // KAL-963: Android's back slides the document out, as its back arrow does.
    return installViewerBack(window, () => slideBackFromHistory(() => stableBack()));
  }, [backButtonEnabled, Boolean(isViewerVisible)]); // eslint-disable-line react-hooks/exhaustive-deps
  // On home, back closes an open sheet or dialog (Settings, Share...) first.
  useEffect(() => {
    if (!backButtonEnabled || isViewerVisible) return undefined;
    return installHomeBack(window);
  }, [backButtonEnabled, Boolean(isViewerVisible)]); // eslint-disable-line react-hooks/exhaustive-deps
  const isMobileViewer = Boolean(isNarrowShell && isViewerVisible);
  // Spotlight (Nightly 'spotlight', annotationSpotlight.js): present your
  // view, or follow someone else's, on the document in front.
  const spotlight = useSpotlight();
  const spotlightDocId = spotlightEnabled && isViewerVisible ? (activeTab?.file?.id ?? null) : null;
  useEffect(() => {
    if (!spotlightEnabled) return;
    setSpotlightIdentity({ userId: user?.id || null, name: user?.user_metadata?.full_name || user?.email || '' });
  }, [spotlightEnabled, user?.id, user?.user_metadata?.full_name, user?.email]);
  useEffect(() => {
    if (!spotlightEnabled) return undefined;
    if (spotlightDocId != null) { setSpotlightDocument(spotlightDocId); return undefined; }
    // Home (or no tab): presenting and following end at once, so nothing
    // opened from Home is sent to followers on the old sheet's channel.
    if (!activeTab || activeTab.isHome || currentView !== 'viewer') { setSpotlightDocument(null); return undefined; }
    // Otherwise a document is still loading in its tab: wait out the blink of
    // one sheet replacing another.
    const timer = setTimeout(() => setSpotlightDocument(null), 1500);
    return () => clearTimeout(timer);
  }, [spotlightEnabled, spotlightDocId, Boolean(activeTab?.isHome), Boolean(activeTab), currentView]); // eslint-disable-line react-hooks/exhaustive-deps
  // The presenter opened another document: a follower opens it too.
  useEffect(() => {
    const go = spotlight.go;
    if (!spotlightEnabled || !go) return;
    clearSpotlightGo(go.seq);
    const doc = documents.find((d) => String(d?.id) === String(go.documentId));
    if (doc) openSheet(doc);
  }, [spotlightEnabled, spotlight.go]); // eslint-disable-line react-hooks/exhaustive-deps
  // Shift+S flips snapping (the rail's magnet button says the same).
  useSnappingShortcut(Boolean(isViewerVisible));
  useViewerReturnQuiet(Boolean(isViewerVisible), activeTabId);
  // Pinned tools dock (Survey Nightly only, beta flag 'pinned-tools'):
  // components/PinnedToolsDock.jsx. Read once at load, like every flag.
  const [pinnedToolsEnabled] = useState(() => isFeatureOn('pinned-tools'));
  // Nightly 'survey-mode-tools' (owner 2026-11-23): the Survey chip beside
  // Undo / Redo says you are in Survey mode and leaves it.
  const [initialSurveyChip] = useState(() => isFeatureOn('survey-mode-tools'));
  // The lazy viewer may mount after the rollout flags refresh. Its choice
  // also controls the old Exit button. Keep exactly one way out of Survey.
  const surveyModeChipEnabled = bottomToolbarApi?.surveyModeToolsOn ?? initialSurveyChip;
  // When the active tab last changed: the Survey mode chip's coming and going
  // in the next moment follows the tab, not the person, so it doesn't move.
  const chipTabSwitchRef = useRef({ tab: activeTabId, at: -Infinity });
  if (chipTabSwitchRef.current.tab !== activeTabId) {
    chipTabSwitchRef.current = { tab: activeTabId, at: globalThis.performance?.now?.() ?? Date.now() };
  }
  const chipTabJustSwitched = ((globalThis.performance?.now?.() ?? Date.now()) - chipTabSwitchRef.current.at) < CHIP_TAB_SWITCH_STILL_MS;
  // The phone header opens the shared export dialog with an event.
  // What the export dialog was opened for: 'pdf', 'pptx', 'onedrive' or
  // 'google' (the Share menu's rows, utils/shareMenuRows.js); null is closed.
  const [exportPdfDialogKind, setExportPdfDialogKind] = useState(null);
  // Share from inside a document (Drawboard PDF Pro trial audit 2026-11-09:
  // Drawboard shares from its viewer top bar; Survey only from Home). The
  // owner gets Manage access, anyone else the plain Share dialog, as on Home.
  const [viewerShareEnabled] = useState(() => isFeatureOn('viewer-share'));
  // Nightly 'share-export-one' (owner 2026-11-23): one Share button, its
  // menu sharing first and then every export, as Walkthru's top bar.
  const [shareExportOne] = useState(() => isFeatureOn('share-export-one'));
  const [viewStripEnabled] = useState(() => isFeatureOn('view-strip'));
  // Nightly 'suite-match' (owner 2026-11-29): the calmer View card - five
  // equal view buttons, one word each (utils/viewCardLayout.js).
  const [viewCardCalm] = useState(() => isFeatureOn('suite-match'));
  const [viewerShare, setViewerShare] = useState(null);
  const activeShareDocId = viewerShareEnabled ? persistableDocumentId(activeTab) : null;
  const openViewerShare = () => {
    if (!activeShareDocId || !user?.id || user.is_anonymous) return;
    const row = documents.find((d) => String(d?.id) === String(activeShareDocId))
      || { id: activeShareDocId, name: activeTab?.name || '' };
    setViewerShare({ item: row, name: row.name || activeTab?.name || '', manage: row.user_id === user.id });
  };
  useEffect(() => {
    if (!canFetchChunksNow()) return;
    if (pinnedToolsEnabled) PinnedToolsDockChunk.load().catch(() => {});
    ExportPdfDialogChunk.load().catch(() => {});
    SurveyReportDialogChunk.load().catch(() => {});
    if (viewerShareEnabled) {
      ShareModalChunk.load().catch(() => {});
      AccessManagementModalChunk.load().catch(() => {});
    }
  }, [pinnedToolsEnabled, viewerShareEnabled]);
  // Home's own words for the open document, where its owner alone may do it:
  // an editor's Invite could never send, and their Rename opened nothing.
  const activeDocumentRow = activeShareDocId && user?.id && !user.is_anonymous
    ? documents.find((d) => String(d?.id) === String(activeShareDocId)) || null : null;
  const activeShareBlock = activeDocumentRow ? shareBlockReason(activeDocumentRow, user.id) : null;
  const activeRenameBlock = activeDocumentRow ? manageSelectionBlock([activeDocumentRow], user.id, 'rename') : null;
  const openViewerShareRef = useRef(openViewerShare);
  openViewerShareRef.current = openViewerShare;
  useEffect(() => {
    if (!viewerShareEnabled) return undefined;
    const open = () => openViewerShareRef.current();
    window.addEventListener(OPEN_VIEWER_SHARE_EVENT, open);
    return () => window.removeEventListener(OPEN_VIEWER_SHARE_EVENT, open);
  }, [viewerShareEnabled]);
  useEffect(() => {
    const open = () => setExportPdfDialogKind('pdf');
    window.addEventListener(OPEN_EXPORT_PDF_EVENT, open);
    return () => window.removeEventListener(OPEN_EXPORT_PDF_EVENT, open);
  }, []);

  // Version history (Survey Nightly only, beta flag 'document-versions'):
  // components/DocumentVersionsButton.jsx.
  const [documentVersionsEnabled] = useState(() => isFeatureOn('document-versions'));
  // Comments on marks (Survey Nightly only, beta flag 'mark-comments'):
  // sidebar/CommentsPanel.jsx in the left rail, Comment on the selection bar.
  const [markCommentsEnabled] = useState(() => isFeatureOn('mark-comments'));
  const commentOnMark = useCallback((item) => {
    const documentId = activeTab?.file?.id;
    if (!documentId || !item?.id) return;
    requestMarkCommentsFocus({ documentId: String(documentId), markId: item.id, pageNumber: item.pageNumber });
  }, [activeTab?.file?.id]);
  // Which open copies a newer one replaced, by document id. A tab's file
  // keeps the superseded_by it was opened with, which a later upload, a
  // deleted version or its Undo never update, so this record wins over it and
  // outlives the versions list (a document switch clears that list). The
  // latest word wins: a version change or the open copy's fresh list.
  const [versionChain, setVersionChain] = useState(() => ({}));
  const markDocSuperseded = useCallback((id, superseded = true) => {
    if (!id) return;
    setVersionChain((prev) => withChainLinks(prev, { [id]: superseded }, { fromList: true }));
  }, []);
  const documentVersions = useDocumentVersions(documentVersionsEnabled ? activeTab?.file?.id || null : null, handleDocumentSelect, markDocSuperseded);
  const fileSuperseded = (file) => isFileSuperseded(file, versionChain);
  useEffect(() => {
    const onChanged = (e) => {
      const links = chainLinksAfter(e?.detail);
      setVersionChain((prev) => withChainLinks(prev, links));
    };
    window.addEventListener(DOCUMENT_VERSIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(DOCUMENT_VERSIONS_CHANGED_EVENT, onChanged);
  }, []);
  // Work done here on a copy that turns out to be an older version goes on to the newest one (KAL-1055).
  const supersededOpenId = fileSuperseded(activeTab?.file) ? activeTab.file.id : null;
  useEffect(() => {
    if (!supersededOpenId || !user?.id) return;
    import('./services/offlineMarksSender.js').then((sender) => sender.noteWorkOnOlderVersion(user.id, supersededOpenId)).catch(() => {});
  }, [supersededOpenId, user?.id]);
  // An older version opens read-only, with a bar to the current one.
  const olderVersionOpen = documentVersions.open && !documentVersions.open.isCurrent ? documentVersions.open : null;
  const currentVersion = documentVersions.versions.find((v) => v.isCurrent) || null;
  // Drawboard keys (Nightly 'drawboard-keys'): Alt+O / Alt+U open the next /
  // previous version, the same way the Versions list opens one.
  const [drawboardKeysEnabled] = useState(() => isFeatureOn('drawboard-keys'));
  const documentVersionsRef = useRef(documentVersions);
  documentVersionsRef.current = documentVersions;
  useEffect(() => {
    if (!drawboardKeysEnabled || !isViewerVisible) return undefined;
    const onKey = (event) => {
      const step = versionStepForKey(event);
      if (!step || isTypingTarget(event.target) || event.target?.closest?.('[role="dialog"]')) return;
      const state = documentVersionsRef.current;
      const next = steppedVersion(state.versions, state.open?.id, step);
      if (!next) return;
      event.preventDefault();
      state.openVersion(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawboardKeysEnabled, Boolean(isViewerVisible)]); // eslint-disable-line react-hooks/exhaustive-deps

  // OneDrive save-back (Survey Nightly only, beta flag 'drive-sync-back'):
  // a document opened from OneDrive writes its marked-up PDF back there.
  const [driveSyncEnabled] = useState(() => isFeatureOn('drive-sync-back'));
  const [driveSyncCardOpen, setDriveSyncCardOpen] = useState(false);
  const [surveyReportOn] = useState(() => isFeatureOn('survey-report'));
  const [sheetSyncOn] = useState(() => isFeatureOn('sheet-team-sync'));
  const [surveyReportOpen, setSurveyReportOpen] = useState(false);
  const exportDriveBytes = useCallback(async () => {
    const result = await bottomToolbarApiRef.current?.exportPdfWithOptions?.({ mode: 'annotated', deliver: false });
    return result?.ok && result.bytes ? result.bytes : null;
  }, []);
  const driveSync = useDriveSyncBack({
    documentId: driveSyncEnabled && user?.id ? activeTab?.file?.id || null : null,
    enabled: driveSyncEnabled && Boolean(user?.id),
    exportBytes: exportDriveBytes,
  });

  // The Share menu's rows, the same on the desktop top bar and the phone rail.
  // With no account, a row that needs one opens the sign-in box; a guest from
  // a link (anonymous) can't share, send or save to a drive, so has no row.
  const shareGuest = Boolean(user?.is_anonymous);
  const withAccount = (run) => (shareGuest ? null : (user?.id ? run : stableShowAuthModal));
  const sendOpenDocument = (app) => {
    const id = persistableDocumentId(activeTab);
    const row = id ? documents.find((doc) => String(doc.id) === String(id)) : null;
    if (!row) {
      showToast('This file is only on this device. Save it to your account, then send it.', 'warn');
      return;
    }
    dashboardRef.current?.sendDocumentTransfer(row, app);
  };
  // KAL-1001: Excel, the report and the live sheet are here with Survey off
  // too. Excel always has its row; with no survey item yet it says so.
  const surveyApi = rightRailApi?.pdfFile === activeTab?.file ? rightRailApi : null;
  const shareSurveyTemplate = useMemo(() => surveyTemplateForShare({
    selected: surveyApi?.selectedTemplate,
    templates: surveyApi?.surveyTemplates,
    markers: surveyApi?.surveyMarkers,
    documentKey: surveyMemoryDocumentKey(surveyApi?.pdfFile),
    versionOf: surveyApi?.surveyTemplateVersionForDocument,
  }), [surveyApi?.selectedTemplate, surveyApi?.surveyTemplates, surveyApi?.surveyMarkers, surveyApi?.pdfFile]); // eslint-disable-line react-hooks/exhaustive-deps
  const openLiveSheet = () => {
    if (proLocked('survey')) return;
    askForSheetPanel(activeTab?.file?.id);
    setMobileSurveyRequestKey((key) => key + 1); // unfolds the Survey panel, on a computer too
    if (!surveyApi?.showSurveyPanel) surveyApi?.handleSurveyToggle?.({ look: true });
  };
  // A person who can only view gets the exports and Print, not Share, Send or
  // the job file (SUITE-RULES, "The Share menu").
  const shareViewOnly = bottomToolbarApi?.viewOnly === true;
  const exportReady = typeof bottomToolbarApi?.exportPdfWithOptions === 'function';
  const shareRows = shareMenuRows({
    share: !shareViewOnly && viewerShareEnabled && (activeShareDocId || !user?.id) ? withAccount(openViewerShare) : null,
    sendWalkthru: shareViewOnly ? null : withAccount(() => sendOpenDocument('walkthru')),
    sendPlot: shareViewOnly ? null : withAccount(() => sendOpenDocument('plot')),
    exportPdf: exportReady ? () => setExportPdfDialogKind('pdf') : null,
    // The phone apps have no print window; their share sheet has Print in it.
    print: isNativeApp() ? (exportReady ? () => printOnPhone(bottomToolbarApi.exportPdfWithOptions) : null) : () => window.dispatchEvent(new CustomEvent(PRINT_DOCUMENT_EVENT)),
    exportPptx: exportReady ? () => setExportPdfDialogKind('pptx') : null,
    exportXlsx: surveyApi?.handleExportSurveyToExcel
      ? () => { if (!surveyApi.isExporting && !proLocked('excel')) surveyApi.handleExportSurveyToExcel(null, { template: shareSurveyTemplate }); } : null,
    surveyReport: shareSurveyTemplate && surveyReportOn ? () => { if (!proLocked('excel')) setSurveyReportOpen(true); } : null,
    exportXfdf: bottomToolbarApi?.exportXfdf,
    exportZip: bottomToolbarApi?.exportReviewBundle,
    pdfTools: openPdfToolsForActiveTab,
    saveOneDrive: exportReady ? withAccount(() => setExportPdfDialogKind('onedrive')) : null,
    saveGoogle: exportReady ? withAccount(() => setExportPdfDialogKind('google')) : null,
    driveSync: driveSync.enabled && driveSync.link ? () => setDriveSyncCardOpen(true) : null,
    liveSheet: shareSurveyTemplate && sheetSyncOn && !shareViewOnly && activeTab?.file?.id ? withAccount(openLiveSheet) : null,
    jobFile: !shareViewOnly && typeof bottomToolbarApi?.readForJobFile === 'function' ? () => dashboardRef.current?.downloadJobFile?.({
      id: persistableDocumentId(activeTab) || activeTab?.file?.id || activeTab?.id,
      name: activeTab?.name || activeTab?.file?.name || '',
      projectId: activeTab?.file?.projectId ?? null,
      read: bottomToolbarApi.readForJobFile,
    }) : null,
  }, {
    ...(driveSync.link ? { driveSync: { label: `Sync to ${drivePlace(driveSync.link)}…`, icon: driveIcon(driveSync.link) } } : {}),
    ...(activeShareBlock ? { share: { offReason: activeShareBlock } } : {}),
    ...(shareSurveyTemplate ? {} : { exportXlsx: { offReason: 'Add a survey item to export' } }),
  });

  // Page grid spacing (Survey Nightly only, beta flag 'grid-settings').
  const [gridSettingsEnabled] = useState(() => isFeatureOn('grid-settings'));
  const [snapContentEnabled] = useState(() => isFeatureOn('snap-content'));
  const [paperOverlaysEnabled] = useState(() => isFeatureOn('paper-overlays'));
  const [thinLinesEnabled] = useState(() => isFeatureOn('thin-lines'));
  // The saved Thin PDF lines, Dark pages and Page grid show from the first
  // page, not only once their controls (inside the View card) are opened
  // (#1644, #1643, #2051).
  useEffect(() => {
    applyPageGrid(loadPageGrid());
    if (thinLinesEnabled) {
      applyThinLines(loadThinLines());
      ensureThinLinesFilters();
    }
    if (isFeatureOn('dark-pages')) applyDarkPages(loadDarkPages());
  }, [thinLinesEnabled]);
  // Nightly 'toolbar-settings' (Drawboard VT-33): the left rail's Toolbars
  // card can hide the tool bar; only the desktop viewer honours it (the
  // phone header is its own way back).
  const [toolBarSettingsEnabled] = useState(() => isFeatureOn('toolbar-settings'));
  const [toolBarHidden, setToolBarHidden] = useToolBarHidden();
  // A press on the switch (the card, or a workspace) folds the bar away or
  // back over --motion-panel (utils/toolBarFold.js, KAL-863); the first
  // paint and a change to or from the phone layout apply at once.
  const toolBarAppliedRef = useRef(null);
  useEffect(() => {
    const previous = toolBarAppliedRef.current;
    toolBarAppliedRef.current = { hidden: toolBarHidden, narrow: isNarrowShell };
    const apply = () => applyToolBarHidden(toolBarSettingsEnabled && toolBarHidden && !isNarrowShell);
    if (previous && toolBarSettingsEnabled && !isNarrowShell && !previous.narrow && previous.hidden !== toolBarHidden) {
      // After React's commit: the fold holds the page, which flushes the
      // viewer's render, and must not run inside this effect.
      queueMicrotask(() => foldToolBar({ hidden: toolBarHidden, apply }));
      return;
    }
    cancelToolBarFold();
    apply();
  }, [toolBarSettingsEnabled, toolBarHidden, isNarrowShell]);
  // A pinned tool's Settings (KAL-1066): its settings are the row under the
  // tool bar, so a hidden tool bar comes back and the row is pointed at.
  useEffect(() => {
    if (isNarrowShell) return undefined;
    const onAsk = (event) => {
      if (toolBarHidden) setToolBarHidden(false);
      window.setTimeout(() => showToolSettingsRow(document.querySelector('[data-chrome-format-row]'), {
        wash: 'var(--accent-soft)', keyboard: event.detail?.keyboard,
      }), toolBarHidden ? 240 : 40);
    };
    window.addEventListener(OPEN_TOOL_SETTINGS_EVENT, onAsk);
    return () => window.removeEventListener(OPEN_TOOL_SETTINGS_EVENT, onAsk);
  }, [isNarrowShell, toolBarHidden, setToolBarHidden]);
  // VT-34: the same card can make the tool bar compact (desktop only too).
  const [toolBarCompact] = useToolBarCompact();
  useEffect(() => {
    applyToolBarCompact(toolBarSettingsEnabled && toolBarCompact && !isNarrowShell);
  }, [toolBarSettingsEnabled, toolBarCompact, isNarrowShell]);

  const polylineCurve = usePolylineCurve();
  const pinnedTools = usePinnedTools();
  // PDFs dragged in from the computer onto an open document (owner request
  // 2026-10-13, as in Drawboard): uploaded the same way as the Upload button
  // and each opened in a new tab. Anywhere over the viewer counts, the pages
  // rail included (there is no "insert pages from a file" to compete with);
  // a survey note's own photo drop still wins over its block. Desktop only:
  // a phone cannot drag files in. On Home the Documents / Projects screens
  // have their own drop zones.
  const viewerDropAreaRef = useRef(null);
  const { dropProps: viewerDropProps, overlay: viewerDropOverlay } = useFileDropZone({
    enabled: Boolean(isViewerVisible && !isNarrowShell),
    // A picture held over a page goes on that page, as a pasted one does. Beside
    // the pages it still opens as a document of its own.
    resolveTarget: (event) => {
      const page = isPictureDrag(event.dataTransfer) && isFeatureOn('insert-image') && !placingBlockedReason()
        ? pageElementAt(viewerDropAreaRef.current, event.clientX, event.clientY)
        : null;
      if (page) return { key: `page:${page.dataset.pageNumber}`, kind: 'viewer-picture', el: page, at: { clientX: event.clientX, clientY: event.clientY } };
      return { key: 'viewer', kind: 'viewer', el: viewerDropAreaRef.current };
    },
    onDropFiles: (files, target) => {
      if (target?.kind === 'viewer-picture') { dropImageFiles(files, target.at); return; }
      dashboardRef.current?.uploadDroppedFiles?.(files, { open: true });
    },
  });

  // w42 (2026-09-26, owner report from an 840px split view): the desktop tool
  // bar adapts to narrow windows instead of letting its settings run into
  // Export. Order and reasons: src/utils/responsiveToolbar.js. At 1200px and up
  // (so every normal window) the plan is the bar exactly as it always was.
  // RULED 2026-09-26 owner: flip rows (w44) — the tool bar holds the tool
  // groups and the chosen group's tools; the settings moved down to the
  // formatting row (row 2), which the same hook plans. See utils/toolbarRows.js.
  const topToolbarHostRef = useRef(null);
  // Row 2 (formatting) and row 3 (text formatting) are fixed slots at the top
  // of the sub-toolbar host, in that order, so the rows always stack the same
  // way whatever else drops into the host. Kept in state so the portals that
  // fill them render as soon as the slots exist.
  const formatRowRef = useRef(null);
  const [formatRowEl, setFormatRowEl] = useState(null);
  const [textFormatRowEl, setTextFormatRowEl] = useState(null);
  const attachFormatRow = useCallback((element) => {
    formatRowRef.current = element;
    setFormatRowEl(element);
  }, []);
  // The settings this render put in More, for the hook to weigh bringing back.
  const toolbarOverflowSlotsRef = useRef([]);
  const toolbarPlan = useResponsiveToolbar({
    hostRef: topToolbarHostRef,
    formatRowRef,
    enabled: Boolean(isViewerVisible && !isMobileViewer && bottomToolbarApi),
    overflowSlotsRef: toolbarOverflowSlotsRef,
    widestLoadoutTools: bottomToolbarApi?.widestLoadoutTools,
  });
  // Which group's tools the tool bar shows right of the group icons, and
  // whether the formatting row is on screen (utils/toolbarRows.js).
  const toolBarGroup = bottomToolbarApi
    ? resolveToolBarGroup({ ...bottomToolbarApi, contextTool: bottomToolbarApi.toolBarContextTool ?? bottomToolbarApi.contextTool })
    : null;
  // Nightly 'tool-groups-five': the group button that shows lit is the group
  // whose tools the bar shows, so a Measure (which rides the Line tool) lights
  // Measure, not Shapes. Without the flag, the old rule.
  const toolGroupsFive = Boolean(bottomToolbarApi?.toolGroupsFive);
  // Nightly 'suite-match': a row held open with nothing armed (a cancelled
  // setup card, utils/toolSetupStep.js) keeps its group button lit.
  const toolGroupPressed = (group, toolIds) => (toolGroupsFive
    ? (bottomToolbarApi.activeTool !== 'pan' && bottomToolbarApi.activeTool !== 'select' && toolBarGroup === group)
    : isToolGroupPressed({ activeTool: bottomToolbarApi.activeTool, activeCategoryDropdown: bottomToolbarApi.activeCategoryDropdown, group, toolIds }))
    || isGroupButtonLit({ group, toolRowHold: bottomToolbarApi.toolRowHold, toolBarGroup });
  const formatRowShown = !isMobileViewer && !!isViewerVisible && showsFormatRow(bottomToolbarApi);
  const surveyRowShown = !isMobileViewer && Boolean(bottomToolbarApi?.surveyToolbar) && showsSurveyRow(bottomToolbarApi);
  const surveyToolAvailable = Boolean(bottomToolbarApi?.showSurveyPanel && bottomToolbarApi?.surveyToolbar);
  // RULED 2026-09-26 owner: fixed centred groups + animated loadouts (w47).
  // The loadout (the tools right of the group icons) and row 2's settings
  // crossfade when their set of controls changes, and row 2 fades out when it
  // goes (it stays drawn, data-leaving, for its 140ms fade).
  // Desktop only; instant with prefers-reduced-motion. See
  // utils/loadoutTransition.js for the motion and why.
  // RULED 2026-09-27 owner: morphing icons + one motion language (w49). The
  // crossfade is now: a tool icon in a slot both sets share MORPHS into the
  // new one in place (pen → rectangle → text box), other shared slots stay,
  // extra slots grow in / shrink out from their centres, and nothing slides
  // sideways but a row gliding to its new centre — 200ms ease-in-out for all.
  // (RULED 2026-09-28: row 2 now crossfades as a whole instead — below.)
  const [loadoutSlotEl, setLoadoutSlotEl] = useState(null);
  const [loadoutGhostLayerEl, setLoadoutGhostLayerEl] = useState(null);
  const [formatHolderEl, setFormatHolderEl] = useState(null);
  const [formatGhostLayerEl, setFormatGhostLayerEl] = useState(null);
  const chromeMotion = Boolean(isViewerVisible && !isMobileViewer);
  useLoadoutTransition(loadoutSlotEl, loadoutGhostLayerEl, chromeMotion);
  // KAL-667: tools that do not fit before the right-hand buttons wait in a
  // More menu at the end of the loadout (utils/loadoutOverflow.js).
  const loadoutOverflow = useLoadoutOverflow(loadoutSlotEl, Boolean(isViewerVisible && !isMobileViewer && !isNarrowShell && !toolbarPlan.wrapped), toolbarPlan.shift);
  // RULED 2026-09-28 owner: one motion for row 2 (in-place crossfade), row 3
  // drops down. Row 2 no longer shares the tool bar's morph / grow / shrink:
  // when its set of controls changes the WHOLE row crossfades in place (old
  // out ~90ms, new in ~140ms at its final centred spot, no sideways
  // motion); an unchanged set never animates. See useRowCrossfade.
  // RULED 2026-09-28 owner: row 2 downward swap (w51): the swap is now one
  // downward flow — old row sinks and fades, new row comes down into place a
  // beat later (~185ms), clipped to row 2's band. Same hook, same rule.
  useRowCrossfade(formatHolderEl, formatGhostLayerEl, chromeMotion);
  // Row 2 leaves the way it arrives (useLeavingRow): it stays drawn while it
  // fades, never blinks on a one-render gap, and runs back if wanted again.
  // The Survey row takes row 2's band: row 2 fades out under it the same way
  // (laid over the band while it goes) instead of vanishing in one frame.
  const formatRowOwnsBand = formatRowShown && !surveyRowShown;
  const { leaving: formatRowLeaving, fading: formatRowFading } = useLeavingRow(formatRowEl, formatRowOwnsBand, chromeMotion);
  // The Survey row leaves the way it came: a copy fades up and out where it
  // was (useSurveyRowExit), so the band never empties in one frame.
  const [surveyRowSlotEl, setSurveyRowSlotEl] = useState(null);
  useSurveyRowExit(surveyRowSlotEl, { enabled: chromeMotion, tabId: activeTabId });
  // RULED 2026-09-27 owner: rows 2/3 centred (w48). Rows 2 and 3 are centred
  // under the group icons and never move while their controls are unchanged.
  // RULED 2026-09-28 owner: one motion for row 2 (in-place crossfade), row 3
  // drops down — w48's re-centre GLIDE is gone: a row whose controls change
  // is simply drawn at its new centre (row 2 crossfades there).
  const [textBarEl, setTextBarEl] = useState(null);
  // RULED 2026-09-26 owner: select modes in top bar (w46). With Select armed
  // and nothing picked, Select's Box / Lasso / Text modes sit in the TOOL BAR
  // right of the group icons, where a group's tools go (as pen / highlighter /
  // eraser do for Draw) — and so they do for a picked mark that belongs to no
  // drawing group (a text highlight, or marks of several kinds picked
  // together). Row 2 carries only settings that apply (the text-mark colours
  // in Text mode, a picked mark's settings) and is hidden when none do; it lies
  // over the page, so the page does not move as it comes and goes.
  // RULED 2026-09-27 owner: rows 2/3 centred, animated (w48, was w47's fixed
  // spot under the icons). Row 3 (the Aa bar) is centred under the group icons
  // like row 2 (planTextRow via useResponsiveToolbar), keeping room for the
  // "Text" caption that hangs off its left. Until it has been measured it
  // starts at that caption room.
  // RULED 2026-09-28 owner: row 3 drops down — it appears by coming down from
  // under row 2 (~150ms) and leaves back up (~110ms), never covering row 2 or
  // moving anything; it no longer glides sideways (useDropInRow).
  const textFormatRowLeft = toolbarPlan.textRowLeft
    ?? ((toolbarPlan.formatUsableLeft ?? 0) + 10 + TEXT_ROW_CAPTION_ROOM);
  // Owner Test 41 (2026-10-04): how far row 3 has given ground in a narrow row
  // (tighter gutters, a shorter font pill, a folded style group).
  const textRowLookNow = textRowLook(toolbarPlan.textRowStep || 'full');
  // A row-3 toggle group, or — folded — one compact pill showing `glyph`
  // whose card holds the very same toggle buttons (same look, same
  // keep-the-caret mousedown). It stays open so several can be set at once.
  const renderTextRowFold = (folded, menuKey, label, glyph, glyphSize, buttons) => {
    if (!folded) return buttons;
    return (
      <AnnotationDropdown
        open={openAnnotationDropdown === menuKey}
        onOpenChange={(next) => setDropdownOpen(menuKey, next)}
        label={label}
        preview={<Icon name={glyph} size={glyphSize} color="currentColor" />}
        compact
        contentWidth="0px"
        dataMarker="data-text-row-fold"
        preserveFocus
        // A toggle hands focus back to the text being edited; that must not
        // count as leaving the card (a press anywhere else still closes it —
        // the formatting popovers' shared mousedown handler).
        outsideBoundarySelector="[contenteditable], [data-rich-text-toolbar]"
      >
        <div
          role="toolbar"
          aria-label={label}
          style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
        >
          {buttons}
        </div>
      </AnnotationDropdown>
    );
  };
  // The text controls live in row 2 now (#10): they come with its crossfade.
  useDropInRow(textBarEl, textFormatRowEl, false);
  const selectArmed = !!bottomToolbarApi && isSelectFamilyTool(bottomToolbarApi.activeTool);
  const selectModesInToolBar = selectArmed && toolBarGroup === 'select';
  // r5b #7: a Viewer can't draw, so Draw / Shapes / Survey (and Text, unless
  // they may still comment) show disabled with a "View only" tip instead of
  // looking live and doing nothing (SUITE-RULES states table: Disabled).
  const toolsViewOnly = bottomToolbarApi?.canDraw === false;
  const textViewOnly = toolsViewOnly && bottomToolbarApi?.canWriteComments !== true;
  // Owner 2026-10-01 (Spaces toolbar): "it shouldn't be in a floating toolbar
  // ... make it into a sub-toolbar option." While a Space's areas are being
  // edited the tool bar is in AREAS mode: the area shapes and the Add /
  // Subtract mode stand where a group's tools go (the loadout, so they morph
  // in like any group switch), the app's own Select picks areas (one Select,
  // V as always), Pan and zoom stay. A drawing group (Draw, Shapes, Text,
  // Survey) leaves area editing, keeping the areas, and arms that group, as
  // picking another tool does everywhere (owner 2026-10-26, no Done button).
  // RegionSelectionTool publishes the state; PDFViewer forwards it.
  // The tool publishes its state a render after the viewer enters the mode;
  // until then the bar draws the tool's opening state (Rectangle, Add), so
  // the Areas tools take over in the same frame as the mode and morph in as
  // one change instead of the old set leaving first.
  const regionApi = !isMobileViewer && isAreaEditing(bottomToolbarApi)
    ? (bottomToolbarApi.regionToolbarApi || REGION_TOOLBAR_OPENING_STATE)
    : null;
  const areasMode = Boolean(regionApi);
  // Owner 2026-10-13: with the Survey Marker tool armed, its drawing modes
  // (Rectangle / Freehand / Smart fill) stand where a group's tools go.
  const surveyMarkerModesInToolBar = !areasMode && !isMobileViewer
    && bottomToolbarApi?.activeTool === 'survey-marker' && Boolean(rightRailApi?.showSurveyPanel);
  const areasPanArmed = areasMode && bottomToolbarApi?.activeTool === 'pan';
  const leaveAreasMode = () => { if (areasMode) regionApi.leave?.(); };
  // A group left open from before (Draw's row) must not draw its tools beside
  // the Areas tools.
  useEffect(() => {
    if (areasMode && bottomToolbarApi?.activeCategoryDropdown) {
      bottomToolbarApi.setActiveCategoryDropdown?.(null);
    }
  }, [areasMode, bottomToolbarApi]);
  // A popover whose opener sits in row 2 closes when the row goes away (Pan,
  // Survey Marker placement, closing the document): its anchor has no box left
  // to open under. Desktop only — the phone draws its own pickers.
  useEffect(() => {
    if (isMobileViewer || formatRowShown) return;
    // Only when open: the viewer republishes bottomToolbarApi on its renders,
    // and an unconditional set here added an App render to each (KAL-371:
    // with the page layers' renders that chained into React's update-depth
    // error on a fast scroll through a big set).
    if (openAnnotationDropdown !== null) setOpenAnnotationDropdown(null);
    if (showFontColorPicker) setShowFontColorPicker(false);
    if (bottomToolbarApi?.showAnnotationColorPicker) bottomToolbarApi.setShowAnnotationColorPicker?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the row hides or the bar changes, not when a picker opens
  }, [formatRowShown, isMobileViewer, bottomToolbarApi]);
  // 2026-10-01: the dock stays usable under an open sheet, so a dock button can
  // now be pressed while the Active users sheet (the tool rail's own state) is
  // up. Opening another panel asks the rail to slide that sheet away, keeping
  // one phone sheet at a time.
  const [mobileAuxCloseRequestKey, setMobileAuxCloseRequestKey] = useState(0);

  const openMobileDocumentPanel = useCallback((panelId) => {
    if (rightRailApi?.pdfFile !== activeTab?.file || typeof leftRailApi?.ref?.current?.togglePanel !== 'function') {
      const pending = pendingMobilePanelRequestRef.current;
      pendingMobilePanelRequestRef.current = pending?.tabId === activeTabId && pending.panelId === panelId
        ? null : { tabId: activeTabId, panelId };
      return;
    }
    pendingMobilePanelRequestRef.current = null;
    setMobileSurveyCollapseRequestKey((key) => key + 1);
    setMobileAuxCloseRequestKey((key) => key + 1);
    leftRailApi.ref.current.togglePanel(panelId);
  }, [leftRailApi, rightRailApi, activeTabId, activeTab?.file]);

  // Phone: back closes an open Pages / History / Spaces sheet before it
  // leaves the document (R3-Y: History closed the whole document).
  useBackLayer(Boolean(isMobileViewer && mobileDocumentPanelState.isOpen), () => {
    leftRailApi?.ref?.current?.closePanel?.();
  });

  const toggleMobileDocumentHub = useCallback(() => {
    const activePanel = MOBILE_HUB_PANELS.includes(mobileDocumentPanelState.activePanel)
      ? mobileDocumentPanelState.activePanel
      : 'pages';
    openMobileDocumentPanel(activePanel);
  }, [mobileDocumentPanelState.activePanel, openMobileDocumentPanel]);

  const openMobileSurveyPanel = useCallback(() => {
    if (!mobileSurveyPanelOpen && !rightRailApi?.showSurveyPanel && !rightRailApi?.features?.sharedWalkOpen && proLocked('survey')) return;
    // #2332: on Free the sheet stays shut and the one Pro toast says why
    // (the viewer's toggle shows it). Unknown until the viewer registers.
    if (!mobileSurveyPanelOpen && !rightRailApi?.showSurveyPanel && rightRailApi?.features
      && !rightRailApi.features.advancedSurvey && rightRailApi.pdfFile === activeTab?.file) {
      rightRailApi.handleSurveyToggle?.();
      return;
    }
    // The dock is visible while PDFViewer still loads. Keep that tap for this
    // document only; a second tap cancels it before the viewer registers.
    if (rightRailApi?.pdfFile !== activeTab?.file || typeof rightRailApi?.handleSurveyToggle !== 'function') {
      const pending = pendingMobilePanelRequestRef.current;
      pendingMobilePanelRequestRef.current = pending?.tabId === activeTabId && pending.panelId === 'survey'
        ? null : { tabId: activeTabId, panelId: 'survey' };
      return;
    }
    pendingMobilePanelRequestRef.current = null;
    // Opening Survey over an open Pages / Spaces sheet: that sheet holds still
    // until Survey takes its place (a dock switch keeps the sheet standing and
    // fades the content, see useMobileSheetMotion PANEL TO PANEL). Survey opens
    // a render or two later, through the right rail's API.
    leftRailApi?.ref?.current?.closePanel?.(mobileSurveyPanelOpen ? undefined : { handover: true });
    setMobileAuxCloseRequestKey((key) => key + 1);
    if (mobileSurveyPanelOpen) {
      setMobileSurveyCollapseRequestKey((key) => key + 1);
      return;
    }
    setMobileSurveyRequestKey((key) => key + 1);
    if (!rightRailApi?.showSurveyPanel) {
      rightRailApi?.handleSurveyToggle?.();
    }
  }, [leftRailApi, mobileSurveyPanelOpen, rightRailApi, activeTabId, activeTab?.file, proLocked]);

  useEffect(() => {
    const pending = pendingMobilePanelRequestRef.current;
    if (!pending) return;
    if (!isMobileViewer || pending.tabId !== activeTabId) {
      pendingMobilePanelRequestRef.current = null;
      return;
    }
    if (rightRailApi?.pdfFile !== activeTab?.file) return;
    if (pending.panelId !== 'survey') {
      if (typeof leftRailApi?.ref?.current?.togglePanel !== 'function') return;
      pendingMobilePanelRequestRef.current = null;
      setMobileSurveyCollapseRequestKey((key) => key + 1);
      setMobileAuxCloseRequestKey((key) => key + 1);
      leftRailApi.ref.current.togglePanel(pending.panelId);
      return;
    }
    if (typeof rightRailApi?.handleSurveyToggle !== 'function') return;
    pendingMobilePanelRequestRef.current = null;
    if (!rightRailApi.showSurveyPanel && rightRailApi.features && !rightRailApi.features.advancedSurvey) {
      rightRailApi.handleSurveyToggle(); // #2332: the Pro toast; the sheet stays shut
      return;
    }
    leftRailApi?.ref?.current?.closePanel?.({ handover: true });
    setMobileAuxCloseRequestKey((key) => key + 1);
    setMobileSurveyRequestKey((key) => key + 1);
    if (!rightRailApi.showSurveyPanel) rightRailApi.handleSurveyToggle();
  }, [isMobileViewer, activeTabId, activeTab?.file, leftRailApi, rightRailApi]);

  // Spaces chunk B: the active space, named outside the Spaces panel - a chip
  // in the desktop tool bar and under the phone's top bar. Its words open the
  // Spaces panel, its x turns the space off (the panel switch's handler).
  const activeSpaceForChip = useMemo(() => {
    const id = leftRailApi?.activeSpaceId;
    if (!id) return null;
    const space = (leftRailApi?.spaces || []).find((entry) => entry?.id === id);
    if (!space) return null;
    return { id, name: space.name || 'Space', pageCount: space.assignedPages?.length || 0 };
  }, [leftRailApi?.activeSpaceId, leftRailApi?.spaces]);
  const openSpacesFromChip = useCallback(() => {
    if (isMobileViewer) {
      if (mobileDocumentPanelState.isOpen && mobileDocumentPanelState.activePanel === 'spaces') return;
      openMobileDocumentPanel('spaces');
      return;
    }
    leftRailApi?.ref?.current?.openPanel?.('spaces');
  }, [isMobileViewer, leftRailApi, mobileDocumentPanelState, openMobileDocumentPanel]);
  const turnOffSpaceFromChip = useCallback(() => {
    leftRailApi?.onExitSpaceMode?.();
  }, [leftRailApi]);

  // (Owner 2026-10-07, survey bar round: Survey has no floating chip. The
  // survey bar names the template as its first item and ends with "Done" -
  // PDFViewer draws the desktop bar, MobileToolProperties the phone strip.)

  useEffect(() => {
    if (isViewerVisible) return;
    setMobileSurveyPanelOpen(false);
    setMobileDocumentPanelState({ isOpen: false, activePanel: 'pages' });
    setMobileAuxPanel(null);
  }, [isViewerVisible]);

  useEffect(() => {
    if (!mobileAuxPanel) return;
    pendingMobilePanelRequestRef.current = null;
    leftRailApi?.ref?.current?.closePanel?.();
    setMobileSurveyCollapseRequestKey((key) => key + 1);
  }, [mobileAuxPanel]);

  // UX 2026-07-08 (mobile design pass): the hub stays mounted underneath the
  // viewer overlay. On narrow screens the hub's mobile layout fixes its header
  // and tab bar to the viewport and switches the page to document scrolling,
  // which bleeds through and breaks the viewer's frame. Stamp a class on
  // <html> so hub.css can neutralize those overrides while a document is open.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.documentElement.classList.toggle('survey-viewer-open', !!isViewerVisible);
    return () => document.documentElement.classList.remove('survey-viewer-open');
  }, [isViewerVisible]);

  // UX 2026-09-22 (owner bug): on a phone the on-screen keyboard used to push
  // the whole app shell up — header, tool rail and dock all moved — because the
  // browser reveals a focused field by scrolling the document. Drawboard PDF
  // keeps its chrome still and scrolls only the page; so do we now.
  //
  // The controller publishes --keyboard-inset on <html> and re-pins the
  // document to 0,0 on every viewport event; mobilePdfViewer.css pins body and
  // spends the inset on the PDF scroller alone. It tears itself down
  // (clearing the var) when the viewer closes.
  //
  // Owner 2026-10-13 (Drawboard touch audit, K1): iPads and touch laptops use
  // the DESKTOP layout, and their on-screen keyboard covered text boxes low on
  // the page, Survey Marker names low in the right rail and dialog fields. The
  // same controller now runs for the desktop viewer on any touch device, in
  // its `desktop` mode (keyboardViewport.js header: no predicted keyboard, so
  // a hardware keyboard changes nothing). A mouse-only desktop and Electron
  // never mount it.
  const [touchDesktop] = useState(() => hasTouchInput() && !isElectronApp());
  // KAL-966 (2026-12-22, iPhone): with no document open nothing held the page,
  // so going from Email to Password on the sign-in form slid the whole app up.
  // Home, its dialogs and the sign-in form take the `desktop` mode too, on a
  // phone as well: they have no sheets to lift ahead of the keyboard.
  const keyboardMode = isMobileViewer ? 'phone' : touchDesktop ? 'desktop' : null;
  useEffect(() => {
    if (!keyboardMode) return undefined;
    const controller = createKeyboardViewportController(keyboardMode === 'phone' ? undefined : { desktop: true });
    return () => controller.dispose();
  }, [keyboardMode]);

  // The sub-toolbar host lies over the top of the PDF scroll area; registering it
  // lets the viewer add scroll room so the page can be scrolled out from under
  // every strip in it (owner 2026-09-23, src/utils/viewerTopOverlay.js).
  const subToolbarHostRef = useViewerTopOverlayRef();
  // First run walk 2026-10-21 (#10): an empty, see-through strip the height of
  // row 2, always over the top of the desktop viewer. The viewer opens a
  // document with its room already made (PdfjsViewerContainer), so when a
  // tool's settings row drops in it lands in that room: the page neither
  // moves nor gets covered.
  const formatRowReserveRef = useViewerTopOverlayRef();

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    let rafId = 0;
    const reserveFormatRowForBanner = selectArmed && !isMobileViewer;
    const updateChromeTop = () => {
      rafId = 0;
      const topHost = document.getElementById('chrome-top-host');
      if (!topHost || topHost.style.display === 'none') return;

      const topRect = topHost.getBoundingClientRect();
      let chromeBottom = topRect.bottom;
      const subHost = document.getElementById('chrome-sub-toolbar-host');
      if (subHost && subHost.style.display !== 'none') {
        const subRect = subHost.getBoundingClientRect();
        if (subRect.height > 0) {
          chromeBottom = isMobileViewer
            ? topRect.bottom + subRect.height
            : Math.max(chromeBottom, subRect.bottom);
        }
      }

      // Scoped consumers and banners need the whole chrome stack. The mobile
      // sub-toolbar positions itself from the root inset, so that inset must
      // end at the header. Including the sub-toolbar would move it down each
      // time its contents change and the observer measures it again.
      publishChromeInset('top', `${Math.round(chromeBottom)}px`);
      const chromeTopPx = `${Math.round(topRect.bottom)}px`;
      if (isMobileViewer && document.documentElement.style.getPropertyValue('--app-chrome-top') !== chromeTopPx) {
        document.documentElement.style.setProperty('--app-chrome-top', chromeTopPx);
      }

      // RULED 2026-09-26 owner: select modes in top bar (w46). In Select mode
      // row 2 now comes and goes as a mark is picked and dropped (it has
      // nothing to show for Box / Lasso with nothing picked). The storage
      // banner hangs below the chrome, so it anchors as if row 2 were always
      // up while Select is armed: picking or dropping a mark never moves it.
      let bannerTop = chromeBottom;
      // Phone (launch polish 2026-11-02): the tool settings strip
      // (.mobile-pdf-properties) drops in over the page under the header,
      // outside the sub-toolbar host, so the notice hung from the header and
      // the strip covered its heading (iPhone walk, Count tool). Hang it
      // under the strip's painted band instead (its box is 8px taller).
      // The strip slides in and out (MobileStripPresence): measure it where
      // it comes to rest, never mid-slide, and never count the copy of a
      // strip that is leaving (data-strip-ghost).
      if (isMobileViewer) {
        document.querySelectorAll('.mobile-pdf-properties').forEach((strip) => {
          if (strip.hasAttribute('data-strip-ghost')) return;
          const rect = measureStripRect(strip);
          if (rect.height > 0 && rect.top < window.innerHeight / 3) {
            bannerTop = Math.max(bannerTop, rect.bottom - 8);
          }
        });
      }
      const formatRow = subHost?.querySelector?.('[data-chrome-format-row="true"]');
      if (reserveFormatRowForBanner && formatRow && formatRow.style.display === 'none') {
        const barH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chrome-bar-h')) || 36;
        bannerTop = chromeBottom + barH;
      }
      publishChromeInset('bannerTop', `${Math.round(bannerTop)}px`);
    };

    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateChromeTop);
    };

    scheduleUpdate();
    window.addEventListener('resize', scheduleUpdate);

    const subHost = document.getElementById('chrome-sub-toolbar-host');
    const observer = new MutationObserver(scheduleUpdate);
    if (subHost) {
      observer.observe(subHost, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class'],
      });
    }

    // The phone strips register as top overlays when they mount and unmount.
    const offTopOverlays = isMobileViewer ? subscribeViewerTopOverlays(scheduleUpdate) : null;

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleUpdate);
      observer.disconnect();
      offTopOverlays?.();
    };
  }, [
    isViewerVisible,
    bottomToolbarApi?.activeCategoryDropdown,
    bottomToolbarApi?.activeTool,
    bottomToolbarApi?.richTextEditor,
    selectArmed,
    isMobileViewer,
  ]);


  // Find the tab associated with the selected PDF to pass the correct tabId
  // This ensures that even if we are on Home tab, the PDFViewer still gets the correct tabId prop
  const pdfTab = tabs.find(t => t.file === selectedPDF && !t.isHome);
  const viewerTabId = pdfTab ? pdfTab.id : activeTabId;
  const viewerViewState = pdfTab ? pdfTab.viewState : null;

  // w42 (2026-09-26): each setting in the tool bar's settings row that may
  // collapse or move goes through toolbarSlot. `render(compact)` draws the
  // control; the plan says whether it sits in the bar (full or compact) or in
  // the More menu (always full there, on a row with its name). `canCompact` is
  // false while a pill says "Mixed" — its drawing would show one value for
  // marks that differ. The JSX below runs top to bottom, so every slot has
  // been seen by the time the More menu at the end of the row is built.
  // PASS 7 (board 14, owner ruling): SELECT's setting is the Box / Lasso / Text
  // segmented toggle — the same three modes the phone shows, on the same quiet
  // well, with the chosen word and glyph in gold. Three modes are few enough to
  // show, and showing them means the user can see which one is live without
  // opening anything.
  // RULED 2026-09-26 owner: select modes in top bar (w46). "The selection
  // tool options, like box, lasso, or text, shouldn't be in a sub-tool group.
  // Those need to be to the very right, just like every other annotation type
  // of tool, like pen, highlighter, and eraser." So they are drawn exactly as
  // a group's tools are (PDFViewer's tool-bar tools): the same 28px
  // .chrome-subcontrol buttons on the same gutter, the same glyph size, the
  // same neutral hover (styles.css [data-select-mode-toggle]) and the gold
  // glyph for the live mode (btn-active) — no segmented well, no words. The
  // full name ("Rectangle Select" …) is the tooltip and the accessible name.
  // Shown only while Select is armed with nothing picked, or with a pick no
  // drawing group makes (selectModesInToolBar).
  const renderSelectModeToggle = () => (
                  <div
                    data-select-mode-toggle="true"
                    role="group"
                    aria-label="Selection mode"
                    style={{ display: 'flex', alignItems: 'center', gap: 'var(--chrome-tool-gap)' }}
                  >
                    {SELECT_MODE_OPTIONS.map((opt) => {
                      const selected = isSelectModeActive(opt, bottomToolbarApi.selectionMode);
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          className={`btn chrome-subcontrol ${selected ? 'btn-active' : 'btn-ghost'}`}
                          aria-pressed={selected}
                          // w49: the glyph, so a group switch can morph it.
                          data-morph-icon={getSelectModeIconName(opt.mode)}
                          data-tool-switch="true"
                          onClick={() => {
                            bottomToolbarApi.setSelectionMode?.(opt.mode);
                            bottomToolbarApi.setActiveTool(opt.tool);
                          }}
                          {...chromeTip(opt.label, 'below')}
                          aria-label={opt.label}
                        >
                          <Icon name={getSelectModeIconName(opt.mode)} size={CHROME_GLYPH} />
                        </button>
                      );
                    })}
                  </div>
  );

  // Areas mode (owner 2026-10-01, see regionApi above). The shapes, Erase and
  // the mode toggle are the loadout's 28px .chrome-subcontrol buttons with the
  // gold-glyph armed state, like pen / highlighter / eraser; a rule between
  // the two sets. There is no row 2 (owner 2026-10-26): Enter leaves keeping
  // the areas, Esc leaves dropping them (Undo on a toast), Delete or Erase
  // removes an area, and any other tool leaves keeping them. While Pan or Select is armed no shape is lit, but Add /
  // Subtract still say which way the next shape will go.
  const renderAreaTools = () => {
    const drawing = regionApi.toolType !== 'move' && !areasPanArmed;
    const tool = (key, label, icon, active, onClick) => (
      <button
        key={key}
        type="button"
        className={`btn chrome-subcontrol ${active ? 'btn-active' : 'btn-ghost'}`}
        aria-pressed={active}
        data-morph-icon={icon}
        data-area-tool={key}
        onClick={onClick}
        {...chromeTip(label, 'below')}
        aria-label={label}
      >
        <Icon name={icon} size={CHROME_GLYPH} />
      </button>
    );
    return (
      <div
        data-area-tools="true"
        role="group"
        aria-label="Area tools"
        style={{ display: 'flex', alignItems: 'center', gap: 'var(--chrome-tool-gap)' }}
      >
        {/* Owner 2026-10-22: Rectangle, Polygon, Lasso - in that order. */}
        {tool('rectangle', 'Rectangle area', 'areaRect', drawing && regionApi.toolType === 'rectangular', () => regionApi.setToolType?.('rectangular'))}
        {tool('polygon', 'Polygon area', 'areaPolygon', drawing && regionApi.toolType === 'polygon', () => regionApi.setToolType?.('polygon'))}
        {tool('freehand', 'Lasso area', 'areaFreehand', drawing && regionApi.toolType === 'freehand', () => regionApi.setToolType?.('freehand'))}
        {/* Owner 2026-10-26: Erase (E) takes whole areas away; Delete does
            the same to the picked one. */}
        {tool('erase', 'Erase area', 'eraser', drawing && regionApi.toolType === 'erase', () => regionApi.setToolType?.('erase'))}
        <div className="chrome-divider" />
        {tool('add', 'Add to area', 'plus', regionApi.selectionMode === 'add', () => regionApi.setSelectionMode?.('add'))}
        {tool('subtract', 'Subtract from area', 'minus', regionApi.selectionMode === 'subtract', () => regionApi.setSelectionMode?.('subtract'))}
      </div>
    );
  };
  const toolbarOverflowItems = [];
  toolbarOverflowSlotsRef.current = [];
  // Owner 2026-10-26: with the text settings swapped in, row 2 holds them and
  // the Aa that swaps them back - none of the regular settings.
  const textSettingsSwapped = showTextFormatting && !surveyRowShown;
  // Nightly 'line-endings': the Line / Arrow tool, or one picked line, gets
  // Drawboard's Endings; several picked arrows keep the arrow ends pill.
  const lineEndingsInBar = Boolean(bottomToolbarApi && isFeatureOn('line-endings')
    && (bottomToolbarApi.contextTool === 'arrow' || bottomToolbarApi.contextTool === 'line')
    && (bottomToolbarApi.selectionCount || 0) <= 1
    // A Length draws its own arrows, so it takes no endings.
    && !bottomToolbarApi.measureMode && !isDimensionMeasure(bottomToolbarApi.selectedMeasure?.mark));
  // An angle's two arms stay straight.
  const curveInBar = Boolean(polylineCurve.available && bottomToolbarApi
    && (bottomToolbarApi.contextTool === 'polyline' || bottomToolbarApi.selectedPolyline)
    && (bottomToolbarApi.selectedMeasure?.mark
      ? getMeasureKind(bottomToolbarApi.selectedMeasure.mark) !== 'angle'
      : bottomToolbarApi.measureMode !== 'angle'));
  const toolbarSlot = (id, render, { canCompact = true, label } = {}) => {
    if (textSettingsSwapped && id !== 'aa') return null;
    if (toolbarPlan.overflow.includes(id)) {
      const definition = slotDefinition(id);
      toolbarOverflowSlotsRef.current.push({ id, divider: id === 'aa', canCompact });
      toolbarOverflowItems.push({
        id,
        label: definition?.selfLabelled ? null : (label || definition?.label),
        node: render(false),
      });
      return null;
    }
    const compact = canCompact && toolbarPlan.compact.includes(id);
    return (
      <div
        data-toolbar-slot={id}
        data-toolbar-compact={compact ? 'true' : 'false'}
        data-toolbar-can-compact={canCompact ? 'true' : 'false'}
        style={{ display: 'inline-flex', alignItems: 'center', flex: '0 0 auto' }}
      >
        {render(compact)}
      </div>
    );
  };
  // Nightly 'suite-match' (owner 2026-11-29): one opacity pill (the pen's or
  // highlighter's Opacity, a shape's Border or Fill opacity) as a setting of
  // the row, so a narrow window collapses it or moves it into More like the
  // rest. It writes the same value the colour picker's opacity slider does.
  const suiteOpacitySlot = (pill) => pill && toolbarSlot(pill.slot, (compact) => (
    <OpacityMenu
      compact={compact}
      kind={pill.kind}
      value={pill.value}
      mixed={pill.mixed}
      minimum={pill.minimum}
      color={pill.color}
      onChange={pill.channel === 'fill'
        ? bottomToolbarApi?.handleFillOpacityChange
        : bottomToolbarApi?.handleStrokeOpacityChange}
    />
  ), { canCompact: !pill.mixed, label: OPACITY_LABELS[pill.kind] });

  // The right rail footer's parts (zoom, pages, fit, the view buttons and
  // the View card body), built from the viewer's toolbar API. #1985: the
  // phone header builds the same View card from these, so the phone and the
  // desktop share one card.
  const buildRailFooterParts = (api) => {
    const atFirstPage = api.pageNum <= 1;
    const atLastPage = api.pageNum >= api.numPages;
    const fitMode = api.zoomMode;
    // Fall back to fit-page icon when mode is MANUAL or unknown.
    const fitIconMode = (fitMode === ZOOM_MODES.FIT_WIDTH || fitMode === ZOOM_MODES.FIT_HEIGHT) ? fitMode : ZOOM_MODES.FIT_PAGE;
    // Shared icon-button chassis.
    // UX 2026-09-16 (desktop sweep): the BOX is part of the chassis now,
    // at the shared rail size (--rail-control / RAIL_CONTROL). Variants
    // used to spread their own width/height on top, which is how one
    // footer ended up with 28px zoom buttons beside 24px page steppers
    // beside a 36x28 Fit cell. Intended UX: one control box and one
    // glyph size for the whole rail footer, the way the Pages tabs above
    // it are one box and one glyph. Reference behaviour matched:
    // Drawboard PDF, whose status bar holds one button size end to end.
    // Only the Fit button, which hangs a caret beside its glyph, takes a
    // wider box (RAIL_SPLIT_CONTROL_W) — the same exception the top
    // bar's Select split button takes.
    const footerBtn = (disabled = false) => ({
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: `${RAIL_CONTROL}px`,
      height: `${RAIL_CONTROL}px`,
      padding: 0,
      background: 'transparent',
      border: 'none',
      // UX 2026-09-22 (desktop critic round): the house radius is 6
      // and a rail button is not an exception. This footer ran 4 here,
      // 3 on its two number fields and 2 on Fit — four corners in one
      // 48px column, against 6 everywhere else in the chrome.
      // Colour: a resting chrome icon is --text-2, the same grey the
      // top bar's tool glyphs and the left rail's tabs now draw.
      borderRadius: 'var(--chrome-radius)',
      color: disabled ? 'var(--text-disabled)' : 'var(--text-2)',
      cursor: disabled ? 'not-allowed' : 'pointer'
    });
    // Footer lock (owner 2026-10-02): the zoom and page values and
    // their edit fields share one box style, so opening a field puts
    // it exactly where the value was. The zoom reads 11px in the
    // open panel's row (the rail's smallest text) and 10px in the
    // collapsed 48px stack. The page box is as wide as this
    // document's page count ("120" -> 3 digits) for as long as the
    // document is open, so paging 9 -> 10 -> 100 moves nothing.
    const footerFieldBoxStyle = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxSizing: 'content-box', height: 'var(--chrome-field-h)', padding: '0 2px', borderRadius: 'var(--chrome-radius)', lineHeight: 1, fontSize: '10px', fontVariantNumeric: 'tabular-nums' };
    const pageSlotWidest = '0'.repeat(String(Math.max(1, Number(api.numPages) || 0)).length);
    // Editable zoom % — Walkthru-style: plain "100%" by default,
    // click swaps to an input (it only mounts while editing so the
    // resting layout stays a single centered value). The handlers
    // clamp to 1-4000, the PDF engine's actual zoom range.
    const zoomValue = isEditingRailZoom ? (
      <>
      <span style={{ ...footerFieldBoxStyle, fontFamily: FONT_FAMILY, fontWeight: '500' }}>
      <FooterSlot widest={FOOTER_ZOOM_WIDEST} field={(
      <input
        ref={api.zoomInputRef}
        type="text"
        autoFocus
        /* UX 2026-09-23 (owner: right rail audit): the value you
           clicked is selected, so typing REPLACES it (the phone page
           field already did this). With the caret parked at the end,
           clicking "101%" and typing 150 gave 101150 -> 4000%, and
           clicking page "1" and typing 17 gave 117 -> nothing. */
        onFocus={(e) => e.target.select()}
        /* Uncontrolled while it is open (it mounts fresh per edit):
           its value comes back from PDFViewer a render late, and a
           controlled field snapped back to that stale value between
           fast keystrokes and dropped digits. The DOM value is
           filtered here and is what Enter / blur commit. */
        defaultValue={api.zoomInputValue}
        onChange={(e) => {
          const clean = sanitizeZoomInput(e.target.value);
          if (clean !== e.target.value) e.target.value = clean;
          api.handleZoomInputChange(e);
        }}
        onKeyDown={(e) => {
          api.handleZoomInputKeyDown(e);
          if (e.key === 'Enter' || e.key === 'Escape') setIsEditingRailZoom(false);
        }}
        onBlur={(e) => {
          api.handleZoomInputBlur(e);
          setIsEditingRailZoom(false);
        }}
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label="Zoom percentage"
        /* UX 2026-09-22: while you type, the box is the same height
           and the same ink as the value it replaced, so the rail does
           not twitch when it swaps in. */
        style={{ ...footerSlotFieldStyle, background: 'transparent', color: 'var(--text-2)', border: 'none', padding: 0, margin: 0, fontSize: 'inherit', fontFamily: FONT_FAMILY, fontWeight: '500', fontVariantNumeric: 'tabular-nums', height: 'var(--chrome-field-h)', textAlign: 'center', outline: 'none', lineHeight: 1 }}
      />
      )} />
      </span>
      <DismissBarrier active insideRefs={railFieldRefs} mode="typing" onDismiss={dismissRailFields} dismissOnEscape={false} />
      </>
    ) : (
      <RailLiveZoomText
        fallback={api.zoomInputValue || Math.round((api.manualZoomScale || 1) * 100)}
        viewerId={getLiveZoomViewerId(activeTabId)}
      >
        {(percentage) => (
          <button
            type="button"
            onClick={() => setIsEditingRailZoom(true)}
            onDoubleClick={() => setIsEditingRailZoom(true)}
            data-rail-zoom-button
            aria-label={`Zoom ${percentage}%`}
            {...chromeTip('Zoom level: click to type a percentage', 'left')}
            /* UX 2026-09-22 (desktop critic round): a value you can click
               into is a FIELD, so it is the chrome's field height (20)
               and the house radius (6). It measured 12px tall with a 3px
               corner — a hit target half the size of every other field in
               the app, in a column that also held a 13px one. */
            style={{ ...footerFieldBoxStyle, background: 'transparent', border: 'none', color: 'var(--text-2)', fontFamily: FONT_FAMILY, fontWeight: '500', cursor: 'pointer', textAlign: 'center' }}
          >
            <FooterSlot widest={FOOTER_ZOOM_WIDEST}>{`${percentage}%`}</FooterSlot>
          </button>
        )}
      </RailLiveZoomText>
    );
    // Editable current page — plain accent-colored number by
    // default (Walkthru style), click or double-click to jump.
    const pageValue = isEditingRailPage ? (
      <>
      <span style={{ ...footerFieldBoxStyle, fontSize: '11px', fontFamily: FONT_FAMILY, fontWeight: '600' }}>
      <FooterSlot widest={pageSlotWidest} field={(
      <input
        ref={api.pageInputRef}
        type="text"
        data-page-number-input
        autoFocus
        onFocus={(e) => e.target.select()}
        /* Uncontrolled while open — same reason as the zoom field. */
        defaultValue={api.pageInputValue}
        onChange={(e) => {
          const clean = e.target.value.replace(/\D/g, '');
          if (clean !== e.target.value) e.target.value = clean;
          api.handlePageInputChange(e);
        }}
        onKeyDown={(e) => {
          api.handlePageInputKeyDown(e);
          if (e.key === 'Enter' || e.key === 'Escape') setIsEditingRailPage(false);
        }}
        onBlur={(e) => {
          api.handlePageInputBlur(e);
          setIsEditingRailPage(false);
        }}
        inputMode="numeric"
        pattern="[0-9]*"
        aria-label="Current page"
        style={{ ...footerSlotFieldStyle, padding: 0, background: 'transparent', color: 'var(--text-1)', border: 'none', fontSize: '11px', fontFamily: FONT_FAMILY, fontWeight: '600', fontVariantNumeric: 'tabular-nums', height: 'var(--chrome-field-h)', textAlign: 'center', outline: 'none', lineHeight: 1 }}
      />
      )} />
      </span>
      <DismissBarrier active insideRefs={railFieldRefs} mode="typing" onDismiss={dismissRailFields} dismissOnEscape={false} />
      </>
    ) : (
      <button
        type="button"
        onClick={() => setIsEditingRailPage(true)}
        onDoubleClick={() => setIsEditingRailPage(true)}
        aria-label={`Page ${api.activeSpaceHasNoPages ? 0 : api.pageNum}, click to jump`}
        {...chromeTip('Page: click to jump', 'left')}
        /* UX 2026-09-22: the page number is the zoom field's twin —
           same field height, same house radius.
           Owner 2026-10-02: --text-1, as on the phone's page pill -
           gold is for the active tool and the primary button only. */
        style={{ ...footerFieldBoxStyle, background: 'transparent', border: 'none', color: 'var(--text-1)', fontSize: '11px', fontFamily: FONT_FAMILY, fontWeight: '600', cursor: 'pointer' }}
      >
        <FooterSlot widest={pageSlotWidest}>{api.activeSpaceHasNoPages ? 0 : api.pageNum}</FooterSlot>
      </button>
    );
    // Fit-mode popup — one list for both variants; only the anchor
    // changes (LEFTWARD over the PDF when collapsed, UPWARD above
    // the footer when expanded). Outside-click close comes from
    // zoomMenuRef on the wrapper (PDFViewer's zoom-menu machinery).
    // UX 2026-09-17 (desktop sweep): this menu is the same kind of
    // thing as the line-style popover and the Select split menu, so it
    // takes their numbers. It was the outlier of the three: 28px rows
    // (pad 6px 8px) against their 34, a literal 16px glyph against
    // --rail-control-glyph 14, and a 2px radius against
    // --chrome-radius 6 — it met neither token.
    // Polish 3 (2026-10-04): corner and shadow are now the shared
    // popup tokens (--radius-md / --shadow-popover) that
    // AnnotationDropdown's popover uses.
    // Owner 2026-11-10 ("these pop-ups don't look integrated or
    // professional"): the fit list is a RailFlyout now - the one
    // rail card with a title, standing off the rail's edge like the
    // grid card beside it - with the shared menu rows (the MenuGlide
    // hover strip) and the current fit in gold ink with its tick at
    // the row's end. Owner 2026-11-10: no key hints here (they read
    // as Mac-only, and he never asked for them); the keys stay in
    // the shortcuts sheet.
    const fitMenu = () => (
      <RailFlyout title="Page fit">
        <div role="menu" aria-label="Fit modes" className="rail-flyout__rows">
        {/* KAL-66: `menu` - opened from the keyboard, focus goes to
            the current fit, arrows move, and focus returns to the
            Fit options button when it closes. */}
        {/* Focus handling only: PDFViewer's watchLightPopover already closes this
            menu on an outside press / Escape. A second onDismiss here
            toggled it back open on the same press. */}
        <DismissBarrier active insideRefs={railFitMenuRefs} menu />
        <MenuGlide />
        {ZOOM_MODE_OPTIONS.filter((option) => option.id !== ZOOM_MODES.MANUAL).map((option, index) => {
          const isActive = option.id === api.zoomMode;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => api.handleZoomModeSelect(option.id)}
              data-active={isActive}
              // A menu row (touch audit 2026-10-13: 44px rows by
              // finger, styles/touchTargets.css).
              role="menuitemradio"
              aria-checked={isActive}
              /* Owner 2026-10-02 (phone/desktop consistency): a
                 label, and a tick on the chosen row. No fit glyphs
                 on either platform. */
              className="rail-flyout__row"
              style={{ '--menu-row': index }}
            >
              <span className="rail-flyout__label">{option.label}</span>
              <span className="rail-flyout__tick" aria-hidden="true">
                {isActive && <Icon name="check" size={RAIL_CONTROL_GLYPH} color="currentColor" />}
              </span>
            </button>
          );
        })}
        {/* Nightly 'page-spreads' (Drawboard View settings, row
            C17): pages one per row, two side by side, page 1
            alone on the right then pairs, or a Grid of 2 to 6
            columns (KAL-707). A fit mode re-fits the new row
            width, as Drawboard does. The phone keeps one column
            (the viewer forces Single), so it shows none. */}
        {pageSpreadsOn && !isNarrowShell && (() => {
          const gridOn = isGridMode(pageSpread);
          // 'auto' or 2 to 6 while Grid is on (KAL-711: Auto, Drawboard).
          const columns = gridOn ? pageSpread.slice(5) : null;
          // Across (KAL-716) stacks a Grid's pages in columns, so the number
          // is pages down each column: say so (#2052).
          const gridAcross = gridOn && pageDirection === 'horizontal' && isFeatureOn('page-direction-all');
          const refit = () => {
            const fit = api.zoomMode;
            if (fit && fit !== ZOOM_MODES.MANUAL) {
              requestAnimationFrame(() => requestAnimationFrame(() => api.handleZoomModeSelect(fit)));
            }
          };
          const choose = (mode) => { setPageSpreadMode(mode); refit(); };
          return (
            <>
              <div role="separator" className="rail-flyout__divider" />
              {PAGE_SPREAD_OPTIONS.map((option, index) => {
                const isActive = option.id === 'grid' ? gridOn : option.id === pageSpread;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    data-page-spread={option.id}
                    className="rail-flyout__row"
                    style={{ '--menu-row': index + 3 }}
                    onClick={() => { if (!isActive) choose(option.id); }}
                  >
                    <span className="rail-flyout__label">{option.label}</span>
                    <span className="rail-flyout__tick" aria-hidden="true">
                      {isActive && <Icon name="check" size={RAIL_CONTROL_GLYPH} color="currentColor" />}
                    </span>
                  </button>
                );
              })}
              {gridOn && (
                <div role="group" aria-labelledby="page-grid-columns" className="rail-flyout__columns">
                  <span id="page-grid-columns" className="rail-flyout__label">{gridAcross ? 'Rows' : 'Columns'}</span>
                  <span className="rail-flyout__steps">
                    {['auto', ...GRID_COLUMN_CHOICES.map(String)].map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="menuitemradio"
                        aria-checked={n === columns}
                        aria-label={n === 'auto' ? `${gridAcross ? 'Rows' : 'Columns'} from the page count` : `${n} ${gridAcross ? 'rows' : 'columns'}`}
                        data-grid-columns={n}
                        className={n === 'auto' ? 'rail-flyout__step rail-flyout__step--word' : 'rail-flyout__step'}
                        onClick={() => { if (n !== columns) choose(`grid-${n}`); }}
                      >
                        {n === 'auto' ? 'Auto' : n}
                      </button>
                    ))}
                  </span>
                </div>
              )}
              {/* KAL-712, Drawboard's Continuous mode: off shows
                  one page or pair at a time and the wheel turns
                  them. A Grid always scrolls, so it is greyed out
                  there, as in Drawboard. */}
              <div role="separator" className="rail-flyout__divider" />
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={gridOn || pageContinuous}
                aria-disabled={gridOn || undefined}
                data-page-continuous=""
                className="rail-flyout__row"
                style={{ '--menu-row': PAGE_SPREAD_OPTIONS.length + 3 }}
                onClick={() => { if (!gridOn) { setPageContinuous(!pageContinuous); refit(); } }}
              >
                <span className="rail-flyout__label">Continuous</span>
                <span className="rail-flyout__tick" aria-hidden="true">
                  {(gridOn || pageContinuous) && <Icon name="check" size={RAIL_CONTROL_GLYPH} color="currentColor" />}
                </span>
              </button>
              {/* KAL-713, Drawboard's Layout direction: Horizontal
                  runs Single pages left to right. Continuous off
                  keeps running down (a Grid always scrolls), so
                  the choice is greyed out there. Double, Cover and
                  Grid turn on their side with Nightly
                  'page-direction-all' (KAL-716), else they keep
                  running down too. */}
              {(() => {
                const directionOff = pageSpread === 'single'
                  ? !pageContinuous
                  : !isFeatureOn('page-direction-all') || (!pageContinuous && !isGridMode(pageSpread));
                return (
                  <div
                    role="group"
                    aria-labelledby="page-direction"
                    aria-disabled={directionOff || undefined}
                    className="rail-flyout__columns"
                    data-page-direction-group=""
                  >
                    <span id="page-direction" className="rail-flyout__label">Direction</span>
                    <span className="rail-flyout__steps">
                      {[['vertical', 'Vertical'], ['horizontal', 'Horizontal']].map(([id, label]) => {
                        const on = !directionOff && pageDirection === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={on || (directionOff && id === 'vertical')}
                            aria-disabled={directionOff || undefined}
                            data-page-direction={id}
                            className="rail-flyout__step rail-flyout__step--word"
                            onClick={() => { if (!directionOff && pageDirection !== id) { setPageDirection(id); refit(); } }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </span>
                  </div>
                );
              })()}
            </>
          );
        })()}
        </div>
      </RailFlyout>
    );

    // The rail's view buttons. In the rail their tips point left;
    // in the View row (Nightly 'view-strip') they point up, clear of
    // the row's other buttons.
    // labelled (the View drawer, owner 2026-11-26: the row of bare
    // icons "throws me off"): each button shows its name under its
    // glyph, one even row of view settings only.
    const viewLook = (labelled, on) => (labelled
      ? { className: 'view-drawer__toggle', 'data-on': on ? 'true' : undefined }
      : { style: { ...footerBtn(), color: on ? 'var(--text-1)' : 'var(--text-3)' } });
    // onPhone (#1985): the phone's View drawer keeps Snapping, since the phone
    // has no rail to hold it.
    const viewButtons = (tipSide, labelled = false, { onPhone = false } = {}) => {
      const viewWord = (word) => (labelled
        ? <span className="view-drawer__word">{viewToggleWord(word, true)}</span>
        : null);
      const pinFilterButton = ({ open, ref, onClick, on }) => (
        <button
          ref={ref}
          type="button"
          onClick={onClick}
          aria-label="Comments, issues and tasks"
          aria-haspopup="dialog"
          aria-expanded={open}
          data-pin-filter-toggle="true"
          {...chromeTip(open ? undefined : 'Comments, issues and tasks', tipSide)}
          {...viewLook(labelled, on || open)}
        >
          <Icon name="pagePin" size={RAIL_CONTROL_GLYPH} color="currentColor" />
          {viewWord('On the page')}
        </button>
      );
      return (
      <>
          {/* Nightly 'paper-overlays' (Drawboard Projects VT-46):
              a paper pattern over every page, beside the grid. */}
          {paperOverlaysEnabled && (
            <PaperOverlayMenu renderButton={({ open, ref, onClick, on }) => (
              <button
                ref={ref}
                type="button"
                onClick={onClick}
                aria-label="Paper"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-pressed={on}
                data-paper-overlay-toggle="true"
                {...chromeTip(open ? undefined : 'Paper', tipSide)}
                {...viewLook(labelled, on || open)}
              >
                <PaperOverlayGlyph size={RAIL_CONTROL_GLYPH} />
                {viewWord('Paper')}
              </button>
            )} />
          )}
          {/* Nightly 'thin-lines' (Drawboard: Enhance thin PDF
              lines): faint drawing lines made easier to see. */}
          {thinLinesEnabled && (
            <ThinLinesMenu glyphSize={RAIL_CONTROL_GLYPH} renderButton={({ open, ref, onClick, on }) => (
              <button
                ref={ref}
                type="button"
                onClick={onClick}
                aria-label="Thin PDF lines"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-pressed={on}
                data-thin-lines-toggle="true"
                {...chromeTip(open ? undefined : 'Thin PDF lines', tipSide)}
                {...viewLook(labelled, on || open)}
              >
                <ThinLinesGlyph size={RAIL_CONTROL_GLYPH} />
                {viewWord('Thin lines')}
              </button>
            )} />
          )}
          {/* Drawboard gap #10: View > page grid overlay. */}
          <PageGridToggle render={({ on, toggle }) => (gridSettingsEnabled ? (
            // Nightly (flag 'grid-settings'): the button opens the
            // grid card - show or hide, and the spacing.
            <PageGridMenu on={on} toggle={toggle} renderButton={({ open, ref, onClick }) => (
              <button
                ref={ref}
                type="button"
                onClick={onClick}
                aria-label="Page grid"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-pressed={on}
                data-page-grid-toggle="true"
                {...chromeTip(open ? undefined : 'Page grid', tipSide)}
                {...viewLook(labelled, on || open)}
              >
                <PageGridGlyph size={RAIL_CONTROL_GLYPH} />
                {viewWord('Page grid')}
              </button>
            )} />
          ) : (
            <button
              type="button"
              onClick={toggle}
              aria-label="Page grid"
              aria-pressed={on}
              data-page-grid-toggle="true"
              {...chromeTip(on ? 'Hide page grid' : 'Show page grid', tipSide)}
              {...viewLook(labelled, on)}
            >
              <PageGridGlyph size={RAIL_CONTROL_GLYPH} />
              {viewWord('Page grid')}
            </button>
          ))} />
          {/* Owner 2026-10-22: snapping's switch, beside the grid
              (Bluebeam keeps SNAP and GRID side by side too). The
              View drawer (labelled) leaves it out, owner 2026-11-26
              ("a lot of this seems extra"): snapping is a drawing
              setting, kept in Settings > Annotations and Shift+S. */}
          {labelled && !onPhone ? null : snapContentEnabled ? (
            // Nightly (flag 'snap-content'): the magnet opens the
            // Snapping card - Marks and Drawing switches.
            <SnappingMenu renderButton={({ open, ref, onClick, on }) => (
              <button
                ref={ref}
                type="button"
                onClick={onClick}
                aria-label="Snapping"
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-pressed={on}
                data-snapping-toggle="true"
                {...chromeTip(open ? undefined : 'Snapping', tipSide)}
                {...viewLook(labelled, on || open)}
              >
                <SnappingGlyph size={RAIL_CONTROL_GLYPH} off={!on} />
                {viewWord('Snapping')}
              </button>
            )} />
          ) : (
          <SnappingToggle render={({ on, toggle }) => (
            <button
              type="button"
              onClick={toggle}
              aria-label="Snapping"
              aria-pressed={on}
              data-snapping-toggle="true"
              {...chromeTip(snappingLabel(on), tipSide)}
              {...viewLook(labelled, on)}
            >
              <SnappingGlyph size={RAIL_CONTROL_GLYPH} off={!on} />
              {viewWord('Snapping')}
            </button>
          )} />
          )}
          {/* Nightly (flag 'dark-pages'): light-on-dark pages. */}
          <DarkPagesToggle render={({ on, toggle }) => (
            <button
              type="button"
              onClick={toggle}
              aria-label="Dark pages"
              aria-pressed={on}
              data-dark-pages-toggle="true"
              {...chromeTip(on ? 'Light pages' : 'Dark pages', tipSide)}
              {...viewLook(labelled, on)}
            >
              <DarkPagesGlyph size={RAIL_CONTROL_GLYPH} />
              {viewWord('Dark pages')}
            </button>
          )} />
          {hideMarksEnabled && (
            <button
              type="button"
              onClick={() => setMarksHidden(!allMarksHidden)}
              aria-label="Hide all marks"
              aria-pressed={allMarksHidden}
              data-hide-marks-toggle="true"
              {...chromeTip(allMarksHidden ? 'Show all marks' : 'Hide all marks', tipSide)}
              {...viewLook(labelled, allMarksHidden)}
            >
              <EyeGlyph open={!allMarksHidden} size={RAIL_CONTROL_GLYPH} />
              {viewWord('Hide marks')}
            </button>
          )}
          {/* Nightly 'comment-pins': the "On the page" card (comments,
              issues and tasks dropped on the page). The View drawer
              leaves it out: the Page comment tool's own menu holds
              the same switches (PinControls.jsx). A Viewer can't open
              that tool, so the drawer keeps the card for them (Gemini
              review of PR 1994). */}
          {pinsOn && !labelled && (
            <PinFilterMenu renderButton={pinFilterButton} />
          )}
          {pinsOn && labelled && textViewOnly && (
            <PinFilterMenu renderButton={pinFilterButton} />
          )}
      </>
      );
    };
    // Nightly 'view-strip' (owner 2026-11-24, drawer 2026-11-25): the
    // View drawer the rail's Page fit button slides out
    // (ViewStripMenu.jsx): even rows of choices (Fit, Pages,
    // Columns, Scroll) spread down the drawer, then the view
    // settings in one even row on its foot.
    const viewCardBody = () => {
      const gridOn = isGridMode(pageSpread);
      const columns = gridOn ? pageSpread.slice(5) : null;
      const refit = () => {
        const fit = api.zoomMode;
        if (fit && fit !== ZOOM_MODES.MANUAL) {
          requestAnimationFrame(() => requestAnimationFrame(() => api.handleZoomModeSelect(fit)));
        }
      };
      // Scroll folds Continuous and Direction into one choice:
      // Down and Across scroll all the pages that way; Page by page
      // shows one page (or pair) at a time. A Grid always scrolls,
      // so Page by page is greyed out there; Across needs Single,
      // or Nightly 'page-direction-all' for the other views (KAL-716).
      const acrossOff = pageSpread !== 'single' && !isFeatureOn('page-direction-all');
      const scroll = !gridOn && !pageContinuous ? 'page' : (acrossOff ? 'down' : (pageDirection === 'horizontal' ? 'across' : 'down'));
      const scrollChoices = [
        ['down', 'Down', false],
        ['across', 'Across', acrossOff],
        ['page', 'Page by page', gridOn],
      ];
      const chooseScroll = (id) => {
        if (id === 'page') setPageContinuous(false);
        else {
          if (!gridOn) setPageContinuous(true);
          setPageDirection(id === 'across' ? 'horizontal' : 'vertical');
        }
        refit();
      };
      // Owner 2026-11-26 ("nothing shifting", "the row of three,
      // then four, then three throws me off"): every row is the same
      // shape - its name and the chosen value on the left, one
      // control of one fixed width on the right - and every row is
      // always there (Columns greys out unless the pages are a
      // Grid), so a click never moves anything. The choices are
      // pictures; each one's name is its tooltip.
      const cell = ({ key, label, glyph = null, text = null, on, off = false, again = false, onPick, ...rest }) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={on}
          aria-disabled={off || undefined}
          aria-label={label}
          className="view-drawer__cell"
          onClick={() => { if ((!on || again) && !off) onPick(); }}
          {...chromeTip(label, 'above')}
          {...rest}
        >
          {glyph ? <Icon name={glyph} size={18} color="currentColor" /> : text}
        </button>
      );
      const row = (id, label, value, cells, off = false) => (
        <div className="view-drawer__row" data-off={off || undefined}>
          <span className="view-drawer__name">
            <span id={id} className="view-drawer__label">{label}</span>
            <span className="view-drawer__value">{value}</span>
          </span>
          <div role="radiogroup" aria-labelledby={id} aria-disabled={off || undefined} className="view-drawer__seg" style={{ '--cells': cells.length }}>{cells}</div>
        </div>
      );
      const FIT_GLYPHS = { [ZOOM_MODES.FIT_PAGE]: 'fitPage', [ZOOM_MODES.FIT_WIDTH]: 'fitWidth', [ZOOM_MODES.FIT_HEIGHT]: 'fitHeight' };
      const SPREAD_GLYPHS = { single: 'pagesSingle', double: 'pagesDouble', cover: 'pagesCover', grid: 'pagesGrid' };
      const SCROLL_GLYPHS = { down: 'scrollDown', across: 'scrollAcross', page: 'scrollPageByPage' };
      const fitOptions = ZOOM_MODE_OPTIONS.filter((o) => o.id !== ZOOM_MODES.MANUAL);
      const fitWord = (o) => o.label.replace(/^Fit\s+/i, '').replace(/^./, (c) => c.toUpperCase());
      const fitNow = fitOptions.find((o) => o.id === api.zoomMode);
      const spreadNow = PAGE_SPREAD_OPTIONS.find((o) => (o.id === 'grid' ? gridOn : o.id === pageSpread));
      const scrollNow = scrollChoices.find(([id]) => id === scroll);
      // Across (KAL-716) stacks a Grid's pages in columns, so the number is
      // pages down each column: the row says so (#2052).
      const gridAcross = gridOn && scroll === 'across';
      const columnChoices = ['auto', ...GRID_COLUMN_CHOICES.map(String)];
      return (
        <>
          <div className="view-drawer__rows">
          {row('view-card-fit', 'Fit', fitNow ? fitWord(fitNow) : 'Custom', fitOptions.map((o) => cell({
            key: o.id,
            label: o.label,
            glyph: FIT_GLYPHS[o.id] || 'fitPage',
            'data-fit-mode': o.id,
            on: o.id === api.zoomMode,
            // Scrolled away since, the ticked fit still brings the page back.
            again: true,
            onPick: () => api.handleZoomModeSelect(o.id),
          })))}
          {pageSpreadsOn && !isNarrowShell && (
            <>
              {row('view-card-pages', 'Pages', spreadNow?.label || 'Single', PAGE_SPREAD_OPTIONS.map((o) => cell({
                key: o.id,
                label: o.label,
                glyph: SPREAD_GLYPHS[o.id],
                'data-page-spread': o.id,
                on: o.id === 'grid' ? gridOn : o.id === pageSpread,
                onPick: () => { setPageSpreadMode(o.id); refit(); },
              })))}
              {row('view-card-columns', gridAcross ? 'Rows' : 'Columns', gridOn ? (columns === 'auto' ? 'Auto' : `${columns} ${gridAcross ? 'down' : 'across'}`) : 'Grid only', columnChoices.map((n) => cell({
                key: n,
                label: n === 'auto' ? `${gridAcross ? 'Rows' : 'Columns'} from the page count` : `${n} ${gridAcross ? 'rows' : 'columns'}`,
                text: n === 'auto' ? 'Auto' : n,
                'data-grid-columns': n,
                on: gridOn && n === columns,
                off: !gridOn,
                onPick: () => { setPageSpreadMode(`grid-${n}`); refit(); },
              })), !gridOn)}
              {row('view-card-scroll', 'Scroll', scrollNow?.[1] || 'Down', scrollChoices.map(([id, label, off]) => cell({
                key: id,
                label,
                glyph: SCROLL_GLYPHS[id],
                'data-view-scroll': id,
                on: scroll === id,
                off,
                onPick: () => chooseScroll(id),
              })))}
            </>
          )}
          </div>
          {/* The view settings, each named, in one even row (owner
              2026-11-26: the row of bare icons threw him, and
              Snapping and On the page were extra here). */}
          <div role="toolbar" aria-label="View options" className="view-drawer__toggles">
            {viewButtons('above', true)}
          </div>
        </>
      );
    };
    return { atFirstPage, atLastPage, fitMode, fitIconMode, footerBtn, footerFieldBoxStyle, pageSlotWidest, zoomValue, pageValue, fitMenu, viewLook, viewButtons, viewCardBody };
  };

  return (
    // KAL-65: one tooltip surface for the whole viewer. Rails and sidebar
    // panels call useTooltip() to opt a control in; the chip itself is
    // rendered once by PDFViewer (<FloatingTooltip>) from the state this
    // binding writes to.
    <TooltipContext.Provider value={chromeTip}>
      {/* UX 2026-04-22: Save Log banner mounts at the outermost App level so
          it's visible on the dashboard / templates / auth / any view, not
          only inside the PDF viewer. Listens for a window event the Save
          Log handler dispatches. */}
      <MemoSaveLogBanner />
      <MemoToastHost />
      <FileDropOverlay overlay={viewerDropOverlay} />
      {/* The tab strip's confirm (closing unsaved work, Close all) and its
          Rename document dialog - the home's own dialogs. */}
      {/* Their own layer: they open over an open document, whose viewer
          sits at z-index 5000 (the home's dialogs only ever cover the home). */}
      {/* Out of the page flow (absolute, no width): the phone frame rule
          `#root.survey-hub-native-root > div { height: 100% }` (hub.css) made
          this empty in-flow host a full screen tall and pushed the whole phone
          viewer below the screen (found 2026-10-13, phone survey round). */}
      <div data-tab-strip-dialogs="" style={{ position: 'absolute', top: 0, left: 0, width: 0, zIndex: 6500 }}>
        {tabConfirmDialog}
        <RenameModal
          open={!!renameTab}
          onClose={closeRenameTab}
          title="Rename document"
          initialName={renameTab?.name || ''}
          maxLength={DOCUMENT_NAME_MAX}
          onConfirm={stableRenameTabConfirm}
        />
      </div>
      <div style={{ height: '100%', width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column', overflowX: 'clip' }} {...viewerDropProps}>
        {tabs.length > 0 && !isNarrowShell && ( // Desktop-only: mobile navigation lives inside the home/viewer chrome.
          // KAL-65: the tab strip shows over the hub too, where the viewer's
          // chip host is not mounted, so it brings its own shared host.
          <TooltipProvider>
          <MemoTabBar
            tabs={tabs}
            activeTabId={activeTabId}
            onTabClick={stableTabClick}
            onTabClose={stableTabCloseRequest}
            onTabReorder={stableTabReorder}
            onTabMenuAction={stableTabMenuAction}
            signedIn={Boolean(user?.id)}
            notMine={notMineToRename}
          />
          </TooltipProvider>
        )}
        {/* UX 2026-05-14: App-level top toolbar consolidating Undo/Redo plus
            every annotation tool that used to live in the bottom toolbar.
	            Survey toggle moved to the right rail; every other interactive
	            control (Pan, Select, Draw, Shapes, Text, Color swatch, Width
	            input) now lives here.
            Wraps onto a second row on narrow viewports. Z-index 5500 so the
            color picker and category popups float above the PDF. Tool
            handlers come from bottomToolbarApi which PDFViewer continues to
            publish even though the bottom-host is now gone. */}
        {isMobileViewer ? (
          <MobilePdfViewerHeader
            id="chrome-top-host"
            documentName={activeTab?.name || selectedPDF?.name || 'Document'}
            onBack={handleBack}
            driveSync={driveSync.enabled && driveSync.link ? driveSync : null}
            onOpenDriveSync={() => setDriveSyncCardOpen(true)}
            topToolbarApi={topToolbarApi}
            bottomToolbarApi={bottomToolbarApi}
            // The header layer sits above the sheets' layer, so the chip
            // would float over a tall or keyboard-lifted sheet: it steps
            // aside while any phone sheet is up (the Spaces sheet names the
            // space itself, the dock's layers button stays gold).
            activeSpace={(mobileDocumentPanelState.isOpen || mobileSurveyPanelOpen || mobileAuxPanel) ? null : activeSpaceForChip}
            onOpenSpaces={openSpacesFromChip}
            onTurnOffSpace={turnOffSpaceFromChip}
            // #1985: the page pill's chevron opens the View drawer
            // (mobile/ViewSheet.jsx), with the View card's own switches.
            viewToggles={viewStripEnabled && bottomToolbarApi ? () => buildRailFooterParts(bottomToolbarApi).viewButtons('above', true, { onPhone: true }) : null}
            canShare={Boolean(activeShareDocId && user?.id && !user.is_anonymous)}
          />
        ) : (
        <div
          id="chrome-top-host"
          ref={topToolbarHostRef}
          data-toolbar-anchor={toolbarPlan.anchor}
          data-toolbar-wrapped={!isNarrowShell && toolbarPlan.wrapped ? 'true' : undefined}
          onWheel={(event) => {
            if (!event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
            const host = event.currentTarget;
            const scroller = host.getAttribute('data-toolbar-wrapped') === 'true'
              ? host.querySelector('[data-tool-toolbar]')
              : host;
            if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
            scroller.scrollLeft += event.deltaY;
            event.preventDefault();
          }}
          style={{
            display: isViewerVisible ? 'flex' : 'none',
            flexShrink: 0,
            width: '100%',
            maxWidth: '100%',
            minWidth: 0,
            overflowX: !isNarrowShell && toolbarPlan.wrapped ? 'clip' : 'auto',
            overflowY: 'hidden',
            overscrollBehaviorX: 'contain',
            // PASS 7 (boards 8-14): the tool bar is 36px tall — 4px of air
            // around the 28px tool button — and the bar carries the same
            // hairline underneath it as the two bars below. Undo/Redo and
            // Export sit 10px in from the edges. minHeight rather than height
            // so a narrow window may still wrap onto a second row instead of
            // clipping. Do not grow this padding: 4 + 28 + 4 = 36.
            minHeight: 'var(--chrome-bar-h)',
            padding: '0 10px',
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--border)',
            boxSizing: 'border-box',
            alignItems: 'center',
            justifyContent: 'center',
            flexWrap: 'wrap',
            rowGap: '4px',
            columnGap: 'var(--chrome-tool-gap)',
            fontSize: '13px',
            fontFamily: FONT_FAMILY,
            color: 'var(--text-2)',
            position: 'relative',
            zIndex: 5500
          }}
        >
          {/* UX 2026-07-14 (rail-footer redesign): the zoom / page / fit
              controls that used to fill this top-right pill moved DOWN to a
              footer pinned at the bottom of the right rail (see
              chrome-right-host below) — the Walkthru reference layout. Only
              EXPORT stays pinned top-right, so it is always reachable while
              a PDF is open (the survey rail's EXPORT is Excel-only and
              gated on a linked template). Same anchor as the old cluster:
              absolute right:12px on desktop, static full-width row on
              narrow shells. */}
          {bottomToolbarApi && typeof bottomToolbarApi.exportAnnotatedPdf === 'function' && (
            <div data-toolbar-export-cluster="true" style={{
              // Narrow shells: flow in the wrapping toolbar on a full-width
              // second row instead of pinning over the tool cluster.
              ...(isNarrowShell
                ? { position: 'static', flexBasis: '100%', justifyContent: 'center' }
                : { position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)' }),
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--chrome-tool-gap)',
              border: 'none',
              background: 'transparent',
              borderRadius: 0,
              padding: 0,
              zIndex: 1
            }}>
              {/* Spaces chunk B: the active space, left of Export. While it
                  shows, IT carries data-toolbar-export, so the tool bar's plan
                  (useResponsiveToolbar) keeps the tools clear of the chip. */}
              {/* Pinned tools (Nightly): show or hide the dock, as Drawboard's
                  "Favorites toolbar" button beside its own top-right tools.
                  First in the cluster, so it carries data-toolbar-export:
                  the tool bar's plan keeps clear of the cluster's left edge. */}
              {pinnedToolsEnabled && !textViewOnly && (
                <button
                  type="button"
                  data-toolbar-export="true"
                  data-pinned-tools-toggle="true"
                  className={`btn chrome-control ${pinnedTools.visible ? 'btn-active' : 'btn-ghost'}`}
                  aria-pressed={pinnedTools.visible}
                  aria-label="Pinned tools"
                  {...chromeTip(pinnedTools.visible ? 'Hide pinned tools' : 'Show pinned tools', 'below')}
                  onClick={() => getPinnedToolsStore().setVisible(!pinnedTools.visible)}
                >
                  <PinIcon size={CHROME_GLYPH} />
                </button>
              )}
              {activeSpaceForChip && (
                <ActiveSpaceChip
                  data-toolbar-export="true"
                  name={activeSpaceForChip.name}
                  pageCount={activeSpaceForChip.pageCount}
                  onOpen={openSpacesFromChip}
                  onTurnOff={turnOffSpaceFromChip}
                />
              )}
              {/* A guest can't share: the invite dialog only told them to upgrade. */}
              {activeShareDocId && user?.id && !user.is_anonymous && !shareExportOne && (
                <button
                  type="button"
                  data-viewer-share="true"
                  className="chrome-control"
                  aria-label="Share"
                  aria-haspopup="dialog"
                  {...chromeTip('Share this document', 'below')}
                  onClick={openViewerShare}
                  style={{ border: 'none', background: 'transparent', color: 'var(--text-2)', cursor: 'pointer' }}
                >
                  <Icon name="share" size={CHROME_GLYPH} />
                </button>
              )}
              <DocumentVersionsButton state={documentVersions} tip={chromeTip} />
              <DriveSyncButton state={driveSync} tip={chromeTip} onOpen={() => setDriveSyncCardOpen(true)} />
              {shareExportOne ? (
                // One Share button (Nightly 'share-export-one'): Share first,
                // then every export below a rule.
                <ExportMenu
                  triggerIcon="share"
                  triggerLabel="Share or export"
                  glyphSize={CHROME_GLYPH}
                  triggerProps={{ 'data-toolbar-export': activeSpaceForChip ? undefined : 'true', 'data-viewer-share': 'true' }}
                  tooltip={chromeTip('Share or export', 'below')}
                  items={shareRows}
                />
              ) : (
              <>
              {/* Export annotated PDF — browser-visible entry point for the
                  same handler the desktop File menu drives. */}
              <button
                data-toolbar-export={activeSpaceForChip ? undefined : 'true'}
                onClick={bottomToolbarApi.exportAnnotatedPdf}
                {...chromeTip('Export annotated PDF', 'below')}
                aria-label="Export annotated PDF"
                // UX 2026-09-16: Export takes the shared top-bar control size
                // (.chrome-control) like every other button in this row —
                // it used to be a one-off 30x30 box with a 15px glyph.
                className="chrome-control"
                style={{ border: 'none', background: 'transparent', color: 'var(--text-2)', cursor: 'pointer' }}
              >
                <Icon name="download" size={CHROME_GLYPH} />
              </button>
              {/* KAL-393: every export in one list; the button above stays
                  the one-click annotated PDF. */}
              <ExportMenu
                tooltip={chromeTip('More export options', 'below')}
                items={[
                  typeof bottomToolbarApi.exportPdfWithOptions === 'function'
                    ? {
                      label: 'Export PDF…',
                      icon: 'filePdf',
                      title: 'Annotated, flattened or plain, and which pages.',
                      onSelect: () => setExportPdfDialogKind('pdf'),
                    }
                    : { label: 'Export annotated PDF', icon: 'filePdf', onSelect: bottomToolbarApi.exportAnnotatedPdf },
                  {
                    label: 'Export annotations (XFDF)',
                    icon: 'fileDown',
                    title: 'Your marks in a separate file for Acrobat or Bluebeam. Your PDF stays the same.',
                    onSelect: bottomToolbarApi.exportXfdf,
                  },
                  {
                    label: 'Export review package (ZIP)',
                    icon: 'fileArchive',
                    title: 'Your marks, a log of changes and page pictures in one ZIP file. Your PDF stays the same.',
                    onSelect: bottomToolbarApi.exportReviewBundle,
                  },
                  {
                    label: 'PDF tools…',
                    icon: 'document',
                    title: 'Merge, split, compress, make searchable and more. The result is saved as a new document.',
                    onSelect: openPdfToolsForActiveTab,
                  },
                ]}
              />
              </>
              )}
            </div>
          )}

          {/* UX 2026-05-14: Undo + Redo pinned to the LEFT via absolute
              positioning so the rest of the toolbar can center cleanly
              with justifyContent: 'center'. This mirrors the old bottom
              toolbar where tools sat centered and adjacent helpers
              flanked them. Padding inside the strip leaves 12 px for the
              Undo/Redo cluster. */}
          <div
            // KAL-301 follow-up: marks the Undo/Redo cluster so
            // RegionSelectionTool's outside-mousedown handler doesn't cancel
            // the region-edit session when these buttons are clicked (they
            // drive the region history while region editing is active).
            data-undo-redo-controls="true"
            style={{
            // Narrow shells: flow inline with the tool cluster (no pinning).
            ...(isNarrowShell
              ? { position: 'static' }
              : { position: 'absolute', left: '10px', top: 0, bottom: 0 }),
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--chrome-tool-gap)'
          }}>
            <span {...chromeTip(topToolbarApi?.canUndo ? 'Undo' : 'Nothing to undo', 'below')} style={{ display: 'inline-flex' }}>
              <button
                onClick={topToolbarApi?.onUndo || (() => {})}
                // A mouse press does not take keyboard focus, so Enter (which
                // finishes a polygon) never presses this button again (R4-A).
                onMouseDown={(event) => event.preventDefault()}
                disabled={!topToolbarApi?.canUndo}
                // UX 2026-09-16: Undo/Redo take the shared top-bar control
                // size and glyph like every other button in this row. They
                // were a one-off 32x26 with a 14px glyph — the smallest pair
                // in a row that also held 30px and 28px controls.
                // UX 2026-09-22 (owner): a plain icon button like the phone's
                // - no box, no border, glyph 14 (HISTORY_GLYPH) so the solid
                // arrowheads sit level with the 16px open-stroke tool glyphs.
                className="btn chrome-control chrome-history"
                aria-label="Undo"
                style={{
                  cursor: topToolbarApi?.canUndo ? 'pointer' : 'not-allowed',
                  pointerEvents: topToolbarApi?.canUndo ? 'auto' : 'none'
                }}
              >
                <Icon name="undo" size={HISTORY_GLYPH} />
              </button>
            </span>
            <span {...chromeTip(topToolbarApi?.canRedo ? 'Redo' : 'Nothing to redo', 'below')} style={{ display: 'inline-flex' }}>
              <button
                onClick={topToolbarApi?.onRedo || (() => {})}
                // A mouse press does not take keyboard focus, so Enter (which
                // finishes a polygon) never presses this button again (R4-A).
                onMouseDown={(event) => event.preventDefault()}
                disabled={!topToolbarApi?.canRedo}
                // UX 2026-09-16: see Undo — shared top-bar control size + glyph.
                className="btn chrome-control chrome-history"
                aria-label="Redo"
                style={{
                  cursor: topToolbarApi?.canRedo ? 'pointer' : 'not-allowed',
                  pointerEvents: topToolbarApi?.canRedo ? 'auto' : 'none'
                  // UX 2026-09-16: the old -0.591158px ink-centre nudge is
                  // gone. It was measured against the 14px Redo glyph; at the
                  // shared 18px size the Undo and Redo glyphs share an ink
                  // centre exactly (both 1.125px below their button centre,
                  // measured in the live page), so the nudge was now the only
                  // thing putting Redo on a different baseline from Undo.
                }}
              >
                <Icon name="redo" size={HISTORY_GLYPH} />
              </button>
            </span>
            {/* Inside the Undo / Redo block, so the tool bar's plan
                (useResponsiveToolbar) keeps the tools clear of it. */}
            {/* It fades and slides in and out (styles.css
                .survey-mode-chip-motion) instead of popping; MotionPresence
                keeps it drawn for its exit. */}
            {/* A tab switch swaps the window in one frame: the chip then
                comes and goes with no motion (tab-switch-smooth.spec). */}
            <MotionPresence open={Boolean(surveyModeChipEnabled && bottomToolbarApi?.showSurveyPanel)} kind="toast" instant={chipTabJustSwitched}>
              {surveyModeChipEnabled && bottomToolbarApi?.showSurveyPanel ? (
                <MountMotionFlag className="survey-mode-chip-motion" instant={chipTabJustSwitched}>
                  <SurveyModeChip
                    toolbar={bottomToolbarApi.surveyToolbar || null}
                    onLeave={bottomToolbarApi.onLeaveSurvey || null}
                    tip={chromeTip}
                    compact={isNarrowShell}
                  />
                </MountMotionFlag>
              ) : null}
            </MotionPresence>
          </div>

          {/* UX 2026-05-14: Tools section — Pan / Select / Draw / Shapes /
              Text / Color / Width. Inlined from the old
              bottom toolbar. Consumes bottomToolbarApi which is still
              published from PDFViewer; if no PDF is open we skip the
              section entirely. Tooltip placement is "below" so labels
              fall under the buttons (above would clip the OS chrome).
              These flow inside the centered flex container so the whole
              tool cluster sits centered while Undo/Redo float on the
              left edge. */}
          {bottomToolbarApi && (
            <div
              data-tool-toolbar="true"
              // A Commenter's bar stays live for Page comment; each tool they
              // can't use is aria-disabled and dims on its own (ReadOnlyGate.css).
              data-can-comment={toolsViewOnly && !textViewOnly ? 'true' : undefined}
              style={{
                position: 'relative',
                // RULED 2026-09-26 owner: fixed centred groups + animated
                // loadouts (w47). The plan's `shift` centres THESE icons
                // (Draw / Shapes / Text) on the canvas between the rails,
                // keeping room on their right for the widest loadout and on
                // their left for Pan / Select, clear of Undo/Redo
                // (useResponsiveToolbar). It depends on the window only —
                // never on the tool, the pick, the loadout or (owner
                // 2026-10-01) an open side panel — so the icons never move as
                // you work. Negative = right of the bar centre.
                left: toolbarPlan.shift ? `${-toolbarPlan.shift}px` : undefined,
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--chrome-tool-gap)',
              }}
            >
              {/* 2026-05-26: Pan + Select sit in their own absolute block to
                  the LEFT of the centered annotation cluster. This mirrors
                  the right-side tool properties block so the annotation
                  icons stay centered on the screen — only the side blocks
                  shift as their contents change.
                  RULED 2026-09-27 owner: Pan/Select beside the groups (w48,
                  undoes w47's pin at the far left). Owner: "the Pan and
                  Select are supposed to stay next to the other tool groups;
                  I was just saying to keep it on the left." They hang off
                  the icons' left edge at a fixed offset, so they never move
                  with the tool either; the plan keeps them clear of
                  Undo/Redo at narrow widths. */}
              <div data-toolbar-left-block="true" style={{
                // Narrow shells: flow inline before the annotation icons.
                ...(isNarrowShell
                  ? { position: 'static' }
                  : { position: 'absolute', right: '100%', top: '50%', transform: 'translateY(-50%)' }),
                display: 'flex',
                alignItems: 'center',
                gap: 'var(--chrome-tool-gap)',
                // This row states its own gutter so the rule inside it subtracts
                // the right number (see .chrome-divider in styles.css). Without
                // this the rule sat 10px from Select and 8px from Draw.
                // 2026-09-22: the tool gutter is now the same 6px as the
                // settings row, so the two agree, but the declaration stays —
                // it is what keeps the divider's 8px inset honest if either
                // gutter ever moves again.
                '--chrome-row-gap': 'var(--chrome-tool-gap)',
                whiteSpace: 'nowrap'
              }}>
              {[
                { id: 'pan', label: 'Pan', iconName: 'pan' },
                { id: 'select', label: 'Select', iconName: 'selectGroup' }
              ].map(t => {
                // Select-family modes share one compact Drawboard-style button.
                // PASS 7 (boards 8-14, owner ruling): the button ARMS the family
                // and nothing else — it is a plain 28px tool button like every
                // other one in the cluster. Which mode is live (Box / Lasso /
                // Text) is chosen in the segmented toggle that Select shows in
                // its settings, so the caret and the popover menu that used to
                // hang off this button are gone. The cluster must never change
                // width when the armed tool changes.
                const isSelect = t.id === 'select';
                const isTextSelect = bottomToolbarApi.activeTool === 'text-select' && !bottomToolbarApi.textHighlightMode;
                const isActive = isSelect
                  ? (areasMode
                    ? (regionApi.toolType === 'move' && !areasPanArmed)
                    : (bottomToolbarApi.activeTool === 'select' || isTextSelect))
                  : bottomToolbarApi.activeTool === t.id;
                const label = isSelect
                  ? getSelectFamilyLabel(bottomToolbarApi.activeTool, bottomToolbarApi.selectionMode)
                  : t.label;
                return (
                <div
                  key={t.id}
                  style={{ position: 'relative', display: 'flex', alignItems: 'center' }}
                >
                <button
                  type="button"
                  data-tool-group="true"
                  data-tool-switch="true"
                  data-select-tool={isSelect ? 'true' : undefined}
                  aria-label={label}
                  onClick={() => {
                    if (isSelect && areasMode) {
                      // Areas mode: the same Select picks and moves areas.
                      regionApi.setToolType?.('move');
                      return;
                    }
                    if (isSelect) {
                      bottomToolbarApi.setActiveTool(
                        isTextSelect || bottomToolbarApi.selectionMode === 'text'
                          ? 'text-select'
                          : 'select',
                      );
                      bottomToolbarApi.setActiveCategoryDropdown(null);
                      return;
                    }
                    bottomToolbarApi.setActiveTool(t.id);
                    bottomToolbarApi.setActiveCategoryDropdown(null);
                  }}
                  {...chromeTip(label, 'below')}
                  // PASS 7 (boards 8-14): every button in the cluster is the
                  // same 28px square with a 16px glyph. Select is no longer
                  // wider than its neighbours — it lost the caret, so it lost
                  // the extra width too.
                  className={`btn chrome-control ${isActive ? 'btn-active' : 'btn-default'}`}
                  aria-pressed={isActive}
                  style={isSelect ? { position: 'relative' } : undefined}
                >
                  {/* PASS 7 (boards 8-14): ONE glyph size for the whole tool
                      cluster — CHROME_GLYPH (16) inside the 28px button.
                      2026-10-04 (owner, Test 34): Select draws its own GROUP
                      glyph, the plain rounded cursor, like Draw / Shapes / Text
                      do; the live mode shows in the Box / Lasso / Text row. */}
                  <Icon
                    name={t.iconName}
                    size={CHROME_GLYPH}
                  />
                </button>
                </div>
                );
              })}

              {/* PASS 7 (boards 8-14): the rule between two tool GROUPS. It is
                  16px tall with 8px of clear space either side, against the 6px
                  gutter between two chips inside one group — the rule plus that
                  wider air is what tells the eye where a group ends. Both
                  numbers come from the shared .chrome-divider class, so no bar
                  can write its own. */}
              <div className="chrome-divider" />
              </div>

              {/* Draw category */}
              <button
                onClick={() => {
                  /* UX 2026-09-22 (desktop critic round): a second click on the
                     LIT category button is a NO-OP — the sub-row stays open.
                     Intended UX: while one of a group's tools is armed you can
                     always see and change WHICH tool it is. The old toggle
                     closed the sub-row but left the tool armed, so you were
                     still about to draw with no row on screen to say so and no
                     way to pick a different tool — a live, invisible tool.
                     Closing the row is not how you disarm; Pan, Select or
                     Escape is. Reference behaviour matched: Drawboard PDF,
                     whose tool group keeps its sub-row for as long as one of
                     that group's tools is the armed tool. Shapes and Text below
                     carry the same guard, so all three behave alike. */
                  if (toolsViewOnly) return;
                  leaveAreasMode();
                  if (bottomToolbarApi.activeCategoryDropdown === 'draw') return;
                  bottomToolbarApi.setActiveCategoryDropdown('draw');
                  if (!['pen', 'highlighter', 'text-highlight', 'tape', 'laser', 'eraser'].includes(bottomToolbarApi.activeTool)) {
                    bottomToolbarApi.setActiveTool(bottomToolbarApi.lastDrawTool, { source: 'category-tab' });
                  }
                }}
                {...chromeTip(toolsViewOnly ? 'View only' : 'Draw', 'below')}
                aria-disabled={toolsViewOnly || undefined}
                className={`btn chrome-control ${toolGroupPressed('draw', ['pen', 'highlighter', 'text-highlight', 'tape', 'laser', 'eraser']) ? 'btn-active' : 'btn-default'}`}
                aria-pressed={toolGroupPressed('draw', ['pen', 'highlighter', 'text-highlight', 'tape', 'laser', 'eraser'])}
                data-tool-group="true"
                data-tool-switch="true"
                aria-label="Draw"
              >
                <Icon name="drawGroup" size={CHROME_GLYPH} />
              </button>

              {/* Shapes category */}
              <button
                onClick={() => {
                  /* UX 2026-09-22: see Draw above — a second click on the lit
                     Shapes button keeps the shape row, because closing it used
                     to leave a shape tool armed and unseeable. */
                  if (toolsViewOnly) return;
                  leaveAreasMode();
                  if (bottomToolbarApi.activeCategoryDropdown === 'shape') return;
                  bottomToolbarApi.setActiveCategoryDropdown('shape');
                  // Nightly 'tool-groups-five': Counter sits in Measure, and a
                  // measure rides Line / Polygon, so arm a real Shapes tool.
                  const shapeIds = toolGroupsFive ? FIVE_GROUP_SHAPE_IDS : ['rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'counter'];
                  const onShapeTool = shapeIds.includes(bottomToolbarApi.activeTool) && !(toolGroupsFive && bottomToolbarApi.measureMode);
                  if (!onShapeTool) {
                    // Line or Polygon may be the last shape too: with the
                    // measure still on, that tool landed back in Measure.
                    if (bottomToolbarApi.measureMode) bottomToolbarApi.setMeasureMode?.(null);
                    const shapeTool = !toolGroupsFive || shapeIds.includes(bottomToolbarApi.lastShapeTool) ? bottomToolbarApi.lastShapeTool : 'rect';
                    bottomToolbarApi.setActiveTool(shapeTool, { source: 'category-tab' });
                  }
                }}
                {...chromeTip(toolsViewOnly ? 'View only' : 'Shapes', 'below')}
                aria-disabled={toolsViewOnly || undefined}
                className={`btn chrome-control ${toolGroupPressed('shape', ['rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'counter']) ? 'btn-active' : 'btn-default'}`}
                aria-pressed={toolGroupPressed('shape', ['rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'counter'])}
                data-tool-group="true"
                data-tool-switch="true"
                aria-label="Shapes"
              >
                <Icon name="shapes" size={CHROME_GLYPH} />
              </button>

              {/* Text category */}
              <button
                onClick={() => {
                  /* UX 2026-09-22: see Draw above — a second click on the lit
                     Text button keeps its row, for the same reason. */
                  if (textViewOnly) return;
                  leaveAreasMode();
                  if (bottomToolbarApi.activeCategoryDropdown === 'review') return;
                  bottomToolbarApi.setActiveCategoryDropdown('review');
                  // A Commenter opens the row for Page comment; Text box and
                  // Callout stay unarmed, since they can't draw.
                  if (!toolsViewOnly && !REVIEW_TOOL_IDS.includes(bottomToolbarApi.activeTool)) {
                    bottomToolbarApi.setActiveTool(bottomToolbarApi.lastReviewTool, { source: 'category-tab' });
                  }
                }}
                {...chromeTip(textViewOnly ? 'View only' : 'Text', 'below')}
                aria-disabled={textViewOnly || undefined}
                className={`btn chrome-control ${toolGroupPressed('review', REVIEW_TOOL_IDS) ? 'btn-active' : 'btn-default'}`}
                aria-pressed={toolGroupPressed('review', REVIEW_TOOL_IDS)}
                data-tool-group="true"
                data-tool-switch="true"
                aria-label="Text"
              >
                <Icon name="textGroup" size={CHROME_GLYPH} />
              </button>

              {/* Nightly 'tool-groups-five' (owner 2026-11-26): Drawboard's
                  Measure and Insert groups. Measure arms the last measure
                  used; Insert the last Insert tool that stays armed (Note,
                  Page comment, Hyperlink, Snapshot). A second click on the lit
                  button keeps the row, as Draw / Shapes / Text do. */}
              {toolGroupsFive && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (toolsViewOnly) return;
                      leaveAreasMode();
                      if (toolBarGroup === 'measure' && bottomToolbarApi.activeCategoryDropdown === 'measure') return;
                      bottomToolbarApi.armToolGroup?.('measure');
                    }}
                    {...chromeTip(toolsViewOnly ? 'View only' : 'Measure', 'below')}
                    aria-disabled={toolsViewOnly || undefined}
                    className={`btn chrome-control ${toolGroupPressed('measure') ? 'btn-active' : 'btn-default'}`}
                    aria-pressed={toolGroupPressed('measure')}
                    data-tool-group="true"
                    data-tool-switch="true"
                    aria-label="Measure"
                  >
                    <Icon name="tapeMeasure" size={CHROME_GLYPH} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      // A Commenter opens Insert for Page comment (wave 1
                      // recheck: it moved here from Text with five groups).
                      if (textViewOnly) return;
                      leaveAreasMode();
                      if (toolBarGroup === 'insert' && bottomToolbarApi.activeCategoryDropdown === 'insert') return;
                      bottomToolbarApi.armToolGroup?.('insert');
                    }}
                    {...chromeTip(textViewOnly ? 'View only' : 'Insert', 'below')}
                    aria-disabled={textViewOnly || undefined}
                    className={`btn chrome-control ${toolGroupPressed('insert') ? 'btn-active' : 'btn-default'}`}
                    aria-pressed={toolGroupPressed('insert')}
                    data-tool-group="true"
                    data-tool-switch="true"
                    aria-label="Insert"
                  >
                    <Icon name="insertGroup" size={CHROME_GLYPH} />
                  </button>
                </>
              )}

              {/* Keep Text fixed. Survey grows beside it; the loadout slides
                  over by one button and gutter. It never morphs into a tool. */}
              <div
                data-survey-tool-slot="true"
                data-shown={surveyToolAvailable ? 'true' : 'false'}
                aria-hidden={surveyToolAvailable ? undefined : true}
                inert={!surveyToolAvailable}
                style={{
                  position: 'absolute', left: '100%', top: '50%',
                  transform: 'translateY(-50%)',
                  display: 'flex', alignItems: 'center',
                  paddingLeft: 'var(--chrome-tool-gap)',
                  '--toolbar-insert-duration': `${LOADOUT_MOTION.durationMs}ms`,
                  '--toolbar-insert-easing': LOADOUT_MOTION.easing,
                  '--toolbar-insert-scale': LOADOUT_MOTION.growFrom,
                }}
              >
                <button
                  type="button"
                  onClick={() => { if (toolsViewOnly) return; leaveAreasMode(); bottomToolbarApi.surveyToolbar?.onArmMarker(); }}
                  {...chromeTip(toolsViewOnly ? 'View only' : 'Survey', 'below')}
                  aria-disabled={toolsViewOnly || undefined}
                  className={`btn chrome-control ${surveyRowShown ? 'btn-active' : 'btn-default'}`}
                  data-tool-group="true"
                  data-tool-switch="true"
                  data-survey-tool="true"
                  aria-label="Survey"
                  aria-pressed={surveyRowShown}
                  disabled={!surveyToolAvailable}
                >
                  <Icon name="survey" size={CHROME_GLYPH} />
                </button>
              </div>

              {/* KAL-47: Forms category. Opens the form-field subtoolbar
                  (Textbox / Checkbox / Radio / Signature) and routes
                  activeTool through the FORM_TOOL_IDS set. We do not
                  enable Pdfjs's built-in form-designer toolbar — the
                  subtoolbar is wired directly to the FormDesigner API
                  through the pdfjsViewerRef.
                  2026-05-26: Hidden for first release — feature not yet
                  ready for users. Code stays intact; flip false back to
                  true to re-enable. */}
              {false && (
              <button
                data-testid="forms-category-button"
                onClick={() => {
                  const isActive = bottomToolbarApi.activeCategoryDropdown === 'forms';
                  bottomToolbarApi.setActiveCategoryDropdown(isActive ? null : 'forms');
                  if (!isActive) {
                    if (!FORM_TOOL_IDS.includes(bottomToolbarApi.activeTool)) {
                      bottomToolbarApi.setActiveTool(lastFormTool || 'form-textbox');
                    }
                  } else {
                    // Closing dropdown: leave Forms mode so pan/select work.
                    if (FORM_TOOL_IDS.includes(bottomToolbarApi.activeTool)) {
                      bottomToolbarApi.setActiveTool('pan');
                    }
                  }
                }}
                {...chromeTip('Forms', 'below')}
                className={`btn chrome-control ${bottomToolbarApi.activeTool !== 'pan' && bottomToolbarApi.activeTool !== 'select' && (bottomToolbarApi.activeCategoryDropdown === 'forms' || FORM_TOOL_IDS.includes(bottomToolbarApi.activeTool)) ? 'btn-active' : 'btn-default'}`}
                aria-label="Forms"
              >
                <Icon name="edit" size={18} />
              </button>
              )}

              {/* RULED 2026-09-26 owner: flip rows (w44). Right of the group
                  icons the tool bar now shows the TOOLS inside the chosen
                  group — pen / highlighter / eraser, rectangle … counter, text
                  box / callout (PDFViewer draws them into #chrome-subtools-host),
                  or Select's Box / Lasso / Text modes. In Select mode a picked
                  mark brings its own group's tools here, and pressing one arms
                  it. Like the settings that used to sit here, the block hangs
                  off the right edge of the icon cluster, so it grows to the
                  right without nudging the Pan / Select or group icons.
                  RULED 2026-09-26 owner: fixed centred groups + animated
                  loadouts (w47). This block is the LOADOUT slot: its anchor
                  (the icons' right edge) is fixed, and when the set of tools
                  in it changes the old set fades out and the new one fades in
                  with a 6px slide out of the icons (useLoadoutTransition; the
                  outgoing copy is drawn in the ghost layer just below, laid
                  over the same box, so nothing around it moves).
                  RULED 2026-09-27 owner: morphing icons + one motion language
                  (w49). No slide any more: a slot both sets share keeps its
                  place and its icon MORPHS into the new tool's (the morph is
                  drawn in the ghost layer over the live button), a slot only
                  one set has grows in / shrinks out from its centre. */}
              <div
                ref={setLoadoutSlotEl}
                data-toolbar-subtools="true"
                style={{
                  // Narrow shells: flow inline after the annotation icons.
                  ...(isNarrowShell
                    ? { position: 'static' }
                    : {
                        position: 'absolute',
                        left: surveyToolAvailable
                          ? 'calc(100% + var(--chrome-control-w) + var(--chrome-tool-gap))'
                          : '100%',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: 'max-content',
                      }),
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--chrome-tool-gap)',
                  '--chrome-row-gap': 'var(--chrome-tool-gap)',
                  '--toolbar-insert-duration': `${LOADOUT_MOTION.durationMs}ms`,
                  '--toolbar-insert-easing': LOADOUT_MOTION.easing,
                  whiteSpace: 'nowrap'
                }}
              >
                {/* The rule between the group icons and the group's tools —
                    the same shared rule, same 8px inset, as the one on the
                    cluster's other edge. Only there when tools follow it. */}
                {((toolBarGroup && toolBarGroup !== 'select') || selectModesInToolBar || areasMode || surveyMarkerModesInToolBar) && (
                  <div className="chrome-divider" />
                )}
                {areasMode && renderAreaTools()}
                {surveyMarkerModesInToolBar && (
                  <SurveyMarkerModeTools chromeTip={chromeTip} glyphSize={CHROME_GLYPH} />
                )}
                {/* RULED 2026-09-26 owner: select modes in top bar (w46).
                    Select's Box / Lasso / Text modes stand where a group's
                    tools go — with nothing picked, or a pick no drawing group
                    makes (see selectModesInToolBar). */}
                {selectModesInToolBar && renderSelectModeToggle()}
                <div
                  id="chrome-subtools-host"
                  data-chrome-subtools-host="true"
                  style={{ display: 'flex', alignItems: 'center', gap: 'var(--chrome-tool-gap)' }}
                />
                <LoadoutOverflowMenu
                  items={loadoutOverflow.hidden}
                  onPick={loadoutOverflow.pick}
                  tooltip={chromeTip('More tools', 'below')}
                />
              </div>
              {/* w47: where the outgoing loadout fades out — the same box as
                  the icon cluster, so the copy (which keeps the slot's own
                  left: 100% placement) lands exactly over the old set. Never
                  takes a click. */}
              <div
                ref={setLoadoutGhostLayerEl}
                data-loadout-ghost-layer="true"
                aria-hidden="true"
                style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
              />

              {/* 2026-05-26: Tool properties (divider + color swatch + width +
                  any tool-specific extras like the arrowhead dropdown + Aa).
                  RULED 2026-09-26 owner: flip rows (w44). The armed tool's
                  settings — colours, width, line style, ends, Aa, More — moved
                  down from the tool bar into the FORMATTING ROW (row 2), where
                  a group's tools used to be. In Select mode it shows the picked
                  mark's settings (w41). They start under the Pan button at a
                  spot the window alone decides (useResponsiveToolbar), so the
                  colours never jump sideways when you switch tools, and the row
                  has its whole width for them before anything collapses or
                  moves into More.
                  RULED 2026-09-26 owner: centre rows on canvas (w45). The
                  settings are now CENTRED on the uncovered canvas span rather
                  than starting under Pan (formatLeft is worked out from the
                  row's drawn width), so another tool's row re-centres, but a
                  row whose content is unchanged never moves.
                  RULED 2026-09-26 owner: fixed centred groups + animated
                  loadouts (w47). No more re-centring: the settings START at
                  one fixed spot — level with the Draw / Shapes / Text icons'
                  left edge, slid left only as far as the widest tool's row
                  needs at this width (rowStart) — and grow rightward, so the
                  colours stay put as you switch tools. A changed set of
                  settings crossfades like the loadout above (the ghost layer
                  sits in row 2 itself), and while row 2 is leaving the live
                  settings are hidden so only the fading copy shows.
                  RULED 2026-09-27 owner: rows 2/3 centred, animated (w48).
                  Owner: "the subtool bar items are not centered." The
                  settings are CENTRED under the group icons again (w47's
                  crossfade and leave are kept); a row whose controls change
                  re-centres by GLIDING there (useRowSlide), never a snap, and
                  a row whose controls are unchanged never moves.
                  RULED 2026-09-27 owner: morphing icons + one motion language
                  (w49). A changed setting shrinks out and its replacement
                  grows in at the same spot (no sideways slide), so the only
                  sideways motion is the re-centring glide — wider rows spread
                  left, narrower ones draw right, the same for every group.
                  RULED 2026-09-28 owner: one motion for row 2 (in-place
                  crossfade), row 3 drops down. The glide and the per-setting
                  grow / shrink are gone: when the set of settings changes the
                  whole row crossfades in place, already at its new centre
                  (useRowCrossfade); an unchanged set never animates. */}
              {formatRowEl && createPortal(
              <>
              <div
                ref={setFormatHolderEl}
                data-chrome-settings-holder="true"
                style={{
                  position: 'absolute',
                  left: toolbarPlan.formatLeft ?? 10,
                  visibility: formatRowFading ? 'hidden' : undefined,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  /* max-content so the box always measures what it holds
                     (w42): an absolutely placed box would otherwise shrink to
                     the room left of the row's right edge. */
                  width: 'max-content',
                  display: 'flex',
                  alignItems: 'center',
                  // w42: stage 1 of a narrow row tightens the gutters between
                  // the settings and the space around their rules. The rules'
                  // own margins read --chrome-row-gap / --chrome-divider-inset
                  // (see .chrome-divider), so all three move together.
                  ...(toolbarPlan.tight ? {
                    '--chrome-settings-gap': `${TIGHT_SPACING.gap}px`,
                    '--chrome-row-gap': `${TIGHT_SPACING.gap}px`,
                    '--chrome-divider-inset': `${TIGHT_SPACING.inset}px`,
                  } : {}),
                  gap: 'var(--chrome-settings-gap, var(--chrome-gap))',
                  whiteSpace: 'nowrap',
                  fontSize: '13px',
                  fontFamily: FONT_FAMILY,
                  color: 'var(--text-2)',
                }}
              >
              {/* Color swatch + Width input. Color picker now flips DOWN
                  (top: 100%) since the swatch lives at the top of the
                  viewport instead of the bottom — popping up would shoot
                  off-screen.
                  2026-05-25: Pen + highlighter render the swatch as a flat
                  solid-disc circle (no fill/border ring) per the new
                  context-aware strip contract — visual reference is
                  prototype-context-toolbar.html. Other tools keep the
                  rectangle swatch until they migrate. */}
              <div data-toolbar-settings-row="true" style={{ display: 'flex', alignItems: 'center', gap: 'var(--chrome-settings-gap, var(--chrome-gap))', position: 'relative' }}>
                {/* First run walk 2026-10-21 (#10): the text formatting
                    controls now sit IN row 2, after the Aa button, instead of
                    in a third bar under it - two stacked bars covered a row of
                    the page more than the others. */}
                {showTextFormatting && !surveyRowShown && (
                  /* 2026-05-26: the formatting controls drop into the sub-row
                     beneath the top strip (mirrors the Draw / Shape category
                     sub-rows). The inline strip's swatch, width input and Aa
                     button stay put — only these controls live down here, so the
                     user keeps the usual chrome.
                     2026-05-25: Bridge contract — state comes from the source's
                     `state` field (per-selection aware); writes route through its
                     `api`. The data-rich-text-toolbar attribute opts these
                     buttons out of the edit canvas's document-level click-outside
                     handler so clicks don't commit-and-close the editor.
                     PASS 7 (board 12): the third bar is 36px like the two above
                     it, and its controls sit on the settings gutter.
                     RULED 2026-09-27 owner: rows 2/3 centred, animated (w48):
                     centred under the group icons like row 2.
                     RULED 2026-09-28 owner: row 3 drops down — it comes down
                     from under row 2 as it appears and goes back up as it
                     leaves (useDropInRow); no sideways glide.
                     RULED 2026-09-26 owner: centre rows on canvas (w45). It is
                     CENTRED on the same span no side panel covers as rows 1
                     and 2 (w44 had it left-aligned with row 2); a bar too wide
                     for the span keeps its start and runs off the right. The
                     "Text" caption hangs off its left, so the start keeps
                     room for it. It shows while the text box or callout tool is
                     ARMED as well as while a box is open — see
                     resolveTextFormatting, which hands this one bar either the
                     live editor or the tool's own defaults. Armed, it sits UNDER
                     the Text category row, which is board 12's third bar; in
                     edit mode that category row is closed, so there are two. */
                  /* Owner Test 41 (2026-10-04): in a narrow row the bar gives
                     ground in steps (textRowLook, planned by
                     useResponsiveToolbar); the first one tightens its gutters
                     and rules the way row 2 does. */
                  <div data-rich-text-toolbar ref={setTextBarEl}
                    data-text-row-step={textRowLookNow.step}
                    style={{
                      height: '100%', marginLeft: textRowLookNow.caption ? `${TEXT_ROW_CAPTION_ROOM}px` : 0, cursor: 'default', display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 'var(--chrome-row-gap)', boxSizing: 'border-box',
                      ...(textRowLookNow.tight ? {
                        '--chrome-row-gap': `${TIGHT_SPACING.gap}px`,
                        '--chrome-divider-inset': `${TIGHT_SPACING.inset}px`,
                      } : {}),
                    }}
                  >
                    {/* PASS 7 (board 12): the order is colour, then font and
                        size, then B / I / U / S, then the alignment —
                        appearance, then shape, then position, each behind
                        its own rule. */}
                    {/* PASS 7 (board 12): the text colour is the SAME cluster the
                        drawing tools show - three preset discs and the rainbow
                        custom disc, which opens the shared picker - acting on the
                        text instead of on a stroke. The chosen disc wears a ring
                        in its own colour with a white check.

                        This bar used to show the cluster AND a separate round
                        font-colour swatch beside it: five circles, two of which
                        meant the same thing, because the cluster had no way to
                        open a picker when it was built. The custom disc is that
                        way, so the extra swatch is gone and board 12's four
                        circles are what the bar draws. */}
                    {/* 2026-09-22 (owner): bar 3's row of discs is the TEXT
                        colour, and nothing said so — the other groups all read
                        as what they are. A short muted word to its left, at the
                        chrome label size, says it without costing the bar a
                        control. */}
                    {/* MEASURED 2026-09-22: in the flow, this caption pushed the
                        whole formatting group 13.7px to the RIGHT of centre
                        while the rows above it sat dead centre — 21.4px of word
                        plus a 6px gutter, shared between the two ends. A caption
                        is not a control, so it is taken out of the flow and hung
                        off the left edge of the group it names: the bar then
                        centres the CONTROLS, which is what the eye reads and
                        what bars 1 and 2 centre. */}
                    <div ref={fontColorGroupRef} data-font-color-picker style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                      {textRowLookNow.caption && <span
                        data-text-colour-label
                        style={{
                          position: 'absolute',
                          right: '100%',
                          marginRight: 'var(--chrome-gap)',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--text-3)',
                          font: `600 11px/1 ${FONT_FAMILY}`,
                          letterSpacing: '-0.01em',
                          whiteSpace: 'nowrap',
                          pointerEvents: 'none',
                        }}
                      >
                        Text
                      </span>}
                      {/* Owner Test 41 (2026-10-04): beside a side panel in a
                          narrow window the four discs become ONE disc in the
                          current colour, opening the same picker (whose
                          presets hold the three). */}
                      {textRowLookNow.oneColour ? (
                        <QuickPaintSwatch
                          ring={textColorParts.hex}
                          center={textColorParts.hex}
                          label="Text color"
                          onOpen={() => setShowFontColorPicker((v) => !v)}
                        />
                      ) : (
                        <QuickColourDots
                          value={textColorParts.hex}
                          onPick={(hex) => textFormatSource?.api?.setFontColor?.(composeTextColor(hex, textColorParts.opacity))}
                          onOpenPicker={() => setShowFontColorPicker((v) => !v)}
                        />
                      )}
                      {showFontColorPicker && (
                        /* UX 2026-09-16: same 140ms fade-and-slide as every
                           other popover (Drawboard's 100ms fade+grow in).
                           w42 (2026-09-26): drawn in the top layer under the
                           rainbow disc that opened it and kept inside the
                           window (AnchoredPopover), so the rails can never
                           cover it. Out there it is no longer inside the text
                           bar's element, so it carries the bar's two markers
                           itself: a press in it still counts as a press on the
                           text bar (the editor stays open) and inside this
                           picker. */
                        <AnchoredPopover getAnchor={getFontColourAnchor}>
                        <div
                          className="survey-surface-in"
                          data-font-color-picker="true"
                          data-rich-text-toolbar="true"
                          style={{
                          position: 'absolute',
                          top: '100%',
                          left: '50%',
                          marginTop: '10px',
                          transform: 'translate(-50%, 0)',
                          zIndex: 2000,
                        }}>
                          <Suspense fallback={null}>
                            <CompactColorPicker
                              color={textColorParts.hex}
                              opacity={textColorParts.opacity}
                              /* 5% floor: below it text stops reading at all
                                 (the same floor a highlight keeps). */
                              minOpacity={0.05}
                              marginRight="0"
                              onChange={(hex, alpha, meta) => {
                                // The Transparent cell hands 0; text is never
                                // made invisible, so it keeps its opacity.
                                // `meta` (drag phase) rides along so a slider
                                // drag is one undo step on the text it edits.
                                const nextAlpha = alpha > 0 ? alpha : textColorParts.opacity;
                                textFormatSource?.api?.setFontColor?.(composeTextColor(hex, nextAlpha), meta);
                              }}
                              onClose={() => setShowFontColorPicker(false)}
                              firstPreset="none"
                            />
                          </Suspense>
                        </div>
                        </AnchoredPopover>
                      )}
                    </div>
                    {/* Board 12: the rule between the colour group and the
                        font pair. */}
                    <div className="chrome-divider" />
                    {/* Font family — custom dropdown so it opens strictly
                        downward and styling matches the rest of the chrome.
                        Single-name fonts only per the Fabric cursor-drift
                        gotcha (2026-04-08). */}
                    {(() => {
                      const FONT_FAMILIES = ['Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana'];
                      const currentFamily = textFormatSource?.state?.fontFamily || 'Arial';
                      return (
                        <AnnotationDropdown
                          open={showFontFamilyMenu}
                          onOpenChange={setShowFontFamilyMenu}
                          label="Font"
                          value={currentFamily}
                          options={FONT_FAMILIES.map((family) => ({
                            value: family,
                            label: family,
                            style: { fontFamily: family },
                          }))}
                          onSelect={(family) => textFormatSource?.api?.setFontFamily?.(family)}
                          /* Board 12: 104px — the widest font name the list
                             offers ("Times New Roman") has to fit without the
                             pill resizing as the user changes font. Owner
                             Test 41: a narrow row shortens it (a long name
                             ends in "..."); the list keeps its full width. */
                          width={textRowLookNow.shortFont ? `${TEXT_ROW_PARTS.shortFont}px` : 'var(--chrome-field-w-font)'}
                          className={textRowLookNow.shortFont ? 'text-row-font--short' : ''}
                          contentWidth="var(--chrome-field-w-font)"
                          dataMarker="data-font-family-menu"
                          preserveFocus
                        />
                      );
                    })()}
                    {/* Font size — custom dropdown of standard increments.
                        Opens strictly downward (native select can flip up
                        when many options don't fit below). If the active
                        size isn't in the preset list, it's prepended so the
                        trigger label still matches the live value. */}
                    {(() => {
                      const FONT_SIZE_PRESETS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72];
                      const currentSize = textFormatSource?.state?.fontSize ?? 16;
                      const sizes = FONT_SIZE_PRESETS.includes(currentSize)
                        ? FONT_SIZE_PRESETS
                        : [currentSize, ...FONT_SIZE_PRESETS];
                      return (
                        <AnnotationDropdown
                          open={showFontSizeMenu}
                          onOpenChange={setShowFontSizeMenu}
                          label="Font size"
                          value={currentSize}
                          /* Board 12 + the units ruling: a size field says
                             "16 pt", not "16". */
                          options={sizes.map((size) => ({ value: size, label: `${size} pt` }))}
                          onSelect={(size) => textFormatSource?.api?.setFontSize?.(size)}
                          width="var(--chrome-field-w-fontsize)"
                          contentWidth="var(--chrome-field-w-fontsize)"
                          dataMarker="data-font-size-menu"
                          preserveFocus
                        />
                      );
                    })()}
                    {/* Board 12: the rule between the font pair and the four
                        style toggles. */}
                    <div className="chrome-divider" />
                    {/* Bold / Italic / Underline / Strikethrough toggles. Owner
                        Test 41 (2026-10-04): in a narrow row each group below
                        can fold into ONE pill whose card holds the very same
                        toggles (renderTextRowFold; the order they fold in is
                        TEXT_ROW_STEPS). */}
                    {renderTextRowFold(textRowLookNow.foldStyle, 'text-style', 'Text style', 'formatBold', 13, [
                      ['formatBold', 'bold', 'toggleBold', 'Bold'],
                      ['formatItalic', 'italic', 'toggleItalic', 'Italic'],
                      ['formatUnderline', 'underline', 'toggleUnderline', 'Underline'],
                      ['formatStrikethrough', 'strike', 'toggleStrike', 'Strikethrough'],
                    ].map(([iconName, stateKey, apiKey, title]) => {
                      const isOn = !!textFormatSource?.state?.[stateKey];
                      return (
                        <button
                          key={stateKey}
                          onMouseDown={(e) => {
                            // Prevent the textbox from losing its selection
                            // when the user clicks the toggle — without this
                            // the Fabric Textbox blurs and the toggle would
                            // apply to an empty range.
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={() => textFormatSource?.api?.[apiKey]?.()}
                          className="chrome-text-toggle"
                          // PASS 7 (board 12): 22x20 with a 13px glyph, on no
                          // fill at rest. Owner 2026-10-02 (phone/desktop
                          // consistency): a pressed toggle is the phone's
                          // filled segment - a --surface-3 plate and --text-1
                          // ink - not a gold glyph; these are settings, not
                          // the active tool.
                          style={textToggleStyle(isOn)}
                          {...chromeTip(title, 'below')}
                          aria-label={title}
                          aria-pressed={isOn}
                        >
                          <Icon name={iconName} size={13} />
                        </button>
                      );
                    }))}
                    {/* KAL-1024 (owner 2026-12-27, replacing board 12's six
                        buttons): alignment is ONE button that draws the nine
                        spots with the current one lit, the same button and the
                        same card as on the bar over a selection. */}
                    <div className="chrome-divider" />
                    <AnnotationDropdown
                      open={openAnnotationDropdown === 'text-align'}
                      onOpenChange={(next) => setDropdownOpen('text-align', next)}
                      label={textAlignButtonLabel(textFormatSource?.state?.textAlign, textFormatSource?.state?.verticalAlign, textFormatSource?.state?.alignMixed)}
                      tipLabel="Text alignment"
                      dialogLabel="Text alignment"
                      preview={(
                        <TextAlignGlyph
                          textAlign={textFormatSource?.state?.textAlign}
                          verticalAlign={textFormatSource?.state?.verticalAlign}
                          mixed={!!textFormatSource?.state?.alignMixed}
                        />
                      )}
                      compact
                      contentWidth="0px"
                      dataMarker="data-text-align-menu"
                      preserveFocus
                      outsideBoundarySelector="[contenteditable], [data-rich-text-toolbar]"
                    >
                      <TextAlignGrid
                        textAlign={textFormatSource?.state?.textAlign}
                        verticalAlign={textFormatSource?.state?.verticalAlign}
                        mixed={!!textFormatSource?.state?.alignMixed}
                        canMoveUpDown={textFormatSource?.state?.canMoveUpDown !== false}
                        tip={chromeTip}
                        focusOnOpen={!bottomToolbarApi.richTextEditor && lastInputWasKeyboard()}
                        onPick={(align) => {
                          textFormatSource?.api?.setAlign?.(align);
                          setDropdownOpen('text-align', false);
                        }}
                      />
                    </AnnotationDropdown>
                  </div>
                )}
                <>
                {/* PASS 7 (board 13, owner ruling): the ERASER's two kinds are a
                    segmented toggle, not a dropdown — there are only two, and
                    which one is live changes what a drag does, so it is worth
                    the width to show both. */}
                {bottomToolbarApi.activeTool === 'eraser' && bottomToolbarApi.setEraserMode && (
                  <div
                    className="chrome-segmented"
                    data-eraser-mode-toggle="true"
                    role="group"
                    aria-label="Eraser type"
                    style={{ width: eraserLookOn ? '72px' : '100px' }}
                  >
                    {/* Nightly 'eraser-look': Drawboard's two icon buttons,
                        Full Eraser then Partial Eraser. */}
                    {(eraserLookOn
                      ? [['entire', null, 'Full Eraser', 'eraserModeFull'], ['partial', null, 'Partial Eraser', 'eraserModePartial']]
                      : [['partial', 'Partial', 'Partial erase'], ['entire', 'Whole', 'Full stroke erase']]
                    ).map(([mode, short, full, icon]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={bottomToolbarApi.eraserMode === mode}
                        onClick={() => bottomToolbarApi.setEraserMode(mode)}
                        {...chromeTip(full, 'below')}
                        aria-label={full}
                        data-press-label=""
                        data-eraser-mode={mode}
                      >
                        {icon ? <Icon name={icon} size={18} color="currentColor" /> : <span>{short}</span>}
                      </button>
                    ))}
                  </div>
                )}
                {/* Board 13: the rule between the eraser's kind and its size. */}
                {bottomToolbarApi.activeTool === 'eraser' && bottomToolbarApi.setEraserMode && (
                  <div className="chrome-divider" />
                )}
                {/* 2026-05-25: Eraser hides the color swatch entirely — only
                    the diameter input below remains visible for that tool. */}
                {bottomToolbarApi.activeTool !== 'eraser' && !textSettingsSwapped && (
                  <>
                {/* PASS 7 (boards 8-12, owner rulings) — THE COLOUR CLUSTER.
                    Both controls in here are the shared ones the phone strip
                    shows (src/components/QuickStyleControls.jsx), at the same
                    size, so "my red" is the same button on both screens.

                    A SINGLE-COLOUR tool (pen, highlighter, line, arrow, a text
                    mark) gets the three preset discs and the rainbow custom
                    disc. Pressing a preset applies straight away — to the armed
                    tool and to a selected mark — through the very same paint the
                    picker writes, so a disc and the picker can never mean
                    different things. The rainbow disc is the way out to
                    everything else (hex, opacity, the full grid, the spectrum).

                    A MULTI-COLOUR tool (rectangle, ellipse, polygon, text box,
                    callout, counter) gets ONE combined swatch instead: the fill
                    in the centre with the border as a 2px ring, or the counter's
                    own pin with its number. Two colours cannot be told apart by
                    three discs, so the discs would have had to lie about one of
                    them; pressing the swatch opens the picker on the channel the
                    swatch is showing, where the Border and Fill tabs say which
                    is which.

                    WHAT WENT: the legacy "Color" swatch that used to stand to
                    the right of the discs — a big flat filled circle with its
                    own .ctx-color-swatch styling and its own chosen-state ring.
                    On a single-colour tool it was a fourth circle repeating what
                    the three discs already showed; on a multi-colour tool it was
                    the combined swatch drawn by hand, upside down (the disc was
                    the border and the ring was the fill). Boards 8-12 draw
                    neither. */}
                {showsQuickColourDots(bottomToolbarApi) && annotationPaint && (
                  <QuickColourDots
                    {...quickColoursForTool(bottomToolbarApi.quickColourTool || bottomToolbarApi.contextTool || bottomToolbarApi.activeTool, toolQuickColoursOn)}
                    // w41: picked marks in different colours ring no dot.
                    value={bottomToolbarApi.selectionMixed?.strokeColor ? null : annotationPaint.quick.color}
                    customActive={bottomToolbarApi.selectionMixed?.strokeColor ? false : undefined}
                    onPick={(hex) => annotationPaint.quick.apply(hex, annotationPaint.quick.opacity)}
                    onOpenPicker={toggleAnnotationColourPicker}
                  />
                )}
                {showsPaintSwatch(bottomToolbarApi) && annotationPaint && (() => {
                  // The swatch's two colours: resolvePaintSwatch (shared with
                  // the selection quick bar).
                  const { isCounter, pinColour, numberColour, borderColour, fillColour } = resolvePaintSwatch(bottomToolbarApi);
                  return (
                    /* data-annotation-color-trigger: the shared dismiss boundary
                       (the capture-phase effect above) has to count a press on a
                       colour control as INSIDE the picker, or the press that
                       should close the popover would close and reopen it. */
                    <span
                      data-annotation-color-trigger
                      style={{ display: 'inline-flex', alignItems: 'center' }}
                    >
                      <QuickPaintSwatch
                        variant={isCounter ? 'counter' : 'shape'}
                        ring={isCounter ? pinColour : borderColour}
                        center={isCounter ? numberColour : fillColour}
                        mixed={isPaintSelectionMixed(bottomToolbarApi.selectionMixed)}
                        onOpen={toggleAnnotationColourPicker}
                      />
                    </span>
                  );
                })()}

                {/* PASS 7 (boards 8-12): the rule between the COLOUR group and
                    the value pills. The bar reads colour | rule | numbers, so a
                    glance separates "what it looks like" from "how big it is". */}
                {/* w43: the rule stands whenever EITHER colour control shows
                    (see showsColourRule), so it never comes and goes as a text
                    box opens and closes for typing. */}
                {showsColourRule(bottomToolbarApi, !!annotationPaint) && <div className="chrome-divider" />}

                {!bottomToolbarApi.richTextEditor
                  && bottomToolbarApi.contextTool === 'counter'
                  && bottomToolbarApi.onNewCounterSeries
                  && (() => {
                    const seriesList = Array.isArray(bottomToolbarApi.counterSeriesList)
                      ? bottomToolbarApi.counterSeriesList
                      : [];
                    const activeSeries = seriesList.find((s) => s.seriesId === bottomToolbarApi.activeCounterSeriesId);
                    /* PASS 7 (boards 11 + 15, owner ruling): the pill NAMES THE
                       COUNT it is on — "Count 1" — the way the width pill says
                       "2 pt". It used to fall back to the words "Counter
                       series", which is the control's job description, not its
                       value: 76px of text in a 51px slot, so it arrived chopped
                       on a fresh document, which is exactly when a user is most
                       likely to look at it.
                       A count only enters counterSeriesList once it has a pin,
                       so before the first pin (and right after "New") there is
                       no entry to read. The next count's number is the one the
                       next pin will carry: one past however many exist. */
                    const seriesLabel = activeSeries?.label || bottomToolbarApi.newCounterSeriesName || nextCounterSeriesLabel(seriesList);
                    return toolbarSlot('series', () => (
                      <AnnotationDropdown
                        open={showCounterSeriesMenu}
                        onOpenChange={setShowCounterSeriesMenu}
                        label="Counter series"
                        triggerRef={counterSeriesMenuTriggerRef}
                        triggerProps={{
                          onClick: () => {
                            bottomToolbarApi.setShowAnnotationColorPicker?.(false);
                            setCounterSeriesContextMenu(null);
                          },
                        }}
                        /* PASS 7 (boards 11 + 15, owner ruling): the series pill
                           is WORDS ONLY. The coloured dot that used to lead it
                           said the same thing as the pin swatch two controls to
                           its left, and a 10px dot in an 80px pill was the
                           smallest thing in the bar. */
                        triggerContent={seriesLabel}
                        width="var(--chrome-field-w-series)"
                        contentWidth={counterSeriesMenuWidth()}
                        dataMarker="data-counter-series-menu"
                        outsideBoundarySelector="[data-counter-series-context-menu]"
                      >
                        {showCounterSeriesMenu && <CounterSeriesMenu api={bottomToolbarApi} onClose={() => setShowCounterSeriesMenu(false)} />}
                      </AnnotationDropdown>
                    ), { canCompact: false });
                  })()}

                {bottomToolbarApi.showAnnotationColorPicker && (() => {
                  // 2026-05-25 / UX 2026-09-17: the fill-vs-border tab, the
                  // "one side of a shape stays visible" rule and the write
                  // itself all live in resolveAnnotationPaint above, because
                  // the quick colour dots at the head of this row go through
                  // exactly the same paint. They used to be written out here,
                  // which is fine for one caller and a drift waiting to happen
                  // for two.
                  const { isShape, onFillTab, shapeOneVisibleRule, isTextMarkupPalette, color: currentColor, opacity: currentOpacity, apply: applyChange } = annotationPaint;
                  const isCounter = bottomToolbarApi.contextTool === 'counter';
                  const secondTabLabel = isCounter ? 'Number' : 'Border';
                  const textMarkupPaletteHostRect = isTextMarkupPalette
                    ? document.getElementById('chrome-sub-toolbar-host')?.getBoundingClientRect?.()
                    : null;
                  // w42 (2026-09-26): the palette opens under the control that
                  // opened it (the tool bar's colours, or a paint button on the
                  // text-selection bar) like every other popover, unless there
                  // it would cover the selected text — then it keeps its own
                  // placement clear of the selection, as before.
                  const textMarkupOpener = isTextMarkupPalette ? getAnnotationColourAnchor() : null;
                  const textMarkupUnderOpener = textMarkupOpener
                    ? placeUnderOpenerAvoiding({
                        anchorRect: textMarkupOpener.getBoundingClientRect(),
                        popoverWidth: textMarkupPickerSize?.width || 210,
                        popoverHeight: textMarkupPickerSize?.height || 258,
                        viewportWidth: window.innerWidth,
                        viewportHeight: window.innerHeight,
                        avoidRect: bottomToolbarApi.textMarkupSelectionRect,
                      })
                    : null;
                  const textMarkupPickerPosition = isTextMarkupPalette
                    ? (textMarkupUnderOpener || computeTextMarkupPickerPosition(bottomToolbarApi.textMarkupSelectionRect, {
                        viewportWidth: window.innerWidth,
                        viewportHeight: window.innerHeight,
                        hostBottom: textMarkupPaletteHostRect?.bottom || 35,
                      }))
                    : null;
                  const picker = (
                    /* UX 2026-09-16: the colour popover fades and slides down
                       5px as it opens (140ms), matching Drawboard's 100ms
                       fade-and-grow. It used to pop in with transition 0s.
                       The shared class animates `translate`, not `transform`,
                       so the inline translate(-50%) centring below survives. */
                    <div ref={annotationColorPickerRef} data-annotation-color-picker className="survey-surface-in" style={{
                      position: isTextMarkupPalette ? 'fixed' : 'absolute',
                      top: isTextMarkupPalette ? textMarkupPickerPosition.top : '100%',
                      left: isTextMarkupPalette ? textMarkupPickerPosition.left : '50%',
                      marginTop: isTextMarkupPalette ? 0 : '10px',
                      transform: isTextMarkupPalette ? 'none' : 'translate(-50%, 0)',
                      zIndex: isTextMarkupPalette ? 5900 : 2000
                    }}>
                      {/* PASS 7 (board 19): the Border / Fill tabs are the
                          PICKER'S OWN now — a 26px segment in a 3px well at the
                          top of the 276px panel, the same tablist the phone sheet
                          shows (boards 17 and 18). This bar used to draw them
                          itself, as a 260px strip glued above the panel with a
                          gold underline under the chosen word: two tab designs
                          for one control, on two screens, and the only one the
                          boards draw is the picker's. */}
                      {/* Nightly 'tool-style-preview': what the tool will draw
                          (colour, width and line style together), redrawn as
                          the colour changes. */}
                      {toolStylePreviewOn && !isTextMarkupPalette && (() => {
                        const preview = toolStylePreview(bottomToolbarApi, lineEndingsInBar
                          ? (parsePickedLineEnds(bottomToolbarApi.selectedLineEnds) || getLineEndingDefaults(bottomToolbarApi.contextTool)) : null);
                        return preview ? (
                          <div className="tool-style-preview" data-tool-style-preview={preview.kind}>
                            <SheetPreview {...preview} />
                          </div>
                        ) : null;
                      })()}
                      <Suspense fallback={null}>
                        <CompactColorPicker
                          color={currentColor}
                          opacity={currentOpacity}
                          outsideBoundaryRef={annotationColorPickerRef}
                          /* Owner 2026-09-23: Fill first, then Border, the
                             order the Templates entity picker uses, everywhere
                             in the app. A counter's two channels are its pin
                             and the number printed on it, so the second word is
                             "Number" there. */
                          tabs={isShape ? {
                            items: [
                              { id: 'fill', label: 'Fill' },
                              { id: 'border', label: secondTabLabel },
                            ],
                            active: colorPickerTab,
                            onSelect: (id) => setColorPickerTab(id),
                          } : null}
                          onChange={applyChange}
                          onClose={() => bottomToolbarApi.setShowAnnotationColorPicker(false)}
                          firstPreset={(shapeOneVisibleRule && !onFillTab)
                            ? { kind: 'match', color: bottomToolbarApi.fillColor || '#ffffff', opacity: (bottomToolbarApi.fillOpacity ?? 100) / 100 }
                            : 'transparent'}
                        />
                      </Suspense>
                    </div>
                  );
                  // w42 (2026-09-26, owner report): the tool bar's picker opens
                  // UNDER the swatch or rainbow disc that opened it, slides
                  // only as far as it must to stay inside the window, and sits
                  // in the top layer above both rails. It used to hang from the
                  // middle of the whole settings row, inside the bar's own
                  // layer — off to the right of the swatch, and under the
                  // right rail on a narrow window.
                  return isTextMarkupPalette
                    ? <BodyPortal>{picker}</BodyPortal>
                    : <AnchoredPopover getAnchor={getAnnotationColourAnchor} getKeepClear={pickedMarkSpace}>{picker}</AnchoredPopover>;
                })()}
                {/* PASS 7 (2026-09-22, owner ruling): BLEND. This was a bare
                    native <select> — a grey 62x28 browser widget wearing the
                    file-format words "Layered / Uniform" in a row of 20px
                    pills, and the only control in the desktop chrome that did
                    not look like the chrome. It is the shared setting pill now,
                    with the sample-then-word layout every other pill has, and
                    it says what the two modes DO: See-through marks deepen
                    where they cross, a Solid mark is one strength throughout.
                    Its accessible name stays "Blend"; the long explanation of
                    what each mode means for the exported PDF moved onto the
                    rows' own titles, where it is read at the moment of choosing
                    rather than hovered at rest. */}
                {['text-markup', 'text-select'].includes(bottomToolbarApi.contextTool) && bottomToolbarApi.setTextMarkupOverlapMode && (() => {
                  const blendValue = bottomToolbarApi.textMarkupOverlapMode === 'uniform' ? 'uniform' : 'layered';
                  return toolbarSlot('blend', (compact) => (
                    <AnnotationDropdown
                      compact={compact}
                      open={showBlendMenu}
                      onOpenChange={setShowBlendMenu}
                      label="Blend"
                      value={blendValue}
                      options={BLEND_MODE_OPTIONS}
                      onSelect={(next) => bottomToolbarApi.setTextMarkupOverlapMode(next)}
                      dataMarker="data-blend-menu"
                      preview={BLEND_MODE_SAMPLES[blendValue](14)}
                      renderOption={(option) => (
                        <>
                          <span className="annotation-dropdown__sample" aria-hidden="true">
                            {BLEND_MODE_SAMPLES[option.value](16)}
                          </span>
                          <span>{option.label}</span>
                        </>
                      )}
                      width="var(--chrome-field-w-blend)"
                      contentWidth="var(--chrome-field-w-blend)"
                    />
                  ));
                })()}
                  </>
                )}

                {/* PASS 7 (owner ruling): the WIDTH is a dropdown only — the
                    three quick width chips that used to stand to the left of
                    the field are gone, and so is the typed field itself. A
                    width is a pill showing the stroke it will draw, the value
                    with its unit, and a chevron onto the list. */}

                {/* Nightly 'pen-types': Drawboard's three pens (a tool
                    setting, so only while the Pen or the Highlighter is armed). */}
                {isFeatureOn('pen-types') && bottomToolbarApi.selectedPenType && typeof bottomToolbarApi.setSelectedPenType === 'function'
                  ? toolbarSlot('pen', (compact) => (
                    // Picked Pen strokes (tester report #1619): the pill edits them.
                    <PenTypeMenu
                      tip={chromeTip}
                      compact={compact}
                      value={bottomToolbarApi.selectedPenType.type}
                      onPick={bottomToolbarApi.setSelectedPenType}
                    />
                  ))
                  : (isFeatureOn('pen-types') && ['pen', 'highlighter'].includes(bottomToolbarApi.activeTool) && toolbarSlot('pen', (compact) => (
                    <PenTypeMenu tip={chromeTip} compact={compact} />
                  )))}
                {(bottomToolbarApi.contextTool === 'pen'
                  || bottomToolbarApi.contextTool === 'highlighter'
                  || bottomToolbarApi.contextTool === 'tape'
                  || bottomToolbarApi.contextTool === 'arrow'
                  || bottomToolbarApi.contextTool === 'line'
                  || bottomToolbarApi.contextTool === 'rect'
                  || bottomToolbarApi.contextTool === 'ellipse'
                  // UX: Polygon / Polyline take the same Width control as
                  // every other stroked shape — a many-sided rectangle and a
                  // many-segment line have no reason to behave differently.
                  || bottomToolbarApi.contextTool === 'polygon'
                  || bottomToolbarApi.contextTool === 'polyline'
                  || bottomToolbarApi.contextTool === 'text'
                  || bottomToolbarApi.contextTool === 'callout'
                  || bottomToolbarApi.contextTool === 'counter'
                  || bottomToolbarApi.activeTool === 'eraser')
                  // w41: hidden when the picked mark(s) have no width that can
                  // change (a partly erased or imported pen stroke).
                  && (bottomToolbarApi.activeTool === 'eraser'
                    || bottomToolbarApi.selectionCapabilities?.width !== false) && toolbarSlot('width', (compact) => (
                <AnnotationSizeControl
                  compact={compact}
                  mixed={bottomToolbarApi.activeTool !== 'eraser' && !!bottomToolbarApi.selectionMixed?.width}
                  value={bottomToolbarApi.activeTool === 'eraser' ? bottomToolbarApi.eraserSizeInputValue : bottomToolbarApi.strokeWidthInputValue}
                  label={bottomToolbarApi.contextTool === 'counter' || bottomToolbarApi.activeTool === 'eraser' ? 'Size' : 'Width'}
                  min={bottomToolbarApi.contextTool === 'counter' ? COUNTER_SIZE_MIN : 1}
                  max={bottomToolbarApi.activeTool === 'eraser'
                    ? 100
                    : bottomToolbarApi.contextTool === 'counter'
                      ? COUNTER_SIZE_MAX
                      : bottomToolbarApi.contextTool === 'tape' ? 100 : 50}
                  // UX 2026-09-09: line widths keep one decimal (the Cloud
                  // style's 2.5 default); counter/eraser sizes stay whole.
                  decimals={bottomToolbarApi.activeTool === 'eraser' || bottomToolbarApi.contextTool === 'counter'
                    ? 0
                    : ANNOTATION_WIDTH_DECIMALS}
                  presets={bottomToolbarApi.activeTool === 'eraser'
                    ? ANNOTATION_SIZE_PRESETS.eraser
                    : bottomToolbarApi.contextTool === 'counter'
                      ? ANNOTATION_SIZE_PRESETS.counter
                      : bottomToolbarApi.contextTool === 'tape'
                        ? ANNOTATION_SIZE_PRESETS.tape
                        : ANNOTATION_SIZE_PRESETS.width}
                  onValueChange={(value) => {
                    const handler = bottomToolbarApi.activeTool === 'eraser'
                      ? bottomToolbarApi.handleEraserSizeInputChange
                      : bottomToolbarApi.handleStrokeWidthInputChange;
                    handler?.({ target: { value } });
                  }}
                  onValueCommit={(value) => {
                    const handler = bottomToolbarApi.activeTool === 'eraser'
                      ? bottomToolbarApi.handleEraserSizeInputBlur
                      : bottomToolbarApi.handleStrokeWidthInputBlur;
                    handler?.({ currentTarget: { value } });
                  }}
                  onFocusChange={(focused) => {
                    if (bottomToolbarApi.activeTool === 'eraser') {
                      bottomToolbarApi.setIsEraserSizeFocused?.(focused);
                    } else {
                      bottomToolbarApi.setIsStrokeWidthFocused?.(focused);
                    }
                  }}
                  open={openAnnotationDropdown === 'size'}
                  onOpenChange={(open) => setDropdownOpen('size', open)}
                  // PASS 7 (boards 8-13, owner ruling "width is a dropdown
                  // ONLY"): the pill presentation. Every numeric setting in the
                  // bar carries its unit, so "2" reads "2 pt". Owner 2026-10-26
                  // (#33): the pill is the number alone - the small stroke
                  // drawn before it cut "12.5 pt" off; the card draws it.
                  variant="pill"
                  unit="pt"
                  width="var(--chrome-field-w)"
                  // The eraser and the counter pin pick sizes as dots.
                  previewShape={bottomToolbarApi.activeTool === 'eraser' || bottomToolbarApi.contextTool === 'counter' ? 'dot' : 'stroke'}
                />
                ), {
                  canCompact: !(bottomToolbarApi.activeTool !== 'eraser' && bottomToolbarApi.selectionMixed?.width),
                  label: bottomToolbarApi.contextTool === 'counter' || bottomToolbarApi.activeTool === 'eraser' ? 'Size' : 'Width',
                })}
                {/* Nightly 'suite-match' (owner 2026-11-29, Walkthru has the
                    same): opacity right after the width - Opacity for the pen
                    and highlighter, Border opacity then Fill opacity (once the
                    shape has a fill) for a rectangle, ellipse or polygon, for
                    the armed tool and for picked marks alike. */}
                {isFeatureOn('suite-match') && !textSettingsSwapped && (() => {
                  const [first, second] = suiteOpacityPills(bottomToolbarApi, { quickColours: isFeatureOn('tool-quick-colours') });
                  return <>{suiteOpacitySlot(first)}{suiteOpacitySlot(second)}</>;
                })()}
                {bottomToolbarApi.contextTool === 'counter'
                  && bottomToolbarApi.selectedCounterSeriesId
                  && bottomToolbarApi.onSelectedCounterSeriesStartChange && (() => {
                    // Any count size (owner 2026-11-09): a new start renumbers
                    // every pin in the count.
                    const startLocked = !(bottomToolbarApi.selectedCounterSeriesSize >= 1);
                    const startTitle = 'Start number: the whole count renumbers from it';
                    return toolbarSlot('start', () => (
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          color: startLocked ? 'var(--text-disabled)' : 'var(--text-3)',
                          fontSize: '11px',
                          fontFamily: FONT_FAMILY,
                        }}
                        {...chromeTip(startTitle, 'below')}
                      >
                        Start
                        <input
                          key={`${bottomToolbarApi.selectedCounterSeriesId}:${bottomToolbarApi.selectedCounterSeriesStart}`}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          className="no-spin-buttons"
                          defaultValue={bottomToolbarApi.selectedCounterSeriesStart ?? 1}
                          disabled={startLocked}
                          onInput={(event) => {
                            event.currentTarget.value = event.currentTarget.value.replace(/[^0-9]/g, '');
                          }}
                          onBlur={(event) => {
                            const next = Math.max(1, Math.floor(Number(event.currentTarget.value) || 1));
                            event.currentTarget.value = String(next);
                            bottomToolbarApi.onSelectedCounterSeriesStartChange(next);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') event.currentTarget.blur();
                          }}
                          aria-label="Counter start number"
                          style={{
                            width: '42px',
                            height: '20px',
                            padding: '4px',
                            background: 'var(--surface-3)',
                            color: 'var(--text-2)',
                            border: '1px solid transparent',
                            borderRadius: '5px',
                            fontSize: '12px',
                            fontFamily: FONT_FAMILY,
                            textAlign: 'center',
                            opacity: startLocked ? 0.55 : 1,
                          }}
                        />
                      </label>
                    ), { canCompact: false });
                  })()}
                {/* 2026-05-25: Style picker — solid/dashed/dotted for line + arrow.
                    UX 2026-09-09: "Cloud" is also offered on every shape a
                    revision cloud can enclose or trace — rectangle,
                    ellipse/circle, polygon, polyline — and never on arrow,
                    counter or a single straight line, because a cloud marks out
                    a REGION. The gate is supportsCloudStyle (resolved from the
                    real selected/armed shape in PDFViewer) rather than
                    contextTool, which folds a selected polygon onto 'rect' and a
                    selected polyline onto 'line'. Always opens downward.
                    w43 (2026-09-26): the text box and callout offer Cloud
                    too - it clouds the BOX border (a callout's leader stays
                    straight); see utils/textCloudBorder.js.
                    A stale 'cloud' carried over from a shape tool reads as
                    Solid on a tool that cannot cloud (arrow/line);
                    creation already treats it as solid, so the label matches
                    what will be drawn. Polygon and polyline read the same
                    picker because they are stroked shapes like line and rect. */}
                {(bottomToolbarApi.contextTool === 'arrow' || bottomToolbarApi.contextTool === 'line' || bottomToolbarApi.contextTool === 'rect' || bottomToolbarApi.contextTool === 'ellipse' || bottomToolbarApi.contextTool === 'polygon' || bottomToolbarApi.contextTool === 'polyline' || bottomToolbarApi.contextTool === 'text' || bottomToolbarApi.contextTool === 'callout') && bottomToolbarApi.setLineBorderStyle && (
                  (() => {
                  const styleValue = bottomToolbarApi.lineBorderStyle === 'cloud' && !bottomToolbarApi.supportsCloudStyle ? 'solid' : bottomToolbarApi.lineBorderStyle;
                  // w41: picked marks with different line styles read "Mixed"
                  // (no row ticked) until one is chosen for all of them.
                  const styleMixed = !!bottomToolbarApi.selectionMixed?.lineStyle;
                  if (bottomToolbarApi.selectionCapabilities?.lineStyle === false) return null;
                  // Nightly 'line-dashes': Long dash and Dash-dot too (not on a
                  // callout, which keeps Solid / Dashed / Dotted / Cloud).
                  const styleOptions = lineStyleOptionsWith(lineDashesOn && bottomToolbarApi.contextTool !== 'callout')
                    .filter((option) => option.value !== 'cloud' || bottomToolbarApi.supportsCloudStyle);
                  return toolbarSlot('style', (compact) => (
                  <AnnotationDropdown
                    compact={compact}
                    open={showStyleMenu}
                    onOpenChange={setShowStyleMenu}
                    label="Style"
                    value={styleMixed ? '__mixed' : styleValue}
                    triggerContent={styleMixed ? 'Mixed' : undefined}
                    options={styleOptions}
                    onSelect={bottomToolbarApi.setLineBorderStyle}
                    dataMarker="data-style-menu"
                    /* PASS 7 (boards 9-12 + 15): the pill shows the LINE it
                       will draw, then names it. */
                    preview={<Icon name={LINE_STYLE_SAMPLE_ICONS[styleValue] || 'lineSampleSolid'} size={18} color="currentColor" />}
                    /* Owner 2026-10-28: "a little simpler" - the style menu
                       is the plain list every other menu is: each row draws
                       its line, then names it. */
                    renderOption={(option) => (
                      <>
                        <span className="annotation-dropdown__sample" aria-hidden="true">
                          <StrokeSample width={28} height={14} pad={1} strokePx={1.75} dash={option.value} />
                        </span>
                        <span>{option.label}</span>
                      </>
                    )}
                    width="var(--chrome-field-w-style)"
                    contentWidth="var(--chrome-field-w-style)"
                    contentClassName="stroke-list-popover"
                  />
                  ), { canCompact: !styleMixed });
                  })()
                )}
                {/* Curve (Nightly, flag 'spline-polyline'): the polyline bends
                    smoothly through its corners. Sets the tool's next lines
                    and, with a polyline picked, turns that one too. */}
                {curveInBar && toolbarSlot('curve', (compact) => {
                  const picked = bottomToolbarApi.selectedPolyline;
                  const curveOn = picked ? picked.curved : polylineCurve.on;
                  return (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={curveOn}
                      aria-label="Curve"
                      data-polyline-curve="true"
                      className="chrome-text-toggle"
                      // A setting, like B / I / U: pressed is a --surface-3 plate.
                      style={{ ...textToggleStyle(curveOn), width: 'auto', minWidth: 'var(--chrome-text-toggle-w)', gap: '4px', padding: compact ? '0 2px' : '0 6px 0 4px', font: '600 11px/1 var(--font-ui)' }}
                      onClick={() => {
                        polylineCurve.set(!curveOn);
                        if (picked) window.dispatchEvent(new CustomEvent(POLYLINE_CURVE_SET_EVENT, { detail: { curved: !curveOn } }));
                      }}
                      {...chromeTip(curveOn ? 'Curve on: bends through each corner' : 'Curve off: straight sides', 'below')}
                    >
                      <Icon name="polylineCurve" size={16} color="currentColor" />
                      {!compact && <span>Curve</span>}
                    </button>
                  );
                })}
                {/* 2026-05-25: Bump number input — shows only when the border
                    style is Cloud, on the same shapes that offer Cloud at all
                    (see supportsCloudStyle above). Drives how big the cloud's
                    wave bumps render. Mirrors the width input visual. */}
                {bottomToolbarApi.supportsCloudStyle && bottomToolbarApi.lineBorderStyle === 'cloud' && bottomToolbarApi.setCloudIntensity && toolbarSlot('bump', () => (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--text-3)', fontSize: '11px', fontFamily: FONT_FAMILY }}>
                    Bump
                    <CloudBumpInput
                      type="text"
                      className="no-spin-buttons"
                      value={bottomToolbarApi.cloudIntensity ?? 2}
                      onCommit={bottomToolbarApi.setCloudIntensity}
                      style={{
                        width: '36px',
                        height: '20px',
                        padding: '4px 4px',
                        background: 'var(--surface-3)',
                        color: 'var(--text-2)',
                        border: '1px solid transparent',
                        borderRadius: '5px',
                        fontSize: '12px',
                        fontFamily: FONT_FAMILY,
                        textAlign: 'center'
                      }}
                      {...chromeTip('Cloud bump size', 'below')}
                      aria-label="Cloud bump size"
                      // UX 2026-09-10 (round 4, defect 3): a numeric chrome
                      // field yields Enter / Escape to a click-to-place draft.
                      // Enter commits this value and finishes the polygon /
                      // polyline; Escape cancels it. See draftKeyboardTarget.
                      data-draft-yields-keys="true"
                    />
                  </label>
                ), { canCompact: false })}
                {/* Owner 2026-10-26 (#11): ONE arrow-ends pill replaces the
                    Arrowhead and Arrow ends pills. Side by side they read
                    "Solid" (the line) "Solid" (the head) "End", and "no head"
                    was offered twice. The pill draws the arrow as it will be;
                    its card holds which ends (End / Both ends, arrow only - a
                    callout has one end) and the head tiles, None among them.
                    It writes the same two pieces of state as before (head
                    style, both ends), so nothing new is stored. */}
                {((bottomToolbarApi.contextTool === 'arrow' && !lineEndingsInBar) || bottomToolbarApi.contextTool === 'callout') && bottomToolbarApi.setArrowheadStyle && (() => {
                  const live = bottomToolbarApi.arrowheadStyle || 'none';
                  const options = ARROWHEAD_MENU_OPTIONS.some((option) => option.value === live)
                    ? ARROWHEAD_MENU_OPTIONS
                    : [{ value: live, label: ARROWHEAD_SHORT_LABELS[live] || 'Arrowhead' }, ...ARROWHEAD_MENU_OPTIONS];
                  const isArrow = bottomToolbarApi.contextTool === 'arrow' && !!bottomToolbarApi.setArrowBothEnds;
                  const headMixed = !!bottomToolbarApi.selectionMixed?.arrowheadStyle;
                  // w41: picked arrows with different ends read "Mixed".
                  const endsMixed = isArrow && !!bottomToolbarApi.selectionMixed?.arrowBothEnds;
                  const both = isArrow && live !== 'none' && !!bottomToolbarApi.arrowBothEnds;
                  const anyMixed = headMixed || endsMixed;
                  const setEnds = (next) => {
                    // w41: several picked arrows take the ends in one
                    // write, each keeping its own head style.
                    if (typeof bottomToolbarApi.setGroupArrowEnds === 'function') {
                      bottomToolbarApi.setGroupArrowEnds(next);
                      return;
                    }
                    if (next === 'none') {
                      bottomToolbarApi.setArrowheadStyle?.('none');
                      return;
                    }
                    // Coming back from no head: the line needs a head again
                    // before "which ends" can mean anything, so restore the
                    // default filled head.
                    if (bottomToolbarApi.arrowheadStyle === 'none') {
                      bottomToolbarApi.setArrowheadStyle?.('solidTriangle');
                    }
                    bottomToolbarApi.setArrowBothEnds(next === 'both');
                  };
                  const pillLabel = anyMixed
                    ? 'Mixed'
                    : (options.find((option) => option.value === live)?.label || 'Arrowhead');
                  return toolbarSlot('arrowhead', (compact) => (
                  <AnnotationDropdown
                    compact={compact}
                    open={showArrowheadMenu}
                    onOpenChange={setShowArrowheadMenu}
                    label={isArrow ? 'Arrow ends' : 'Arrowhead'}
                    value={anyMixed ? '__mixed' : live}
                    triggerContent={pillLabel}
                    options={options}
                    dataMarker="data-arrowhead-menu"
                    preview={(
                      <StrokeSample
                        width={22}
                        height={14}
                        pad={1}
                        strokePx={1.5}
                        endHead={anyMixed ? 'vShape' : live}
                        startHead={!anyMixed && both ? live : 'none'}
                        headScale={0.8}
                      />
                    )}
                    /* Owner 2026-10-28: "a little simpler" - one plain list
                       of heads, each row drawing its arrow, and for an arrow a
                       single Both ends switch under it (a callout has one
                       end). Picking None takes the heads off both ends. */
                    onSelect={(next) => {
                      if (isArrow && next === 'none') setEnds('none');
                      else bottomToolbarApi.setArrowheadStyle(next);
                    }}
                    renderOption={(option) => (
                      <>
                        <span className="annotation-dropdown__sample" aria-hidden="true">
                          <StrokeSample width={28} height={14} pad={1} strokePx={1.5} endHead={option.value} startHead={both && option.value !== 'none' ? option.value : 'none'} headScale={0.85} />
                        </span>
                        <span>{option.label}</span>
                      </>
                    )}
                    footer={isArrow ? (
                      <>
                        <div className="annotation-dropdown__separator" role="presentation" />
                        <button
                          type="button"
                          role="switch"
                          aria-checked={!endsMixed && both}
                          data-arrow-both-ends="true"
                          className={`annotation-dropdown__option stroke-list__switch${!endsMixed && both ? ' is-active' : ''}`}
                          onClick={() => setEnds(both ? 'end' : 'both')}
                        >
                          <span className="annotation-dropdown__sample" aria-hidden="true">
                            <StrokeSample width={28} height={14} pad={1} strokePx={1.5} endHead="vShape" startHead="vShape" headScale={0.85} />
                          </span>
                          <span>Both ends</span>
                          {!endsMixed && both ? (
                            <span className="stroke-list__check" aria-hidden="true"><Icon name="check" size={12} color="currentColor" /></span>
                          ) : null}
                        </button>
                      </>
                    ) : null}
                    width="var(--chrome-field-w-arrowhead)"
                    contentWidth="var(--chrome-field-w-arrowhead)"
                    contentClassName="stroke-list-popover"
                  />
                  ), { canCompact: !anyMixed });
                })()}
                {/* Nightly 'line-endings': Drawboard's Endings (Start | End,
                    ten heads) for the Line and Arrow tools, in place of the
                    arrow ends pill. Callouts keep the pill. */}
                {lineEndingsInBar && toolbarSlot('arrowhead', (compact) => (
                  <LineEndingsMenu api={bottomToolbarApi} tool={bottomToolbarApi.contextTool} tip={chromeTip} compact={compact} />
                ), { canCompact: true })}
                {/* PASS 7 (2026-09-22 review): the rule that closes the value
                    group before "Aa". Every other group in bars 1-3 is fenced
                    off by a hairline — colour | numbers | style — but the Aa sat
                    hard against the line-style pill with nothing between them,
                    so a control that OPENS A WHOLE BAR read as one more setting
                    of the shape. Same shared rule, same 8px inset. */}
                {(bottomToolbarApi.onEnterTextEdit || textFormatSource)
                  && (bottomToolbarApi.contextTool === 'text'
                      || bottomToolbarApi.contextTool === 'callout'
                      || !!bottomToolbarApi.richTextEditor)
                  // w42: the rule goes wherever the Aa goes (into More with it).
                  && !toolbarPlan.overflow.includes('aa') && (
                  <div className="chrome-divider" data-chrome-divider-before-aa="true" data-toolbar-slot-divider="aa" />
                )}
                {/* 2026-05-25 / PASS 7 (board 12): the "Aa" that owns the
                    formatting bar. It renders on the text box and callout tools
                    and whenever a text box is open for editing.

                    WHAT IT DOES, in the order the user means it:
                      - a box is open for editing → the bar is the editor's and
                        cannot be hidden, so Aa is simply gold and inert;
                      - the bar is showing and something editable is selected →
                        drop into that text, the same act as double-clicking it;
                      - otherwise → show or hide the bar.
                    It is GOLD exactly when the bar is on screen and changes
                    nothing else (owner ruling on selected states), so the button
                    and the bar always agree. It used to be permanently grey and
                    disabled while the tool was merely armed, because entering
                    edit mode was the only thing it could do and there was nothing
                    selected to enter. */}
                {(bottomToolbarApi.onEnterTextEdit || textFormatSource)
                  && (bottomToolbarApi.contextTool === 'text'
                      || bottomToolbarApi.contextTool === 'callout'
                      || !!bottomToolbarApi.richTextEditor) && toolbarSlot('aa', () => (
                  <button
                    // w43 (2026-09-26, owner report): Aa does ONE thing to
                    // the chrome - it shows or hides the formatting bar - and
                    // then puts the caret in the text. While a box is open the
                    // editor keeps focus (mousedown never moves it and
                    // data-rich-text-toolbar tells the editor this is not a
                    // click-away); with a text box or callout picked, showing
                    // the bar drops into its text, like a double-click. The
                    // button never changes size or label, and the main bar
                    // lays out the same whether a box is open or only picked,
                    // so nothing in it moves (tests/textFormatToggleNoShift).
                    onClick={() => {
                      const nextShown = !showTextFormatBar;
                      setShowTextFormatBar(nextShown);
                      const editor = bottomToolbarApi.richTextEditor;
                      if (editor) {
                        editor.api?.focus?.();
                        return;
                      }
                      if (nextShown && bottomToolbarApi.canEnterTextEdit) {
                        bottomToolbarApi.onEnterTextEdit();
                      }
                    }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      // Keep the caret where it is when a box is open.
                      if (bottomToolbarApi.richTextEditor) e.preventDefault();
                    }}
                    data-rich-text-toolbar="true"
                    className="chrome-text-toggle"
                    style={{
                      // PASS 7 (board 12): the "Aa" is a 20px-tall label on no
                      // fill, 12px/800 — a word, not a chip. When the bar is up
                      // it turns gold and changes nothing else.
                      width: 'auto',
                      minWidth: 'auto',
                      padding: '0 7px',
                      color: showTextFormatting ? 'var(--accent)' : 'var(--text-2)',
                      font: `800 12px/1 ${FONT_FAMILY}`,
                      letterSpacing: '-0.02em',
                      cursor: 'pointer',
                    }}
                    {...chromeTip(showTextFormatting ? 'Hide text formatting' : 'Text formatting', 'below')}
                    aria-label="Edit text"
                    aria-pressed={showTextFormatting}
                    data-press-label=""
                  >
                    <span>Aa</span>
                  </button>
                ), { canCompact: false })}
                {/* w42 (2026-09-26): the More (⋯) button — only there while a
                    narrow window has moved settings into it. See
                    ToolbarOverflowMenu and src/utils/responsiveToolbar.js. */}
                <ToolbarOverflowMenu
                  items={toolbarOverflowItems}
                  tooltip={chromeTip('More settings', 'below')}
                />
                </>
              </div>
              </div>
              {/* w47: where row 2's outgoing settings fade out — AFTER the
                  live settings, so any selector finds the live ones first
                  (the copies carry no hooks anyway). */}
              <div
                ref={setFormatGhostLayerEl}
                data-loadout-ghost-layer="true"
                aria-hidden="true"
                /* RULED 2026-09-28 owner: row 2 downward swap (w51): the old
                   settings sink as they fade — clipped to row 2's band so
                   they never draw onto the page below. */
                style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'clip' }}
              />
              </>,
              formatRowEl
              )}
            </div>
          )}
        </div>
        )}
        <div className={isMobileViewer ? 'mobile-pdf-work-area' : undefined} data-chrome-work-area="true" style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'clip' /* 'hidden' let Tab slide it */, position: 'relative', display: 'flex' }}>
          {/* Phone: the host is exactly the rail (--mobile-rail-w, 36px on
              board 1). It used to be a fixed 44px and left an 8px empty strip
              beside the rail; the owner spotted it on 2026-09-22. */}
          <div
            id="chrome-left-host"
            style={{
              display: isViewerVisible ? 'flex' : 'none',
              flexGrow: 0,
              flexBasis: isMobileViewer ? 'var(--mobile-rail-w)' : '48px',
              width: isMobileViewer ? 'var(--mobile-rail-w)' : '48px',
              flexShrink: 0,
              minWidth: isMobileViewer ? 'var(--mobile-rail-w)' : '48px',
              alignSelf: 'stretch',
              background: 'var(--panel-bg)',
              color: 'var(--text-2)',
              fontFamily: FONT_FAMILY,
              overflow: 'visible',
              position: 'relative',
              zIndex: 5600
            }}
          >
            {isMobileViewer && (
              <MobilePdfViewerToolRail
                bottomToolbarApi={bottomToolbarApi}
                leftRailApi={leftRailApi}
                signedInUser={user}
                onOpenPanel={openMobileDocumentPanel}
                onAuxPanelStateChange={setMobileAuxPanel}
                auxCloseRequestKey={mobileAuxCloseRequestKey}
                shareRows={shareRows}
                renameReason={activeRenameBlock}
                versions={documentVersions.shown
                  ? { label: `Versions (v${documentVersions.open.versionNumber} of ${documentVersions.versions.length})`, onOpen: documentVersions.showList }
                  : null}
              />
            )}
            <HubChromeContext.Provider value={docAccountChrome}>
            {railTabs.map((tab) => {
              const api = chromeCache.peek(tab.id, 'left');
              if (!api) return null;
              const active = tab.id === activeTabId;
              return (
                <TabChromeSlot key={tab.id} tabId={tab.id} active={active}>
                  <MemoPDFSidebar
                    {...api}
                    tabActive={active}
                    commentsEnabled={markCommentsEnabled}
                    mobileMode={isMobileViewer}
                    onPanelStateChange={setMobileDocumentPanelState}
                  />
                </TabChromeSlot>
              );
            })}
            </HubChromeContext.Provider>
          </div>
          <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative', display: 'flex', flexDirection: 'column' }}>
            {/* UX 2026-05-14: chrome-sub-toolbar-host — App-level mount point
                for the category sub-row (Draw / Shapes / Text expansion).
                Sits at the same DOM level as the rails and top bar. The
                cursor tracker treats this as outside the viewport
                naturally because it is NOT inside the pdf-container
                subtree. Positioned absolute at top:0 so the sub-row
                overlays the canvas without pushing it down — the viewer
                underneath keeps its full height.
                2026-09-23 (owner): it still never pushes the page down, but the
                viewer gives the page matching scroll room above page 1, so you
                can scroll the top of the page out from underneath the strips. */}
            <div
              ref={formatRowReserveRef}
              aria-hidden="true"
              data-viewer-top-reserve="true"
              style={{
                display: isViewerVisible ? 'block' : 'none',
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                // Phone: the tool settings strip (.mobile-pdf-properties, 44px)
                // drops into this room instead of pushing the sheet down.
                height: isMobileViewer ? '44px' : 'calc(var(--chrome-bar-h) + 1px)',
                pointerEvents: 'none',
                visibility: 'hidden',
              }}
            />
            <div
              id="chrome-sub-toolbar-host"
              ref={subToolbarHostRef}
              data-chrome-strip="true"
              style={{
                display: isViewerVisible && (
                  !isMobileViewer
                  || bottomToolbarApi?.activeTool === 'text-select'
                  || bottomToolbarApi?.contextTool === 'text-markup'
                ) ? 'block' : 'none',
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                background: 'var(--surface-2)',
                cursor: 'default',
                zIndex: isMobileViewer && (
                  bottomToolbarApi?.activeTool === 'text-select'
                  || bottomToolbarApi?.contextTool === 'text-markup'
                ) ? 5800 : 5400
              }}
              // Owner 2026-10-07: the rows under the tool bar draw a 1px edge
              // where they meet each rail (styles.css), desktop only.
              data-row-edges={isMobileViewer ? undefined : 'true'}
            >
              {/* RULED 2026-09-26 owner: flip rows (w44). Desktop only: the
                  FORMATTING ROW (row 2 — the armed tool's or picked mark's
                  settings) and, under it, the slot for the Aa text-formatting
                  bar (row 3). Fixed slots, in this order, ahead of anything
                  else that drops into this host (the Survey row, the
                  text-selection bar), so the rows always stack the same way.
                  Row 2 is one fixed 36px bar that is on screen exactly while it
                  has settings to show (utils/toolbarRows.js showsFormatRow): it
                  never changes height as the tool changes, and it drops in with
                  the same 140ms fade the tool row used to. The phone draws
                  neither slot, so its layout is untouched. */}
              {/* w44 review: both slots are always drawn (the phone keeps row 2
                  hidden and row 3 empty, 0px tall), so they are never re-added
                  after the Survey row or the text-selection bar that drop into
                  this host too — the rows always stack in this order. */}
              {/* Survey and annotation formatting take turns in this band.
                  Keep the Survey slot for its entity row and touch targets;
                  hide outgoing annotation rows as soon as Survey returns. */}
              <div ref={setSurveyRowSlotEl} id="chrome-survey-row-slot" data-chrome-survey-row-slot="true" />
              {/* RULED 2026-09-26 owner: fixed centred groups + animated
                  loadouts (w47). Row 2 drops in with the 140ms fade it always
                  had and now also LEAVES that way: for 140ms after it has
                  nothing left to show it stays drawn (data-leaving, no
                  clicks) and fades up and out (useLeavingRow), its old
                  settings held in the ghost layer inside it. It never blinks
                  on a one-render gap, runs back if wanted again mid-fade, and
                  goes at once with prefers-reduced-motion.
                  RULED 2026-09-28 owner: one motion for row 2 (in-place
                  crossfade): it now fades in and out IN PLACE (140ms in,
                  90ms out) — no drop, no drift up.
                  RULED 2026-09-28 owner: row 2 downward swap (w51): it now
                  drops in like row 3 (8px down from under the tool bar,
                  150ms, clipped at its top) and, leaving, its settings sink
                  while it fades — the same downward flow as its swap. */}
              <div
                  ref={attachFormatRow}
                  data-chrome-format-row="true"
                  role="toolbar"
                  aria-label="Formatting"
                  data-toolbar-tight={toolbarPlan.tight ? 'true' : undefined}
                  data-leaving={formatRowLeaving ? 'true' : undefined}
                  className="chrome-row-drop-in"
                  style={{
                    display: formatRowOwnsBand || formatRowLeaving ? 'block' : 'none',
                    // Leaving because the Survey row came: laid over the
                    // Survey row's band while it fades, so it takes no room.
                    ...(surveyRowShown && formatRowLeaving
                      ? { position: 'absolute', top: 0, left: 0 }
                      : { position: 'relative' }),
                    width: '100%',
                    height: 'var(--chrome-bar-h)',
                    background: 'var(--surface-2)',
                    borderBottom: '1px solid var(--border)',
                    boxSizing: 'border-box',
                  }}
                />
              <div ref={setTextFormatRowEl} data-chrome-text-format-row="true" />
            </div>
            <div ref={viewerDropAreaRef} data-sheet-set-host style={{ flex: 1, minWidth: 0, overflow: 'hidden', position: 'relative' }}>
            {/* Polish 3 (2026-10-04): the home screen stays mounted under an
                open document (the viewer layer covers it), but it was still in
                the Tab order - a keyboard user tabbed from the tool bar into
                Documents, Projects, Upload and the account menu they could not
                see. While a document is on screen the home is inert: no focus,
                no clicks, not read out. display: contents, so the wrapper adds
                no box and the layout is untouched. */}
            <div inert={isViewerVisible} style={{ display: 'contents' }}>
            {/* KAL-65: the hub's own shared tooltip host - the viewer's chip
                lives in PDFViewer and is not there when no document is open. */}
            <TooltipProvider>
            <MemoDashboard
              ref={dashboardRef}
              onDocumentSelect={stableDocumentSelect}
              onBack={stableBack}
              onDocumentOpenStart={stableDocumentOpenStart}
              onDocumentOpenEnd={stableDocumentOpenEnd}
              documents={documents}
              setDocuments={setDocuments}
              onLibraryUserChange={setDocumentsUserId}
              templates={appTemplates}
              onTemplatesChange={handleTemplatesChange}
              onShowAuthModal={stableShowAuthModal}
              onContinueWithoutAccount={stableContinueWithoutAccount}
              entities={entities}
              setEntities={setEntities}
            />
            </TooltipProvider>
            </div>
            {/* One fixed order, not the tab strip's: moving a tab in the strip must
                not move its page in the DOM, which throws its scroll away and
                lands the open document on page 1. They all fill the same box. */}
            {[...tabs].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)).map(tab => {
              if (tab.isHome) return null;
              // A restored tab loads the first time it comes to the front.
              if (tab.restorePending && tab.id !== activeTabId) return null;

              const isVisible = tab.id === activeTabId && currentView === 'viewer';
              const tabViewState = tab.viewState;
              const chrome = chromeCache.callbacks(tab.id, chromeSetters);

              // A tab behind keeps its styles and layout (utils/tabBehind.js):
              // no paint, no clicks, no focus, and coming back is one cheap frame.
              // No `inert` here: it is inherited, so toggling it restyles the
              // whole tab, which is the cost this avoids.
              return (
                <div
                  key={tab.id}
                  data-viewer-tab={tab.id}
                  data-tab-behind={isVisible ? undefined : 'true'}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'var(--surface-1)',
                    zIndex: isVisible ? 5000 : 4000, // Keep lower z-index when hidden
                    ...tabWrapperHiding(isVisible)
                  }}
                >
                  <Suspense fallback={<QuietLoading label={openingLabel(tab.name || tab.file?.name)} background="var(--surface-0)" />}>
                    <YDocProvider docId={tab.file?.id} isActive={isVisible}>
                      {/* KAL-49 — document lock banner. Mounted as a sibling
                          inside YDocProvider so it sees the same per-tab Y.Doc
                          scope (the lock state is a document-level concept and
                          keys on the same documentId). */}
                      <DocumentLockBanner
                        documentId={tab.file?.id || null}
                        viewerUserId={user?.id || null}
                        isActive={isVisible}
                        readOnlyWithoutLock={fileSuperseded(tab.file) || (tab.id === activeTabId && Boolean(olderVersionOpen))}
                        onLockStateChange={(isLocked) => {
                          setDocumentLockedByTab((current) => (
                            current[tab.id] === isLocked
                              ? current
                              : { ...current, [tab.id]: isLocked }
                          ));
                        }}
                      />
                      {/* Keep collaboration mounted if the viewer suspends again. */}
                      <Suspense fallback={<QuietLoading label={openingLabel(tab.name || tab.file?.name)} background="var(--surface-0)" />}>
                        <PDFViewer
                          pdfFile={tab.file}
                          pdfFilePath={tab.filePath}
                          documentName={tab.name}
                          onBack={stableBack}
                          tabId={tab.id}
                          isActive={isVisible}
                          documentLocked={documentLockedByTab[tab.id] === true}
                          mobileMode={isNarrowShell}
                          onTopToolbarApiChange={chrome.top}
                          onBottomToolbarApiChange={chrome.bottom}
                          onLeftRailApiChange={chrome.left}
                          onRightRailApiChange={chrome.right}
                          onUpdatePDFFile={stableUpdatePDFFile}
                          onRemotePdfVersion={stableRemotePdfVersion}
                          onCloseAfterFailure={stableTabClose}
                          onUnsavedAnnotationsChange={stableUnsavedAnnotationsChange}
                          onAnnotationsExistChange={stableAnnotationsExistChange}
                          onRequestCreateTemplate={stableCreateTemplateRequest}
                          initialViewState={tabViewState}
                          startAt={tab.startAt || null}
                          onViewStateChange={stableViewStateChange}
                          templates={appTemplates}
                          onTemplatesChange={stableTemplatesChange}
                          onRefetchTemplates={stableRefetchTemplates}
                          user={user}
                          isMSAuthenticated={isMSAuthenticated}
                          msLogin={msLogin}
                          graphClient={graphClient}
                          msAccount={msAccount}
                          msNeedsReconnect={msNeedsReconnect}
                          ensureFreshToken={ensureFreshToken}
                          msGetAuthSignals={msGetAuthSignals}
                          entities={entities}
                          setEntities={setEntities}
                        />
                      </Suspense>
                    </YDocProvider>
                  </Suspense>
                </div>
              );
            })}
            {/* Someone who can only look has no use for a bar of tools (KAL-1076). */}
            {pinnedToolsEnabled && isViewerVisible && !textViewOnly && (
              <PinnedToolsDock api={bottomToolbarApi} tip={chromeTip} phone={isMobileViewer} />
            )}
            {spotlightEnabled && isViewerVisible && <SpotlightOverlay phone={isMobileViewer} />}
            {sheetSetShown && sheetView !== 'single' && (
              <SheetSetView
                sheets={sheetSet}
                currentId={sheetActiveDocId}
                view={sheetView}
                columns={sheetGridColumns}
                onColumns={chooseSheetGridColumns}
                onPick={makeSheetCurrent}
                onOpen={openSheetSingle}
                phone={isMobileViewer}
              />
            )}
            {sheetSetShown && (
              <SheetSetBar
                sheets={sheetSet}
                currentId={sheetActiveDocId}
                view={sheetView}
                onView={setSheetView}
                onStep={stableStepSheet}
                onPick={openSheetSingle}
                phone={isMobileViewer}
                tip={chromeTip}
              />
            )}
            {pendingDocumentOpen && currentView !== 'viewer' && (
              // Covers the home (and takes its taps) while the PDF downloads;
              // the same quiet line, place and background as the viewer's own
              // opening state, which replaces it.
              <div style={{ position: 'absolute', inset: 0, zIndex: 5000, background: 'var(--surface-0)' }}>
                <QuietLoading label={openingLabel(pendingDocumentOpen.name)} background="var(--surface-0)" />
              </div>
            )}
          </div>
          </div>
          {/* Nightly 'properties-panel': the pinned panel docks here, beside the viewer. */}
          <PropertiesPanelDockHost enabled={Boolean(isViewerVisible && !isMobileViewer)} />
          {/* UX 2026-05-14/29: chrome-right-host — slim always-visible right rail.
              Pinned to the viewport's right edge. Survey owns this rail; page
              and zoom controls now live in the top-right toolbar pill.
              Polish 3 (2026-10-04): both rail hosts paint --panel-bg, the one
              docked-chrome colour (tokens.css, ONE SURFACE RULE). This one was
              --surface-1, which showed under the zoom / page stack as a darker
              band at the bottom of the rail. */}
          <div
            id="chrome-right-host"
            style={{
              display: isViewerVisible ? 'flex' : 'none',
              flexGrow: 0,
              flexBasis: isMobileViewer ? '0px' : '48px',
              flexShrink: 0,
              width: isMobileViewer ? '0px' : '48px',
              minWidth: isMobileViewer ? '0px' : '48px',
              overflow: 'visible',
              alignSelf: 'stretch',
              background: isMobileViewer ? 'transparent' : 'var(--panel-bg)',
              color: 'var(--text-2)',
              fontFamily: FONT_FAMILY,
              flexDirection: 'column',
              alignItems: 'center',
              padding: 0,
              gap: 0,
              position: 'relative',
              zIndex: 5600
            }}
          >
            {railTabs.map((tab) => {
              const api = chromeCache.peek(tab.id, 'right');
              if (!api) return null;
              const active = tab.id === activeTabId;
              return (
                <TabChromeSlot key={tab.id} tabId={tab.id} active={active}>
                  <RightRailForTab
                    api={api}
                    active={active}
                    mobileMode={isMobileViewer}
                    onUndoLastChange={active ? (topToolbarApi?.onUndo || null) : null}
                    expandRequestKey={mobileSurveyRequestKey}
                    collapseRequestKey={mobileSurveyCollapseRequestKey}
                    onCollapseChange={railCollapseHandlerFor(tab.id)}
                  />
                </TabChromeSlot>
              );
            })}
            {/* Spacer pushes the bottom slot to the bottom of the rail. Its
                56px floor keeps the zoom / page stack below the Survey
                button (8px in, 40px tall): on a short window the stack used
                to climb over it and take its taps. */}
            <div style={{ flex: 1, minHeight: isMobileViewer ? 0 : 56 }} />

            {/* UX 2026-07-14 (rail-footer redesign): zoom / page / fit controls
                live in a footer pinned to the BOTTOM of the right rail — the
                Walkthru reference layout. Collapsed rail (48px): a vertical
                stack in the column flow (the flex:1 spacer above pushes it
                down). Expanded survey panel (320px): the footer becomes a
                horizontal row overlaying the panel bottom (zIndex 2 above the
                panel's zIndex 1) so long survey content scrolls beneath it.
                Every handler still comes from bottomToolbarApi (published by
                PDFViewer), so the zoom invariants — zoomGeneration,
                container-aware canvas sizing, the scale-confirm pipeline —
                are completely untouched; only the buttons moved out of the
                old top-right pill. Sizing kept from the retired vertical
                strip: 24-28px buttons, 10-11px tabular-nums values, middle
                dot between current page and total. */}
            {isViewerVisible && !isMobileViewer && bottomToolbarApi && (() => {
              const api = bottomToolbarApi;
              const { atFirstPage, atLastPage, fitMode, fitIconMode, footerBtn, footerFieldBoxStyle, pageSlotWidest, zoomValue, pageValue, fitMenu, viewLook, viewButtons, viewCardBody } = buildRailFooterParts(api);
              // Owner 2026-10-07 (Drawboard rail): the Survey rail never
              // widens now - its open panel stands BESIDE it - so the footer
              // is always this vertical stack at the foot of the 48px rail
              // (the 320px one-row footer portalled into the open panel is
              // gone). position:relative + zIndex 2 keeps it above (and
              // clickable over) the Survey rail strip, which is absolute at the
              // rail's full height; a transparent background lets the strip's
              // --panel-bg show through.
                return (
                  <div data-chrome-rail="true" data-keyboard-lift="" style={{ position: 'relative', zIndex: 2, width: '100%', borderTop: '1px solid var(--border)', padding: '8px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', background: 'transparent' }} className="rail-stack">
                    {/* data-keyboard-lift (owner 2026-10-13, touch audit K1):
                        on an iPad these zoom / page fields sit where the
                        on-screen keyboard lands, so while one is typed in the
                        stack stands on the keyboard and goes back down with
                        it (keyboardViewport.js). */}
                    <button
                      onClick={api.zoomIn}
                      {...chromeTip('Zoom in', 'left')}
                      aria-label="Zoom in"
                      style={footerBtn()}
                    >
                      <Icon name="plus" size={RAIL_CONTROL_GLYPH} />
                    </button>
                    {zoomValue}
                    <button
                      onClick={api.zoomOut}
                      {...chromeTip('Zoom out', 'left')}
                      aria-label="Zoom out"
                      style={footerBtn()}
                    >
                      <Icon name="minus" size={RAIL_CONTROL_GLYPH} />
                    </button>

                    <div style={{ width: '24px', height: '1px', background: 'var(--surface-3)', margin: '4px 0' }} />

                    {/* Page nav — chevron up/down because vertical layout. */}
                    <span {...chromeTip(atFirstPage ? 'Already on the first page' : 'Previous page', 'left')} style={{ display: 'inline-flex' }}>
                      <button
                        onClick={api.goToPreviousPage}
                        disabled={atFirstPage}
                        aria-label="Previous page"
                        style={{ ...footerBtn(atFirstPage), pointerEvents: atFirstPage ? 'none' : 'auto' }}
                      >
                        <Icon name="chevronUp" size={RAIL_CONTROL_GLYPH} />
                      </button>
                    </span>
                    {pageValue}
                    {/* Middle dot between current page above and total below
                        — the Walkthru slim-rail convention.
                        UX 2026-09-23 (owner: right rail audit, "the dot seems
                        lower, in favour of the last page"): measured, it was —
                        11.5px of space above it against 8px below, because the
                        page number is a 20px field and the total was a bare
                        10px line, and the dot was a font glyph squeezed to a
                        0.5 line height. Now the dot is a drawn 2px circle (no
                        font metrics to drift) and the total sits in the same
                        20px box as the page number, so the stack is
                        field / gap / dot / gap / field and the dot lands on the
                        midpoint of the two numbers by construction. */}
                    <span aria-hidden="true" data-rail-page-dot style={RAIL_PAGE_DOT_STYLE} />
                    <span data-rail-page-total="" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 'var(--chrome-field-h)', color: 'var(--text-3)', fontSize: '10px', fontFamily: FONT_FAMILY, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
                      {formatPageTotal(api.numPages, api.activeSpaceHasNoPages)}
                    </span>
                    <span {...chromeTip(atLastPage ? 'Already on the last page' : 'Next page', 'left')} style={{ display: 'inline-flex' }}>
                      <button
                        onClick={api.goToNextPage}
                        disabled={atLastPage}
                        aria-label="Next page"
                        style={{ ...footerBtn(atLastPage), pointerEvents: atLastPage ? 'none' : 'auto' }}
                      >
                        <Icon name="chevronDown" size={RAIL_CONTROL_GLYPH} />
                      </button>
                    </span>

                    <div style={{ width: '24px', height: '1px', background: 'var(--surface-3)', margin: '4px 0' }} />

                    {/* Nightly 'view-strip' (owner 2026-11-24): Page fit opens
                        the one View card (ViewStripMenu.jsx) that holds the
                        fits, the page views and the view buttons, so the rail
                        stops at Page fit and Full screen. */}
                    {viewStripEnabled ? (
                      <ViewStripMenu calm={viewCardCalm} renderButton={({ open, ref, onClick }) => (
                        <button
                          ref={ref}
                          type="button"
                          onClick={onClick}
                          aria-label="View"
                          aria-haspopup="dialog"
                          aria-expanded={open}
                          data-view-strip-toggle="true"
                          {...chromeTip(open ? undefined : 'View', 'left')}
                          style={{ ...footerBtn(), position: 'relative', width: `${RAIL_SPLIT_CONTROL_W}px`, color: open ? 'var(--text-1)' : (fitMode !== ZOOM_MODES.MANUAL ? 'var(--text-2)' : 'var(--text-3)') }}
                        >
                          {/* The caret points toward the card. The glyph shows the fit mode. */}
                          <Icon name="chevronLeft" size={RAIL_CARET} color="currentColor" style={{ position: 'absolute', left: '2px', top: 0, bottom: 0, margin: 'auto 0' }} />
                          <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {renderFitIcon(fitIconMode, RAIL_CONTROL_GLYPH)}
                          </span>
                        </button>
                      )}>
                        {viewCardBody()}
                      </ViewStripMenu>
                    ) : (
                    <>
                    {/* Page-fit — Walkthru slim-rail pattern: current mode's
                        icon centered in a 36×28 cell with a small LEFT
                        chevron pinned to the left edge signalling the popup
                        flies out LEFTWARD over the PDF. */}
                    <div ref={api.zoomMenuRef} style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <button
                        onClick={api.toggleZoomMenu}
                        aria-haspopup="listbox"
                        aria-expanded={api.isZoomMenuOpen}
                        aria-label="Fit options"
                        data-active={fitMode !== ZOOM_MODES.MANUAL}
                        {...chromeTip(`Page fit: ${api.zoomDropdownLabel}`, 'left')}
                        /* UX 2026-09-22 (desktop critic round): Fit keeps the
                           shared footer corner (6) — its own 2px was the third
                           radius in this column.
                           Polish 3 (2026-10-04): no gold. Gold is for the active
                           tool and the primary button only (owner 2026-10-02),
                           and a fit mode is on almost all the time, so the rail
                           always carried a gold mark. Same inks as the open
                           panel's Fit button: --text-2 when a fit mode is on,
                           --text-3 on a manual zoom. */
                        style={{ ...footerBtn(), position: 'relative', width: `${RAIL_SPLIT_CONTROL_W}px`, color: fitMode !== ZOOM_MODES.MANUAL ? 'var(--text-2)' : 'var(--text-3)' }}
                      >
                        {/* UX 2026-09-16 (desktop sweep): the shared <Icon>, not a
                            hand-written <svg>. This caret was drawn inline at
                            stroke 1.8 in a 12px box — 3.6 units on the house 24
                            grid, 140% over the house 1.5 — so it was the heaviest
                            mark in the rail, sitting between Zoom out and the page
                            steppers. It still points LEFT: the popup flies out
                            leftward over the PDF, and the direction is the thing
                            this caret says. RAIL_CARET (10) is the dropdown caret
                            size, deliberately smaller than the glyph beside it —
                            see the CARETS note in styles.css. */}
                        <Icon
                          name="chevronLeft"
                          size={RAIL_CARET}
                          color="currentColor"
                          /* UX 2026-09-23 (rail audit): centred with
                             top/bottom/margin, not a translate, so the
                             rail's glyph hover-grow / press-tighten transform
                             (states.css) can reach both marks — an inline
                             transform here silently cancelled it. */
                          style={{ position: 'absolute', left: '2px', top: 0, bottom: 0, margin: 'auto 0' }}
                        />
                        <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {renderFitIcon(fitIconMode, RAIL_CONTROL_GLYPH)}
                        </span>
                      </button>
                      {api.isZoomMenuOpen && fitMenu()}
                    </div>
                    {viewButtons('left')}
                    </>
                    )}
                    {focusModeEnabled && (
                      <button
                        type="button"
                        onClick={() => toggleFocusMode(!isFullscreen)}
                        aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                        aria-pressed={isFullscreen}
                        data-focus-mode-toggle="true"
                        {...chromeTip(isFullscreen ? 'Exit full screen' : 'Full screen', 'left')}
                        style={isFullscreen ? { ...footerBtn(), color: 'var(--text-1)' } : footerBtn()}
                      >
                        <Icon name={isFullscreen ? 'focusModeExit' : 'focusMode'} size={RAIL_CONTROL_GLYPH} color="currentColor" />
                      </button>
                    )}
                    <div style={{ width: '24px', height: '1px', background: 'var(--surface-3)', margin: '4px 0' }} />
                    <PencilModeControl
                      surface="desktop"
                      glyph={RAIL_CONTROL_GLYPH}
                      style={footerBtn()}
                      buttonProps={chromeTip('Drawing preferences', 'left')}
                    />
                  </div>
                );
            })()}
          </div>
        </div>
        {/* Owner 2026-10-01 ("once it's collapsed, its collapsed version
            refreshes"): the dock used to unmount the moment a phone panel
            opened and mount again only after the panel had finished sliding
            down, so it vanished under a rising sheet and popped back in, in one
            frame, as the sheet landed. It stays mounted, and it keeps its
            resting look - a highlight lit only while a panel is open would
            switch off on the frame the sheet lands, the same pop in miniature.
            Owner 2026-10-01 (iPhone: "the panel needs to show over the bottom
            bar ... and I should be able to see the bottom bar"): every sheet
            now stands ON the dock (mobilePdfViewer.css, SHEETS STAND ON THE
            DOCK), so the dock is never covered and stays usable while a panel
            is open - its buttons switch panels (each handler closes the one
            that is open) - and a closing sheet tucks away behind it. */}
        {isMobileViewer && (
          <MobilePdfViewerDock
            onOpenPanel={openMobileDocumentPanel}
            onToggleHub={toggleMobileDocumentHub}
            onOpenSurvey={openMobileSurveyPanel}
            hubMode={MOBILE_HUB_PANELS.includes(mobileDocumentPanelState.activePanel) ? mobileDocumentPanelState.activePanel : 'pages'}
            spacesActive={Boolean(leftRailApi?.activeSpaceId)}
            surveyActive={Boolean(rightRailApi?.showSurveyPanel)}
            openPanel={mobileSurveyPanelOpen
              ? 'survey'
              : (mobileDocumentPanelState.isOpen
                ? (mobileDocumentPanelState.activePanel === 'spaces'
                  ? 'spaces'
                  : (MOBILE_HUB_PANELS.includes(mobileDocumentPanelState.activePanel) ? 'hub' : null))
                : null)}
          />
        )}
        {/* UX 2026-05-14: chrome-bottom-host deleted. Every tool that lived
            here moved up to chrome-top-host so the rails can extend to the
            viewport bottom. PDFViewer still publishes bottomToolbarApi so
            the top-bar tools consume the same state and handlers. */}
      </div>

      {/* #2346: Settings from the document's account menu. AccountSettings
          draws its own fixed page with a close button. */}
      <Suspense fallback={null}>
        <MotionPresence open={docSettingsOpen && !authLoading && !user?.is_anonymous}>
          {docSettingsOpen && !authLoading && !user?.is_anonymous ? (
            <div className="account-settings-presence" style={{ display: 'contents' }}>
              <AccountSettings isOpen initialTab={docSettingsTab} onClose={() => setDocSettingsOpen(false)} onSignIn={docAccountChrome.onSignIn} />
            </div>
          ) : null}
        </MotionPresence>
      </Suspense>

      {/* Authentication Modal */}
      {guestLinksEnabled && (guestLinkToken || user?.is_anonymous) ? (
        <Suspense fallback={null}>
          <GuestLinkGate
            client={guestSupabase}
            token={guestLinkToken}
            user={user}
            authReady={!authLoading}
            onSignIn={() => { setGuestChoseSignIn(true); setShowAuthModal(true); }}
          />
          {isNarrowShell ? null : <GuestBadge user={user} onLeave={() => { authSignOut?.(); }} />}
        </Suspense>
      ) : null}
      <AuthModal
        isOpen={showAuthModal && !guestJoinPending && !(guestFlagWait && !user)}
        initialMode={startsInSignUp() ? 'signup' : 'login'}
        reason={signInReason}
        onClose={() => setShowAuthModal(false)}
        /* Every signed-out opening offers "Continue without an account", also
           from Guest > Sign in after the first card was closed (#2797). */
        onDismiss={!user ? handleDismiss : null}
        onLeave={!user ? rememberVisitorChoice : undefined}
      />

      {/* Drawboard canvas audit, chunk 4: the floating quick bar over a
          selection. Its colour controls are the tool bar's own (same paint,
          same picker), and a Survey Marker's entity changes through the
          entity bar's write. On the phone it holds Duplicate and Delete only;
          colour and line stay on the phone's own selection strip. */}
      {viewerWasShown && <SelectionQuickBar
        enabled={Boolean(isViewerVisible && bottomToolbarApi)}
        phone={Boolean(isMobileViewer)}
        api={bottomToolbarApi}
        paint={annotationPaint}
        swatch={bottomToolbarApi && showsPaintSwatch(bottomToolbarApi) ? {
          ...resolvePaintSwatch(bottomToolbarApi),
          mixed: isPaintSelectionMixed(bottomToolbarApi.selectionMixed),
        } : null}
        onOpenColourPicker={toggleAnnotationColourPicker}
        entities={rightRailApi?.selectedTemplate?.entities || null}
        surveyMarkers={rightRailApi?.shownSurveyMarkers || rightRailApi?.surveyMarkers || null}
        surveyTemplate={rightRailApi?.selectedTemplate || null}
        onOpenSurveyMarker={(id) => rightRailApi?.openSurveyMarker?.(id)}
        onComment={markCommentsEnabled && activeTab?.file?.id ? commentOnMark : null}
        onPickEntity={(entityId, markerIds) => {
          rightRailApi?.rememberSurveyEntity?.(entityId);
          (markerIds || []).forEach((markerId) => rightRailApi?.surveyEntityApplyRef?.current?.(markerId, entityId));
        }}
        tip={chromeTip}
        annotationsByPage={leftRailApi?.annotationsByPage || null}
        viewerId={isDeviceDocumentId(leftRailApi?.documentId) ? DEVICE_ACTOR_ID : signedInUserId}
        layerState={leftRailApi?.layerState || null}
        documentId={leftRailApi?.documentId || null}
        textFormat={textFormatSource}
      />}
      {/* Nightly 'properties-panel': Drawboard's Expand menu card. */}
      {viewerWasShown && <SelectionPropertiesPanel
        enabled={Boolean(isViewerVisible && bottomToolbarApi)}
        phone={Boolean(isMobileViewer)}
        api={bottomToolbarApi}
        paint={annotationPaint}
        onOpenColourPicker={toggleAnnotationColourPicker}
        annotationsByPage={leftRailApi?.annotationsByPage || null}
        viewerId={isDeviceDocumentId(leftRailApi?.documentId) ? DEVICE_ACTOR_ID : signedInUserId}
        documentId={leftRailApi?.documentId || null}
        tip={chromeTip}
        textFormat={textFormatSource}
      />}
      {/* Nightly 'stamp-tool': Drawboard's Stamp card (the Text group's Stamp button opens it). */}
      {viewerWasShown && <StampPickerCard enabled={Boolean(isViewerVisible && isFeatureOn('stamp-tool'))} phone={Boolean(isMobileViewer)} tip={chromeTip} />}
      {viewerWasShown && <SignatureCard enabled={Boolean(isViewerVisible && isFeatureOn('signature-tool'))} phone={Boolean(isMobileViewer)} tip={chromeTip} userId={user?.id || null} userName={user?.user_metadata?.full_name || user?.user_metadata?.name || ''} />}
      {/* Nightly 'insert-image': a picture pasted from the clipboard becomes an image mark. */}
      <InsertImagePasteHost enabled={Boolean(isViewerVisible && isFeatureOn('insert-image'))} />

      {/* KAL-444: one shortcuts sheet for Home AND the viewer — inside a
          document is where every one of those keys applies. (It was kept off
          the viewer on 2026-05-13 because its floating "Press ?" hint pill
          covered the zoom controls; that pill is gone, and the sheet itself
          renders nothing until it is opened.) */}
      <KeyboardShortcutsOverlay />
      {hideMarksEnabled && allMarksHidden && Boolean(isViewerVisible) && (
        <MarksHiddenChip />
      )}
      {exportPdfDialogKind && (
        <ExportPdfDialog
          open={Boolean(exportPdfDialogKind && bottomToolbarApi?.exportPdfWithOptions)}
          kind={exportPdfDialogKind || 'pdf'}
          api={bottomToolbarApi}
          graphClient={graphClient}
          ensureFreshToken={ensureFreshToken}
          connectMicrosoft={msLogin}
          fileName={activeTab?.name || activeTab?.file?.name || ''}
          // The survey's workbook, for a drive (KAL-1076); none until there is a survey item.
          excel={shareSurveyTemplate && surveyApi?.handleExportSurveyToExcel ? {
            make: () => surveyApi.handleExportSurveyToExcel(null, { template: shareSurveyTemplate, deliver: false }),
          } : null}
          onClose={() => setExportPdfDialogKind(null)}
        />
      )}
      {surveyReportOpen && shareSurveyTemplate && (
        <SurveyReportDialog
          template={shareSurveyTemplate}
          templates={surveyApi?.surveyTemplates}
          markers={surveyApi?.surveyMarkers}
          pdfFile={surveyApi?.pdfFile}
          onClose={() => setSurveyReportOpen(false)}
        />
      )}
      {viewerShareEnabled && (
        // Over the open document, whose viewer sits at z-index 5000 (the
        // Home dialogs' own 1300 only ever covers Home).
        <div data-viewer-share-dialogs="" style={{ position: 'absolute', top: 0, left: 0, width: 0, zIndex: 6500 }}>
        <Suspense fallback={null}>
          {viewerShare && !viewerShare.manage && (
            <ShareModal
              open
              kind="document"
              name={viewerShare.name}
              item={viewerShare.item}
              onClose={() => setViewerShare(null)}
            />
          )}
          <AccessManagementModal
            open={!!viewerShare?.manage}
            kind="document"
            item={viewerShare?.item}
            user={user}
            onClose={() => setViewerShare(null)}
          />
        </Suspense>
        </div>
      )}
      <DocumentVersionsDialogs state={documentVersions} />
      <DriveSyncDialogs state={driveSync} cardOpen={driveSyncCardOpen} onCloseCard={() => setDriveSyncCardOpen(false)} />
      {isViewerVisible && !isFileUnreachable(activeTab?.file, versionChain) && (olderVersionOpen || fileSuperseded(activeTab?.file)) && (
        <OlderVersionBar
          versionNumber={olderVersionOpen?.versionNumber || null}
          inArchive={openCopyInArchive(documentVersions.versions, activeTab?.file?.id)}
          onOpenCurrent={currentVersion ? () => documentVersions.openVersion(currentVersion) : null}
        />
      )}
      <TooltipChipHost setterRef={shellTooltipSetterRef} />
    </TooltipContext.Provider>
  );
}
