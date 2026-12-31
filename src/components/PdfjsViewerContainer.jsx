/**
 * PdfjsViewerContainer.jsx — the owned pdf.js PDF engine container
 * (Phase 37 — owned pdf.js renderer).
 *
 * A production React component that renders PDF pages directly on pdfjs-dist and
 * satisfies the viewer imperative-ref contract used by PDFViewer.
 *
 * Ported from the proven throwaway prototype (src/prototype/PdfjsArm.jsx):
 *   • continuous, virtualized multi-page scroll (cumulative offsets + placeholders)
 *   • cursor-anchored zoom that holds (CSS-transform during the gesture, re-raster
 *     on settle) — the whole point of owning the renderer
 *   • DPR-correct, double-buffered, cancellable rasters + a deep-zoom detail tile
 *
 * Deliberately LEANER than the prototype: this component owns the page raster
 * and selectable pdf.js text layer. Annotation, search, link, and form overlays
 * stay in PDFViewer's per-page portal loop. Features not yet built (search,
 * text-markup select/erase, form state/authoring, print) are SAFE STUBs returning
 * benign values (Stage 4).
 *
 * INVARIANTS honored: imports the pdf.js worker the production-proven way; never
 * statically imports from src/prototype; introduces NO JavaScript zoom
 * coordination that fights SVGAnnotationLayer's viewBox or the Canvas
 * zoomGeneration signal (Stage 3 wires that); never throws out of a contract
 * method or callback (PDFViewer assumes the handle never throws).
 */
import { stepMountWindow } from '../utils/mountWindowStep.js';
import { holdDragCursor } from '../reorder/dragCursor.js';
import { TOOL_BAR_FOLD_EASE, TOOL_BAR_FOLD_MS } from '../utils/toolBarFold.js';
import { holdViewersForLayoutMotion, isLayoutMotionQuiet, LAYOUT_MOTION_EVENT, VIEWER_EDGE_HOLD_EVENT, VIEWER_EDGE_SETTLE_EVENT, resolveEdgeHold } from '../utils/viewerMotion.js';
import { registerAgentViewer } from '../agent/webmcp';
import '../styles/pageReveal.css';
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { extractPdfOutlineBookmarks } from '../utils/bookmarkOutline';
import { resolvePinchCommitCursor, resolvePinchEndTransition } from '../utils/mobilePinchGesture';
import { isSpaceTap, isSpaceTapBlockedTarget } from '../utils/spaceTapToggle';
import { createFocusModalityTracker, spaceBelongsToFocusedControl } from '../utils/spaceKeyControls';
import { areaSelectRunning } from '../utils/areaSelectHold.js';
import { createPanMomentumRunner, createPanVelocityTracker, decayFactor, isGlideSlowEnoughToSharpen, PAN_MOMENTUM_DEFAULTS, panEventTime, shouldStartPanMomentum, TOUCH_PAN_MOMENTUM } from '../utils/panMomentum';
import {
  ELASTIC_ZOOM_EASE_MS,
  WHEEL_OVERSCROLL_IDLE_MS,
  WHEEL_OVERSCROLL_MAC_IDLE_MS,
  capBounceVelocity,
  composeElasticTransform,
  composeReleaseLeftover,
  createLayoutShiftHold,
  createOffsetSpring,
  createWheelOverscroll,
  createZoomNotchBounce,
  criticallyDampedSpring,
  easeInOutSine,
  inverseRubberBand,
  prefersReducedMotion,
  resolveEdgeRelease,
  resolveElasticPanStep,
  resolveFitCentreShift,
  rubberClamp,
  rubberScale,
  stepRubberScale,
  zoomLimitSpring,
} from '../utils/elasticEdges.js';
import {
  DRAG_AXIS_SNAP,
  WHEEL_AXIS_SNAP,
  createAxisSnap,
  limitHorizontalDelta,
  resolveHorizontalPanRange,
  resolveZoomLeftRange,
} from '../utils/panAxisRules.js';
import { trackSurveyAnalyticsEvent } from '../utils/surveyAnalytics';
import PdfjsTextLayer from './PdfjsTextLayer';
import { getPageViewBase, getPageViewSizes, pageViewEntry, pageViewKey, pageViewUprightKey } from '../utils/pageViewDocument.js';
import { createPagePreviewSession, decodeKeptPreview } from '../utils/pagePreviewSession.js';
import { pageThumbWorkerSupported } from '../utils/pageThumbRenderer.js';
import { createPageDrawPool } from '../utils/pageDrawPool.js';
import { pagePreviewSource, previewStoreKey } from '../utils/pagePreviewSource.js';
import { setPageFarDraws } from '../utils/pageFarDraws.js';
import { destroyPdfDocument } from '../utils/destroyPdfDocument.js';
import {
  getDocumentMaximumScale,
  getWidthFitMinimumScale,
  getWheelZoomScale,
  normalizeWheelDelta,
} from '../utils/pdfZoomMath';
import { getViewportScrollbarAxis } from '../utils/pdfViewportScrollbar';
import { computeDetailTileBox, resolveDetailTileStyle } from '../utils/pdfDetailTileGeometry.js';
import { LIVE_ZOOM_EVENT } from '../utils/liveZoomEvents.js';
import { createZoomGlide, retargetZoomGlide, stepZoomGlide } from '../utils/zoomGlide.js';
import { dropSwipe } from '../utils/wheelTail.js';
import { endTypingOnPlanPress } from '../utils/endTypingAfterPress.js';
import { PAGE_GLIDE_MS, startPageGlide } from '../utils/pageScrollGlide.js';
import { isWebKit } from '../utils/motion.js';
import { pairedLeft } from '../utils/pageScrollGlide.js';
import { pairedTiming, refitKeyframes } from '../utils/pageScrollGlide.js';
import { FLY_SCROLL_MS, flyDurationMs, flyPanAt, isPointInBand, roomBelowPages } from '../utils/viewerFlyTo.js';
import { isLiveFormWidgetTarget } from '../utils/formWidgetPointerTargets.js';
import { isSelectionGrabPress } from '../hooks/useSelectionGrabHandoff.js';
import {
  DRAW_MODES, hasStylusTouch, isPenDown, isPencilOnly, isStylusPalm, resolveTouchStartRoute, resolveViewerPressRoute, subscribeGatedPointers,
} from '../utils/pencilMode.js';
import {
  PAN_TEXT_CLICK_SLOP_PX, PAN_TEXT_HOVER_MS, PAN_TEXT_LEAVE_GRACE_MS, hasLivePdfTextSelection, isPanTextTarget,
  panTextLeaveWaits, panTextOwnsPress, resolvePanTextHover, resolvePanTextSelectionChange,
} from '../utils/panTextSelect.js';
import { PRESS_HANDLE_SELECTOR, createLongPressTracker, dropsBrowserLongPress, longPressMayArm, markLongPressEvent, pointerDrivesLongPress } from '../utils/touchLongPress.js';
import { isTypingTarget } from '../utils/listContextMenu.js';
import {
  compensateScrollTopForRoom,
  computeTopOverlayInset,
  computePushStripInset,
  getViewerTopOverlays,
  measureStripRect,
  resolvePageLandingScrollTop,
  resolvePushStripScroll,
  resolveRoomCompensationBase,
  resolveTopRoom,
  resolveVerticalPlacement,
  subscribeViewerTopOverlays,
} from '../utils/viewerTopOverlay.js';
import { buildVisiblePageStack, pagedRowIndex, pagedRows, pagedRowSpread } from '../utils/visiblePageLayout.js';
import { gridColumns, isGridMode, rowMembers, steppedSpreadPage, stripColumnBox, stripColumnPageCount, stripFullColumnBox, stripSpreadMode } from '../utils/pageSpreads.js';
import { usePageContinuous, usePageDirection, usePageSpreadMode } from '../utils/pageSpreadSetting.js';
import { computeFitScale, pickCurrentPage, pickCurrentPageInColumns, resolveFitPageLanding } from '../utils/pageNavigationMath.js';
import { createPageRasterQueue } from '../utils/pageRasterQueue.js';
import {
  classifyRaster, farRasterScale, pageTextIsPickable, pickRasterSource, planThumbPrefetch, resolveWantedRasterScale, thumbRasterScale,
} from '../utils/pageRasterLod.js';
import QuietLoading from './QuietLoading.jsx';
import usePhoneLayout from '../hooks/usePhoneLayout.js';
import { isPhoneLayout } from '../utils/layoutMode.js';
import useCoarsePointer from '../hooks/useCoarsePointer.js';
import { hasTouchInput } from '../utils/layoutMode.js';
import { notePageDrawn, pageMounted, pageUnmounted, PAGE_CACHE_KEEP_MOBILE, PAGE_CACHE_KEEP_DESKTOP } from '../utils/pdfPageCacheTrim';
import { isInTabBehind } from '../utils/tabBehind.js';
import { isFeatureOn } from '../featureFlags.js';
import { pageStepForKey, steppedPage } from '../utils/drawboardKeys.js';
import { hasAnyPageSelection } from '../utils/pageSelectionPresence.js';
import { pageTurnStep } from '../utils/pageTurnKeys.js';
import { ZOOM_AREA_MIN_PX, boxBetween, isZoomToAreaStart, zoomToAreaPlan } from '../utils/zoomToArea.js';
import { registerSpotlightViewer, spotlightViewMovedByHand } from '../services/annotationSpotlight.js';
import { pdfjsAssetOptions } from '../utils/pdfjsAssets.js';
import {
  compensateScrollLeftForColumnWidth,
  stripPageLeft,
  resolveCentredPageLeft,
  resolveFitPageWidth,
  resolveDocumentColumnWidth,
  resolveDocumentScrollLeftMax,
} from '../utils/pdfPageColumn.js';
import {
  NO_SIDE_INSETS,
  compensateScrollLeftForSideRoom,
  computeSideOverlayInsets,
  getViewerSideOccluders,
  resolveBandCentreScrollLeft,
  resolveRefitLift,
  resolveRefitPivotX,
  resolveSideRoom,
  shouldAutoRefit,
  shouldRefitForBand,
  subscribeViewerSideOccluders,
} from '../utils/viewerSideOverlay.js';
import { NO_BAND_RETURN, bandReturnStep } from '../utils/bandReturn.js';
import { isTurn, scrollToSpot, spotInMiddle, watchPhoneEdges } from '../utils/turnedView.js';
import { pageRenderOptions } from '../utils/pdfFormPaint.js';
import { applyUniformLineWeight, isIgnoreLineWeightOn, uniformLineWeightKeySuffix, useIgnoreLineWeight } from '../utils/pdfLineWeight';
import { useScreenDensity } from '../hooks/useScreenDensity.js';
import { packPageSizes, unpackPageSizes } from '../utils/pageSizeRuns.js';
import { rasterDocBasePrefix, rasterDocKey as buildRasterDocKey, rasterPageId } from '../utils/pdfRasterDocKey.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

// --- layout + zoom constants (ported from the prototype) ---------------------
const GAP = 16;
const PAD = 20;
const MOBILE_GAP = 12;
const MOBILE_PAD_X = 14;
// Only for the phone's zoom-out floor: a quarter of the full width of a phone
// held sideways is wider than a whole page that fits its height. It capped the
// fits too, so Fit width filled half of a phone held sideways (KAL-1018).
const MOBILE_FLOOR_PAGE_WIDTH = 390;
const MIN_SCALE = 0.01;
const MAX_SCALE = 40;
// Physical iPhones terminate WKWebView's content process around 9-10x even
// when individual canvases are budgeted. Keep the desktop 4000% contract, but
// stop mobile before WebKit's compositor reaches that unrecoverable range.
const MOBILE_MAX_SCALE = 8;
// Never ask WKWebView to composite a deeply zoomed document layer below this
// ratio. At 800%, a single transform down to fit can expose >80 MP of source
// pixels and iOS terminates the WebContent process. Pinch-out checkpoints the
// same anchored preview into layout, then continues from a fresh 1x preview.
const MOBILE_LIVE_ZOOM_REBASE_MIN = 0.67;
// UX (owner 2026-09-30: phone pinch must feel as smooth as desktop). Each
// rebase is a real layout + raster commit mid-gesture — a visible hitch — so
// the 0.67 checkpoint only runs where the crash lived: a committed zoom deeper
// than this. Below it a pinch-out is one smooth transform, bounded by the hard
// floor (never downscale the document layer more than 4x in one transform, so
// it exposes at most 16 viewports of source — far under the 800%-to-fit case).
const MOBILE_LIVE_ZOOM_REBASE_SCALE = 2.5;
const MOBILE_LIVE_ZOOM_HARD_FLOOR = 0.25;
const RASTER_SCROLL_QUIET_MS = 120; // a scroll this recent still counts as moving (raster hold)
const BASE_MAX_SCALE = 2.5; // above this the base canvas is a cheap backdrop; the detail tile owns sharpness
const MOBILE_BASE_MAX_SCALE = 1.25;
// Desktop, once the detail tile owns sharpness (past BASE_MAX_SCALE): the
// backdrop under it stays the bitmap drawn at 200% (owner 2026-10-07, desktop
// zoom spikes). Zooming on past 250% then never redraws or re-uploads the
// whole page (a 24 MP canvas for an 11x17 sheet at 2x screen density, ~1 s to
// hand to the screen on a slow machine); it only shows outside the tile, for
// a moment while panning.
const DESKTOP_TILED_BACKDROP_SCALE = 2;
const SETTLE_MS = 110;      // commit the gesture this long after the last wheel tick
const ZOOM_OVERSHOOT_SETTLE_MS = 65; // snappy finger-lift settle when overshooting min/max zoom
const PAN_START_EVENT = 'survey-pdfjs-pan-start';
const PAN_END_EVENT = 'survey-pdfjs-pan-end';
// A finger glide slowed under GLIDE_SHARPEN_SPEED: the deep-zoom tile may draw.
const GLIDE_SETTLING_EVENT = 'survey-pdfjs-glide-settling';
// A zoom-limit ease or an edge spring finished: the view stands still at its
// real scale, so the deep-zoom tile draws for what is on screen now.
const ELASTIC_SETTLED_EVENT = 'survey-pdfjs-elastic-settled';
const ZOOM_START_EVENT = 'survey-pdfjs-zoom-start';
const ZOOM_END_EVENT = 'survey-pdfjs-zoom-end';
const PINCH_START_EVENT = 'survey-pdfjs-pinch-start';
// A PDF link: a tap opens it, a one-finger drag that starts on it pans (phone).
const PAN_THROUGH_LINK_SELECTOR = 'a[href], .linkAnnotation, [data-element-id="link"]';

function postNativePdfDiagnostic(event, detail = {}) {
  trackSurveyAnalyticsEvent(`survey_pdf_${String(event || 'diagnostic').replaceAll('-', '_')}`, detail);
  try {
    if (!window.ReactNativeWebView?.postMessage) return;
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'survey:diagnostic',
      area: 'pdf-zoom',
      event,
      detail,
      timestamp: Date.now(),
    }));
  } catch {
    // Diagnostics must never interfere with the viewer.
  }
}

const isSpaceKey = (event) => event?.code === 'Space' || event?.key === ' ' || event?.key === 'Spacebar';
const isEditableTarget = (target) => {
  const tagName = String(target?.tagName || '').toLowerCase();
  return tagName === 'input'
    || tagName === 'textarea'
    || tagName === 'select'
    || target?.isContentEditable === true;
};
const getTouchCenter = (touches, rect) => ({
  x: ((touches[0].clientX + touches[1].clientX) / 2) - rect.left,
  y: ((touches[0].clientY + touches[1].clientY) / 2) - rect.top,
});
const getTouchDistance = (touches) => Math.hypot(
  touches[1].clientX - touches[0].clientX,
  touches[1].clientY - touches[0].clientY
);

// Chromium canvas limits + smooth-area budget (ported from spikeMetrics).
const MAX_CANVAS_DIM = 16384;
const DESKTOP_MAX_CANVAS_AREA = 80 * 1024 * 1024; // ~80 MP
const MOBILE_MAX_CANVAS_AREA = 3 * 1024 * 1024; // ~12 MiB RGBA per mobile raster buffer
const DESKTOP_MAX_OVERSCAN_PAGES = 3;
// Two, not one. A single overscan page is spent entirely BELOW the visible set
// (recomputeWindow gives it to `beforeCount = floor(budget / 2)` = 0 first), so
// scrolling UP always mounted a page cold at the very instant it came on screen
// — an undrawn white slab on a large drawing, with its annotations still
// floating on top. Measured on the mobile surface over an identical 6 s scripted
// sweep across pages already read: 1 page + no raster cache = 2072 ms blank,
// 1 page + cache = 1643 ms, 2 pages + cache = 0 ms. The extra page costs one
// MOBILE_MAX_CANVAS_AREA-clamped raster (~12 MiB), and the deep-zoom window
// still tops out at three pages.
const MOBILE_MAX_OVERSCAN_PAGES = 2;
// Open (flag 'open-visible-first'): longest wait for an idle moment before
// the next page off screen mounts, and longest wait for the pages on screen
// to show their drawing before any page off screen mounts.
const OPEN_STEP_WAIT_MS = 600;
const OPEN_DRAWN_WAIT_MS = 10_000;
// A finger glide faster than this (px/ms; 40 px a frame at 60 Hz) keeps the
// mounted pages as they are: a page it reaches stays a plain white sheet (no
// drawing, no marks) until the glide slows under it. Mounting a page's
// drawing and marks costs 100-400 ms on a phone CPU for a 150-1,000 mark
// sheet, and the glide is moved by script, so every page that only flew
// past stalled it (2026-11-10: 0.3-1.5 s stalls flinging a 36-sheet set).
// At this speed a phone-width sheet crosses the screen in about 0.1 s, less
// than its mount costs; slower glides mount pages ahead as before, so they are
// ready (or nearly) when the glide stops on them.
const GLIDE_MOUNT_HOLD_SPEED = 2.5;
function resolveLayoutMetrics(isMobileSurface) {
  return isMobileSurface
    ? {
        gap: MOBILE_GAP,
        padX: MOBILE_PAD_X,
        padTop: 0,
        padBottom: 0,
        floorPageWidth: MOBILE_FLOOR_PAGE_WIDTH,
      }
    : {
        gap: GAP,
        padX: PAD,
        padTop: 0,
        padBottom: 0,
        floorPageWidth: null,
      };
}
function getFloorWidthForContainer(containerWidth, metrics) {
  const available = Math.max(1, Number(containerWidth) - metrics.padX * 2);
  return metrics.floorPageWidth ? Math.min(available, metrics.floorPageWidth) : available;
}
// Zoom-out floor: a quarter of fit width, Drawboard's (pdfZoomMath.js). The
// height is no longer part of it; the argument stays for the callers. Callers
// pass the row stack, so a spread view's floor is a quarter of the widest ROW
// (a 5-column Grid fits below a quarter of one page's fit, KAL-707).
function getMinimumScaleForLayout(dims, containerHeight, metrics, containerWidth) {
  return getWidthFitMinimumScale({
    viewportWidth: getFloorWidthForContainer(containerWidth, metrics),
    pageWidths: dims.filter((dim) => !dim.hidden).map((dim) => dim.w),
    absoluteMinimumScale: MIN_SCALE,
    maximumScale: MAX_SCALE,
  });
}

// Zoom-in ceiling (#1718): never exceed the platform ceiling (MAX_SCALE /
// MOBILE_MAX_SCALE) OR Chromium's MAX_CANVAS_DIM rendered page dimension, so
// large architectural drawings stop at a crisp, renderable detail view instead
// of zooming into a blank white void at ~2800%-4000%.
function getMaximumScaleForLayout(dims, isMobileSurface) {
  const visible = (Array.isArray(dims) ? dims : []).filter((dim) => dim && !dim.hidden);
  return getDocumentMaximumScale({
    pageWidths: visible.map((dim) => dim.w),
    pageHeights: visible.map((dim) => dim.h),
    absoluteMaximumScale: isMobileSurface ? MOBILE_MAX_SCALE : MAX_SCALE,
    minimumScale: MIN_SCALE,
    maxRenderedDimensionPx: MAX_CANVAS_DIM,
  });
}

// How many pages off screen keep their pdf.js data (utils/pdfPageCacheTrim.js).
const pageCacheKeep = (isMobileSurface) => (isMobileSurface ? PAGE_CACHE_KEEP_MOBILE : PAGE_CACHE_KEEP_DESKTOP);

// --- rendered-page raster cache (Figma-style: draw once, paint back instantly) -
// When a page scrolls out of the mount window its React component unmounts and the
// canvas is destroyed; scrolling back re-rasterized it from scratch (the visible
// "loading" flash the owner reported). This module-level cache keeps the rendered
// page bitmap so a return visit paints synchronously with no re-raster. The cached
// image is the PDF PAGE ONLY (annotations are a separate SVG overlay, so it never
// goes stale from edits). Keyed by document + page + raster scale + rotation; the
// key already collapses all zoom > BASE_MAX_SCALE to one entry. Bounded by a byte
// ceiling (LRU eviction) so a 36-page file stays fully cached at reading zoom while
// huge files never grow memory without limit.
const PAGE_RASTER_CACHE = new Map(); // key -> { canvas, bytes }
let pageRasterCacheBytes = 0;
const PAGE_RASTER_CACHE_MAX_BYTES = 256 * 1024 * 1024;
// The mobile surface caches too. Its rasters are already area-clamped by
// MOBILE_MAX_CANVAS_AREA (~3 MP => ~12 MiB RGBA each) and the cache key folds
// every zoom above MOBILE_BASE_MAX_SCALE into ONE entry per page, so this
// ceiling holds about four pages: more than the mobile mount window can ever
// contain, and far below the WKWebView budget the area clamp exists to protect.
// Without a cache on mobile, every page that scrolled out of the mount window
// had to re-rasterize from scratch on the way back, leaving the page an undrawn
// white slab for up to seconds on a large drawing while its annotations still
// floated on top — the owner's "elements vanish and come back". Desktop never
// showed it precisely because desktop cached.
const MOBILE_PAGE_RASTER_CACHE_MAX_BYTES = 48 * 1024 * 1024;
function pageRasterCacheMaxBytes(isMobileSurface) {
  return isMobileSurface ? MOBILE_PAGE_RASTER_CACHE_MAX_BYTES : PAGE_RASTER_CACHE_MAX_BYTES;
}
function releaseRasterCanvas(canvas) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}
function pageRasterCacheGet(key) {
  const v = PAGE_RASTER_CACHE.get(key);
  if (v) { PAGE_RASTER_CACHE.delete(key); PAGE_RASTER_CACHE.set(key, v); } // touch = most-recent
  return v ? v.canvas : null;
}
// Owner 2026-10-06 (smooth at every zoom): every bitmap kept for one page,
// at any raster scale, so a zoom change can reuse (or shrink) one instead of
// drawing the page again. `pageId` = `${docKey}:${page view key}:r${rotation}`.
const rasterCacheKey = (pageId, scale) => `${pageId}@${scale.toFixed(5)}`;
function pageRasterCacheCandidates(pageId) {
  const prefix = `${pageId}@`;
  const out = [];
  for (const [key, entry] of PAGE_RASTER_CACHE) {
    if (key.startsWith(prefix) && entry.canvas?.width) out.push({ key, scale: entry.scale, canvas: entry.canvas });
  }
  return out;
}
function pageRasterCacheSet(key, canvas, maxBytes = PAGE_RASTER_CACHE_MAX_BYTES, scale = 0) {
  const bytes = (canvas.width * canvas.height * 4) || 0;
  const existing = PAGE_RASTER_CACHE.get(key);
  if (existing) {
    pageRasterCacheBytes -= existing.bytes;
    PAGE_RASTER_CACHE.delete(key);
    if (existing.canvas !== canvas) releaseRasterCanvas(existing.canvas);
  }
  if (!bytes || bytes > maxBytes) {
    releaseRasterCanvas(canvas);
    return;
  }
  PAGE_RASTER_CACHE.set(key, { canvas, bytes, scale });
  pageRasterCacheBytes += bytes;
  while (pageRasterCacheBytes > maxBytes && PAGE_RASTER_CACHE.size > 0) {
    const oldestKey = PAGE_RASTER_CACHE.keys().next().value;
    const oldest = PAGE_RASTER_CACHE.get(oldestKey);
    PAGE_RASTER_CACHE.delete(oldestKey);
    pageRasterCacheBytes -= oldest.bytes;
    releaseRasterCanvas(oldest.canvas);
  }
}
function pageRasterCacheClearDocument(docKey) {
  const prefix = docKey.endsWith('|') ? docKey : `${docKey}:`;
  for (const [key, entry] of PAGE_RASTER_CACHE.entries()) {
    if (!key.startsWith(prefix)) continue;
    PAGE_RASTER_CACHE.delete(key);
    pageRasterCacheBytes -= entry.bytes;
    releaseRasterCanvas(entry.canvas);
  }
  pageRasterCacheBytes = Math.max(0, pageRasterCacheBytes);
  for (const [key, entry] of PAGE_THUMBS.entries()) {
    if (!key.startsWith(prefix)) continue;
    PAGE_THUMBS.delete(key);
    pageThumbBytesTotal -= entry.bytes;
    releaseRasterCanvas(entry.canvas);
  }
  pageThumbBytesTotal = Math.max(0, pageThumbBytesTotal);
}

function isPdfDocumentProxy(source) {
  return Boolean(source && typeof source.getPage === 'function' && Number.isFinite(source.numPages));
}

// Raster-cache namespace of a document. Keyed by the base PDFDocumentProxy
// object identity (utils/pdfRasterDocKey.js) rather than pdf.js fingerprints[0]
// so distinct open documents with a shared /ID[0] or 1024-byte header never
// collide across tabs, while page views over the same base still share cache.
function rasterDocKey(pdf) {
  // Ignore PDF line weight (utils/pdfLineWeight.js) draws a different bitmap:
  // its own namespace, so the two looks never share a cached page.
  return buildRasterDocKey(pdf, uniformLineWeightKeySuffix());
}

// Owner 2026-10-07 (far zoom: "maybe a more blurry version ... things need to
// load quick and snappy"): one small bitmap per page (utils/pageRasterLod.js
// thumbnails), kept apart from the raster cache so big draws never push them
// out. `pageId` as in the raster cache.
const PAGE_THUMBS = new Map(); // pageId -> { canvas, scale, bytes }
let pageThumbBytesTotal = 0;
const PAGE_THUMBS_MAX_BYTES = 96 * 1024 * 1024;
// Phone: 32 MB keeps a thumbnail of every page of a ~150-page letter-size
// document (a 120-page file at 24 MB left its last 20 pages white for a
// second after a fling at the farthest zoom).
const MOBILE_PAGE_THUMBS_MAX_BYTES = 32 * 1024 * 1024;
const pageThumbsMaxBytes = (isMobileSurface) => (isMobileSurface ? MOBILE_PAGE_THUMBS_MAX_BYTES : PAGE_THUMBS_MAX_BYTES);
function pageThumbGet(pageId) {
  const entry = PAGE_THUMBS.get(pageId);
  return entry?.canvas?.width ? entry : null;
}
// Keep a thumbnail of `src` (drawn at `srcScale`) for this page, unless one
// at least as sharp is already kept. A sharper source is shrunk to the
// thumbnail scale with one image copy.
// Pages waiting for a preview (nothing drawn yet), and listeners for every
// new preview (the device store keeps them: utils/pagePreviewSession.js).
const PAGE_THUMB_WAITERS = new Map(); // pageId -> Set<fn>
const PAGE_THUMB_LISTENERS = new Set(); // fn(pageId, entry, meta)
function waitForPageThumb(pageId, fn) {
  let set = PAGE_THUMB_WAITERS.get(pageId);
  if (!set) { set = new Set(); PAGE_THUMB_WAITERS.set(pageId, set); }
  set.add(fn);
  return () => {
    set.delete(fn);
    if (!set.size && PAGE_THUMB_WAITERS.get(pageId) === set) PAGE_THUMB_WAITERS.delete(pageId);
  };
}
function pageThumbOffer(pageId, src, srcScale, thumbScale, maxBytes, meta = null) {
  if (!src?.width || !(srcScale > 0) || !(thumbScale > 0)) return;
  const existing = PAGE_THUMBS.get(pageId);
  const scale = Math.min(srcScale, thumbScale);
  if (existing && existing.scale >= scale * 0.999) return;
  const k = scale / srcScale;
  const canvas = document.createElement('canvas');
  blitRaster(canvas, src, Math.max(1, Math.floor(src.width * k)), Math.max(1, Math.floor(src.height * k)));
  const bytes = canvas.width * canvas.height * 4;
  if (existing) {
    PAGE_THUMBS.delete(pageId);
    pageThumbBytesTotal -= existing.bytes;
    releaseRasterCanvas(existing.canvas);
  }
  const entry = { canvas, scale, bytes };
  PAGE_THUMBS.set(pageId, entry);
  pageThumbBytesTotal += bytes;
  while (pageThumbBytesTotal > maxBytes && PAGE_THUMBS.size > 1) {
    const oldestKey = PAGE_THUMBS.keys().next().value;
    const oldest = PAGE_THUMBS.get(oldestKey);
    PAGE_THUMBS.delete(oldestKey);
    pageThumbBytesTotal -= oldest.bytes;
    releaseRasterCanvas(oldest.canvas);
  }
  if (PAGE_THUMBS.get(pageId) !== entry) return;
  for (const fn of PAGE_THUMB_LISTENERS) { try { fn(pageId, entry, meta); } catch { /* a listener never breaks a draw */ } }
  const waiting = PAGE_THUMB_WAITERS.get(pageId);
  if (waiting) for (const fn of [...waiting]) { try { fn(); } catch { /* noop */ } }
}

// Normalize the app's documentSource into pdf.js getDocument params. The app
// passes a Uint8Array (PDFViewer setPdfjsDocumentBytes); we also accept
// ArrayBuffer, a data: URI, or a plain URL string for parity. pdf.js neuters
// the buffer it receives, so byte sources are CLONED here.
function buildGetDocumentParams(source, password) {
  if (source == null) return null;
  const base = { isEvalSupported: false, ...pdfjsAssetOptions(pdfjsLib) };
  if (password) base.password = password;
  if (source instanceof Uint8Array) return { ...base, data: source.slice(0) };
  if (source instanceof ArrayBuffer) return { ...base, data: new Uint8Array(source.slice(0)) };
  if (typeof source === 'string') {
    if (source.startsWith('data:')) {
      try {
        const b64 = source.slice(source.indexOf(',') + 1);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        return { ...base, data: bytes };
      } catch {
        return null;
      }
    }
    return { ...base, url: source };
  }
  if (source && typeof source === 'object' && (source.data || source.url)) {
    return { ...base, ...source };
  }
  return null;
}

// --- one mounted page: double-buffered, DPR-correct, cancellable raster -------
// Copy `src` into `dst` at the given size (a straight copy when the sizes
// match, a smooth shrink when smaller).
function blitRaster(dst, src, width = src.width, height = src.height) {
  if (!dst || !src) return;
  if (dst.width !== width) dst.width = width;
  if (dst.height !== height) dst.height = height;
  const ctx = dst.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, width, height);
}

// memo: the viewer re-renders every live-zoom frame; a page whose raster inputs
// did not change must not re-render with it (owner 2026-09-30: smooth pinch).
//
// Owner 2026-10-06 ("the PDF gets a little laggy when it's that zoomed out ...
// the rendering needs to be strategic"): a zoom change no longer redraws every
// page on screen (utils/pageRasterLod.js). Zooming out shrinks the sharper
// bitmap already drawn (one image copy, never a redraw); zooming in shows the
// softer one until the sharp draw lands, and that draw waits for the fingers
// to lift (kind 'sharpen' in pageRasterQueue). A page with nothing to show
// draws at once (kind 'fill'). Every bitmap at rest is one bitmap pixel per
// screen pixel.
// Owner 2026-11-03: a page's PDF drawing and its marks show in the same
// frame, never one without the other. The page div carries
// data-raster-shown from the moment its canvas holds a bitmap of the page
// (set in the same task that copies the bitmap in), and the marks overlay
// stays hidden until then (styles/pageReveal.css).
// The reverse holds too: the drawing stays a blank sheet until the page's
// marks layer has mounted (it sets data-marks-layer; pageReveal.css). Faster
// scrolling let a bitmap reach the screen ~0.1 s before its marks
// (2026-11-09). A page whose layer never mounts shows after MARKS_LAYER_WAIT_MS.
const MARKS_LAYER_WAIT_MS = 500;
function markPageRasterShown(canvas) {
  const pageDiv = canvas?.parentElement;
  if (pageDiv && !pageDiv.hasAttribute('data-raster-shown')) {
    pageDiv.setAttribute('data-raster-shown', 'true');
    if (!pageDiv.hasAttribute('data-marks-layer')) {
      setTimeout(() => {
        if (pageDiv.isConnected && !pageDiv.hasAttribute('data-marks-layer')) pageDiv.setAttribute('data-marks-layer', 'late');
      }, MARKS_LAYER_WAIT_MS);
    }
  }
}

const PdfPageCanvas = memo(function PdfPageCanvas({ pdf, pageIndex, pageW, pageH, renderScale, rotation, onRaster, isMobileSurface, rasterQueue, farDraws }) {
  const canvasRef = useRef(null);
  const dpr = useScreenDensity();
  // Redraw when "Ignore PDF line weight" flips (it changes the cache key too).
  const [uniformLines] = useIgnoreLineWeight();
  const taskRef = useRef(null);
  const genRef = useRef(0);
  // The bitmap on the canvas now: { id, scale } (scale = device px per point).
  const shownRef = useRef(null);
  const baseScaleLimit = isMobileSurface ? MOBILE_BASE_MAX_SCALE : BASE_MAX_SCALE;
  const baseScale = Math.min(renderScale, baseScaleLimit);
  const tiled = renderScale > baseScaleLimit;
  const { want } = resolveWantedRasterScale({
    cssScale: tiled && !isMobileSurface ? Math.min(baseScale, DESKTOP_TILED_BACKDROP_SCALE) : baseScale,
    dpr,
    pageW,
    pageH,
    maxArea: isMobileSurface ? MOBILE_MAX_CANVAS_AREA : DESKTOP_MAX_CANVAS_AREA,
    maxDim: MAX_CANVAS_DIM,
  });

  // useLayoutEffect, not useEffect: a mounting <canvas> is 300x150 and empty
  // until something draws into it, and a plain effect runs AFTER the browser has
  // already painted that empty default. During a fast scroll, pages mount and
  // unmount every few frames, so that one post-paint frame was a white flash on
  // every single page — even on a cache hit, where the bitmap was sitting right
  // there. Blitting before paint removes the flash entirely. Only the cache-hit
  // branch below is synchronous; the raster path still returns immediately into
  // an async task, so this costs nothing when there is nothing to blit.
  useLayoutEffect(() => {
    let cancelled = false;
    const myGen = ++genRef.current;
    const done = () => { cancelled = true; };
    const c = canvasRef.current;
    const docKey = rasterDocKey(pdf);
    const pageId = `${docKey}:${pageViewKey(pdf, pageIndex)}:r${rotation}`;
    const maxBytes = pageRasterCacheMaxBytes(isMobileSurface);
    const shown = shownRef.current?.id === pageId ? shownRef.current : null;

    // The bitmap on screen is right for this zoom: nothing to do.
    if (shown && classifyRaster(shown.scale, want) === 'sharp') return done;

    // Already drawn this page at a usable scale (this zoom, a sharper one, or
    // a softer one)? Paint it back instantly: no re-raster, no "loading"
    // flash on scroll-return.
    const candidates = pageRasterCacheCandidates(pageId);
    if (shown && c?.width) candidates.push({ scale: shown.scale, canvas: c, onCanvas: true });
    const thumb = pageThumbGet(pageId);
    if (thumb) candidates.push({ scale: thumb.scale, canvas: thumb.canvas });
    const pick = pickRasterSource(candidates, want);
    const touch = (use) => { if (use.key) pageRasterCacheGet(use.key); };
    if (pick.action === 'keep') {
      if (!pick.use.onCanvas) {
        touch(pick.use);
        blitRaster(c, pick.use.canvas);
        shownRef.current = { id: pageId, scale: pick.use.scale };
      }
      markPageRasterShown(c);
      return done;
    }
    if (pick.action === 'shrink') {
      // Sharper than needed (zoomed out): one smooth image copy down to the
      // exact size a fresh draw would have, instead of a redraw. Not cached:
      // the sharper original stays the cache's copy of this page.
      const quarter = ((rotation % 180) + 180) % 180 !== 0;
      const width = Math.max(1, Math.floor((quarter ? pageH : pageW) * want));
      const height = Math.max(1, Math.floor((quarter ? pageW : pageH) * want));
      if (pick.use.onCanvas) {
        const copy = document.createElement('canvas');
        blitRaster(copy, c);
        blitRaster(c, copy, width, height);
        releaseRasterCanvas(copy);
      } else {
        touch(pick.use);
        blitRaster(c, pick.use.canvas, width, height);
      }
      shownRef.current = { id: pageId, scale: want };
      markPageRasterShown(c);
      return done;
    }
    if (pick.action === 'placeholder' && !pick.use.onCanvas) {
      touch(pick.use);
      blitRaster(c, pick.use.canvas);
      shownRef.current = { id: pageId, scale: pick.use.scale };
      markPageRasterShown(c);
    }
    // Nothing to show yet: show the page's preview the moment one arrives
    // (the device store or the preview worker), until the draw below lands.
    let stopWaiting = null;
    if (shownRef.current?.id !== pageId) {
      stopWaiting = waitForPageThumb(pageId, () => {
        if (cancelled || myGen !== genRef.current || shownRef.current?.id === pageId) return;
        const preview = pageThumbGet(pageId);
        const canvas = canvasRef.current;
        if (!preview || !canvas) return;
        blitRaster(canvas, preview.canvas);
        shownRef.current = { id: pageId, scale: preview.scale };
        markPageRasterShown(canvas);
      });
    }
    if (shownRef.current?.id !== pageId) {
      // A page the user just rotated: turn its upright bitmap now, so the page
      // shows rotated in the same frame; the sharp raster replaces it below.
      const upright = pageViewUprightKey(pdf, pageIndex);
      const uprightCanvas = upright
        ? pickRasterSource(pageRasterCacheCandidates(`${docKey}:${upright.key}:r${rotation}`), want).use?.canvas
        : null;
      if (uprightCanvas && c) {
        const quarter = upright.rotation % 180 !== 0;
        c.width = quarter ? uprightCanvas.height : uprightCanvas.width;
        c.height = quarter ? uprightCanvas.width : uprightCanvas.height;
        const turnCtx = c.getContext('2d', { alpha: false });
        turnCtx.save();
        turnCtx.translate(c.width / 2, c.height / 2);
        turnCtx.rotate((upright.rotation * Math.PI) / 180);
        turnCtx.drawImage(uprightCanvas, -uprightCanvas.width / 2, -uprightCanvas.height / 2);
        turnCtx.restore();
        markPageRasterShown(c);
      }
    }
    // A page already showing something only needs sharpening, which waits for
    // a gesture to end; a page showing nothing draws at once.
    const kind = shownRef.current?.id === pageId ? 'sharpen' : 'fill';

    // Owner 2026-10-04: pages draw one at a time, the page on screen first
    // (utils/pageRasterQueue.js). Every mounted page used to start at once,
    // so the page in view shared the CPU with its neighbours and a lighter
    // page 2 often finished before page 1.
    let turn = null;
    let farDraw = null;
    // Far out, the page drawing workers draw it (utils/pageDrawPool.js), so a
    // whole set on screen at once never holds up this thread. True once the
    // page is dealt with; false leaves it to the draw below.
    const drawFar = async () => {
      const scale = farRasterScale(pageW, pageH, want, dpr);
      if (!scale || !farDraws?.canDraw(pdf, pageIndex)) return false;
      const t0 = performance.now();
      const thumbScale = thumbRasterScale(pageW, pageH);
      farDraw = farDraws.draw(pdf, pageIndex, { scale, rotation, kind, uniform: isIgnoreLineWeightOn() });
      const result = await farDraw.promise;
      const stale = () => cancelled || myGen !== genRef.current;
      if (!result) return stale();
      const drawn = document.createElement('canvas');
      blitRaster(drawn, result.bitmap);
      pageThumbOffer(pageId, drawn, scale, thumbScale, pageThumbsMaxBytes(isMobileSurface));
      // Kept even when the zoom has moved on: the next one shrinks it.
      pageRasterCacheSet(rasterCacheKey(pageId, scale), drawn, maxBytes, scale);
      // A page that shows something already sharpens once the gesture is over,
      // like every other draw.
      if (kind === 'sharpen' && rasterQueue && !stale()) {
        turn = rasterQueue.request(pageIndex, { kind });
        await turn.ready;
      }
      const canvas = canvasRef.current;
      if (stale() || !canvas) { turn?.release(); return true; }
      const quarter = ((rotation % 180) + 180) % 180 !== 0;
      if (drawn.width) {
        blitRaster(
          canvas,
          drawn,
          Math.max(1, Math.floor((quarter ? pageH : pageW) * want)),
          Math.max(1, Math.floor((quarter ? pageW : pageH) * want)),
        );
        shownRef.current = { id: pageId, scale: want };
        markPageRasterShown(canvas);
        onRaster?.(pageIndex, { ms: Math.round(performance.now() - t0), clamped: tiled });
      }
      turn?.release();
      return Boolean(drawn.width);
    };
    (async () => {
      let target = null;
      let targetRetained = false;
      try {
        if (await drawFar()) return;
        const page = await pdf.getPage(pageIndex + 1);
        const marksInThePage = await pageRenderOptions(page);
        if (cancelled || myGen !== genRef.current) return;
        // Far out a page draws at no less than its thumbnail scale (the cost
        // is the same at any size) and is shrunk to fit: the bitmap kept is
        // then a usable stand-in when zooming back in.
        const thumbScale = thumbRasterScale(pageW, pageH);
        const drawScale = Math.max(want, thumbScale);
        const viewport = page.getViewport({ scale: drawScale, rotation: page.rotate + rotation });

        let t0 = 0;
        for (;;) {
          turn = rasterQueue
            ? rasterQueue.request(pageIndex, {
              kind,
              // A page on screen asked for the turn: stop this off-screen draw;
              // the loop below asks again and starts over later.
              onPreempt: () => { try { taskRef.current?.cancel(); } catch { /* noop */ } },
            })
            : null;
          if (turn) await turn.ready;
          if (cancelled || myGen !== genRef.current) return;
          // A page on screen took the turn before this draw began: give it
          // way now (there is no task yet for onPreempt to stop) and ask again.
          if (turn && !turn.claim()) { turn.release(); continue; }

          // Keep the previous bitmap visible until the replacement is complete.
          // Mobile uses a lower raster ceiling and releases this staging canvas
          // immediately after the atomic copy, avoiding both blank frames and
          // unbounded WKWebView memory spikes during rapid pinch gestures.
          target = document.createElement('canvas');
          if (!target) return;
          target.width = Math.max(1, Math.floor(viewport.width));
          target.height = Math.max(1, Math.floor(viewport.height));
          const ctx = target.getContext('2d', { alpha: false });
          if (isIgnoreLineWeightOn()) applyUniformLineWeight(ctx);

          if (taskRef.current) { try { taskRef.current.cancel(); } catch { /* noop */ } }
          t0 = performance.now();
          // Draw the PAGE ONLY — do not bake annotation appearance into the raster.
          // The app reconstructs imported markups as its own editable SVG objects
          // (matching the Pdfjs path, which hides the engine's native markup
          // layer); baking here would double them and make erase leave baked pixels.
          // What nobody else draws (a digital signature) comes with the page.
          const task = page.render({ canvasContext: ctx, viewport, ...marksInThePage });
          // Each slice of the draw goes through the turn: a sharpen draw pauses
          // while a gesture is moving the page and resumes after it.
          const myTurn = turn;
          task.onContinue = (resume) => (myTurn ? myTurn.continue(resume) : requestAnimationFrame(resume));
          taskRef.current = task;
          try {
            await task.promise;
          } catch (e) {
            if (e?.name === 'RenderingCancelledException') {
              const preempted = Boolean(turn?.preempted);
              turn?.release();
              releaseRasterCanvas(target);
              target = null;
              if (preempted && !cancelled && myGen === genRef.current) continue;
              return;
            }
            throw e;
          }
          break;
        }
        turn?.release();
        if (cancelled || myGen !== genRef.current) return;

        const canvas = canvasRef.current;
        if (!canvas) return;
        if (drawScale > want * 1.001) {
          const quarter = ((rotation % 180) + 180) % 180 !== 0;
          blitRaster(
            canvas,
            target,
            Math.max(1, Math.floor((quarter ? pageH : pageW) * want)),
            Math.max(1, Math.floor((quarter ? pageW : pageH) * want)),
          );
        } else {
          blitRaster(canvas, target);
        }
        shownRef.current = { id: pageId, scale: want };
        markPageRasterShown(canvas);
        // Keep the rendered bitmap so a scroll-return repaints instantly on
        // EVERY surface. Mobile used to release it here, which is why a page
        // leaving the mount window came back as an undrawn white canvas; the
        // byte ceiling is surface-aware instead.
        pageThumbOffer(pageId, target, drawScale, thumbScale, pageThumbsMaxBytes(isMobileSurface));
        pageRasterCacheSet(rasterCacheKey(pageId, drawScale), target, maxBytes, drawScale);
        targetRetained = true;
        // Let pdf.js forget pages drawn long ago (utils/pdfPageCacheTrim.js).
        notePageDrawn(pdf, pageIndex, pageCacheKeep(isMobileSurface));
        onRaster?.(pageIndex, { ms: Math.round(performance.now() - t0), clamped: tiled });
      } catch (error) {
        postNativePdfDiagnostic('raster-error', {
          name: error?.name || 'Error',
          message: String(error?.message || 'PDF raster failed').slice(0, 180),
          page: pageIndex + 1,
        });
        /* a page may unmount mid-render; never throw out of the engine */
        // A page that cannot be drawn still shows its marks.
        if (!cancelled) markPageRasterShown(canvasRef.current);
      } finally {
        turn?.release();
        if (target && !targetRetained) releaseRasterCanvas(target);
      }
    })();
    return () => {
      cancelled = true;
      farDraw?.cancel();
      stopWaiting?.();
      if (taskRef.current) { try { taskRef.current.cancel(); } catch { /* noop */ } }
      turn?.release();
    };
  }, [pdf, pageIndex, pageW, pageH, want, dpr, rotation, tiled, onRaster, isMobileSurface, rasterQueue, farDraws, uniformLines]);

  // Hand the page bitmap back when the page leaves the mount window. React
  // clears canvasRef BEFORE this cleanup runs, so the element is captured at
  // mount: reading canvasRef.current here released nothing, and every page
  // that scrolled away kept its full bitmap until a garbage collection (iOS
  // collects canvases late and caps their total memory). Crash hunt 2026-10-07.
  useEffect(() => {
    const el = canvasRef.current;
    const pageDiv = el?.parentElement || null;
    return () => {
      releaseRasterCanvas(el);
      // Development's StrictMode runs this once on a page that stays mounted:
      // forget the bitmap too, or the page keeps an empty (black) canvas.
      shownRef.current = null;
      // Unmounted (left the mount window): the page shows its blank sheet
      // again, so its marks wait for the next bitmap too.
      pageDiv?.removeAttribute('data-raster-shown');
      if (pageDiv?.getAttribute('data-marks-layer') === 'late') pageDiv.removeAttribute('data-marks-layer');
    };
  }, []);
  // A page on screen keeps its pdf.js data (utils/pdfPageCacheTrim.js).
  useEffect(() => {
    pageMounted(pdf, pageIndex);
    return () => pageUnmounted(pdf, pageIndex, pageCacheKeep(isMobileSurface));
  }, [pdf, pageIndex, isMobileSurface]);

  return (
    // The class names this canvas as the page surface for the shared page
    // probes (viewerShared hasPdfjsPdfSurface, measurePdfjsPageScale, hit
    // tests). Without it the surface probe, run for every mounted page on
    // every viewer render, searched every annotation node of the page and
    // never found one (owner 2026-10-06, smooth zoom on marked drawings).
    <canvas
      ref={canvasRef}
      className="survey-pdfjs-page-canvas"
      style={{ display: 'block', width: '100%', height: '100%', background: '#fff', boxShadow: 'var(--page-shadow, 0 2px 14px rgba(0,0,0,0.45))' }}
    />
  );
});

// Write the tile's box straight to the DOM in the SAME synchronous block that
// copies the new bitmap in. React commits state a frame or more later, and a
// paint landing in between would stretch the fresh bitmap across the previous
// box. The values written here are exactly what the next React render writes,
// so the two can never disagree.
function applyDetailTileStyle(canvas, box, atScale, atRotation) {
  if (!canvas) return;
  const next = resolveDetailTileStyle(box, atScale, atRotation);
  canvas.style.left = `${next.left}px`;
  canvas.style.top = `${next.top}px`;
  canvas.style.width = `${next.width}px`;
  canvas.style.height = `${next.height}px`;
  canvas.style.display = next.display;
}

// --- deep-zoom detail tile: crisp visible slice over the soft base -----------
// UX (owner 2026-09-30: phone pinch as smooth as desktop). The live zoom comes
// through a ref (`liveZoomRef`, the value the viewer last rendered), so the
// render callback — and the scroll / pan listeners keyed on it — stay put for
// the whole gesture instead of re-subscribing on every page every frame.
// `liveZoomSignal` is what re-runs the scheduling effect: the live zoom itself
// on desktop (progressive sharpening during a wheel zoom), but only
// pinch-live / idle on the phone, where no tile raster runs while the fingers
// are down — each one competed with touchmove on the main thread. The tile
// re-sharpens once, on release.
const DetailTile = memo(function DetailTile({ pdf, pageIndex, scale, rotation, liveZoomRef, liveZoomSignal, interactionRef, glideSettlingRef, scrollerRef, isMobileSurface }) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const taskRef = useRef(null);
  const genRef = useRef(0);
  const progressiveTimerRef = useRef(0);
  const latestRenderRef = useRef(null);
  const lastSharpAtRef = useRef(0);
  const lastRenderStartedAtRef = useRef(0);
  const wasLiveZoomRef = useRef(1);
  // Owner 2026-10-07 (desktop wheel-zoom spikes): one staging canvas per tile,
  // reused by every render. A new full-viewport canvas per render (~18 MB on a
  // 2x desktop screen, several per second while a wheel zoom sharpens) was the
  // main source of the long garbage-collection pauses during and after a zoom.
  const offRef = useRef(null);
  // The generation of the render drawing into it now (0: none).
  const renderingRef = useRef(0);
  const [tile, setTile] = useState(null);
  const dpr = useScreenDensity();
  // A new render callback when "Ignore PDF line weight" flips redraws the tile.
  const [uniformLines] = useIgnoreLineWeight();

  // Retire the tile: hide it and hand its backing store back. Used only where no
  // tile should be visible at all.
  const dropTile = useCallback(() => {
    // And give up a draw still under way: one begun in the middle of a zoom out
    // landed after this at the old zoom's size, and widened the scroller
    // (Safari kept a side bar half as long as it should be).
    genRef.current += 1;
    if (taskRef.current) { try { taskRef.current.cancel(); } catch { /* settled */ } }
    taskRef.current = null;
    // Hide it in the same frame: an opaque (alpha:false) canvas whose backing
    // store was just released paints as a BLACK box until React re-renders
    // with display:none — seen right after a pinch commit on the phone.
    if (canvasRef.current) canvasRef.current.style.display = 'none';
    releaseRasterCanvas(canvasRef.current);
    if (!renderingRef.current) releaseRasterCanvas(offRef.current);
    setTile(null);
  }, []);

  const tilePageIdentity = pdf ? `${rasterDocBasePrefix(pdf)}:${pageViewKey(pdf, pageIndex)}` : '';
  const prevTilePageIdentityRef = useRef(tilePageIdentity);
  useLayoutEffect(() => {
    if (prevTilePageIdentityRef.current === tilePageIdentity) return;
    prevTilePageIdentityRef.current = tilePageIdentity;
    dropTile();
  }, [tilePageIdentity, dropTile]);

  const render = useCallback(async () => {
    const host = hostRef.current;
    const scroller = scrollerRef.current;
    const canvas = canvasRef.current;
    if (!host || !scroller || !canvas || !pdf) return;
    const liveZoom = liveZoomRef.current;
    // Zoom-out already has more source detail than the destination needs.
    // Rendering another temporary tile here only duplicates large canvases
    // during the exact slow-pinch path that is tightest on iPhone memory.
    // Skip the RENDER — but keep whatever tile is already on screen. Dropping it
    // was pure loss: the held bitmap is only ever downscaled while the fingers
    // pinch out, so it stays sharper than the base canvas and costs not one byte
    // more than it already occupied.
    if (isMobileSurface && liveZoom < 1) return;
    // Ordinary one-finger panning waits until momentum slows down (a finger
    // glide under GLIDE_SHARPEN_SPEED may draw). A pinch is
    // different: periodically refresh the visible tile while fingers remain
    // down so a slow deep zoom does not stay blurry until release.
    if (interactionRef?.current && !glideSettlingRef?.current && liveZoom === 1) return;
    const baseScaleLimit = isMobileSurface ? MOBILE_BASE_MAX_SCALE : BASE_MAX_SCALE;
    const targetScale = scale * liveZoom;
    // Below the base-canvas ceiling the base is already sharp enough, so there is
    // no tile to keep: drop it AND free its bitmap. Releasing is right wherever a
    // tile is deliberately retired — it is only the gesture boundary, where the
    // tile stays on screen, that must hold on to it.
    if (targetScale <= baseScaleLimit) { dropTile(); return; }
    lastRenderStartedAtRef.current = performance.now();

    const hr = host.getBoundingClientRect();
    // A zoom-limit ease (or an edge spring) draws the pages under a transform
    // the box math below does not know about: the tile would be drawn for the
    // wrong part of the page, and nothing redrew it once the ease ended, so a
    // spring-back from past the maximum zoom left the view on the blurry base
    // (owner 2026-11-10). Wait: ELASTIC_SETTLED_EVENT draws it when it ends.
    const laidOutWidth = host.offsetWidth;
    if (laidOutWidth > 0 && Math.abs(hr.width / (laidOutWidth * liveZoom) - 1) > 0.002) return;
    const sr = scroller.getBoundingClientRect();
    const vx = Math.max(0, sr.left - hr.left);
    const vy = Math.max(0, sr.top - hr.top);
    const vw = Math.min(hr.width, sr.right - hr.left) - vx;
    const vh = Math.min(hr.height, sr.bottom - hr.top) - vy;
    if (vw <= 1 || vh <= 1) { dropTile(); return; }

    const myGen = ++genRef.current;
    let off = null;
    try {
      const page = await pdf.getPage(pageIndex + 1);
      const marksInThePage = await pageRenderOptions(page);
      if (myGen !== genRef.current) return;
      const viewport = page.getViewport({ scale: targetScale, rotation: page.rotate + rotation });
      const cw = Math.max(1, Math.round(vw * dpr));
      const ch = Math.max(1, Math.round(vh * dpr));
      // Stop the previous draw first: it may be drawing into the same staging
      // canvas (pdf.js refuses a canvas still in use).
      if (taskRef.current) { try { taskRef.current.cancel(); } catch { /* noop */ } }
      off = offRef.current || (offRef.current = document.createElement('canvas'));
      if (off.width !== cw) off.width = cw;
      if (off.height !== ch) off.height = ch;
      const ctx = off.getContext('2d', { alpha: false });
      if (isIgnoreLineWeightOn()) applyUniformLineWeight(ctx);
      renderingRef.current = myGen;
      const transform = [dpr, 0, 0, dpr, -vx * dpr, -vy * dpr];
      // Page only, no baked annotation appearance — see PdfPageCanvas note.
      const task = page.render({ canvasContext: ctx, viewport, transform, ...marksInThePage });
      task.onContinue = (resume) => requestAnimationFrame(resume);
      taskRef.current = task;
      try { await task.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') return; throw e; }
      if (myGen !== genRef.current) return;
      const c = canvasRef.current;
      if (!c) return;
      // Page-unit box: independent of both `scale` and `liveZoom`, so this very
      // bitmap stays on the same page region through the rest of the gesture AND
      // through the commit that ends it (where scale becomes scale * liveZoom,
      // the exact resolution this tile was rasterized at).
      const nextTile = computeDetailTileBox({ vx, vy, vw, vh, scale, liveZoom, rotation });
      // Same size: keep the backing store (the copy below covers all of it).
      if (c.width !== cw) c.width = cw;
      if (c.height !== ch) c.height = ch;
      c.getContext('2d', { alpha: false }).drawImage(off, 0, 0);
      applyDetailTileStyle(c, nextTile, scale, rotation);
      lastSharpAtRef.current = performance.now();
      setTile(nextTile);
    } catch {
      /* never throw out of the engine */
    } finally {
      // The staging canvas is kept for the next render (offRef); the phone,
      // tight on memory, hands it back once nothing newer is drawing.
      if (off && renderingRef.current === myGen) {
        renderingRef.current = 0;
        if (isMobileSurface) releaseRasterCanvas(off);
      }
    }
  }, [pdf, pageIndex, scale, rotation, liveZoomRef, interactionRef, glideSettlingRef, scrollerRef, isMobileSurface, dropTile, uniformLines, dpr]);

  latestRenderRef.current = render;
  useEffect(() => {
    const liveZoom = liveZoomRef.current;
    const enteringLiveZoom = liveZoom !== 1 && wasLiveZoomRef.current === 1;
    wasLiveZoomRef.current = liveZoom;
    if (isMobileSurface && liveZoom !== 1) {
      // Same contract as above: no new raster while a touch pinch is live
      // (pinch-out is also the memory-tightest path), and the in-flight one is
      // abandoned. The visible tile is NOT destroyed — that is what made a
      // pinch-out go soft for the whole gesture.
      if (progressiveTimerRef.current) clearTimeout(progressiveTimerRef.current);
      progressiveTimerRef.current = 0;
      genRef.current += 1;
      if (taskRef.current) { try { taskRef.current.cancel(); } catch { /* settled */ } }
      taskRef.current = null;
      return;
    }
    if (enteringLiveZoom) {
      // Abandon the in-flight raster (its slice is already out of date), but KEEP
      // the tile that is currently on screen. Releasing it here is what produced
      // the sharp -> blurry -> sharp pop on the first frame of every pinch: the
      // crisp layer was destroyed before a replacement existed, dropping the view
      // onto the intentionally soft base canvas. A held tile is always at least as
      // sharp as that base (see pdfDetailTileGeometry), so holding is never worse.
      genRef.current += 1;
      if (taskRef.current) { try { taskRef.current.cancel(); } catch { /* settled */ } }
    }
    if (liveZoom === 1) {
      if (progressiveTimerRef.current) clearTimeout(progressiveTimerRef.current);
      progressiveTimerRef.current = 0;
      void render();
      return;
    }
    // Owner 2026-10-07 (desktop wheel-zoom spikes): a sharpening draw already
    // under way is left to land (its box is in page units, so it is in the
    // right place and sharper than the base) instead of being restarted every
    // 240 ms; on a heavy drawing the restarts meant no draw ever finished
    // while the wheel turned, only their cost.
    const drawing = () => renderingRef.current !== 0
      && performance.now() - lastRenderStartedAtRef.current < 1000;
    const elapsed = performance.now() - Math.max(lastSharpAtRef.current, lastRenderStartedAtRef.current);
    if (elapsed >= 240 && !drawing()) {
      void render();
      return;
    }
    if (!progressiveTimerRef.current) {
      const tick = () => {
        progressiveTimerRef.current = 0;
        if (drawing()) { progressiveTimerRef.current = window.setTimeout(tick, 60); return; }
        void latestRenderRef.current?.();
      };
      progressiveTimerRef.current = window.setTimeout(tick, Math.max(16, 240 - elapsed));
    }
  }, [liveZoomSignal, liveZoomRef, isMobileSurface, render]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    let t;
    const onScroll = () => {
      if (interactionRef?.current) return;
      clearTimeout(t);
      t = setTimeout(() => render(), 70);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => { scroller.removeEventListener('scroll', onScroll); clearTimeout(t); };
  }, [render, scrollerRef, interactionRef]);

  useEffect(() => {
    const onPanStart = () => {
      if (!taskRef.current) return;
      try { taskRef.current.cancel(); } catch { /* already settled */ }
    };
    const onPanEnd = () => render();
    window.addEventListener(PAN_START_EVENT, onPanStart);
    window.addEventListener(PAN_END_EVENT, onPanEnd);
    window.addEventListener(GLIDE_SETTLING_EVENT, onPanEnd);
    window.addEventListener(ELASTIC_SETTLED_EVENT, onPanEnd);
    return () => {
      window.removeEventListener(PAN_START_EVENT, onPanStart);
      window.removeEventListener(PAN_END_EVENT, onPanEnd);
      window.removeEventListener(GLIDE_SETTLING_EVENT, onPanEnd);
      window.removeEventListener(ELASTIC_SETTLED_EVENT, onPanEnd);
    };
  }, [render]);

  useEffect(() => {
    // Captured at mount: React clears canvasRef before this cleanup runs
    // (see PdfPageCanvas).
    const el = canvasRef.current;
    return () => {
      if (progressiveTimerRef.current) clearTimeout(progressiveTimerRef.current);
      if (taskRef.current) { try { taskRef.current.cancel(); } catch { /* noop */ } }
      releaseRasterCanvas(el);
      releaseRasterCanvas(offRef.current);
    };
  }, []);

  // No staleness cutoff. The old gate hid the tile whenever liveZoom drifted
  // ~22% from capture — which a commit (liveZoom snapping back to 1) always
  // trips — so the crisp layer vanished at the end of every gesture. The box is
  // now in page units, so it stays geometrically correct at any scale/zoom, and
  // it is provably never blurrier than the base canvas underneath it.
  const tileStyle = resolveDetailTileStyle(tile, scale, rotation);

  return (
    <div ref={hostRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <canvas
        ref={canvasRef}
        className="survey-pdfjs-detail-tile"
        style={{ position: 'absolute', left: tileStyle.left, top: tileStyle.top, width: tileStyle.width, height: tileStyle.height, display: tileStyle.display }}
      />
    </div>
  );
});

// Where a side panel will sit once its slide ends: its box without the
// translate its open/close keyframes are moving it by. The Survey panel slides
// in from under its rail; measuring it mid-slide (or only at animationend)
// made the page wait for the panel and then glide, instead of moving with it
// (owner 2026-12-02: "nothing should get pushed or shoved abruptly").
function occluderRestingRect(node) {
  const rect = node.getBoundingClientRect();
  let dx = 0;
  try {
    const transform = getComputedStyle(node).transform;
    if (transform && transform !== 'none' && typeof DOMMatrixReadOnly === 'function') {
      dx = new DOMMatrixReadOnly(transform).e || 0;
    }
  } catch { dx = 0; }
  if (!dx) return rect;
  return { left: rect.left - dx, right: rect.right - dx, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
}

// A frame later than this counts as a stall for a stallSafe elastic glide.
const ELASTIC_STALL_MS = 50;
const FRAME_MS = 1000 / 60;

// The Survey panel's own slide on the right (SurveySpacesRail: surveyRailExpand
// / surveyRailCollapse, set inline on #survey-rail-panel). A band re-fit and
// the centring glide ride it the way they ride the Pages panel's slide (the
// stable polish pass, Dec 8: the page re-fit trailed the Survey panel by
// about 380 ms).
const RIGHT_PANEL_SLIDES = new Set(['surveyRailExpand', 'surveyRailCollapse']);
function rightPanelSlide(nodes) {
  for (const node of nodes) {
    const slide = node?.getAnimations?.().find(
      (animation) => RIGHT_PANEL_SLIDES.has(animation.animationName) && animation.playState !== 'finished',
    );
    if (slide) return slide;
  }
  return undefined;
}
const VIEWPORT_SCROLLBAR_SIZE = 12;
const VIEWPORT_SCROLLBAR_FADE_MS = 200;
const VIEWPORT_SCROLLBAR_HOLD_MS = 700;

// `onScrollbarGrab` stops any in-flight pan glide. These rails live OUTSIDE the
// scroller, so the scroller's own pointer/wheel listeners never see them: a
// thumb drag or a rail wheel would otherwise write scrollTop every pointermove
// while a coast wrote it every frame, and the two would fight each other.
function ViewportScrollbars({
  scrollerRef, previewMetrics, contentKey = null, disabled = false, onScrollbarGrab, isBandMotionActive,
}) {
  const scrollbarGrabRef = useRef(onScrollbarGrab);
  scrollbarGrabRef.current = onScrollbarGrab;
  const takeScrollerFromGlide = useCallback(() => { scrollbarGrabRef.current?.(); }, []);
  const [visible, setVisible] = useState(false);
  const [painted, setPainted] = useState(false);
  const visibleRef = useRef(false);
  // Mirrors painted, set beside every setPainted, so a scroll event while the
  // rails already show sets nothing (KAL-371: those no-op sets added renders
  // to a fast scroll's chain, up to React's update-depth error).
  const paintedRef = useRef(false);
  const paintedTimerRef = useRef(null);
  const [hoveredAxis, setHoveredAxis] = useState(null);
  const [measuredMetrics, setMeasuredMetrics] = useState({});
  const fadeTimerRef = useRef(null);
  const hoveredAxisRef = useRef(null);
  const frameRef = useRef(0);
  const dragRef = useRef(null);
  const horizontalRailRef = useRef(null);
  const verticalRailRef = useRef(null);
  const horizontalThumbRef = useRef(null);
  const verticalThumbRef = useRef(null);

  // UX: page-fit layout can change content without resizing the scroller itself.
  // Reconcile after a layout commit that changed the content's size (zoom,
  // page list, live zoom), before paint, so fitting axes unmount at once.
  // Not after every commit: reading the scroll size forces a layout, and a
  // scroll commits on every page it mounts (36-sheet set, 2026-11-09: ~350 ms
  // of forced layout per 3 s of scrolling). Scrolling itself is measured in
  // the scroll handler's frame; a box resize by the ResizeObserver below.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || disabled) return;
    const metrics = {
      viewportWidth: scroller.clientWidth, viewportHeight: scroller.clientHeight,
      contentWidth: scroller.scrollWidth, contentHeight: scroller.scrollHeight,
      scrollLeft: scroller.scrollLeft, scrollTop: scroller.scrollTop,
    };
    setMeasuredMetrics(previous => Object.keys(metrics).every(key => previous[key] === metrics[key]) ? previous : metrics);
  }, [contentKey, disabled, scrollerRef]);

  const requestFrame = useCallback(() => {
    if (frameRef.current) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const scroller = scrollerRef.current;
      if (scroller) setMeasuredMetrics({
        viewportWidth: scroller.clientWidth, viewportHeight: scroller.clientHeight,
        contentWidth: scroller.scrollWidth, contentHeight: scroller.scrollHeight,
        scrollLeft: scroller.scrollLeft, scrollTop: scroller.scrollTop,
      });
    });
  }, [scrollerRef]);

  const showThenFade = useCallback(() => {
    // UX: layout can emit scroll events while a fitting page settles; never reveal stale rails.
    const scroller = scrollerRef.current;
    if (!scroller || Math.max(scroller.scrollWidth - scroller.clientWidth, scroller.scrollHeight - scroller.clientHeight) <= 0) return;
    const wasVisible = visibleRef.current;
    visibleRef.current = true;
    if (!wasVisible) setVisible(true);
    if (!paintedRef.current) {
      paintedRef.current = true;
      setPainted(true);
    }
    if (paintedTimerRef.current) clearTimeout(paintedTimerRef.current);
    const finishPaint = () => {
      paintedTimerRef.current = null;
      if (visibleRef.current) return;
      // A delayed render can finish the CSS fade after the timer deadline.
      const rails = [verticalRailRef.current, horizontalRailRef.current].filter(Boolean);
      if (rails.some(rail => Number(getComputedStyle(rail).opacity) > 0)) {
        paintedTimerRef.current = setTimeout(finishPaint, 16);
        return;
      }
      paintedRef.current = false;
      setPainted(false);
    };
    paintedTimerRef.current = setTimeout(finishPaint, VIEWPORT_SCROLLBAR_HOLD_MS + VIEWPORT_SCROLLBAR_FADE_MS);
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = setTimeout(() => {
      fadeTimerRef.current = null;
      if (!dragRef.current && !hoveredAxisRef.current) {
        visibleRef.current = false;
        setVisible(false);
      }
    }, VIEWPORT_SCROLLBAR_HOLD_MS);
  }, [scrollerRef]);

  const forwardRailWheel = useCallback((event) => {
    const scrollerNode = scrollerRef.current;
    if (!scrollerNode) return;
    event.preventDefault();
    event.stopPropagation();
    // The rail sits outside the scroller, so its onWheelStopGlide never fires.
    takeScrollerFromGlide();
    if (event.ctrlKey || event.metaKey) {
      scrollerNode.dispatchEvent(new WheelEvent('wheel', {
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaZ: event.deltaZ,
        deltaMode: event.deltaMode,
        clientX: event.clientX,
        clientY: event.clientY,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        bubbles: true,
        cancelable: true,
      }));
      return;
    }
    let deltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, scrollerNode.clientWidth);
    let deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, scrollerNode.clientHeight);
    if (event.shiftKey && deltaX === 0) {
      deltaX = deltaY;
      deltaY = 0;
    }
    scrollerNode.scrollLeft += deltaX;
    scrollerNode.scrollTop += deltaY;
    showThenFade();
    requestFrame();
  }, [requestFrame, scrollerRef, showThenFade, takeScrollerFromGlide]);

  // Hover can hold a rail already shown by scroll/zoom; hidden rails never
  // wake just because a page tool moves near the viewport edge.
  const hoverRail = (axis) => {
    hoveredAxisRef.current = axis;
    setHoveredAxis(axis);
    showThenFade();
  };


  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || disabled) return undefined;
    const onScroll = () => {
      // A side panel's open/close moves the page; that is not a scroll the
      // user made, so the rails stay hidden (utils/viewerMotion.js).
      requestFrame();
      // A busy render can outlast the timed hold before the glide paints.
      if (isBandMotionActive()) return;
      if (!isLayoutMotionQuiet()) showThenFade();
    };
    // Rails already up when a panel starts moving the page fade out for the
    // motion, unless the person is holding or pointing at one.
    const onLayoutMotion = () => {
      if (dragRef.current || hoveredAxisRef.current || !visibleRef.current) return;
      if (fadeTimerRef.current) { clearTimeout(fadeTimerRef.current); fadeTimerRef.current = null; }
      visibleRef.current = false;
      setVisible(false);
    };
    document.addEventListener(LAYOUT_MOTION_EVENT, onLayoutMotion);
    const onScrollbarProximityLeave = () => {
      if (dragRef.current || !hoveredAxisRef.current) return;
      hoveredAxisRef.current = null;
      setHoveredAxis(null);
      showThenFade();
    };
    // UX: resizing can add an overflow axis before any scroll or zoom event.
    // UX: observe-time delivery only measures; a real box resize may reveal
    // a rail. Document layout settling must not flash a phantom scrollbar.
    let lastBox = null;
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.contentRect;
      const resized = lastBox && (box.width !== lastBox.width || box.height !== lastBox.height);
      // UX: measure before reveal so stale thumbs cannot flash on a page that fits.
      const metrics = {
        viewportWidth: scroller.clientWidth, viewportHeight: scroller.clientHeight,
        contentWidth: scroller.scrollWidth, contentHeight: scroller.scrollHeight,
        scrollLeft: scroller.scrollLeft, scrollTop: scroller.scrollTop,
      };
      const maxScroll = Math.max(metrics.contentWidth - metrics.viewportWidth, metrics.contentHeight - metrics.viewportHeight);
      // ResizeObserver runs before paint; commit the measured axes in this frame.
      flushSync(() => {
        setMeasuredMetrics(metrics);
        if (resized && maxScroll > 0 && !isLayoutMotionQuiet() && !isBandMotionActive()) showThenFade();
      });
      lastBox = { width: box.width, height: box.height };
      requestFrame();
    });
    observer.observe(scroller);
    scroller.addEventListener('pointerleave', onScrollbarProximityLeave, { passive: true });
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('pointerleave', onScrollbarProximityLeave);
      scroller.removeEventListener('scroll', onScroll);
      document.removeEventListener(LAYOUT_MOTION_EVENT, onLayoutMotion);
    };
  }, [disabled, isBandMotionActive, requestFrame, scrollerRef, showThenFade]);

  useLayoutEffect(() => {
    if (!previewMetrics || disabled) return;
    showThenFade();
    requestFrame();
  }, [disabled, previewMetrics, requestFrame, showThenFade]);

  useEffect(() => {
    if (disabled) return undefined;
    const onPointerMove = (event) => {
      const drag = dragRef.current;
      const scroller = scrollerRef.current;
      if (!drag || !scroller || drag.travel <= 0) return;
      const pointer = drag.axis === 'horizontal' ? event.clientX : event.clientY;
      const nextThumbStart = Math.max(0, Math.min(drag.travel, drag.thumbStart + pointer - drag.pointerStart));
      const nextScroll = (nextThumbStart / drag.travel) * drag.maxScroll;
      if (drag.axis === 'horizontal') {
        if (horizontalThumbRef.current) horizontalThumbRef.current.style.left = `${nextThumbStart + 6}px`;
        scroller.scrollLeft = nextScroll;
      } else {
        if (verticalThumbRef.current) verticalThumbRef.current.style.top = `${nextThumbStart + 6}px`;
        scroller.scrollTop = nextScroll;
      }
      requestFrame();
    };
    const finishDrag = (event) => {
      if (!dragRef.current) return;
      const axis = dragRef.current.axis;
      const rail = axis === 'vertical' ? verticalRailRef.current : horizontalRailRef.current;
      const rect = rail?.getBoundingClientRect();
      const hovered = event.type !== 'pointercancel' && rect
        && event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom ? axis : null;
      dragRef.current = null;
      hoveredAxisRef.current = hovered;
      setHoveredAxis(hovered);
      showThenFade();
      holdDragCursor(null);
    };
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', finishDrag, true);
    window.addEventListener('pointercancel', finishDrag, true);
    return () => {
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', finishDrag, true);
      window.removeEventListener('pointercancel', finishDrag, true);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (paintedTimerRef.current) clearTimeout(paintedTimerRef.current);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      holdDragCursor(null);
    };
  }, [disabled, requestFrame, scrollerRef, showThenFade]);

  const scroller = measuredMetrics;
  const viewportWidth = previewMetrics?.viewportWidth ?? scroller?.viewportWidth ?? 0;
  const viewportHeight = previewMetrics?.viewportHeight ?? scroller?.viewportHeight ?? 0;
  const contentWidth = previewMetrics?.contentWidth ?? scroller?.contentWidth ?? viewportWidth;
  const contentHeight = previewMetrics?.contentHeight ?? scroller?.contentHeight ?? viewportHeight;
  const scrollLeft = previewMetrics?.scrollLeft ?? scroller?.scrollLeft ?? 0;
  const scrollTop = previewMetrics?.scrollTop ?? scroller?.scrollTop ?? 0;
  // UX: equal rail ends unless the other axis needs a shared corner.
  const horizontalTrackSize = Math.max(0, viewportWidth - (contentHeight > viewportHeight ? VIEWPORT_SCROLLBAR_SIZE : 0));
  const verticalTrackSize = Math.max(0, viewportHeight - (contentWidth > viewportWidth ? VIEWPORT_SCROLLBAR_SIZE : 0));
  const horizontal = getViewportScrollbarAxis({
    viewportSize: viewportWidth,
    contentSize: contentWidth,
    scrollOffset: scrollLeft,
    trackSize: horizontalTrackSize,
  });
  const vertical = getViewportScrollbarAxis({
    viewportSize: viewportHeight,
    contentSize: contentHeight,
    scrollOffset: scrollTop,
    trackSize: verticalTrackSize,
  });

  useEffect(() => {
    const rails = [verticalRailRef.current, horizontalRailRef.current].filter(Boolean);
    rails.forEach((rail) => rail.addEventListener('wheel', forwardRailWheel, { passive: false }));
    return () => rails.forEach((rail) => rail.removeEventListener('wheel', forwardRailWheel));
  }, [forwardRailWheel, disabled, vertical.maxScroll > 0, horizontal.maxScroll > 0]);

  if (disabled) return null;

  const startDrag = (axis, metrics) => (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Grabbing the thumb beats an in-flight glide, exactly like grabbing the
    // page itself does - the hand on the shuttle is the one steering.
    takeScrollerFromGlide();
    const pointer = axis === 'horizontal' ? event.clientX : event.clientY;
    dragRef.current = {
      axis,
      pointerStart: pointer,
      thumbStart: metrics.start - 6,
      travel: metrics.travel,
      maxScroll: metrics.maxScroll,
    };
    setHoveredAxis(axis);
    // The press is refused above, so no text gets picked on the way.
    holdDragCursor('grabbing');
    showThenFade();
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
  };

  const finishFade = (event) => {
    if (event.target !== event.currentTarget || event.propertyName !== 'opacity' || visibleRef.current) return;
    if (paintedTimerRef.current) clearTimeout(paintedTimerRef.current);
    paintedTimerRef.current = null;
    paintedRef.current = false;
    setPainted(false);
  };

  const railStyle = {
    position: 'absolute',
    zIndex: 80,
    opacity: visible ? 1 : 0,
    // UX: scroll/zoom reveals the rail at once; only its disappearance fades.
    transition: visible || prefersReducedMotion() ? 'none' : `opacity ${VIEWPORT_SCROLLBAR_FADE_MS}ms ease-in-out, background-color ${VIEWPORT_SCROLLBAR_FADE_MS}ms ease-in-out`,
    background: 'transparent',
    pointerEvents: 'none',
  };
  const thumbStyle = {
    position: 'absolute',
    background: 'var(--text-3)',
    borderRadius: 999,
    cursor: dragRef.current ? 'grabbing' : 'grab',
    touchAction: 'none',
    pointerEvents: painted ? 'auto' : 'none',
    transition: prefersReducedMotion() ? 'none' : 'width 120ms ease-out, height 120ms ease-out',
  };

  return (
    <>
      {vertical.maxScroll > 0 && <div
        ref={verticalRailRef}
        // KAL-66: a pointer-only drawing of the scroll position; the page
        // itself scrolls from the keyboard. Hidden from assistive tech (its
        // labels stay for the debug specs that find it by them).
        aria-label="Viewport vertical scroll bar"
        aria-hidden="true"
        onTransitionEnd={finishFade}
        onPointerDown={takeScrollerFromGlide}
        onPointerEnter={() => hoverRail('vertical')}
        onPointerMove={() => hoverRail('vertical')}
        onPointerLeave={() => {
          if (dragRef.current) return;
          hoveredAxisRef.current = null;
          setHoveredAxis(null);
          showThenFade();
        }}
        style={{ ...railStyle, top: 0, right: 0, bottom: horizontal.maxScroll > 0 ? VIEWPORT_SCROLLBAR_SIZE : 0, width: VIEWPORT_SCROLLBAR_SIZE }}
      >
        <div
          ref={verticalThumbRef}
          aria-label="Scrollbar shuttle"
          onPointerDown={startDrag('vertical', vertical)}
          style={{
            ...thumbStyle,
            top: vertical.start,
            left: 6,
            transform: 'translateX(-50%)',
            width: hoveredAxis === 'vertical' ? 6 : 3,
            height: vertical.size,
          }}
        />
      </div>}
      {horizontal.maxScroll > 0 && <div
        ref={horizontalRailRef}
        aria-label="Viewport horizontal scroll bar"
        aria-hidden="true"
        onTransitionEnd={finishFade}
        onPointerDown={takeScrollerFromGlide}
        onPointerEnter={() => hoverRail('horizontal')}
        onPointerMove={() => hoverRail('horizontal')}
        onPointerLeave={() => {
          if (dragRef.current) return;
          hoveredAxisRef.current = null;
          setHoveredAxis(null);
          showThenFade();
        }}
        style={{ ...railStyle, left: 0, right: vertical.maxScroll > 0 ? VIEWPORT_SCROLLBAR_SIZE : 0, bottom: 0, height: VIEWPORT_SCROLLBAR_SIZE }}
      >
        <div
          ref={horizontalThumbRef}
          aria-label="Scrollbar shuttle"
          onPointerDown={startDrag('horizontal', horizontal)}
          style={{
            ...thumbStyle,
            left: horizontal.start,
            top: 6,
            transform: 'translateY(-50%)',
            width: horizontal.size,
            height: hoveredAxis === 'horizontal' ? 6 : 3,
          }}
        />
      </div>}
    </>
  );
}

let pdfjsContainerSeq = 0;

const PdfjsViewerContainer = forwardRef(function PdfjsViewerContainer({
  id,
  // eslint-disable-next-line no-unused-vars -- accepted for older callsites; pdf.js needs no resource path
  resourceUrl,
  documentSource,
  visiblePageNumbers = null,
  // The following props are accepted for compatibility with older PDFViewer callsites.
  // pdf.js handles these concerns differently; do not crash on a forwarded prop.
  // interactionMode === 'Pan' drives the drag-to-pan handler below (Pdfjs
  // is implemented locally by the owned pdf.js engine.
  interactionMode = 'Pan',
  // UX: mobile parity (Phase D) — when true, a still-finger long-press on the
  // PDF surface synthesizes a contextmenu at the touch point, opening the
  // annotation / paste / region touch menu (demo App.tsx long-press handlers).
  // Gated upstream to the pan/select tools so drawing gestures are untouched.
  mobileLongPressContextMenu = false,
  // eslint-disable-next-line no-unused-vars
  initialRenderPages = 6,
  // eslint-disable-next-line no-unused-vars
  scrollDelayMs = 160,
  // eslint-disable-next-line no-unused-vars
  suspendContainerRefresh = false,
  // eslint-disable-next-line no-unused-vars
  restrictZoomRequest = false,
  // eslint-disable-next-line no-unused-vars
  textHighlightModeActive = false,
  // eslint-disable-next-line no-unused-vars
  textHighlightColor = '#ffff00',
  // eslint-disable-next-line no-unused-vars
  textHighlightOpacity = 0.5,
  // eslint-disable-next-line no-unused-vars
  textMarkupMode = null,
  // eslint-disable-next-line no-unused-vars
  textMarkupColor = null,
  // eslint-disable-next-line no-unused-vars
  textMarkupOpacity = null,
  textSelectionLayerActive = false,
  textSelectionLayerInteractive = textSelectionLayerActive,
  // Owner 2026-11-03: while the document's saved marks are still unknown the
  // pages show as blank sheets (no PDF drawing), so a page never shows
  // without its marks (styles/pageReveal.css). The marks you draw meanwhile
  // still show.
  holdPagesForMarks = false,
  // Pan over text (utils/panTextSelect.js): mount the text layer under Pan so a
  // mouse / pen resting on text can select it, as Drawboard's Pan does.
  panTextHoverSelect = false,
  // (event) => true when a mark covers the PDF text under the pointer: that
  // text takes no I-beam under Pan (utils/panTextSelect.js markTakesPanTextHover).
  panTextMarkAt = null,
  className = '',
  style = {},
  pageTransformations = {},
  // eslint-disable-next-line no-unused-vars
  formDesignerEnabled = false,
  // Where the first document opens: { page, scale?, x?, y? } (a tab that comes
  // back after a reload); null for the start of it.
  startPlace = null,
  onDocumentLoaded,
  onDocumentLoadFailed,
  onPageChanged,
  onZoomChanged,
  onZoomPhase, // Stage 3: 'gesture-start' | 'settle' — lets PDFViewer bump the zoomGeneration signal
  onPanStateChange,
  // Drawboard audit C6: a quick Space tap (not a hold) — the tool owner
  // toggles Pan / the previous tool (utils/spaceTapToggle.js).
  onSpaceTap,
  onPageRendered,
  // eslint-disable-next-line no-unused-vars
  onTextSelectionEnd,
  onTextAvailability,
  textWantedPage = null, // "Text on this page" was picked there: its words come at any size
  onPDFBookmarksAvailable,
  onPageContainersChange,
  onMountedPagesChange,
  // eslint-disable-next-line no-unused-vars
  onDebugEvent,
  onDocumentUnload,
  // eslint-disable-next-line no-unused-vars
  onFormFieldAdd,
  // eslint-disable-next-line no-unused-vars
  onFormFieldSelect,
  // eslint-disable-next-line no-unused-vars
  onFormFieldUnselect,
  // eslint-disable-next-line no-unused-vars
  onFormFieldRemove,
  // eslint-disable-next-line no-unused-vars
  onFormFieldPropertiesChange,
  // eslint-disable-next-line no-unused-vars
  onFormFieldClick,
  // eslint-disable-next-line no-unused-vars
  onFormFieldDoubleClick,
  // False while this viewer's tab is behind another (utils/tabBehind.js).
  tabActive = true,
}, ref) {
  const viewerId = useMemo(() => id || `pdfjsViewer_${(pdfjsContainerSeq += 1)}`, [id]);
  const rotation = 0; // intrinsic /Rotate is baked by pdf.js; app handles rotation by rewriting bytes

  const scrollerRef = useRef(null);
  const contentRef = useRef(null);
  // The page's glide home when the tool bar folds at the top of a file.
  const edgeGlideRef = useRef(null);
  const nativePinchSurfaceRef = useRef(null);
  const nativeScrollMarkerRef = useRef(null);
  const nativeAnchorMarkerRef = useRef(null);
  const nativePanCoastMarkerRef = useRef(null);
  const nativeLiveZoomFloorRef = useRef(null);
  const pdfRef = useRef(null);
  const pendingViewportFitRef = useRef(null);

  const [numPages, setNumPages] = useState(0);
  const [pageSizes, setPageSizes] = useState([]);
  const [scale, setScale] = useState(1);
  const [liveZoom, setLiveZoom] = useState(1);
  const [, setLiveGestureFrame] = useState(0);
  // Edge pull / spring frames run in requestAnimationFrame while the scroll
  // offset is written straight to the DOM. A plain state update paints the
  // transform a frame AFTER the scroll (React flushes it in a later task), so
  // every hand-off between the two - a pull reaching the edge, a glide hitting
  // it, a release - showed a frame where the page stood still or jumped
  // (owner 2026-10-07, "this reset that happens"). Those frames render now,
  // in the same frame. Only from rAF / native input handlers, never from a
  // React render or effect.
  const paintLiveFrame = useCallback(() => {
    flushSync(() => setLiveGestureFrame((frame) => frame + 1));
  }, []);
  // Mouse/trackpad desktop (the same test as index.html's no-bounce rule).
  const [finePointer] = useState(() => typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const [range, setRange] = useState([0, -1]);
  const [containerW, setContainerW] = useState(800);
  const [containerH, setContainerH] = useState(600);
  const [viewportFitRevision, setViewportFitRevision] = useState(0);
  // Three separate questions (owner 2026-10-13: touch must never pick the
  // phone layout):
  //  - phoneLayout: the phone's page layout (narrow gaps, the 390px page cap,
  //    the page shadow). The screen decides, utils/layoutMode.js.
  //  - isMobileSurface: a phone or a touch-first device (iPad, Android
  //    tablet): the tight raster/memory budgets, the 8x zoom ceiling and the
  //    iOS callout/selection guards those devices always had.
  //  - touchSurface: any touch screen, a touchscreen laptop's too: one finger
  //    runs the tool, two fingers pan and pinch the PDF (not the page).
  const phoneLayout = usePhoneLayout();
  // Nightly 'page-spreads': Single / Double / Cover / Grid (utils/pageSpreads.js).
  // The phone keeps one column (two pages side by side are too small there).
  const pageSpreadSetting = usePageSpreadMode();
  const spreadMode = phoneLayout ? 'single' : pageSpreadSetting;
  const spreadModeRef = useRef(spreadMode);
  spreadModeRef.current = spreadMode;
  // KAL-712, Drawboard's "Continuous mode" off: one row at a time (a page or
  // a pair). A Grid always scrolls and the phone keeps continuous. soloPage
  // is the page whose row shows; null follows the current page.
  const pageContinuous = usePageContinuous();
  const pagedView = !phoneLayout && !pageContinuous && !isGridMode(spreadMode);
  const pagedViewRef = useRef(pagedView);
  pagedViewRef.current = pagedView;
  // KAL-713, Drawboard's "Horizontal": Single pages run left to right in one
  // row (pageSpreads 'strip'). A view with Continuous off keeps turning one
  // page, the phone keeps a column. Nightly 'page-direction-all' (KAL-716):
  // Double, Cover and Grid turn on their side too, in columns.
  const pageDirection = usePageDirection();
  const [directionAllOn] = useState(() => isFeatureOn('page-direction-all'));
  const stripView = !phoneLayout && pageDirection === 'horizontal' && (spreadMode === 'single'
    ? pageContinuous
    : directionAllOn && (pageContinuous || isGridMode(spreadMode)));
  const stripViewRef = useRef(stripView);
  stripViewRef.current = stripView;
  const [soloPage, setSoloPage] = useState(null);
  useEffect(() => { if (!pagedView) setSoloPage(null); }, [pagedView]);
  const pagedRowsRef = useRef({ rows: [], index: -1 });
  // Where a turned-to row lands: its top (turning on) or its foot (back).
  const pagedLandingRef = useRef(null);
  // Continuous off: the first page of the next / previous row (null when
  // Continuous is on, so callers keep their own step).
  const pagedStepRef = useRef(null);
  pagedStepRef.current = (step) => {
    if (!pagedViewRef.current) return null;
    const { rows, index } = pagedRowsRef.current;
    if (index < 0) return null;
    return rows[Math.max(0, Math.min(rows.length - 1, index + (step > 0 ? 1 : -1)))][0];
  };
  const coarsePointer = useCoarsePointer();
  const isMobileSurface = phoneLayout || coarsePointer;
  const [touchInput] = useState(() => hasTouchInput());
  const touchSurface = isMobileSurface || touchInput;
  // imperative document source (prop-driven, overridable via load())
  const [activeSource, setActiveSource] = useState(documentSource);
  const [activePassword, setActivePassword] = useState('');
  useEffect(() => { setActiveSource(documentSource); setActivePassword(''); }, [documentSource]);

  // refs that keep zoom/render effects from re-running when callbacks change
  const scaleRef = useRef(scale);
  scaleRef.current = scale; // keep in sync during render so same-frame reads aren't stale
  const numPagesRef = useRef(0);
  const currentPageRef = useRef(1);
  const prevScaleRef = useRef(null);
  const bookmarksRef = useRef([]);
  const thumbCacheRef = useRef(new Map());
  const pageContainerMapRef = useRef({});
  const lastEmittedMapRef = useRef({});

  const cb = useRef({});
  cb.current = {
    onDocumentLoaded, onDocumentLoadFailed, onPageChanged, onZoomChanged, onZoomPhase,
    onPanStateChange, onSpaceTap, onPageRendered, onPDFBookmarksAvailable, onPageContainersChange,
    onMountedPagesChange, onDocumentUnload,
  };

  const settleTimerRef = useRef(null);
  const pendingAnchorRef = useRef(null);
  const wheelRafRef = useRef(0);
  const liveZoomRef = useRef(1);
  const tileLiveZoomRef = useRef(1);
  const zoomInteractionRef = useRef(false);
  const gestureRef = useRef(null);
  // Smooth zoom glide (owner 2026-10-07, Drawboard parity): zoom buttons,
  // Ctrl/Cmd +/- and mouse-wheel notches glide to their target on the live
  // zoom transform (utils/zoomGlide.js); one real re-render at the end.
  const zoomGlideRef = useRef(null);
  const zoomGlideRafRef = useRef(0);
  const zoomGlideStepRef = useRef(null);
  const zoomGlideCancelRef = useRef(null);
  const zoomGlideFinishRef = useRef(null);
  const zoomGlideScheduleRef = useRef(null);
  // Smooth page moves (Drawboard canvas audit chunk 6, utils/pageScrollGlide.js):
  // the running glide's controller, and whether it is a page jump (the page you
  // asked for stays the current page while it glides, so the page number never
  // flickers through the pages it passes).
  const pageGlideRef = useRef(null);
  const pageGlideHoldsPageRef = useRef(false);
  const dimsPtRef = useRef([]);
  const pageSizesNowRef = useRef([]);
  // Spread views: the row stack (stack[i] is the row on its first page, other
  // pages hidden) and where each page sits in its row. Single: the stack is
  // the page list and place is null, so every sum below is unchanged.
  const stackPtRef = useRef([]);
  const spreadPlaceRef = useRef(null);
  const rowLeader = (i) => spreadPlaceRef.current?.leader?.[i] ?? i;
  // Widest page in PDF points (rotation applied): sizes the shared column.
  const widestPagePtRef = useRef(0);
  const containerWRef = useRef(800);
  const containerHRef = useRef(600);
  const topsRef = useRef([]);
  const padTopRef = useRef(0);
  // UX (owner 2026-09-23: scroll the page out from under the toolbars). The tool
  // strips lie OVER the top of this scroller (Drawboard-style: they never push
  // the page down). topInsetRef is their live measured height; topRoom is the
  // extra scroll room kept above page 1 so the page top can be scrolled clear of
  // them. See src/utils/viewerTopOverlay.js for the no-jump rules.
  const [topRoom, setTopRoom] = useState(0);
  const topRoomRef = useRef(0);
  topRoomRef.current = topRoom;
  const appliedTopRoomRef = useRef(0);
  // scrollTop taken just before a room change (resolveRoomCompensationBase).
  const roomScrollSnapshotRef = useRef(null);
  const topInsetRef = useRef(0);
  // #10 (first run walk 2026-10-21): the desktop shell keeps a see-through
  // strip the height of its settings row over the viewer (data-viewer-top-
  // reserve). The room it makes when a document opens is not compensated -
  // the page has not been seen yet - so the page opens below the row and a
  // tool's settings row later drops into that room without covering it.
  const topReserveRef = useRef(false);
  // The Survey bar's push (resolvePushStripScroll): its height now, and how
  // much scroll it has taken off so far.
  const pushStripRef = useRef({ inset: 0, applied: 0 });
  const firstTopRoomAppliedRef = useRef(false);
  // RULED 2026-09-23 (coordinator: auto refits keep the view; fits use the band
  // between panels). Side panels (desktop Pages, Survey) float over the left /
  // right of this scroller. sideInsetRef is their live measured width; sideRoom
  // is the horizontal scroll room kept beside the pages so a page can be moved
  // out from under them, with the same no-jump rules as topRoom
  // (src/utils/viewerSideOverlay.js).
  const [sideRoom, setSideRoom] = useState(NO_SIDE_INSETS);
  const sideRoomRef = useRef(NO_SIDE_INSETS);
  sideRoomRef.current = sideRoom;
  const appliedSideRoomRef = useRef(NO_SIDE_INSETS);
  const sideScrollSnapshotRef = useRef(null);
  const sideInsetRef = useRef(NO_SIDE_INSETS);
  // The sideways glide that centres a fitting page between the panels, and
  // the side-panel measurer's handles for a tab coming back to the front.
  const bandCentreGlideRef = useRef(null);
  const sideScrollExactRef = useRef(null);
  const sideMeasureRef = useRef(null);
  // The zoom-out floor (a quarter of fit width) is measured against the band
  // between open side panels, not the full viewer: otherwise a fit to that
  // band (refitForBand) was clamped back to the full-width fit and a one-page
  // document stayed under the panels (desktop pass 2026-10-21, item 1).
  const floorWidth = (width) => Math.max(1, (Number(width) || 0) - sideInsetRef.current.left - sideInsetRef.current.right);
  // Pages on screen, [first, last] (0-based; -1 until measured), and the one
  // drawing queue they share (utils/pageRasterQueue.js).
  const visiblePageRangeRef = useRef([-1, -1]);
  const rasterQueueRef = useRef(null);
  // Owner 2026-10-06 (smooth zoom at every level): while the page is moving
  // under a gesture (pinch, ctrl+wheel, pan, glide, a scroll in the last
  // RASTER_SCROLL_QUIET_MS), pages that already show a bitmap are not redrawn;
  // they sharpen once it stops (pageRasterQueue kinds).
  const lastScrollAtRef = useRef(-Infinity);
  const rasterQuietTimerRef = useRef(0);
  const gestureHoldsRasterRef = useRef(() => false);
  const pressHeldRef = useRef(false); // a pointer is down in the viewer
  if (!rasterQueueRef.current) {
    rasterQueueRef.current = createPageRasterQueue({
      isVisible: (index) => {
        const [first, last] = visiblePageRangeRef.current;
        return first < 0 || (index >= first && index <= last);
      },
      focusIndex: () => Math.max(0, (currentPageRef.current || 1) - 1),
      isHeld: (kind) => gestureHoldsRasterRef.current(kind),
    });
  }
  // The last fit: { mode, viewW, viewH, pageW, pageH, pageIndex } (see
  // shouldAutoRefit). Cleared when a new document loads.
  const lastFitRef = useRef(null);
  const autoFitModeRef = useRef(null);
  // Where the page was before a side panel or a turn of the phone re-fitted it
  // (utils/bandReturn.js).
  const bandReturnRef = useRef(NO_BAND_RETURN);
  // zoomToScale is declared further down; the side-panel measurer reaches it
  // through this ref.
  const zoomToScaleRef = useRef(null);
  // Phone: the scale of the open-time fit while it still stands (null once you
  // zoom); page sizes arriving later re-fit it to the widest page.
  const phoneOpenFitScaleRef = useRef(null);
  const interactionModeRef = useRef(interactionMode);
  interactionModeRef.current = interactionMode;
  const spacePanRef = useRef(false);
  // The Space press in progress: { at, dragged, blocked } (Space tap toggle).
  const spacePressRef = useRef(null);
  const panInteractionRef = useRef(false);
  const panPointerRef = useRef(null);
  // 'off' | 'on' | 'keep' (utils/panTextSelect.js); mirrored to data-pan-text.
  const panTextStateRef = useRef('off');
  const panTextMarkAtRef = useRef(panTextMarkAt);
  panTextMarkAtRef.current = panTextMarkAt;
  const panDeltaRef = useRef({ x: 0, y: 0 });
  const panRafRef = useRef(0);
  // Rails for a drag pan (mouse, pen, finger): utils/panAxisRules.js.
  const panAxisSnapRef = useRef(null);
  if (!panAxisSnapRef.current) panAxisSnapRef.current = createAxisSnap(DRAG_AXIS_SNAP);
  // Shared flick physics (src/utils/panMomentum.js) drives BOTH the mobile
  // touch pan and the desktop mouse / space-drag pan, so the two surfaces can
  // never drift into two different feels.
  const panMomentumRef = useRef(null);
  const panVelocityRef = useRef(null);
  if (!panVelocityRef.current) panVelocityRef.current = createPanVelocityTracker();
  const panMomentumHooksRef = useRef({ clamp: null, restore: null, mark: null });
  const panCoastOriginRef = useRef({ left: 0, top: 0 });
  const mobileTouchRef = useRef(null);
  const suppressMobileTouchUntilRef = useRef(0);
  // Phone edge rubber band (owner 2026-10-02, Drawboard parity; math and the
  // measured numbers live in src/utils/elasticEdges.js). elasticRef is a
  // purely visual leftover transform drawn over the committed layout while
  // fingers are off the glass: { ax, ay } (scroll-space pivot), z (scale),
  // tx/ty (px), plus `anim` while it eases/springs back to identity.
  // panExcessRef is the one-finger pan's finger travel past an edge.
  const elasticRef = useRef(null);
  const isBandMotionActive = useCallback(() => Boolean(
    bandCentreGlideRef.current || elasticRef.current?.stallSafe,
  ), []);
  const elasticRafRef = useRef(0);
  // A band re-fit riding a panel's slide is drawn by a Web Animation on the
  // content node (scale and translate, on the slide's clock and curve), so
  // the page and the panel change on the same frame whatever reads them
  // first, and a busy main thread never holds the page back (Codex recheck3
  // on #2007). { anim, owner: the elastic state, a: its ease }.
  const refitAnimRef = useRef(null);
  // Desktop wheel/trackpad edge overscroll (screen px), owned by the wheel
  // controller alone and drawn on top of any other live transform.
  const wheelShiftRef = useRef({ x: 0, y: 0 });
  // Desktop mouse-wheel Ctrl+wheel zoom-limit notch bounce (log-scale pulse),
  // anchored under the cursor and drawn on top of any live transform.
  const zoomNotchBounceRef = useRef(null);
  if (!zoomNotchBounceRef.current) zoomNotchBounceRef.current = createZoomNotchBounce();
  const zoomNotchRafRef = useRef(0);
  const zoomNotchVisualRef = useRef({ z: 1, ax: 0, ay: 0 });
  // Phone: the viewer resized under a gesture (iOS Safari toolbar / viewport):
  // the fit-centring move is held off screen and glides home (elasticEdges.js).
  const layoutShiftRef = useRef(null);
  if (!layoutShiftRef.current) layoutShiftRef.current = createLayoutShiftHold();
  const layoutShiftYRef = useRef(0);
  const layoutShiftRafRef = useRef(0);
  const lastPhoneGestureEndRef = useRef(-Infinity);
  const panExcessRef = useRef({ x: 0, y: 0 });
  const touchPanElasticRef = useRef(false);
  // A one-finger pan that started while a zoom-limit bounce was easing: its
  // edge offset is drawn on top of the bounce (createOffsetSpring) instead of
  // replacing it, so the bounce never snaps.
  const touchPanOverEaseRef = useRef(false);
  const panEdgeRef = useRef(null);
  if (!panEdgeRef.current) panEdgeRef.current = createOffsetSpring();
  const panEdgeShownRef = useRef({ x: 0, y: 0 });
  const panEdgeRafRef = useRef(0);
  const coastElasticRef = useRef(null);
  // True while a finger glide runs slower than GLIDE_SHARPEN_SPEED (and no
  // edge bounce is easing): pages on screen may sharpen then.
  const glideSettlingRef = useRef(false);
  const glideTouchRef = useRef(false); // the running glide came from a finger
  const fastGlideRef = useRef(false); // a finger glide over GLIDE_MOUNT_HOLD_SPEED: mounted pages held
  const recomputeWindowRef = useRef(null);
  // After a fast glide slows: { step, frame } while the overscan mounts a page a frame.
  const mountCatchUpRef = useRef(null);
  // The range last asked for (ahead of the render that shows it).
  const rangeNowRef = useRef(range);
  // Open (flag 'open-visible-first'): the first pages mounted are the ones on
  // screen; the rest follow one per idle moment, so their marks are not
  // built before the page you look at has drawn.
  const [openVisibleFirst] = useState(() => isFeatureOn('open-visible-first'));
  // KAL-819 (Nightly, with the suite look): a panel opening or closing glides
  // the page to its new fit (zoomToScale) instead of snapping.
  const [bandRefitGlides] = useState(() => isFeatureOn('one-look'));
  const [nativeBounceOn] = useState(() => isFeatureOn('native-bounce'));
  // What may draw right now (pageRasterQueue kinds): during a pinch or a
  // ctrl+wheel zoom nothing does (pages a pinch reveals are not mounted until
  // it ends anyway, and a draw slice costs a whole frame); while a pan, a
  // glide, a bounce or a scroll moves the page only pages showing nothing do.
  gestureHoldsRasterRef.current = (kind = 'sharpen') => {
    if (zoomInteractionRef.current || mobileTouchRef.current?.mode === 'pinch') return true;
    if (kind === 'prefetch' && pressHeldRef.current) return true;
    const moving = panInteractionRef.current
      || Boolean(elasticRef.current?.anim)
      || performance.now() - lastScrollAtRef.current < RASTER_SCROLL_QUIET_MS;
    if (!moving || kind === 'fill') return false;
    // Owner 2026-10-07 (iOS feel): a finger glide that has slowed down lets
    // the pages on screen sharpen while it finishes, not only once it stops.
    // Prefetch stays held until the page is still (the quiet pump below
    // asks with 'prefetch' for that reason).
    return !(kind === 'sharpen' && glideSettlingRef.current);
  };
  // Sharpen held pages once the page has been still for RASTER_SCROLL_QUIET_MS.
  // `data-pdfjs-moving` on the viewer says the page is moving (PDFViewer's
  // overlay watchdog stays off then: its style read cost a whole-document
  // style pass in the middle of a pinch or glide).
  const scheduleRasterQuietPump = useCallback(() => {
    if (rasterQuietTimerRef.current) clearTimeout(rasterQuietTimerRef.current);
    rasterQuietTimerRef.current = window.setTimeout(() => {
      rasterQuietTimerRef.current = 0;
      if (gestureHoldsRasterRef.current('prefetch')) { scheduleRasterQuietPump(); return; }
      const el = scrollerRef.current;
      if (el?.dataset.pdfjsMoving) delete el.dataset.pdfjsMoving;
      rasterQueueRef.current?.pump();
    }, RASTER_SCROLL_QUIET_MS + 10);
  }, []);
  const markMoving = useCallback(() => {
    const el = scrollerRef.current;
    if (el && el.dataset.pdfjsMoving !== 'true') el.dataset.pdfjsMoving = 'true';
    scheduleRasterQuietPump();
  }, [scheduleRasterQuietPump]);
  useEffect(() => () => { if (rasterQuietTimerRef.current) clearTimeout(rasterQuietTimerRef.current); }, []);
  // A press on the plan takes the keys back from a panel's field.
  useEffect(() => (scrollerRef.current ? endTypingOnPlanPress(scrollerRef.current) : undefined), []);
  // Drawing a page ahead of need (its far-zoom thumbnail) waits while a
  // pointer is pressed in the viewer: dragging, resizing or drawing a mark
  // keeps the page still, yet each pdf.js slice of that draw is a frame's
  // worth of main thread taken from the gesture.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    const onDown = () => { pressHeldRef.current = true; };
    const onUp = () => {
      if (!pressHeldRef.current) return;
      pressHeldRef.current = false;
      scheduleRasterQuietPump();
    };
    el.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    window.addEventListener('blur', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('blur', onUp);
    };
  }, [scheduleRasterQuietPump]);
  const layoutMetrics = useMemo(() => resolveLayoutMetrics(phoneLayout), [phoneLayout]);
  const layoutMetricsRef = useRef(layoutMetrics);
  layoutMetricsRef.current = layoutMetrics;

  // UX (owner 2026-09-30): every page sits on ONE shared centre line and the
  // document has ONE horizontal scroll range (src/utils/pdfPageColumn.js has
  // the full why). The column is the widest page plus padX on both sides, never
  // narrower than the viewport, so the committed layout at any zoom is the
  // uniform scale of the layout the live pinch/wheel preview shows.
  const getColumnWidthAtScale = useCallback((nextScale) => resolveDocumentColumnWidth({
    viewportWidth: containerWRef.current,
    widestPageWidth: widestPagePtRef.current * nextScale,
    padX: layoutMetricsRef.current.padX,
  }), []);

  const getPageLeftAtScale = useCallback((pageIndex, nextScale) => {
    const dim = dimsPtRef.current[pageIndex];
    if (!dim) return 0;
    // A spread view centres the ROW and puts the page at its slot in it.
    const place = spreadPlaceRef.current;
    const row = place ? stackPtRef.current[place.leader[pageIndex] ?? pageIndex] : null;
    const rowOn = Boolean(row && !row.hidden);
    // The left side-panel room sits in front of every page.
    return resolveCentredPageLeft({
      pageWidth: (rowOn ? row.w : dim.w) * nextScale,
      columnWidth: getColumnWidthAtScale(nextScale),
      sideLeft: sideRoomRef.current.left,
    }) + (rowOn ? (place.offsetX[pageIndex] || 0) * nextScale : 0);
  }, [getColumnWidthAtScale]);
  const getPageLeftAtScaleRef = useRef(getPageLeftAtScale);
  getPageLeftAtScaleRef.current = getPageLeftAtScale;
  // What the side-panel band centres and measures: the page, or in a spread
  // view its whole row (both pages and the gap).
  const rowBoxAtScaleRef = useRef(null);
  rowBoxAtScaleRef.current = (pageIndex, nextScale) => {
    const dim = dimsPtRef.current[pageIndex];
    if (!dim) return null;
    const left = getPageLeftAtScale(pageIndex, nextScale);
    const place = spreadPlaceRef.current;
    // Horizontal's one row is the whole document: a fit measures the page.
    const row = place && !place.strip ? stackPtRef.current[place.leader[pageIndex] ?? pageIndex] : null;
    if (!row || row.hidden) return { left, width: dim.w * nextScale };
    return { left: left - (place.offsetX[pageIndex] || 0) * nextScale, width: row.w * nextScale };
  };

  // Plus the side-panel room on both sides, so a page can be scrolled out
  // from under either panel.
  const getHorizontalScrollMax = useCallback((nextScale) => resolveDocumentScrollLeftMax({
    columnWidth: getColumnWidthAtScale(nextScale),
    viewportWidth: containerWRef.current,
    sideLeft: sideRoomRef.current.left,
    sideRight: sideRoomRef.current.right,
  }), [getColumnWidthAtScale]);

  // Where a zoom may put scrollLeft at a scale: beside an open side panel a
  // page that fits stays centred between the panels (resolveZoomLeftRange).
  const zoomLeftRangeRef = useRef(null);
  zoomLeftRangeRef.current = (pageIndex, nextScale, fromScale, fromLeft) => {
    const maxLeft = getHorizontalScrollMax(nextScale);
    const side = sideInsetRef.current;
    if (!(side.left > 0 || side.right > 0) || spreadPlaceRef.current?.strip) return { lo: 0, hi: maxLeft };
    const band = containerWRef.current - side.left - side.right;
    const centreAt = (sc) => {
      const box = rowBoxAtScaleRef.current(pageIndex, sc);
      return box ? box.left + box.width / 2 - side.left - band / 2 : 0;
    };
    const widthAt = (sc) => widestPagePtRef.current * sc;
    return resolveZoomLeftRange({
      centre: centreAt(nextScale),
      width: widthAt(nextScale),
      band,
      margin: layoutMetricsRef.current.padX,
      maxLeft,
      from: { centre: centreAt(fromScale), width: widthAt(fromScale), left: fromLeft },
    });
  };

  // Where scrollLeft puts a page across: centred in the band between the side
  // panels, or with its left margin showing when it is wider than the band.
  // A page jump and a Horizontal switch land a page here (KAL-713); in a
  // column every page shares the centre line, so it is the centre either way.
  const pageScrollLeftRef = useRef(null);
  // Set when a Horizontal switch lands the page across (see appliedColumnRef).
  const columnLandedRef = useRef(false);
  // Set at load until the first pages are laid out (see openingLandRef's effect).
  const openingLandRef = useRef(false);
  // Where it opens, and the scroll that put it there. The sizes of the later
  // pages come in after the first draw and would push the page away: it is put
  // back in the same frame until they are all in or the reader moves.
  const startPlaceRef = useRef(startPlace);
  const startHeldRef = useRef(null);
  // The list of page sizes with every sheet's own size in it, once asked for.
  const lastSizesRef = useRef(null);
  // The later sheets' sizes are still coming in (a page turned, copied or
  // deleted changes the sizes too, and keeps its zoom).
  const sizesArrivingRef = useRef(false);
  // The fit asked for right after a document loads keeps a saved spot where it is.
  // 'done': the page opened at the fit it had. 'fit': the window changed, so fit it again.
  const startFitRef = useRef(null);
  const landAtPlaceRef = useRef(null);
  pageScrollLeftRef.current = (pageIndex, nextScale = scaleRef.current) => {
    const el = scrollerRef.current;
    const dim = dimsPtRef.current[pageIndex];
    if (!el || !dim) return el?.scrollLeft || 0;
    const side = sideInsetRef.current;
    const band = Math.max(1, el.clientWidth - side.left - side.right);
    const width = dim.w * nextScale;
    const left = getPageLeftAtScale(pageIndex, nextScale) - side.left;
    const target = width <= band ? left - (band - width) / 2 : left - layoutMetricsRef.current.padX;
    return Math.min(Math.max(0, target), getHorizontalScrollMax(nextScale));
  };

  const clampHorizontalScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || zoomInteractionRef.current || mobileTouchRef.current?.mode === 'pinch') return;
    // A side room change not yet in the DOM (syncSideRoom just ran, its
    // commit is pending): the max below is for the new room while the content
    // still has the old one, so a clamp now dropped the page sideways for a
    // frame (KAL-863: 110 px right on closing Search). The room's own layout
    // effect moves scrollLeft with it.
    if (appliedSideRoomRef.current !== sideRoomRef.current) return;
    const maxLeft = getHorizontalScrollMax(scaleRef.current);
    const nextLeft = Math.min(Math.max(0, el.scrollLeft), maxLeft);
    if (Math.abs(el.scrollLeft - nextLeft) > 0.5) el.scrollLeft = nextLeft;
  }, [getHorizontalScrollMax]);

  // Where a pan may take scrollLeft from here (docs/VIEWER-PAN-ZOOM-RULES.md):
  // a page that fits the band between the side panels never moves sideways,
  // except to slide out from under a panel that opened over it.
  const getHorizontalPanRange = useCallback(() => {
    const el = scrollerRef.current;
    const scale = scaleRef.current;
    const maxLeft = getHorizontalScrollMax(scale);
    if (!el || zoomInteractionRef.current || mobileTouchRef.current?.mode === 'pinch') {
      return { lo: 0, hi: maxLeft, fits: false };
    }
    const pageWidth = widestPagePtRef.current * scale;
    return resolveHorizontalPanRange({
      scrollLeft: el.scrollLeft,
      maxLeft,
      pageLeft: sideRoomRef.current.left + (getColumnWidthAtScale(scale) - pageWidth) / 2 - el.scrollLeft,
      pageWidth,
      viewportWidth: containerWRef.current,
      insetLeft: sideInsetRef.current.left,
      insetRight: sideInsetRef.current.right,
      margin: layoutMetricsRef.current.padX,
    });
  }, [getColumnWidthAtScale, getHorizontalScrollMax]);

  // ---- load document --------------------------------------------------------
  // Owner 2026-10-01 (instant page operations): when the new source is a page
  // view over the SAME loaded document (utils/pageViewDocument.js), it is
  // swapped in place before the browser paints — zoom and scroll kept, the
  // page under the reader kept under the reader, moved pages painted from the
  // raster cache — instead of a fresh open.
  const latestActiveSourceRef = useRef(activeSource);
  latestActiveSourceRef.current = activeSource;
  const pageViewAnchorRef = useRef(null);
  const pageViewSwapSeqRef = useRef(0);
  useLayoutEffect(() => {
    const next = documentSource;
    const prev = pdfRef.current;
    if (!prev || !isPdfDocumentProxy(next) || next === prev) return;
    if (getPageViewBase(next) !== getPageViewBase(prev)) return;
    const seq = ++pageViewSwapSeqRef.current;
    // Anchor: the page at the top of the reader and how far into it.
    const el = scrollerRef.current;
    const index = Math.max(0, (currentPageRef.current || 1) - 1);
    const key = pageViewKey(prev, index);
    const offset = el ? el.scrollTop - (topsRef.current[index] ?? 0) : 0;
    pdfRef.current = next;
    numPagesRef.current = next.numPages;
    thumbCacheRef.current.clear();
    const known = getPageViewSizes(next) || {};
    const fallback = Object.values(known)[0] || { width: 612, height: 792 };
    const sizes = Array.from({ length: next.numPages }, (_, i) => {
      const size = known[i + 1] || fallback;
      return { w: size.width, h: size.height };
    });
    // Where the anchor page went: the same content nearest its old slot.
    let anchor = -1;
    for (let d = 0; d < next.numPages && anchor < 0; d += 1) {
      if (index - d >= 0 && pageViewKey(next, index - d) === key) anchor = index - d;
      else if (index + d < next.numPages && pageViewKey(next, index + d) === key) anchor = index + d;
    }
    pageViewAnchorRef.current = {
      index: anchor >= 0 ? anchor : Math.min(index, next.numPages - 1),
      offset: anchor >= 0 ? offset : 0,
    };
    if (currentPageRef.current > next.numPages) currentPageRef.current = next.numPages;
    setActiveSource(next);
    setNumPages(next.numPages);
    setPageSizes(sizes.slice());
    const missing = sizes.map((_, i) => i).filter((i) => !known[i + 1]);
    if (missing.length === 0) return;
    (async () => {
      const measured = await Promise.all(missing.map(async (i) => {
        try {
          const vp = (await next.getPage(i + 1)).getViewport({ scale: 1 });
          return { i, size: { w: vp.width, h: vp.height } };
        } catch { return null; }
      }));
      if (seq !== pageViewSwapSeqRef.current || pdfRef.current !== next) return;
      measured.forEach((m) => { if (m) sizes[m.i] = m.size; });
      setPageSizes(sizes.slice());
    })();
  }, [documentSource]);

  useEffect(() => {
    let cancelled = false;
    const loadStartedAt = performance.now();
    const externalPdf = isPdfDocumentProxy(activeSource) ? activeSource : null;
    const params = buildGetDocumentParams(activeSource, activePassword);
    let task = null;
    const unload = () => {
      cancelled = true;
      const next = latestActiveSourceRef.current;
      const prev = pdfRef.current;
      // A page-view swap (above) already replaced the document in place.
      // (On unmount `next` is still this run's source, so it unloads.)
      if (prev && next !== activeSource && isPdfDocumentProxy(next)
        && getPageViewBase(next) === getPageViewBase(prev)) return;
      try { task?.destroy?.(); } catch { /* noop */ }
      pdfRef.current = null;
      thumbCacheRef.current.clear();
      if (prev) {
        pageRasterCacheClearDocument(rasterDocBasePrefix(prev));
        if (getPageViewBase(prev) !== getPageViewBase(externalPdf)) void destroyPdfDocument(prev);
      }
      cb.current.onPageContainersChange?.({}, { reason: 'document_unload', count: 0 });
      cb.current.onDocumentUnload?.();
    };
    if (externalPdf && pdfRef.current === externalPdf) return unload;
    pendingViewportFitRef.current = null;
    setPageSizes([]); setNumPages(0); rangeNowRef.current = [0, -1]; setRange(rangeNowRef.current);
    pageContainerMapRef.current = {};
    if (!externalPdf && !params) return undefined;

    task = externalPdf ? null : pdfjsLib.getDocument(params);
    (async () => {
      try {
        const pdf = externalPdf || await task.promise;
        if (cancelled) {
          if (!externalPdf) void destroyPdfDocument(pdf);
          return;
        }
        pdfRef.current = pdf;
        numPagesRef.current = pdf.numPages;
        setNumPages(pdf.numPages);

        // Paint page 1 immediately. The old path serially fetched metadata for
        // every page before React was allowed to mount a single canvas, which
        // made long PDFs feel dramatically slower than native viewers.
        const firstPage = await pdf.getPage(1);
        if (cancelled) return;
        const firstViewport = firstPage.getViewport({ scale: 1 });
        const firstSize = { w: firstViewport.width, h: firstViewport.height };
        // Back after a reload: the sheets' own sizes as last seen, so the page
        // stands in its place from the first draw. They are read again below.
        const keptSizes = unpackPageSizes(startPlaceRef.current?.sizes, pdf.numPages);
        const sizes = keptSizes || Array.from({ length: pdf.numPages }, () => ({ ...firstSize }));
        sizes[0] = { ...firstSize };
        // A kept Double view opens fitted to its first pair, so page 2's own
        // size is read before the first layout (one extra page, Double only).
        if (spreadModeRef.current === 'double' && pdf.numPages >= 2) {
          const secondViewport = (await pdf.getPage(2)).getViewport({ scale: 1 });
          if (cancelled) return;
          sizes[1] = { w: secondViewport.width, h: secondViewport.height };
        }
        setPageSizes(sizes.slice());

        const el = scrollerRef.current;
        const cw = el ? el.clientWidth : 800;
        const hasViewport = el && !isInTabBehind(el) && cw > 0 && el.clientHeight > 0;
        // Inactive tabs can finish loading behind. Fit once the real
        // viewport appears, rather than fitting a zero-sized box to the zoom floor.
        if (!hasViewport) pendingViewportFitRef.current = { source: activeSource, target: 'fit' };
        // A fresh open lands on Fit page (PDFViewer asks for it right after
        // onDocumentLoaded). Start at that same scale, measured the way
        // zoomToScale('fit') measures it, so page 1 is drawn once at its final
        // size instead of first at fit-width and again a moment later (owner
        // 2026-10-04: one draw, nothing jumps).
        if (hasViewport) readTopStripsRef.current?.(el);
        const metrics = layoutMetricsRef.current;
        const side = sideInsetRef.current;
        // A kept Double / Cover view fits the first row: the pair's two widths
        // and the gap (Cover's lone page 1 holds a pair's slot: twice its own).
        // A Grid view fits N of page 1's width (the other pages' sizes come later).
        const gridN = gridColumns(spreadModeRef.current, pdf.numPages);
        const firstPair = spreadModeRef.current === 'double' ? sizes[1] || firstSize : firstSize;
        let firstRowW = gridN ? gridN * firstSize.w + (gridN - 1) * metrics.gap
          : spreadModeRef.current === 'single' ? firstSize.w : firstSize.w + metrics.gap + firstPair.w;
        let firstRowH = spreadModeRef.current === 'double' ? Math.max(firstSize.h, firstPair.h) : firstSize.h;
        // Across (Horizontal Double, Cover or Grid) fits the first column:
        // its pages one above the other (#2052).
        const columnN = stripViewRef.current ? stripColumnPageCount(stripSpreadMode(spreadModeRef.current), pdf.numPages) : 0;
        if (columnN) {
          firstRowW = firstSize.w;
          firstRowH = columnN * firstSize.h + (columnN - 1) * metrics.gap;
        }
        const startMode = startPlaceRef.current?.mode;
        const fitPageScale = hasViewport ? computeFitScale({
          mode: startMode === 'fitWidth' || startMode === 'fitHeight' ? startMode : 'fitPage',
          pageW: firstRowW,
          pageH: firstRowH,
          viewportW: Math.max(1, cw - side.left - side.right),
          viewportH: Math.max(1, el.clientHeight - topInsetRef.current),
          padX: metrics.padX,
          gap: metrics.gap,
          padTop: metrics.padTop,
          padBottom: metrics.padBottom,
        }) : NaN;
        // A fitted sheet keeps the very zoom it had while the window is the same size.
        const keptFit = startPlaceRef.current?.fit;
        startFitRef.current = !startPlaceRef.current || startMode === 'manual' ? null
          : keptFit?.w === cw && keptFit.h === el?.clientHeight ? 'done' : 'fit';
        const cameBackScale = Number(startPlaceRef.current?.scale) || (startFitRef.current === 'done' ? keptFit.scale : 0);
        const fit = !hasViewport ? scaleRef.current : cameBackScale > 0
          ? Math.min(getMaximumScaleForLayout(sizes, isMobileSurface), cameBackScale)
          : Number.isFinite(fitPageScale) && fitPageScale > 0
          ? Math.min(getMaximumScaleForLayout(sizes, isMobileSurface), Math.max(
            getMinimumScaleForLayout(spreadModeRef.current === 'single' ? sizes : [{ w: firstRowW }], el.clientHeight, metrics, cw),
            fitPageScale,
          ))
          : Math.max(0.2, Math.min(2, getFloorWidthForContainer(cw, metrics) / (sizes[0]?.w || 612)));
        setScale(fit); scaleRef.current = fit; prevScaleRef.current = fit;
        phoneOpenFitScaleRef.current = hasViewport && !cameBackScale ? fit : null;
        setLiveZoom(1); liveZoomRef.current = 1;
        currentPageRef.current = 1;
        lastFitRef.current = null;
        if (el) {
          // Past any left side-panel room: the page starts centred in the viewer.
          el.scrollLeft = sideRoomRef.current.left;
          el.scrollTop = 0;
          openingLandRef.current = true;
        }

        cb.current.onDocumentLoaded?.({
          pageCount: pdf.numPages,
          currentPageNumber: 1,
          zoomValue: Math.round(fit * 100),
          raw: pdf,
        });
        postNativePdfDiagnostic('first-page-layout', {
          ms: Math.round(performance.now() - loadStartedAt),
          pageCount: pdf.numPages,
        });

        // Refine mixed-size documents behind the already-visible first page.
        // Small batches avoid both a render per page and a single large burst.
        for (let start = 2; start <= pdf.numPages; start += 8) {
          const end = Math.min(pdf.numPages, start + 7);
          const batch = await Promise.all(Array.from({ length: end - start + 1 }, async (_, offset) => {
            const pageNumber = start + offset;
            const pg = await pdf.getPage(pageNumber);
            const vp = pg.getViewport({ scale: 1 });
            return { pageNumber, size: { w: vp.width, h: vp.height } };
          }));
          if (cancelled) return;
          batch.forEach(({ pageNumber, size }) => { sizes[pageNumber - 1] = size; });
          sizesArrivingRef.current = true;
          const next = sizes.slice();
          if (end === pdf.numPages) lastSizesRef.current = next;
          setPageSizes(next);
        }
        if (pdf.numPages < 2) requestAnimationFrame(() => { startHeldRef.current = null; });

        try {
          const outline = await extractPdfOutlineBookmarks(pdf);
          if (!cancelled && Array.isArray(outline)) {
            bookmarksRef.current = outline;
            if (outline.length > 0) cb.current.onPDFBookmarksAvailable?.(outline);
          }
        } catch { /* bookmarks are best-effort; never block the render path */ }
      } catch (err) {
        if (cancelled || err?.name === 'RenderingCancelledException') return;
        console.warn('[PdfjsViewerContainer] document load failed', err?.name, err?.message, err?.stack);
        cb.current.onDocumentLoadFailed?.({ error: err, message: err?.message || String(err) });
        cb.current.onPageContainersChange?.({}, { reason: 'document_load_failed', count: 0 });
      }
    })();

    return unload;
  }, [activeSource, activePassword]);

  // ---- layout: cumulative offsets ------------------------------------------
  const layout = useMemo(() => {
    const metrics = layoutMetrics;
    // Continuous off: lay out only the current row (the other pages hide the
    // way a Space hides pages), laid out on its own (pagedRowSpread).
    let shownPages = visiblePageNumbers;
    let rowSpread = spreadMode;
    let paged = { rows: [], index: -1 };
    if (pagedView) {
      const rows = pagedRows({ pageSizes, visiblePageNumbers, spread: spreadMode });
      const index = pagedRowIndex(rows, soloPage ?? currentPageRef.current ?? 1);
      if (index >= 0) {
        shownPages = rows[index];
        rowSpread = pagedRowSpread(rows[index], spreadMode, index);
        paged = { rows, index };
      }
    }
    const { dims, tops, widestPt, height: y, stack, place } = buildVisiblePageStack({
      pageSizes, visiblePageNumbers: shownPages, rotation, scale,
      padTop: metrics.padTop, gap: metrics.gap, spread: stripView ? stripSpreadMode(rowSpread) : rowSpread,
    });
    // One column for every page (src/utils/pdfPageColumn.js).
    const columnW = resolveDocumentColumnWidth({
      viewportWidth: containerW,
      widestPageWidth: widestPt * scale,
      padX: metrics.padX,
    });
    const contentW = columnW + sideRoom.left + sideRoom.right;
    // rawTotalH is the un-offset content height; the FIT predicate must use this,
    // never the padTop-inclusive height. padTop vertically centers any document
    // shorter than the viewport (single page / fitting page) via marginTop on the
    // content node — NOT via scroll, so scroll stays in [0, scrollHeight-clientHeight]
    // and never goes negative. Content taller than the viewport (overflow case)
    // yields padTop=0 and the layout is unchanged.
    const rawTotalH = y + metrics.padBottom;
    // padTop = centring margin + the scroll room above page 1 kept for the tool
    // strips overlaying the top of the viewer (topRoom, 0 when none).
    const { padTop, contentHeight } = resolveVerticalPlacement({
      containerHeight: containerH,
      rawTotalHeight: rawTotalH,
      topRoom,
    });
    return { tops, dims, stack, place, paged, widestPt, columnW, totalH: rawTotalH, rawTotalH, padTop, contentHeight, contentW };
  }, [pageSizes, visiblePageNumbers, scale, rotation, containerW, containerH, layoutMetrics, topRoom, sideRoom, spreadMode, pagedView, soloPage, stripView]);

  // A Space changes the page stack, not the physical page being read.
  // Capture its old scroll offset before React applies the filtered layout.
  const previousSpaceLayoutRef = useRef(null);
  const spaceLayoutAnchorRef = useRef(null);
  const previousSpaceLayout = previousSpaceLayoutRef.current;
  // A page view change (Single / Double / Cover, Continuous on / off) keeps the page too.
  if (previousSpaceLayout && (previousSpaceLayout.visiblePages !== visiblePageNumbers
    || previousSpaceLayout.spread !== spreadMode || previousSpaceLayout.paged !== pagedView
    || previousSpaceLayout.strip !== stripView)) {
    const el = scrollerRef.current;
    const index = Math.max(0, (currentPageRef.current || 1) - 1);
    if (el && !previousSpaceLayout.layout.dims[index]?.hidden && !layout.dims[index]?.hidden) {
      // Into or out of Horizontal the page lands the way a page jump lands
      // it (its top below the strips, centred across); its old offset was
      // measured along the other direction.
      const turned = previousSpaceLayout.strip !== stripView;
      spaceLayoutAnchorRef.current = { index,
        offset: turned ? null : el.scrollTop - previousSpaceLayout.layout.tops[index] - previousSpaceLayout.layout.padTop,
      };
    }
  }
  previousSpaceLayoutRef.current = { visiblePages: visiblePageNumbers, spread: spreadMode, paged: pagedView, strip: stripView, layout };
  pagedRowsRef.current = layout.paged;
  // Sheets of mixed sizes: a row of another size gets its own fit, as long as
  // the zoom is still the one a fit gave. True when that changed the zoom.
  const refitRow = (landing) => {
    const fit = lastFitRef.current;
    const before = scaleRef.current;
    if (!fit || !(fit.scale > 0) || Math.abs(before - fit.scale) > 1e-3
      || gestureRef.current || startHeldRef.current || startFitRef.current) return false;
    autoFitModeRef.current = fit.mode;
    zoomToScaleRef.current?.(fit.mode, { auto: true, landing });
    const changed = Math.abs(scaleRef.current - before) > 1e-4;
    if (!changed) autoFitModeRef.current = null;
    return changed;
  };
  const rowRefittedRef = useRef(false);
  // A turned-to row lands at its top, or at its foot when turning back.
  useLayoutEffect(() => {
    const landing = pagedLandingRef.current;
    pagedLandingRef.current = null;
    const el = scrollerRef.current;
    if (!landing || !el) return;
    if (refitRow(landing)) { rowRefittedRef.current = true; return; }
    // A row that fits the view has no foot to land on: it lands where turning
    // forward lands it, so the page keeps one spot both ways.
    const rowH = Math.max(0, ...layout.stack.filter((dim) => !dim.hidden).map((dim) => dim.h)) * scaleRef.current;
    const rowFits = rowH <= el.clientHeight - Math.min(topInsetRef.current, el.clientHeight) + 1;
    if (landing === 'bottom' && !rowFits) { el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight); return; }
    // The row's top lands the way a page jump lands a page (goToPage).
    const first = layout.dims.findIndex((dim) => !dim.hidden);
    if (first < 0) return;
    el.scrollTop = resolvePageLandingScrollTop({
      padTop: layout.padTop,
      pageTop: layout.tops[first] - layoutMetricsRef.current.gap * scaleRef.current,
      fixedTopInset: layoutMetricsRef.current.padTop,
      overlayInset: topInsetRef.current,
    });
  }, [layout]);
  useLayoutEffect(() => {
    const anchor = spaceLayoutAnchorRef.current;
    spaceLayoutAnchorRef.current = null;
    const el = scrollerRef.current;
    if (!anchor || !el) return;
    if (anchor.offset == null) {
      el.scrollTop = resolvePageLandingScrollTop({
        padTop: layout.padTop,
        pageTop: layout.tops[anchor.index] - layoutMetricsRef.current.gap * scaleRef.current,
        fixedTopInset: layoutMetricsRef.current.padTop,
        overlayInset: topInsetRef.current,
      });
      el.scrollLeft = pageScrollLeftRef.current(anchor.index);
      // This landing already places the page across; the centre-line hold
      // below must not shift it again by half the column's change.
      columnLandedRef.current = true;
      return;
    }
    el.scrollTop = Math.max(0, layout.tops[anchor.index] + layout.padTop + anchor.offset);
  }, [layout]);

  dimsPtRef.current = layout.dims;
  pageSizesNowRef.current = pageSizes;
  stackPtRef.current = layout.stack;
  spreadPlaceRef.current = layout.place;
  widestPagePtRef.current = layout.widestPt;
  containerWRef.current = containerW;
  containerHRef.current = containerH;
  topsRef.current = layout.tops;
  padTopRef.current = layout.padTop;

  // Phone: a viewer resize under a finger (or under a spring / glide) must not
  // move a fitting page by half the change in one frame (resolveFitCentreShift).
  const stepLayoutShift = useCallback(() => {
    layoutShiftRafRef.current = 0;
    const shown = layoutShiftRef.current.frame(performance.now());
    layoutShiftYRef.current = shown.y;
    if (shown.active && !layoutShiftRef.current.held()) layoutShiftRafRef.current = requestAnimationFrame(stepLayoutShift);
    setLiveGestureFrame((frame) => frame + 1);
  }, []);
  const releaseLayoutShift = useCallback(() => {
    lastPhoneGestureEndRef.current = performance.now();
    const hold = layoutShiftRef.current;
    if (!hold.held()) return;
    hold.release(performance.now());
    if (!layoutShiftRafRef.current) layoutShiftRafRef.current = requestAnimationFrame(stepLayoutShift);
  }, [stepLayoutShift]);
  const fitPlacementRef = useRef(null);
  useLayoutEffect(() => {
    const next = { scale, room: topRoom, height: containerH, centerPad: layout.padTop - topRoom };
    const shift = resolveFitCentreShift(fitPlacementRef.current, next);
    fitPlacementRef.current = next;
    if (!shift || !isMobileSurface) return;
    const mode = mobileTouchRef.current?.mode;
    const held = mode === 'pan' || mode === 'pinch';
    // Also just after a lift: Safari's toolbar settles right after a gesture.
    const moving = held || elasticRef.current || layoutShiftRef.current.active()
      || panMomentumRef.current?.isRunning() || performance.now() - lastPhoneGestureEndRef.current < 1500;
    if (!moving) return;
    layoutShiftRef.current.absorb(shift, performance.now(), { held });
    stepLayoutShift();
  }, [containerH, isMobileSurface, layout.padTop, scale, stepLayoutShift, topRoom]);
  useEffect(() => () => {
    if (layoutShiftRafRef.current) cancelAnimationFrame(layoutShiftRafRef.current);
  }, []);

  // After a page-view swap, keep the page the reader was on under the reader
  // (it may have moved, or pages above it may have come or gone).
  useLayoutEffect(() => {
    const anchor = pageViewAnchorRef.current;
    const el = scrollerRef.current;
    if (!anchor || !el || layout.tops.length !== numPagesRef.current) return;
    pageViewAnchorRef.current = null;
    const top = layout.tops[anchor.index];
    if (!Number.isFinite(top)) return;
    el.scrollTop = Math.max(0, top + anchor.offset);
    const previous = currentPageRef.current;
    currentPageRef.current = anchor.index + 1;
    if (previous !== currentPageRef.current) {
      cb.current.onPageChanged?.({
        currentPageNumber: currentPageRef.current,
        previousPageNumber: previous ?? null,
        pageCount: numPagesRef.current,
        raw: { scrollTop: el.scrollTop },
      });
    }
  }, [layout]);

  // ---- current-page detection + onPageChanged ------------------------------
  const detectCurrentPage = useCallback(() => {
    const el = scrollerRef.current;
    const tops = topsRef.current;
    const dims = dimsPtRef.current;
    if (!el || !tops.length) return;
    // tops are in raw content space; padTop (the centering margin) shifts the
    // painted pages down by that much relative to the scroll origin.
    const padTop = padTopRef.current;
    // UX 2026-09-23 (owner: right rail audit): the current page is the one
    // with the largest visible share of itself, and a page that stays fully
    // visible stays current (pickCurrentPage has the full rule + why). The old
    // viewport-midpoint rule named page N+1 right after a jump to a short page N.
    // Merge 2026-09-23: "visible" starts BELOW any tool strips over the top
    // (topInsetRef, owner: scroll the page out from under toolbars).
    const inset = Math.min(topInsetRef.current, el.clientHeight);
    const viewTop = el.scrollTop - padTop;
    // Horizontal (KAL-713): the same rule across, between the side panels.
    const side = sideInsetRef.current;
    const across = stripViewRef.current;
    // Horizontal Double / Cover / Grid (KAL-716): across to the column, then down it.
    const columns = across ? spreadPlaceRef.current?.columns : null;
    const page = columns ? pickCurrentPageInColumns({
      columns,
      lefts: dims.map((_, i) => getPageLeftAtScaleRef.current(i, scaleRef.current)),
      widths: dims.map((d) => (d.hidden ? 0 : d.w) * scaleRef.current),
      tops,
      heights: dims.map((d) => (d.hidden ? 0 : d.h) * scaleRef.current),
      viewLeft: el.scrollLeft + side.left,
      viewRight: el.scrollLeft + el.clientWidth - side.right,
      viewTop: viewTop + inset,
      viewBottom: viewTop + el.clientHeight,
      currentPage: currentPageRef.current,
    }) : pickCurrentPage({
      pageTops: across ? dims.map((_, i) => getPageLeftAtScaleRef.current(i, scaleRef.current)) : tops,
      pageHeights: dims.map((d) => (across ? (d.hidden ? 0 : d.w) : d.h) * scaleRef.current),
      viewTop: across ? el.scrollLeft + side.left : viewTop + inset,
      viewBottom: across ? el.scrollLeft + el.clientWidth - side.right : viewTop + el.clientHeight,
      currentPage: currentPageRef.current,
    });
    clampHorizontalScroll();
    // A page jump still gliding keeps the page it is heading to (set by goToPage).
    if (pageGlideHoldsPageRef.current) return;
    if (page !== currentPageRef.current) {
      const prev = currentPageRef.current;
      currentPageRef.current = page;
      cb.current.onPageChanged?.({
        currentPageNumber: page,
        previousPageNumber: prev ?? null,
        pageCount: numPagesRef.current,
        raw: { scrollTop: el.scrollTop },
      });
    }
  }, [clampHorizontalScroll]);

  // ---- which pages are mounted ---------------------------------------------
  const recomputeWindow = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || isInTabBehind(el) || !el.clientWidth || !el.clientHeight || !layout.tops.length) return;
    // layout.tops are raw-content-space; padTop shifts pages down relative to
    // scroll, so the visibility window is expressed in raw space by subtracting it.
    const padTop = layout.padTop;
    const top = el.scrollTop - padTop;
    const vh = el.clientHeight;
    const over = vh * 1.2;
    let first = -1; let last = -1;
    let visibleFirst = -1; let visibleLast = -1;
    // Horizontal (KAL-713): every page shares one top, so the pages across
    // the view (and the same overscan either side) decide instead.
    const strip = Boolean(layout.place?.strip);
    const vw = el.clientWidth;
    const left = el.scrollLeft;
    for (let i = 0; i < layout.tops.length; i += 1) {
      if (layout.dims[i].hidden) continue;
      const t = strip ? getPageLeftAtScaleRef.current(i, scale) : layout.tops[i];
      const b = t + (strip ? layout.dims[i].w : layout.dims[i].h) * scale;
      const from = strip ? left : top;
      const span = strip ? vw : vh;
      const room = strip ? vw * 1.2 : over;
      if (b >= from - room && t <= from + span + room) { if (first === -1) first = i; last = i; }
      if (b >= from && t <= from + span) {
        if (visibleFirst === -1) visibleFirst = i;
        visibleLast = i;
      }
    }
    if (first === -1) { first = 0; last = -1; }
    else if (visibleFirst !== -1 && visibleLast !== -1) {
      const maxOverscanPages = isMobileSurface
        ? MOBILE_MAX_OVERSCAN_PAGES
        : DESKTOP_MAX_OVERSCAN_PAGES;
      const visibleCount = visibleLast - visibleFirst + 1;
      const availableBefore = visibleFirst - first;
      const availableAfter = last - visibleLast;
      let beforeCount = Math.min(availableBefore, Math.floor(maxOverscanPages / 2));
      let afterCount = Math.min(availableAfter, maxOverscanPages - beforeCount);
      beforeCount = Math.min(availableBefore, maxOverscanPages - afterCount);
      first = visibleFirst - beforeCount;
      last = visibleLast + afterCount;
      // Keep this explicit: visible pages are never sacrificed to the overscan budget.
      if (last - first + 1 < visibleCount) {
        first = visibleFirst;
        last = visibleLast;
      }
    }
    if (openVisibleFirst && visibleFirst !== -1 && !mountCatchUpRef.current && rangeNowRef.current[1] < rangeNowRef.current[0]) {
      mountCatchUpRef.current = { step: true, frame: 0, idle: true, since: performance.now() };
    }
    const catchUp = mountCatchUpRef.current;
    if (catchUp && !fastGlideRef.current && visibleFirst !== -1) {
      // One step per frame; calls between frames (scroll events) wait.
      const prev = rangeNowRef.current;
      // Pages scrolled on screen mount at once, even between steps (the open
      // wait can hold the next step for seconds); only the overscan waits.
      const coversVisible = prev[1] >= prev[0] && prev[0] <= visibleFirst && prev[1] >= visibleLast;
      const next = catchUp.step || !coversVisible
        ? stepMountWindow(prev, [first, last], [visibleFirst, visibleLast])
        : prev;
      catchUp.step = false;
      if (next[0] === first && next[1] === last) mountCatchUpRef.current = null;
      else if (!catchUp.frame) {
        const stepNext = () => {
          const live = mountCatchUpRef.current;
          // A newer catch-up (a glide slowing down) replaced this one.
          if (live !== catchUp) return;
          // At open, no page off screen mounts before the pages on screen show
          // (drawn, and no longer held as blank sheets waiting for marks).
          if (live.idle && performance.now() - live.since < OPEN_DRAWN_WAIT_MS) {
            const [vf, vl] = visiblePageRangeRef.current || [];
            let waiting = scrollerRef.current?.getAttribute('data-hold-pages') === 'true';
            for (let i = vf; i >= 0 && i <= vl && !waiting; i += 1) {
              if (layout.dims[i]?.hidden) continue;
              const pageDiv = scrollerRef.current?.querySelector(`.survey-pdfjs-page-div[data-page-number="${i + 1}"]`);
              waiting = !!pageDiv && !pageDiv.hasAttribute('data-raster-shown');
            }
            if (waiting) { live.frame = requestAnimationFrame(stepNext); return; }
          }
          live.frame = 0; live.step = true;
          recomputeWindowRef.current?.();
        };
        // At open, the next page waits until the main thread is free (the
        // page on screen drawing, its marks showing), at most OPEN_STEP_WAIT_MS.
        catchUp.frame = catchUp.idle && typeof requestIdleCallback === 'function'
          ? requestIdleCallback(stepNext, { timeout: OPEN_STEP_WAIT_MS })
          : requestAnimationFrame(stepNext);
      }
      first = next[0]; last = next[1];
    }
    const asked = rangeNowRef.current;
    // A fast finger glide keeps what is mounted (GLIDE_MOUNT_HOLD_SPEED).
    const hold = fastGlideRef.current && asked[1] >= asked[0];
    if (!hold && (asked[0] !== first || asked[1] !== last)) {
      rangeNowRef.current = [first, last];
      setRange(rangeNowRef.current);
    }
    detectCurrentPage();
    visiblePageRangeRef.current = [visibleFirst, visibleLast];
    rasterQueueRef.current?.pump();
  }, [layout, scale, detectCurrentPage, isMobileSurface, openVisibleFirst]);
  recomputeWindowRef.current = recomputeWindow;

  // A tab behind still has a layout, and on a phone it is taller there (Home
  // hides the header), so the browser clamps its scroll and the page came back
  // a header's height low. Put the scroll back once the view has its old size.
  const frontScrollRef = useRef(null);
  const restoreFrontScrollRef = useRef(false);
  // A phone turned while zoomed in (utils/turnedView.js): the last scroll in the
  // view's old size, and the spot to put back once the new one is laid out.
  const steadyScrollRef = useRef(null);
  const turnedSpotRef = useRef(null);
  const cutLandingRef = useRef(null);
  const holdTurnedViewRef = useRef(null);
  const restoreFrontScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!restoreFrontScrollRef.current || !el || isInTabBehind(el)) return;
    if (el.clientHeight !== containerHRef.current) return;
    restoreFrontScrollRef.current = false;
    const kept = frontScrollRef.current;
    if (!kept || pendingViewportFitRef.current) return;
    if (Math.abs(el.scrollTop - kept.top) > 0.5) el.scrollTop = kept.top;
    if (Math.abs(el.scrollLeft - kept.left) > 0.5) el.scrollLeft = kept.left;
  }, []);
  useLayoutEffect(() => {
    restoreFrontScrollRef.current = tabActive;
    if (tabActive) restoreFrontScroll();
  }, [tabActive, restoreFrontScroll]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    let turnedAt = -Infinity;
    const update = () => {
      // A hidden tab has no viewport; keep its last measured page window.
      if (isInTabBehind(el)) return;
      restoreFrontScroll();
      holdTurnedViewRef.current?.();
      // The page stood where its last fit put it when the view changed size: the
      // browser may cut that scroll before the fit that follows (zoomToScale).
      const stood = steadyScrollRef.current;
      const fit = lastFitRef.current;
      if (stood && fit?.landedTop != null && !fit.pageLeft && stood.scale === scaleRef.current
        && (el.clientWidth !== containerWRef.current || el.clientHeight !== containerHRef.current)
        && Math.abs(stood.top - fit.landedTop) < 2) fit.stoodAt = performance.now();
      // The header settles into its new width a beat after a turn, which gives
      // the page more room with no resize of the window: fit it again.
      if (isPhoneLayout()) {
        if (isTurn(containerWRef.current, el.clientWidth)) turnedAt = performance.now();
        const fitted = lastFitRef.current;
        if (fitted && performance.now() - turnedAt < 1000
          && fitted.viewW === el.clientWidth && fitted.viewH !== el.clientHeight) {
          window.dispatchEvent(new Event('resize'));
        }
      }
      if (el.clientWidth > 0) setContainerW(el.clientWidth);
      // containerH drives padTop (vertical centering). Guard against a 0 height
      // during mount/teardown so padTop doesn't transiently center against nothing.
      const h = el.clientHeight;
      if (h > 0) setContainerH(h);
      // Showing a tab may match the cached dimensions exactly; still resume its fit.
      if (el.clientWidth > 0 && h > 0 && pendingViewportFitRef.current) {
        setViewportFitRevision((revision) => revision + 1);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => (isMobileSurface ? watchPhoneEdges() : undefined), [isMobileSurface]);

  // The tool bar folding away or back moves the viewer's top edge
  // (holdPagesThroughEdgeChange): take the new height in that same frame and
  // keep the page on its spot, instead of a frame late from the observer.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    let anchor = null;
    const onHold = () => {
      // A glide still running (the bar shown again mid-fold) counts where the
      // page is drawn now, so the next hold starts from there, not from home.
      const glide = edgeGlideRef.current;
      let drawnOff = 0;
      if (glide) {
        const progress = glide.animation.effect?.getComputedTiming?.().progress;
        if (glide.animation.playState === 'running' && Number.isFinite(progress)) drawnOff = glide.from * (1 - progress);
        glide.animation.cancel();
        edgeGlideRef.current = null;
      }
      anchor = isInTabBehind(el) || !el.clientHeight ? null : el.getBoundingClientRect().top + padTopRef.current - el.scrollTop + drawnOff;
    };
    const onSettle = () => {
      if (anchor == null) return;
      const was = anchor;
      anchor = null;
      const h = el.clientHeight;
      if (h > 0 && h !== containerHRef.current) flushSync(() => setContainerH(h));
      const { scrollTop, leftover } = resolveEdgeHold({
        anchor: was,
        scrollerTop: el.getBoundingClientRect().top,
        padTop: padTopRef.current,
        maxScrollTop: el.scrollHeight - el.clientHeight,
      });
      el.scrollTop = scrollTop;
      // Scrolling can't hold it all (the top of a file): draw the page where
      // it was and glide it home with the bar. Added on top of any live-zoom
      // transform, and gone when it ends, so nothing is left behind.
      const content = contentRef.current;
      if (leftover && content && typeof content.animate === 'function' && !prefersReducedMotion()) {
        const animation = content.animate(
          [{ transform: `translateY(${leftover}px)` }, { transform: 'translateY(0px)' }],
          { duration: TOOL_BAR_FOLD_MS, easing: TOOL_BAR_FOLD_EASE, composite: 'add' },
        );
        const glide = { animation, from: leftover };
        edgeGlideRef.current = glide;
        animation.onfinish = () => { if (edgeGlideRef.current === glide) edgeGlideRef.current = null; };
      }
    };
    document.addEventListener(VIEWER_EDGE_HOLD_EVENT, onHold);
    document.addEventListener(VIEWER_EDGE_SETTLE_EVENT, onSettle);
    return () => {
      document.removeEventListener(VIEWER_EDGE_HOLD_EVENT, onHold);
      document.removeEventListener(VIEWER_EDGE_SETTLE_EVENT, onSettle);
    };
  }, [pageSizes?.length || 0]);

  // ---- scroll room for the tool strips over the top of the viewer ----------
  // Re-resolve the room from the measured strip height. Growing takes effect at
  // once; shrinking only gives back room already scrolled off screen, so the
  // page never moves (resolveTopRoom). Skipped mid pinch/wheel zoom, whose
  // preview holds absolute scroll coordinates; the next scroll picks it up.
  const syncTopRoom = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || gestureRef.current) return;
    const next = resolveTopRoom({
      room: topRoomRef.current,
      inset: topInsetRef.current,
      scrollTop: el.scrollTop,
    });
    if (next !== topRoomRef.current) {
      topRoomRef.current = next;
      roomScrollSnapshotRef.current = el.scrollTop;
      setTopRoom(next);
    }
  }, []);

  // The strips' height now. An opening document reads it before its first fit:
  // waiting for the observer below drew the page once at a size for the whole
  // height and again, smaller, a moment later.
  const readTopStrips = useCallback((el) => {
    const strips = getViewerTopOverlays().filter((node) => node?.isConnected && !isInTabBehind(node));
    topReserveRef.current = strips.some((node) => node.getAttribute?.('data-viewer-top-reserve') === 'true');
    const inset = computeTopOverlayInset(
      el.getBoundingClientRect(),
      strips.map((node) => measureStripRect(node)),
    );
    if (inset !== topInsetRef.current) {
      topInsetRef.current = inset;
      syncTopRoom();
    }
    return strips;
  }, [syncTopRoom]);
  const readTopStripsRef = useRef(null);
  readTopStripsRef.current = readTopStrips;

  // Measure the strips live: a ResizeObserver on each registered strip (a strip
  // hidden with display:none resizes to 0) and on the scroller itself.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let raf = 0;
    const observed = new Set();
    const measure = () => {
      raf = 0;
      if (isInTabBehind(el) || !el.clientWidth || !el.clientHeight) return;
      const strips = readTopStrips(el);
      // A push strip (the Survey bar) moves what was under it down instead of
      // covering it (desktop/tablet pass 2026-10-21, item 4).
      // The bar is also a strip, so it grows the room above the page, and the
      // room's own layout effect then scrolls down to hold the page still.
      // Pushing before that has landed found no scroll to take back at the top
      // of the document, and the bar kept covering the page's top (owner
      // 2026-10-26, item 38): wait for the room, then push.
      if (appliedTopRoomRef.current !== topRoomRef.current) { schedule(); return; }
      const pushRects = [];
      strips.forEach((node) => {
        if (node.getAttribute?.('data-viewer-top-push') === 'true') pushRects.push(measureStripRect(node));
      });
      const pushInset = computePushStripInset(el.getBoundingClientRect(), pushRects);
      const push = pushStripRef.current;
      if (pushInset !== push.inset && !gestureRef.current) {
        const next = resolvePushStripScroll({
          scrollTop: el.scrollTop,
          prevInset: push.inset,
          nextInset: pushInset,
          applied: push.applied,
        });
        pushStripRef.current = { inset: pushInset, applied: next.applied };
        if (Math.abs(next.scrollTop - el.scrollTop) > 0.5) {
          const before = el.scrollTop;
          el.scrollTop = next.scrollTop;
          // The page glides into its new place instead of stepping a bar's
          // height in one frame (owner 2026-10-26, item 38: "top bars need to
          // come down smoothly"): held where it was, then eased home on the
          // edge spring, drawn in this same frame as the scroll change.
          const shift = before - el.scrollTop;
          if (Math.abs(shift) > 0.5 && !prefersReducedMotion()) {
            const hold = layoutShiftRef.current;
            hold.absorb(shift, performance.now());
            layoutShiftYRef.current = hold.frame(performance.now()).y;
            paintLiveFrame();
            if (!layoutShiftRafRef.current) layoutShiftRafRef.current = requestAnimationFrame(stepLayoutShift);
          }
        }
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    const syncObserved = () => {
      const current = new Set(getViewerTopOverlays());
      observed.forEach((node) => {
        if (!current.has(node)) { ro.unobserve(node); observed.delete(node); }
      });
      current.forEach((node) => {
        if (!observed.has(node)) { ro.observe(node); observed.add(node); }
      });
      schedule();
    };
    syncObserved();
    const unsubscribe = subscribeViewerTopOverlays(syncObserved);
    window.addEventListener('resize', schedule);
    return () => {
      unsubscribe();
      window.removeEventListener('resize', schedule);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
    // pageCount: the scroller only mounts once the document has pages, so an
    // effect keyed on syncTopRoom alone ran once with no scroller and never
    // attached (found live 2026-09-23: the strips' room stayed 0). The COUNT,
    // not the pageSizes array, which is a new array on many renders and would
    // tear the observer down before its first measurement ran.
  }, [paintLiveFrame, stepLayoutShift, readTopStrips, pageSizes?.length || 0]);

  // Hold the page still when the room changes: move the scroll offset by the
  // same amount, in the same frame the content's top margin changes.
  useLayoutEffect(() => {
    const previous = appliedTopRoomRef.current;
    appliedTopRoomRef.current = topRoom;
    const snapshot = roomScrollSnapshotRef.current;
    roomScrollSnapshotRef.current = null;
    if (previous === topRoom) return;
    const el = scrollerRef.current;
    if (!el) return;
    const firstRoom = !firstTopRoomAppliedRef.current;
    firstTopRoomAppliedRef.current = true;
    if (firstRoom && previous === 0 && topReserveRef.current && el.scrollTop === 0) return;
    // At the end of the document the browser has already clamped scrollTop
    // for the shorter content; compensate from the offset before the change.
    const base = resolveRoomCompensationBase({
      liveScrollTop: el.scrollTop,
      maxScrollTop: el.scrollHeight - el.clientHeight,
      snapshotScrollTop: snapshot,
    });
    el.scrollTop = compensateScrollTopForRoom(base, previous, topRoom);
  }, [topRoom]);

  // ---- scroll room for the side panels over the left / right of the viewer --
  // Same rules as the strip room above, sideways (src/utils/viewerSideOverlay.js):
  // growing takes effect at once, shrinking only gives back room already
  // scrolled off screen, and a change of the LEFT room moves scrollLeft by the
  // same amount in the same frame, so opening or closing a panel never moves
  // the page. Skipped mid pinch/wheel zoom like the strip room.
  const syncSideRoom = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || gestureRef.current) return;
    const room = sideRoomRef.current;
    // A room change still waiting for its commit has not moved scrollLeft
    // yet; judge the scroll it will leave (Codex recheck4 on #2007: a wheel
    // mid Pages close settled the glide's room, then the wheel's own scroll
    // event gave the rest back against the old scrollLeft, a 12 to 22 px snap).
    const applied = appliedSideRoomRef.current;
    const next = resolveSideRoom({
      room,
      inset: sideInsetRef.current,
      scrollLeft: compensateScrollLeftForSideRoom(el.scrollLeft, applied.left, room.left),
      pageScrollMax: Math.max(0, getHorizontalScrollMax(scaleRef.current) - room.right),
    });
    if (next.left !== room.left || next.right !== room.right) {
      sideRoomRef.current = next;
      sideScrollSnapshotRef.current = el.scrollLeft;
      setSideRoom(next);
    }
  }, [getHorizontalScrollMax]);

  // Measure the side panels live: a ResizeObserver on each registered panel and
  // the scroller, plus the panel's own collapse attribute and its slide-in
  // animation / width transition ending (a transform is invisible to a
  // ResizeObserver, and the first measurement lands mid-slide).
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    let raf = 0;
    let lastWidth = 0;
    const observed = new Set();
    const measure = (now = false) => {
      raf = 0;
      if (isInTabBehind(el) || !el.clientWidth || !el.clientHeight) return;
      const widthChanged = lastWidth > 0 && Math.abs(el.clientWidth - lastWidth) > 0.5;
      lastWidth = el.clientWidth;
      // A panel left open in another document's tab still has its box: not ours.
      const registered = getViewerSideOccluders().filter((node) => node?.isConnected && !isInTabBehind(node));
      const leftRail = registered.find((node) => node.classList.contains('left-rail') && node.getClientRects().length);
      // The leaving rail keeps its full layout box while it slides out.
      // Fit to its resting state; other consumers still see its occluder.
      const panels = registered.filter((node) => node.getAttribute('data-viewer-occluder') === 'side'
        && !node.matches('.left-rail.is-collapsed'));
      const next = computeSideOverlayInsets(
        el.getBoundingClientRect(),
        panels.map(occluderRestingRect),
      );
      const prev = sideInsetRef.current;
      if (next.left !== prev.left || next.right !== prev.right) {
        // Taken before the room changes: in Across the page beside it can show
        // more of itself in the new room, and it was centred instead.
        if (!centrePage || !bandCentreGlideRef.current) centrePage = currentPageRef.current;
        sideInsetRef.current = next;
        // Desktop/tablet pass 2026-10-21 (item 1): a panel that now covers
        // part of a fitted page re-fits it to the band between the panels
        // (and a band-driven re-fit grows back when the panel closes), once
        // the side room and its scroll compensation are applied.
        if (now) {
          // A panel opening or closing (its occluder attribute flipped): the
          // panel starts sliding this frame, so the page must too. Waiting two
          // frames (this measure's, then the re-fit's) started the page's
          // glide ~50 ms after the panel's, a beat behind (Codex, Dec 2).
          const leftRailChanged = Boolean(leftRail && next.left !== prev.left);
          const slide = leftRailChanged
            ? leftRail.querySelector('.left-rail__panel')?.getAnimations?.().find(
              (animation) => animation.animationName === 'leftRailPanelIn' || animation.animationName === 'leftRailPanelOut',
            )
            : (next.right !== prev.right ? rightPanelSlide(registered) : undefined);
          holdViewersForLayoutMotion();
          flushSync(() => syncSideRoom());
          refitForBand({ leftRailChanged, slide });
          centreNow(slide);
        } else {
          syncSideRoom();
          requestAnimationFrame(() => { refitForBand(); requestCentre(); });
        }
      } else if (widthChanged) {
        requestCentreHere();
      }
    };
    // Owner 2026-10-28 ("sometimes it's off-center, sometimes it's not ... it
    // needs to be more consistent"): a page that fits between the panels sits
    // centred between them, after a panel opens or closes, after its tab comes
    // back to the front and after the viewer changes width. This replaces the
    // 2026-09-23 rule that a panel floats over a page that stays put, which
    // left the page under an opening panel (260 px off) and kept whatever
    // offset the tab had when you came back. It glides there like a page move
    // (250 ms, stops when you scroll, press or touch). A page wider than the
    // band stays where it is: you are reading part of it.
    let centreRaf = 0;
    let centreTries = 0;
    let quietFrames = 0;
    let centrePage = null; // the page being read when the panel moved
    const cancelCentreGlide = () => {
      const glide = bandCentreGlideRef.current;
      bandCentreGlideRef.current = null;
      glide?.cancel('cancel');
    };
    const bandCentreTarget = () => {
      const s = scaleRef.current;
      const i = Math.max(0, (centrePage || currentPageRef.current || 1) - 1);
      const box = s > 0 ? rowBoxAtScaleRef.current(i, s) : null;
      if (!box) return null;
      const insets = sideInsetRef.current;
      const pageWidth = box.width;
      if (pageWidth > el.clientWidth - insets.left - insets.right + 0.5) return null;
      return resolveBandCentreScrollLeft({
        pageLeft: box.left,
        pageWidth,
        viewportWidth: el.clientWidth,
        insets,
        maxScrollLeft: el.scrollWidth - el.clientWidth,
      });
    };
    const centreInBand = (slide) => {
      centreRaf = 0;
      if (!el.isConnected || isInTabBehind(el) || !(el.clientWidth > 0)) return;
      // Wait out the side room commit, a zoom (its anchor or glide) and a
      // gesture, and then two still frames, so a re-fit lands first.
      const busy = gestureRef.current || pendingAnchorRef.current || zoomGlideRef.current
        || appliedSideRoomRef.current !== sideRoomRef.current;
      quietFrames = busy ? 0 : quietFrames + 1;
      if (quietFrames < 2) {
        if (centreTries++ < 60) centreRaf = requestAnimationFrame(() => centreInBand());
        return;
      }
      // The unrounded scroll the side room commit asked for, this task only.
      const exactSideScroll = slide ? sideScrollExactRef.current?.exact ?? null : null;
      sideScrollExactRef.current = null;
      const target = bandCentreTarget();
      if (target == null || Math.abs(target - el.scrollLeft) < 0.5) return;
      cancelCentreGlide();
      // The scroll bars stay hidden through the end of the centring glide.
      holdViewersForLayoutMotion(PAGE_GLIDE_MS + 50);
      let glide = null;
      // The side room is held while it glides (the scroll handler would
      // otherwise shrink it under the glide) and settled once it ends.
      glide = startPageGlide({
        el,
        to: target,
        axis: 'left',
        fromFirstFrame: true,
        pairedAnimation: slide,
        // Beside a panel's slide the page rides that slide's own clock and
        // curve (a translate on the pages, see startPairedShift), starting
        // from where the side room commit really left it.
        shiftNode: slide ? contentRef.current : null,
        fromExact: slide ? exactSideScroll : null,
        shouldStop: () => Boolean(gestureRef.current || pendingAnchorRef.current || zoomGlideRef.current),
        onEnd: (reason) => {
          if (glide && bandCentreGlideRef.current !== glide) return;
          bandCentreGlideRef.current = null;
          syncSideRoom();
          // A key or a press on a button stops the ride so a zoom reads the
          // page where it is. If it was only a tool, the page still has to get
          // to its place (KAL-1001: it stopped up to 160px off).
          if (reason === 'key' || reason === 'press') requestCentre();
        },
      });
      bandCentreGlideRef.current = glide;
    };
    const requestCentre = () => {
      centreTries = 0;
      quietFrames = 0;
      if (!centreRaf) centreRaf = requestAnimationFrame(() => centreInBand());
    };
    const requestCentreHere = () => {
      centrePage = null;
      requestCentre();
    };
    // A panel's flip, measured at once: the side room is already applied
    // (flushSync), so when no re-fit is on its way the centring glide starts
    // now, with the panel's slide, instead of after two still frames (Fit page
    // on a wide window, where the page keeps its size: 3 frames behind the
    // panel on every open, Dec 2). A re-fit under way still waits as before.
    const centreNow = (slide) => {
      if (centreRaf) cancelAnimationFrame(centreRaf);
      centreRaf = 0;
      centreTries = 0;
      quietFrames = 1;
      centreInBand(slide);
    };
    const refitForBand = ({ leftRailChanged = false, slide } = {}) => {
      const lastFit = lastFitRef.current;
      if (!lastFit || !(lastFit.scale > 0) || gestureRef.current || !el.isConnected) return;
      const s = scaleRef.current;
      if (Math.abs(s - lastFit.scale) > 1e-3) return; // zoomed since the fit: leave it
      // Page by page: the page the fit was taken on is put away once you turn,
      // so measure the row in front (as zoomToScale does).
      const dims = dimsPtRef.current;
      const fitted = dims[lastFit.pageIndex]?.hidden ? dims.findIndex((dim) => !dim.hidden) : lastFit.pageIndex;
      const box = rowBoxAtScaleRef.current(fitted, s);
      if (!box || isInTabBehind(el) || !(el.clientWidth > 0)) return;
      const insets = sideInsetRef.current;
      if (!shouldRefitForBand({
        pageLeft: box.left - el.scrollLeft,
        pageWidth: box.width,
        viewportWidth: el.clientWidth,
        insets,
        lastBandW: lastFit.bandW,
        bandDriven: lastFit.bandDriven,
      })) return;
      // Tag the commit so the app keeps its fit mode instead of reading
      // this self-run re-fit as a manual zoom (onZoomChanged fitMode).
      autoFitModeRef.current = lastFit.mode;
      holdViewersForLayoutMotion();
      const refit = () => {
        zoomToScaleRef.current?.(lastFit.mode, {
          auto: true,
          band: true,
          bandRefitGlides: leftRailChanged || bandRefitGlides,
          slide,
        });
        if (Math.abs(scaleRef.current - s) <= 1e-4) autoFitModeRef.current = null;
        // The anchor's scroll writes are the panel moving the page: it holds
        // the scroll bars hidden when it lands (see the anchor's layout effect).
        if (pendingAnchorRef.current) pendingAnchorRef.current.layoutMotion = true;
      };
      // The glide starts in this task, so the new layout has to be there in
      // this task too. Left to a later commit, the old page was drawn with the
      // glide's zoom for a few frames: 28% too big when a panel opened, 22% too
      // small when it closed, then it snapped to where it should be (KAL-1053).
      flushSync(refit);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    // The attribute flips in the same commit that starts the panel's slide:
    // measure at once rather than next frame (see `now` in measure).
    const measureNow = () => {
      if (raf) cancelAnimationFrame(raf);
      measure(true);
    };
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(measureNow) : null;
    const forget = (node) => {
      ro.unobserve(node);
      node.removeEventListener('transitionend', schedule);
      node.removeEventListener('animationend', schedule);
      observed.delete(node);
    };
    const syncObserved = () => {
      const current = new Set(getViewerSideOccluders());
      observed.forEach((node) => { if (!current.has(node)) forget(node); });
      mo?.disconnect();
      current.forEach((node) => {
        if (!observed.has(node)) {
          ro.observe(node);
          node.addEventListener('transitionend', schedule);
          node.addEventListener('animationend', schedule);
          observed.add(node);
        }
        mo?.observe(node, { attributes: true, attributeFilter: ['data-viewer-occluder', 'class'] });
      });
      schedule();
    };
    syncObserved();
    const unsubscribe = subscribeViewerSideOccluders(syncObserved);
    window.addEventListener('resize', schedule);
    sideMeasureRef.current = { schedule, requestCentre: requestCentreHere };
    return () => {
      sideMeasureRef.current = null;
      unsubscribe();
      window.removeEventListener('resize', schedule);
      Array.from(observed).forEach(forget);
      mo?.disconnect();
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      if (centreRaf) cancelAnimationFrame(centreRaf);
      cancelCentreGlide();
    };
    // pageCount: the scroller only mounts once the document has pages (see the
    // strip measurer above).
  }, [syncSideRoom, pageSizes?.length || 0, bandRefitGlides]);

  // Hold the page still when the LEFT room changes (right room is added after
  // the content and moves nothing).
  useLayoutEffect(() => {
    const previous = appliedSideRoomRef.current;
    appliedSideRoomRef.current = sideRoom;
    const snapshot = sideScrollSnapshotRef.current;
    sideScrollSnapshotRef.current = null;
    if (previous.left === sideRoom.left) return;
    const el = scrollerRef.current;
    if (!el) return;
    const base = resolveRoomCompensationBase({
      liveScrollTop: el.scrollLeft,
      maxScrollTop: el.scrollWidth - el.clientWidth,
      snapshotScrollTop: snapshot,
    });
    // The browser keeps whole pixels, so the page can show up to a pixel off
    // after this write. A centring glide that starts in this same task starts
    // from the exact value instead, so the page does not step before the
    // panel moves (Codex on #2007, Dec 8: the same-zoom close moved the PDF
    // 1 px a frame before the panel's slide began).
    const exactNote = { exact: compensateScrollLeftForSideRoom(base, previous.left, sideRoom.left) };
    sideScrollExactRef.current = exactNote;
    queueMicrotask(() => {
      if (sideScrollExactRef.current === exactNote) sideScrollExactRef.current = null;
    });
    el.scrollLeft = compensateScrollLeftForSideRoom(base, previous.left, sideRoom.left);
    // A band re-fit's ease still running pivots on a point in the content's
    // own box. The side room just moved every page in that box, so the pivot
    // moves with them; left behind, the page jumped by the shift times
    // (1 - zoom) for a frame (Dec 3: 79 px closing a panel at 390 wide). This
    // commit already drew the old pivot, so the node gets the new one before
    // paint too.
    const ease = elasticRef.current;
    if (ease && !gestureRef.current) {
      ease.ax += sideRoom.left - previous.left;
      const node = contentRef.current;
      if (node) {
        const [, y = '0px'] = (node.style.transformOrigin || '').split(' ');
        node.style.transformOrigin = `${ease.ax}px ${y}`;
      }
    }
  }, [sideRoom]);

  // A document that opens beside an open side panel: the start set at load was
  // clamped to 0 while there were no pages to scroll, and nothing moved the
  // page after (KAL-1001: half the panel's width too far over). Land page 1
  // across again now that the pages are laid out.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!openingLandRef.current || !el || !layout.dims.length) return;
    openingLandRef.current = false;
    if (pendingAnchorRef.current || gestureRef.current) return;
    el.scrollLeft = pageScrollLeftRef.current(0);
    const place = startPlaceRef.current;
    startPlaceRef.current = null;
    if (!place) {
      // Across and Page by page centre a row below the tool strips by scroll:
      // without it the page stood up to 37 px low for a moment, then moved up.
      const first = layout.dims.findIndex((dim) => !dim.hidden);
      if (!phoneLayout && first >= 0 && (stripView || pagedView)) {
        el.scrollTop = resolvePageLandingScrollTop({
          padTop: layout.padTop,
          pageTop: layout.tops[first] - layoutMetricsRef.current.gap * scaleRef.current,
          fixedTopInset: layoutMetricsRef.current.padTop,
          overlayInset: topInsetRef.current,
        });
      }
      return;
    }
    landAtPlaceRef.current?.(place);
    startHeldRef.current = { place, top: el.scrollTop, left: el.scrollLeft };
  }, [layout, sideRoom]);

  // The row a jump turned to stands: go to its spot (focusPageRect). A row that
  // was just fitted again stands one layout later, and the jump's spot wins
  // over the fit's.
  const pendingFocusRef = useRef(null);
  const focusWaitedRef = useRef(false);
  useLayoutEffect(() => {
    const refitted = rowRefittedRef.current;
    rowRefittedRef.current = false;
    const go = pendingFocusRef.current;
    if (go && refitted) { focusWaitedRef.current = true; return; }
    if (go && focusWaitedRef.current) pendingAnchorRef.current = null;
    focusWaitedRef.current = false;
    pendingFocusRef.current = null;
    go?.();
  }, [layout]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const held = startHeldRef.current;
    if (!held || !el) return;
    if (Math.abs(el.scrollTop - held.top) > 1) { startHeldRef.current = null; return; }
    landAtPlaceRef.current?.(held.place);
    // This landing places the page across too: the centre-line hold below must
    // not shift it again (Across: a reload came back two pages further on).
    columnLandedRef.current = true;
    startHeldRef.current = { place: held.place, top: el.scrollTop, left: el.scrollLeft };
  }, [layout]);

  // Let go of the kept place only once the last sizes are laid out. React lays
  // them out after the frame that asked, and a Grid of mixed sizes came back
  // 59 px to the side when the place was let go first.
  useLayoutEffect(() => {
    if (!lastSizesRef.current || pageSizes !== lastSizesRef.current) return;
    lastSizesRef.current = null;
    requestAnimationFrame(() => { startHeldRef.current = null; });
  }, [pageSizes]);

  // Hold the page being read still when a mixed document's later page sizes
  // arrive after page 1 painted: across, the shared centre line, or in Across
  // the page itself (the pages before it grew, and the centre is another page);
  // up and down, the page's top. A zoom commit moves scroll itself
  // (pendingAnchorRef), and a viewport resize re-centres a fitting column on
  // its own.
  const appliedColumnRef = useRef(null);
  useLayoutEffect(() => {
    const previous = appliedColumnRef.current;
    appliedColumnRef.current = { layout, pageSizes, stripView, scale, viewportW: containerW };
    const landed = columnLandedRef.current;
    columnLandedRef.current = false;
    if (!previous || landed || pendingAnchorRef.current || gestureRef.current) return;
    if (Math.abs(previous.scale - scale) > 1e-6 || previous.viewportW !== containerW) return;
    const el = scrollerRef.current;
    if (!el) return;
    const sized = previous.pageSizes !== pageSizes && previous.pageSizes.length === pageSizes.length
      && previous.stripView === stripView;
    const page = Math.max(0, (currentPageRef.current || 1) - 1);
    if (sized && !stripView && el.scrollTop > 1 && !layout.dims[page]?.hidden && !previous.layout.dims[page]?.hidden) {
      const grew = (layout.tops[page] + layout.padTop) - (previous.layout.tops[page] + previous.layout.padTop);
      if (Math.abs(grew) >= 0.5) el.scrollTop += grew;
    }
    if (stripView) {
      if (!sized) return;
      const moved = stripPageLeft(layout, page, scale) - stripPageLeft(previous.layout, page, scale);
      if (Math.abs(moved) >= 0.5) el.scrollLeft += moved;
      return;
    }
    if (Math.abs(previous.layout.columnW - layout.columnW) < 0.5) return;
    el.scrollLeft = compensateScrollLeftForColumnWidth(el.scrollLeft, previous.layout.columnW, layout.columnW);
  }, [layout, pageSizes, stripView, scale, containerW]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    let raf = 0;
    const onScroll = () => {
      lastScrollAtRef.current = performance.now();
      if (!isInTabBehind(el)) {
        frontScrollRef.current = { top: el.scrollTop, left: el.scrollLeft };
        // Not the browser's own cut when the view changes size.
        if (el.clientWidth === containerWRef.current && el.clientHeight === containerHRef.current) {
          steadyScrollRef.current = { ...frontScrollRef.current, scale: scaleRef.current, width: el.clientWidth };
        }
      }
      markMoving();
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (nativeScrollMarkerRef.current) {
          nativeScrollMarkerRef.current.setAttribute(
            'aria-label',
            `PDF scroll position ${Math.round(el.scrollLeft)} ${Math.round(el.scrollTop)}`,
          );
        }
        // Strips closed while you were scrolled up into their room: give the
        // room back as it scrolls off screen.
        if (topRoomRef.current > topInsetRef.current) syncTopRoom();
        // Same for a side panel closed while its room is on screen (held while
        // the centring glide runs; it settles the room when it ends).
        if (!bandCentreGlideRef.current
          && (sideRoomRef.current.left > sideInsetRef.current.left
            || sideRoomRef.current.right > sideInsetRef.current.right)) syncSideRoom();
        recomputeWindow();
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => { el.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [recomputeWindow, syncTopRoom, syncSideRoom, markMoving]);

  useEffect(() => { recomputeWindow(); }, [recomputeWindow]);

  // Apply the cursor anchor after the committed scale lays out. This is the
  // reference demo's single settle: one layout commit and one clamped scroll write.
  useLayoutEffect(() => {
    const p = pendingAnchorRef.current;
    if (!p) return;
    pendingAnchorRef.current = null;
    const el = scrollerRef.current;
    if (!el) return;
    // The wheel turned while a re-fit waited (#2338): the user's scroll wins,
    // on top of the planned one. The re-fit's ease pivots on a point in the
    // content, so it moves with the scroll and needs no change.
    if (p.wheelFrom) {
      p.left += el.scrollLeft - p.wheelFrom.left;
      p.top += el.scrollTop - p.wheelFrom.top;
    }
    // A panel's band re-fit: its scroll writes are the panel moving the page.
    if (p.layoutMotion) holdViewersForLayoutMotion();
    const maxLeft = getHorizontalScrollMax(scale);
    const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollLeft = Math.min(Math.max(0, p.left), maxLeft);
    el.scrollTop = Math.min(Math.max(0, p.top), maxTop);
    // Laid out for the view's old height: a taller view cuts this landing.
    cutLandingRef.current = p.top > maxTop + 0.5 && el.clientHeight !== containerHRef.current
      ? { scale, top: p.top, stands: el.scrollTop } : null;
    const landed = lastFitRef.current;
    if (landed?.landingAnchor === p) {
      landed.landingAnchor = null;
      if (!p.wheelFrom && !landed.pageLeft) landed.landedTop = el.scrollTop;
    }
    // Phone rubber band: whatever the browser's own clamp did differently from
    // the planned scroll is folded into the visual leftover (release spring) or
    // the live gesture's scroll origin (mid-pinch rebase), so it never shows as
    // a jump.
    const shiftX = el.scrollLeft - p.left;
    const shiftY = el.scrollTop - p.top;
    const elastic = p.elastic ? elasticRef.current : null;
    if (elastic && !gestureRef.current) {
      elastic.tx += shiftX;
      elastic.ty += shiftY;
      if (elastic.anim) { elastic.anim.tx0 += shiftX; elastic.anim.ty0 += shiftY; }
      // A band re-fit beside a panel's slide began before this commit, so its
      // animation must take the clamp too, or a page that has no room to
      // scroll leaps up and comes back (KAL-1054: 48 px, one landscape sheet).
      if (elastic.waapi && (shiftX || shiftY)) {
        const { z0, tx0, ty0, slide } = elastic.anim;
        elastic.waapi.effect?.setKeyframes?.(refitKeyframes({ z0, tx0, ty0, easing: pairedTiming(slide).keyEasing }));
      }
    }
    const liveGesture = p.elastic ? gestureRef.current : null;
    if (liveGesture?.elastic) {
      liveGesture.originScrollLeft = el.scrollLeft;
      liveGesture.originScrollTop = el.scrollTop;
      // A zoom ease still running on top of the rebased pinch is the OUTER
      // transform: its pivot keeps its screen place (composeReleaseLeftover).
      const easeUnder = elasticRef.current;
      if (easeUnder && Number.isFinite(p.fromLeft)) {
        easeUnder.ax += el.scrollLeft - p.fromLeft;
        easeUnder.ay += el.scrollTop - p.fromTop;
      }
    }
    if (nativeAnchorMarkerRef.current) {
      const error = Math.hypot(
        el.scrollLeft - Math.min(Math.max(0, p.left), maxLeft),
        el.scrollTop - Math.min(Math.max(0, p.top), maxTop),
      );
      nativeAnchorMarkerRef.current.setAttribute('aria-label', `PDF anchor settle error ${error.toFixed(2)}`);
    }
  }, [getHorizontalScrollMax, scale]);

  // ---- layout-space anchoring helpers --------------------------------------
  // padTopFor recomputes the centering margin at an ARBITRARY scale (so the anchor
  // math at the new scale uses the new padTop, matching the layout it will commit
  // to). Mirrors the layout memo: max(0,(containerH - rawTotalH)/2) on RAW total.
  const centerPadFor = (sc) => {
    const metrics = layoutMetricsRef.current;
    // Rows, not pages (one row holds two pages in a spread view).
    const dims = stackPtRef.current;
    // Mirror the layout memo: gap is zoom-proportional, so anchor math at an
    // arbitrary scale sc uses metrics.gap * sc to match the layout it commits to.
    const gapPx = metrics.gap * sc;
    let y = metrics.padTop + gapPx;
    for (let k = 0; k < dims.length; k += 1) if (!dims[k].hidden) y += dims[k].h * sc + gapPx;
    const rawTotalH = y + metrics.padBottom;
    return Math.max(0, (containerHRef.current - rawTotalH) / 2);
  };
  // Scroll offset of the document at scale sc: centring margin + the strip room
  // (the room does not depend on zoom, so anchoring is unaffected by it).
  const padTopFor = (sc) => centerPadFor(sc) + topRoomRef.current;
  // topAt returns the page's top in SCROLL space (padTop-inclusive) so cursor
  // content-Y (el.scrollTop + cursorY) and the committed anchor are consistent.
  const topAt = (i, sc) => {
    const metrics = layoutMetricsRef.current;
    const dims = stackPtRef.current;
    // A page shares its row's top (spread views); Single: lead === i.
    const lead = rowLeader(i);
    // Zoom-proportional gap (see layout memo): stack with metrics.gap * sc.
    let y = metrics.padTop + (metrics.gap * sc) + padTopFor(sc);
    for (let k = 0; k < lead; k += 1) if (!dims[k].hidden) y += dims[k].h * sc + metrics.gap * sc;
    // Lower in its column (Horizontal Double / Cover / Grid).
    return y + (spreadPlaceRef.current?.offsetY?.[i] || 0) * sc;
  };
  const leftAt = (i, sc) => getPageLeftAtScale(i, sc);
  // In a spread view the row is found by y, then its page by x (cX, when
  // given): the one under it, or the nearer one in the gap between them. In
  // a column (Horizontal Double / Cover / Grid) the page is then found by y.
  const pickInRow = (lead, cX, sc, cY = null) => {
    const place = spreadPlaceRef.current;
    if (!place || cX == null) return lead;
    const members = rowMembers(place, lead);
    const half = metricsGapAt(sc) / 2;
    let picked = lead;
    for (let k = 1; k < members.length; k += 1) {
      if (cX >= getPageLeftAtScale(members[k], sc) - half) picked = members[k];
    }
    if (cY != null && place.columns) {
      const column = place.columns.find((list) => list.includes(picked)) || [picked];
      picked = column[0];
      for (let k = 1; k < column.length; k += 1) {
        if (cY >= topAt(column[k], sc) - half) picked = column[k];
      }
    }
    return picked;
  };
  const metricsGapAt = (sc) => layoutMetricsRef.current.gap * sc;
  const pageUnderContentY = (cY, sc, cX = null) => {
    const metrics = layoutMetricsRef.current;
    const dims = stackPtRef.current;
    // Zoom-proportional gap (see layout memo): the hit band grows/shrinks with sc.
    const gapPx = metrics.gap * sc;
    let y = metrics.padTop + gapPx + padTopFor(sc);
    for (let i = 0; i < dims.length; i += 1) {
      if (dims[i].hidden) continue;
      const h = dims[i].h * sc;
      if (cY < y + h + gapPx) return pickInRow(i, cX, sc, cY);
      y += h + gapPx;
    }
    for (let i = dims.length - 1; i >= 0; i -= 1) if (!dims[i].hidden) return pickInRow(i, cX, sc, cY);
    return 0;
  };

  holdTurnedViewRef.current = () => {
    const el = scrollerRef.current;
    const from = steadyScrollRef.current;
    const dims = dimsPtRef.current;
    const sc = scaleRef.current;
    if (!el || !from || !dims.length || !isMobileSurface || !isTurn(containerWRef.current, el.clientWidth)) return;
    // A fit is fitted again, and a zoom on its way has its own spot to hold.
    if (pendingAnchorRef.current || Math.abs((lastFitRef.current?.scale ?? 0) - sc) < 1e-4) return;
    const kept = turnedSpotRef.current;
    // Turned back with nothing moved since: the same spot, not the one the
    // shorter view was cut to.
    if (kept && kept.scale === sc && kept.landed
      // A page that fits across is centred by the viewer, not moved by you.
      && (dims[kept.index].w * sc <= containerWRef.current || Math.abs(kept.landed.left - from.left) < 2)
      && Math.abs(kept.landed.top - from.top) < 2) {
      kept.landed = null;
      return;
    }
    const viewWidth = containerWRef.current;
    const viewHeight = containerHRef.current;
    const inset = Math.min(topInsetRef.current, viewHeight);
    const middleX = from.left + viewWidth / 2;
    const index = pageUnderContentY(from.top + inset + (viewHeight - inset) / 2, sc, middleX);
    const page = { left: leftAt(index, sc), top: topAt(index, sc), width: dims[index].w * sc, height: dims[index].h * sc };
    turnedSpotRef.current = {
      index, scale: sc, landed: null,
      spot: spotInMiddle({ scrollLeft: from.left, scrollTop: from.top, viewWidth, viewHeight, inset, page }),
    };
  };
  // The view's new height is laid out: the fit's landing that the old one cut
  // short ends where it was meant to (an iPad turned on its side and back kept
  // its page a tool bar's height low, KAL-1018).
  useLayoutEffect(() => {
    const cut = cutLandingRef.current;
    const el = scrollerRef.current;
    cutLandingRef.current = null;
    if (!cut || !el || pendingAnchorRef.current || cut.scale !== scaleRef.current || Math.abs(el.scrollTop - cut.stands) > 0.5) return;
    el.scrollTop = cut.top;
    if (lastFitRef.current?.landedTop === cut.stands) lastFitRef.current.landedTop = el.scrollTop;
  }, [containerH]);
  useLayoutEffect(() => {
    const kept = turnedSpotRef.current;
    const el = scrollerRef.current;
    const dims = dimsPtRef.current;
    // A taller view cut the scroll before its pages had their new room (a phone
    // hands over its new edges a moment after it turns): undo the cut.
    const steady = steadyScrollRef.current;
    if (el && steady && isMobileSurface && !pendingAnchorRef.current && !isInTabBehind(el)
      && steady.width === el.clientWidth && steady.scale === scaleRef.current && el.scrollTop < steady.top) {
      el.scrollTop = steady.top;
    }
    if (!kept || kept.landed || !el) return;
    if (kept.scale !== scaleRef.current || !dims[kept.index]) { turnedSpotRef.current = null; return; }
    const sc = kept.scale;
    const to = scrollToSpot(kept.spot, {
      viewWidth: el.clientWidth,
      viewHeight: el.clientHeight,
      inset: Math.min(topInsetRef.current, el.clientHeight),
      page: { left: leftAt(kept.index, sc), top: topAt(kept.index, sc), width: dims[kept.index].w * sc, height: dims[kept.index].h * sc },
      maxLeft: getHorizontalScrollMax(sc),
      maxTop: el.scrollHeight - el.clientHeight,
    });
    el.scrollLeft = to.left;
    el.scrollTop = to.top;
    kept.landed = { left: el.scrollLeft, top: el.scrollTop };
    steadyScrollRef.current = { ...kept.landed };
    // Where it comes to rest: the room for the bars may still change by a little.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (kept.landed && turnedSpotRef.current === kept) kept.landed = { left: el.scrollLeft, top: el.scrollTop };
    }));
  }, [containerW, containerH]);

  const resolveGesturePreview = useCallback((gesture, requestedScale) => {
    const el = scrollerRef.current;
    const dims = dimsPtRef.current;
    if (!el || !gesture || !dims.length) return null;
    const oldScale = Number(gesture.originScale) || scaleRef.current;
    const maxScale = getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface);
    const minimumScale = getMinimumScaleForLayout(
      stackPtRef.current,
      containerHRef.current,
      layoutMetricsRef.current,
      floorWidth(containerWRef.current),
    );
    const targetScale = Math.min(maxScale, Math.max(minimumScale, requestedScale));
    // Phone pinch (owner 2026-10-02, Drawboard parity): the caller already
    // applied the zoom resistance, so the preview SHOWS the requested scale and
    // the scroll past an edge with rubber band; the release commits the clamped
    // targetScale/left/top and eases the difference away (elasticRef).
    const elastic = Boolean(gesture.elastic);
    // Desktop trackpad pinch (ctrl+wheel) past a zoom limit shows the scale it
    // asked for too (elasticZoom), but keeps today's clamped scroll placement.
    const displayScale = (elastic || gesture.elasticZoom) && Number.isFinite(requestedScale) && requestedScale > 0
      ? requestedScale
      : targetScale;
    const originContentX = Number(gesture.originContentX) || 0;
    const originContentY = Number(gesture.originContentY) || 0;
    const pageIndex = pageUnderContentY(originContentY, oldScale, originContentX);
    const page = dims[pageIndex];
    const fracX = Math.max(0, Math.min(1,
      (originContentX - leftAt(pageIndex, oldScale)) / Math.max(1, page.w * oldScale)));
    const fracY = (originContentY - topAt(pageIndex, oldScale)) / Math.max(1, page.h * oldScale);
    // The anchor the commit holds still, at the committed (old) scale. fracX is
    // clamped to the page, so a pinch in the gutter beside a narrow page anchors
    // on its edge; the live transform must pivot on this SAME point, not the
    // raw finger point, or the page slides during the gesture and snaps on
    // release.
    const anchorX = leftAt(pageIndex, oldScale) + fracX * page.w * oldScale;
    const anchorY = topAt(pageIndex, oldScale) + fracY * page.h * oldScale;
    const pointXAt = (sc) => leftAt(pageIndex, sc) + fracX * page.w * sc;
    const pointYAt = (sc) => topAt(pageIndex, sc) + fracY * page.h * sc;
    const newX = pointXAt(targetScale);
    const newY = pointYAt(targetScale);
    const requestedCursor = resolvePinchCommitCursor(gesture);
    // The scroll height the layout memo will produce at sc: padTop + one gap
    // above every page and one below the last (n + 1 gaps) + padBottom. The old
    // (n - 1)-gap prediction was 2 * gap * scale short, so at the very bottom of
    // a document the first pinch frame clamped the page DOWN by that much
    // (24 px at 100%, 72 px at 300%) — the bottom-edge "snap" (owner
    // 2026-10-02).
    const predictedMaxTopAt = (sc) => {
      const metrics = layoutMetricsRef.current;
      const gapPx = metrics.gap * sc;
      let height = metrics.padTop + gapPx + metrics.padBottom;
      stackPtRef.current.forEach((dim) => {
        if (dim.hidden) return;
        height += dim.h * sc + gapPx;
      });
      // With strip room the bottom centring pad is part of the content too
      // (resolveVerticalPlacement), so the predicted scroll range matches.
      const total = height + padTopFor(sc) + (topRoomRef.current > 0 ? centerPadFor(sc) : 0);
      return Math.max(0, total - containerHRef.current + (Number(gesture.roomBelow) || 0));
    };
    // A finger resting beside a narrow page (fracX clamped to its edge) keeps
    // that gutter point under the finger on the phone instead of pulling the
    // page edge to it.
    const gutterX = elastic ? (originContentX - anchorX) : 0;
    const freeLeftAt = (sc) => pointXAt(sc) - requestedCursor.x + gutterX * (sc / oldScale);
    const freeTopAt = (sc) => pointYAt(sc) - requestedCursor.y;
    const originScrollLeft = Number.isFinite(gesture.originScrollLeft)
      ? gesture.originScrollLeft
      : originContentX - gesture.originCursorX;
    // Fingers may also drag the page aside: they keep the whole range, and a
    // page that fits glides home when they lift.
    const leftRangeAt = (sc) => (elastic
      ? { lo: 0, hi: getHorizontalScrollMax(sc) }
      : zoomLeftRangeRef.current(pageIndex, sc, oldScale, originScrollLeft));
    const maxTop = predictedMaxTopAt(targetScale);
    const leftRange = leftRangeAt(targetScale);
    const left = Math.min(Math.max(leftRange.lo, freeLeftAt(targetScale)), leftRange.hi);
    const top = Math.min(Math.max(0, freeTopAt(targetScale)), maxTop);
    let shownX = newX - left;
    let shownY = newY - top;
    if (elastic || gesture.elasticZoom) {
      // A page that fits sideways does not stretch sideways under a pinch
      // either (docs/VIEWER-PAN-ZOOM-RULES.md): it zooms about its centre
      // line until it is wider than the band between the panels.
      const band = containerWRef.current - sideInsetRef.current.left - sideInsetRef.current.right;
      const shown = leftRangeAt(displayScale);
      const shownLeft = widestPagePtRef.current * displayScale <= band + 0.5
        ? Math.min(Math.max(shown.lo, freeLeftAt(displayScale)), shown.hi)
        : rubberClamp(freeLeftAt(displayScale), shown.lo, shown.hi, containerWRef.current);
      const shownTop = rubberClamp(freeTopAt(displayScale), 0,
        predictedMaxTopAt(displayScale), containerHRef.current);
      shownX = pointXAt(displayScale) - shownLeft;
      shownY = pointYAt(displayScale) - shownTop;
    }
    const originScrollTop = Number.isFinite(gesture.originScrollTop)
      ? gesture.originScrollTop
      : originContentY - gesture.originCursorY;
    // The transform origin (anchorX/Y) sits at scroll-space anchor - start
    // scroll on screen; translate it to where the preview shows it.
    return {
      targetScale,
      displayScale,
      left,
      top,
      anchorX,
      anchorY,
      translateX: shownX - (anchorX - originScrollLeft),
      translateY: shownY - (anchorY - originScrollTop),
      // Release leftover (elastic only): the anchor's committed scroll-space
      // position, where it is shown on screen, and the content point under the
      // fingers in the committed layout (a mid-gesture rebase keeps following it).
      committedAnchorX: newX,
      committedAnchorY: newY,
      shownX,
      shownY,
      fingerContentX: newX + gutterX * (targetScale / oldScale),
      fingerContentY: newY,
    };
  }, [getHorizontalScrollMax, isMobileSurface]);

  const applyAnchoredScale = useCallback((targetScale, cursorX, cursorY, signalStart = true) => {
    const el = scrollerRef.current;
    const dims = dimsPtRef.current;
    if (!el || !dims.length) return;
    const oldScale = scaleRef.current;
    const maxScale = getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface);
    const minimumScale = getMinimumScaleForLayout(
      stackPtRef.current,
      containerHRef.current,
      layoutMetricsRef.current,
      floorWidth(containerWRef.current),
    );
    const newScale = Math.min(maxScale, Math.max(minimumScale, targetScale));
    // A zoom (or a fit request) ends an in-flight pan coast, exactly as a
    // wheel/trackpad scroll does — and it does so BEFORE the no-op early
    // return below, so asking for a fit you are already at still "takes the
    // surface" and stops a glide instead of letting it carry the page away.
    // This path re-anchors scrollLeft/scrollTop under the cursor right after
    // the scale change, and a coast still writing scroll offsets every frame
    // would fight that restore and slide the page off its anchor. The runner's
    // cancel() is a no-op when nothing is coasting, so a held space-pan keeps
    // its interaction state untouched. (Ref, not the cancelPanInertia
    // callback, which is declared further down this component — naming it in
    // this dependency array would read it in its TDZ.)
    panMomentumRef.current?.cancel('zoom');
    // A fit / typed zoom / jump made while a zoom glide is still playing
    // replaces it (the glide's gesture must not keep drawing over the new scale).
    zoomGlideCancelRef.current?.();
    if (Math.abs(newScale - oldScale) < 1e-4) return;
    // Stage 3: imperative zoom (toolbar/keyboard/fit) commits instantly — signal
    // gesture-start here so Canvas tools flush before the host re-layouts. (Wheel
    // gestures already signalled on their first frame; an extra signal is harmless.)
    if (signalStart) {
      cb.current.onZoomPhase?.('gesture-start', {
        atPct: Math.round(oldScale * 100),
        source: 'imperative',
      });
    }
    const cX = el.scrollLeft + cursorX;
    const cY = el.scrollTop + cursorY;
    const i = pageUnderContentY(cY, oldScale, cX);
    const fracX = Math.max(0, Math.min(1, (cX - leftAt(i, oldScale)) / (dims[i].w * oldScale)));
    const fracY = (cY - topAt(i, oldScale)) / (dims[i].h * oldScale);
    const newX = leftAt(i, newScale) + fracX * dims[i].w * newScale;
    const newY = topAt(i, newScale) + fracY * dims[i].h * newScale;
    const range = zoomLeftRangeRef.current(i, newScale, oldScale, el.scrollLeft);
    pendingAnchorRef.current = { left: Math.min(Math.max(range.lo, newX - cursorX), range.hi), top: newY - cursorY, pageIndex: i };
    scaleRef.current = newScale;
    setScale(newScale);
  }, [isMobileSurface]);

  // A taller viewport or a rotation can raise the geometric floor after load.
  // Keep the rendered scale inside the same document-aware contract without
  // waiting for the next user gesture.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const dims = dimsPtRef.current;
    if (!el || dims.length === 0) return;
    const minimumScale = getMinimumScaleForLayout(
      stackPtRef.current,
      el.clientHeight,
      layoutMetricsRef.current,
      floorWidth(el.clientWidth),
    );
    if (scaleRef.current + 1e-4 < minimumScale) {
      applyAnchoredScale(minimumScale, el.clientWidth / 2, el.clientHeight / 2);
    }
  }, [applyAnchoredScale, containerH, layoutMetrics, pageSizes, rotation]);

  // ---- cursor zoom: CSS-transform preview, commit on settle ----------------
  const applyWheelZoom = useCallback(() => {
    wheelRafRef.current = 0;
    // Drawn in this same frame, as a pan is: left to React's own timing the
    // page ran one frame behind the fingers for the whole pinch (KAL-986).
    flushSync(() => {
      setLiveZoom(liveZoomRef.current);
      // A two-finger translation can change while the distance (and therefore
      // liveZoom) stays constant. Force that pan-only frame to paint too.
      setLiveGestureFrame((frame) => frame + 1);
    });
  }, []);

  const setZoomInteraction = useCallback((active) => {
    if (zoomInteractionRef.current === active) return;
    zoomInteractionRef.current = active;
    if (active) markMoving(); else scheduleRasterQuietPump();
    window.dispatchEvent(new Event(active ? ZOOM_START_EVENT : ZOOM_END_EVENT));
  }, [markMoving, scheduleRasterQuietPump]);

  useLayoutEffect(() => {
    // A phone zoom-limit overshoot easing home keeps showing its own scale, so
    // the readout does not blink to the limit for one frame at the commit.
    const easing = elasticRef.current ? elasticRef.current.z : 1;
    const liveScale = scale * liveZoom * easing;
    window.dispatchEvent(new CustomEvent(LIVE_ZOOM_EVENT, {
      detail: {
        viewerId,
        scale: liveScale,
        percentage: Math.round(liveScale * 100),
        active: zoomInteractionRef.current,
      },
    }));
  }, [liveZoom, scale, viewerId]);

  // ---- phone rubber band: the visual leftover eases / springs home ----------
  // Drawn by the render below as the content node's transform while no gesture
  // is live, so annotations (inside the page divs) stay glued to the page.
  const publishElasticZoom = useCallback((z) => {
    // Under a live gesture the readout is the gesture's zoom times the ease.
    const shown = scaleRef.current * (gestureRef.current ? liveZoomRef.current : 1) * z;
    window.dispatchEvent(new CustomEvent(LIVE_ZOOM_EVENT, {
      detail: {
        viewerId,
        scale: shown,
        percentage: Math.round(shown * 100),
        active: zoomInteractionRef.current || Math.abs(z - 1) > 1e-4,
      },
    }));
  }, [viewerId]);

  const dropRefitAnim = useCallback(() => {
    const held = refitAnimRef.current;
    refitAnimRef.current = null;
    if (!held) return;
    if (held.owner) held.owner.waapi = null;
    try { held.anim.cancel(); } catch { /* already gone */ }
  }, []);

  const startRefitAnim = useCallback((e, a) => {
    const node = contentRef.current;
    if (typeof node?.animate !== 'function') return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const { duration, delay, keyEasing, easing } = pairedTiming(a.slide);
    let anim;
    try {
      anim = node.animate(
        refitKeyframes({ z0: a.z0, tx0: a.tx0, ty0: a.ty0, easing: keyEasing }),
        { duration, delay, easing, fill: 'backwards' },
      );
    } catch {
      return;
    }
    e.waapi = anim;
    refitAnimRef.current = { anim, owner: e, a };
    if (Number.isFinite(a.t0)) {
      // Started from a frame: the slide's own start, or one frame in when the
      // first frame came late (the stall rule in stepElastic).
      anim.startTime = a.t0;
    } else {
      // Started with the slide, in the task that changed the layout. It holds
      // its first frame (paused at 0) until the slide's clock starts, then
      // takes the slide's start time, so it never moves a frame early. The
      // content node still shows the committed flip transform, which this
      // animation now draws.
      node.style.transform = 'none';
      if (a.slide?.startTime != null) anim.startTime = a.slide.startTime;
      else anim.pause();
      a.slide?.ready?.then?.(() => {
        if (e.waapi === anim && a.slide?.startTime != null) anim.startTime = a.slide.startTime;
      }, () => {});
    }
  }, []);

  const stopElastic = useCallback((render = true) => {
    if (elasticRafRef.current) cancelAnimationFrame(elasticRafRef.current);
    elasticRafRef.current = 0;
    dropRefitAnim();
    const had = Boolean(elasticRef.current);
    const zoomed = had && Math.abs((elasticRef.current.z || 1) - 1) > 1e-4;
    elasticRef.current = null;
    if (zoomed) publishElasticZoom(1);
    if (had && render) {
      setLiveGestureFrame((frame) => frame + 1);
      // Once that frame has dropped the leftover transform.
      requestAnimationFrame(() => window.dispatchEvent(new Event(ELASTIC_SETTLED_EVENT)));
    }
  }, [publishElasticZoom, dropRefitAnim]);

  const stepElastic = useCallback((now) => {
    elasticRafRef.current = 0;
    const e = elasticRef.current;
    if (!e?.anim) return;
    const a = e.anim;
    // A release's first frame already moves one frame's worth (see `lead`).
    if (!Number.isFinite(a.t0)) {
      // The CSS slide can still be pending on the first rAF after a busy
      // layout. Keep the old PDF box until its clock starts.
      if (a.slide?.pending && a.slide.startTime == null) {
        elasticRafRef.current = requestAnimationFrame(stepElastic);
        return;
      }
      a.t0 = a.slide?.startTime ?? now - (a.lead || 0);
    }
    // A side panel's glide (stallSafe) runs while the panel mounts and the
    // page redraws: a frame that comes late does not skip the glide ahead,
    // it carries on from where it was, so the move always shows instead of
    // landing in one jump after a stall (owner 2026-12-02).
    // Safari has handed the glide to a thread of its own by now, and a start
    // moved then is seen a frame late: safariFirstFrames.js does the waiting.
    if (a.stallSafe && !(a.slide && isWebKit()) && Number.isFinite(a.lastNow) && now - a.lastNow > ELASTIC_STALL_MS) {
      a.t0 += now - a.lastNow - FRAME_MS;
    }
    a.lastNow = now;
    let done;
    // A band re-fit beside a panel's slide rides that slide: its clock and
    // its curve, so the page and the panel are at the same progress on every
    // frame and end together (Codex on #2007, Dec 8). A slide that is gone
    // (the panel turned back) hands over to the spring from where it is.
    // The slide's clock, unless the page was held up: a first frame that
    // comes late (the re-fit's own commit stalled the main thread) starts
    // one frame in, and a stalled frame carries on from where it was (the
    // stallSafe rule above moves a.t0), so the move always shows instead of
    // catching up in one jump (Dec 8: Fit width at 1280, 1112 -> 835 px wide
    // in one frame after a 110 ms stall).
    if (a.kind === 'ease' && a.slide && a.slide.startTime != null && !a.pairStarted) {
      a.pairStarted = true;
      if (!isWebKit() && now - a.t0 > 2 * FRAME_MS) a.t0 = now - FRAME_MS;
    }
    // The slide was still waiting when its `ready` came (safariFirstFrames.js).
    if (e.waapi && e.waapi.startTime == null && a.slide?.startTime != null) e.waapi.startTime = a.slide.startTime;
    // The re-fit belongs to this ease only: a new release or a new elastic
    // state drops the old animation.
    const held = refitAnimRef.current;
    if (held && (held.owner !== e || held.a !== a)) dropRefitAnim();
    if (a.kind === 'ease' && a.slide && a.pairStarted && !e.waapi) startRefitAnim(e, a);
    const waapiStart = e.waapi ? e.waapi.startTime : null;
    const paired = a.kind === 'ease' && a.slide
      ? pairedLeft(a.slide, now, waapiStart ?? (a.pairStarted ? a.t0 : undefined))
      : null;
    if (a.kind === 'ease' && a.slide && !paired) {
      // The slide is gone (the panel turned back): the spring takes over
      // from where the page is drawn now.
      dropRefitAnim();
      a.slide = null;
      a.z0 = e.z;
      a.tx0 = e.tx;
      a.ty0 = e.ty;
      a.t0 = now - FRAME_MS;
    }
    if (paired) {
      // Linear in scale, as the animation interpolates it: the page's edges
      // then move in step with the panel's.
      const z0 = Math.max(1e-4, a.z0 || 1);
      e.z = paired.done ? 1 : 1 + (z0 - 1) * paired.left;
      e.tx = paired.done ? 0 : a.tx0 * paired.left;
      e.ty = paired.done ? 0 : a.ty0 * paired.left;
      done = paired.done;
    } else if (a.kind === 'ease') {
      // Zoom limit: immediate Apple/Drawboard rubber-band spring return (starts
      // moving at full speed on release with zero ease-in pause, settles cleanly
      // in ~350 ms pivoting on the fingers'/cursor's anchor point).
      const t = Math.max(0, now - a.t0) / 1000;
      const next = zoomLimitSpring(a.z0, a.tx0, a.ty0, t);
      e.z = next.z;
      e.tx = next.tx;
      e.ty = next.ty;
      done = next.done;
    } else {
      // Edge: critically damped spring (never passes the edge).
      const t = Math.max(0, now - a.t0) / 1000;
      const sx = criticallyDampedSpring(a.tx0, a.vx0, t);
      const sy = criticallyDampedSpring(a.ty0, a.vy0, t);
      e.z = 1;
      e.tx = sx.x;
      e.ty = sy.x;
      done = Math.abs(sx.x) < 0.2 && Math.abs(sy.x) < 0.2 && Math.abs(sx.v) < 6 && Math.abs(sy.v) < 6;
    }
    if (a.kind === 'ease') publishElasticZoom(done ? 1 : e.z);
    const drawnByAnim = Boolean(e.waapi) && !done;
    if (done) {
      dropRefitAnim();
      elasticRef.current = null;
    } else elasticRafRef.current = requestAnimationFrame(stepElastic);
    // The animation draws the page while it plays; React only draws a frame
    // when the state changes hands.
    if (!drawnByAnim || !a.drawnOnce) paintLiveFrame();
    if (drawnByAnim) a.drawnOnce = true;
    if (done) window.dispatchEvent(new Event(ELASTIC_SETTLED_EVENT));
  }, [paintLiveFrame, publishElasticZoom, dropRefitAnim, startRefitAnim]);

  // A pinch or wheel zoom that starts over a riding re-fit, or a new elastic
  // state, takes the drawing back: this render already drew the elastic
  // state itself, so drop the animation before the frame paints.
  useLayoutEffect(() => {
    const held = refitAnimRef.current;
    if (held && (gestureRef.current || elasticRef.current !== held.owner || held.owner.anim !== held.a)) dropRefitAnim();
  });

  const stopZoomNotchBounce = useCallback((render = false) => {
    if (zoomNotchRafRef.current) cancelAnimationFrame(zoomNotchRafRef.current);
    zoomNotchRafRef.current = 0;
    zoomNotchBounceRef.current?.reset();
    const had = Math.abs((zoomNotchVisualRef.current?.z || 1) - 1) > 1e-4;
    zoomNotchVisualRef.current = { z: 1, ax: 0, ay: 0 };
    if (had) {
      publishElasticZoom(elasticRef.current ? elasticRef.current.z : 1);
      if (render) paintLiveFrame();
    }
  }, [paintLiveFrame, publishElasticZoom]);

  const stepZoomNotchBounce = useCallback((now) => {
    zoomNotchRafRef.current = 0;
    const bounce = zoomNotchBounceRef.current;
    if (!bounce) return;
    const shown = bounce.frame(now);
    const prevZ = zoomNotchVisualRef.current.z;
    zoomNotchVisualRef.current = {
      ...zoomNotchVisualRef.current,
      z: shown.active ? shown.z : 1,
    };
    if (shown.active) {
      zoomNotchRafRef.current = requestAnimationFrame(stepZoomNotchBounce);
    }
    if (Math.abs(zoomNotchVisualRef.current.z - prevZ) > 1e-5 || !shown.active) {
      publishElasticZoom((elasticRef.current ? elasticRef.current.z : 1) * zoomNotchVisualRef.current.z);
      paintLiveFrame();
    }
  }, [paintLiveFrame, publishElasticZoom]);

  const kickZoomNotchBounce = useCallback(({ direction, intensity, ax, ay, now }) => {
    const bounce = zoomNotchBounceRef.current;
    if (!bounce) return;
    zoomNotchVisualRef.current = {
      z: zoomNotchVisualRef.current.z,
      ax,
      ay,
    };
    bounce.kick({ direction, intensity, now });
    if (!zoomNotchRafRef.current) {
      zoomNotchRafRef.current = requestAnimationFrame(stepZoomNotchBounce);
    }
  }, [stepZoomNotchBounce]);

  // Start (or retarget) the return home from the CURRENT leftover.
  // `startAt` (ms, the rAF clock) is when the spring really began - a glide
  // that hit the edge part-way through this frame - and `now` (that frame's
  // time) draws its first frame at once, in the frame being painted. `lead`
  // (ms): with no startAt, the first frame starts that far along, so a spring
  // let go with speed moves on at once instead of standing still for a frame.
  const releaseElastic = useCallback(({ kind = 'spring', vx = 0, vy = 0, startAt = NaN, now = NaN, lead = 0 } = {}) => {
    const e = elasticRef.current;
    if (!e) return;
    const zoomed = Math.abs(e.z - 1) > 1e-4;
    if (!zoomed && Math.abs(e.tx) < 0.2 && Math.abs(e.ty) < 0.2 && !vx && !vy) {
      stopElastic();
      return;
    }
    e.anim = {
      kind: zoomed ? 'ease' : kind,
      t0: zoomed ? NaN : startAt,
      z0: e.z,
      tx0: e.tx,
      ty0: e.ty,
      vx0: vx,
      vy0: vy,
      // e.withSlide: a band re-fit beside a panel's slide (a CSS transition
      // started in the same task, whose first frame shows its start) takes no
      // frame of lead, so the page and the panel start on the same frame.
      lead: zoomed ? (e.withSlide ? 0 : 1000 / 60) : lead,
      stallSafe: Boolean(e.stallSafe),
      slide: e.slide,
    };
    // Beside a panel's slide the re-fit starts now, with the slide, so no
    // frame (and no reader early in a frame) sees one move without the other.
    if (zoomed && e.slide) startRefitAnim(e, e.anim);
    if (!zoomed && Number.isFinite(now)) {
      if (elasticRafRef.current) cancelAnimationFrame(elasticRafRef.current);
      elasticRafRef.current = 0;
      stepElastic(now);
      return;
    }
    if (!elasticRafRef.current) elasticRafRef.current = requestAnimationFrame(stepElastic);
  }, [stepElastic, stopElastic, startRefitAnim]);

  // The edge spring's speed right now (px/s), so a new kick on one axis keeps
  // the other axis moving exactly as it was.
  const elasticSpringVelocityAt = useCallback((now) => {
    const a = elasticRef.current?.anim;
    if (!a || a.kind !== 'spring' || !Number.isFinite(a.t0)) return { vx: 0, vy: 0 };
    const t = Math.max(0, now - a.t0) / 1000;
    return { vx: criticallyDampedSpring(a.tx0, a.vx0, t).v, vy: criticallyDampedSpring(a.ty0, a.vy0, t).v };
  }, []);

  // A finger landing on a page that is still springing home catches it where
  // it is. Returns the shown offset (px) so the new gesture can start from it;
  // a mid-zoom return cannot be caught and finishes at once.
  // A zoom-limit ease is not caught (owner 2026-10-04: catching it used to
  // snap it home in one frame): it keeps easing on top of the new gesture, and
  // `easing: true` tells the caller to leave elasticRef alone.
  const catchElastic = useCallback(() => {
    const e = elasticRef.current;
    if (!e) return { x: 0, y: 0 };
    if (Math.abs(e.z - 1) > 1e-4) {
      if (!e.anim) releaseElastic();
      return { x: 0, y: 0, easing: true };
    }
    if (elasticRafRef.current) cancelAnimationFrame(elasticRafRef.current);
    elasticRafRef.current = 0;
    e.anim = null;
    return { x: e.tx, y: e.ty };
  }, [releaseElastic]);

  useEffect(() => () => {
    if (elasticRafRef.current) cancelAnimationFrame(elasticRafRef.current);
    elasticRafRef.current = 0;
    if (zoomNotchRafRef.current) cancelAnimationFrame(zoomNotchRafRef.current);
    zoomNotchRafRef.current = 0;
  }, []);

  const commitGesture = useCallback(() => {
    const g = gestureRef.current;
    const lz = liveZoomRef.current;
    gestureRef.current = null;
    liveZoomRef.current = 1;
    setZoomInteraction(false);
    // A phone pinch can end with only a two-finger pan or an overshoot, so it
    // always commits; the wheel path keeps its old no-op shortcut.
    if (!g || (!g.elastic && Math.abs(lz - 1) < 1e-4)) { setLiveZoom(1); return; }
    const oldScale = scaleRef.current;
    const preview = resolveGesturePreview(g, oldScale * lz);
    if (!preview) { setLiveZoom(1); return; }
    const newScale = preview.targetScale;
    // A desktop pinch that only pushed past the limit it was already at
    // commits nothing (as before, when the wheel clamped): no settle phase,
    // just the overshoot easing home.
    const overshootOnly = g.elasticZoom && Math.abs(newScale - oldScale) < 1e-6;
    if (!overshootOnly) cb.current.onZoomPhase?.('settle', {
      fromPct: Math.round(oldScale * 100),
      toPct: Math.round(newScale * 100),
    });
    const commitCursor = resolvePinchCommitCursor(g);
    postNativePdfDiagnostic('gesture-settle', {
      fromPct: Math.round(oldScale * 100),
      toPct: Math.round(newScale * 100),
      cursorX: Math.round(commitCursor.x),
      cursorY: Math.round(commitCursor.y),
    });
    // A zoom-limit ease from the previous gesture that was still running on
    // top of this one (owner 2026-10-04) is carried into the new leftover.
    const easingUnder = elasticRef.current;
    // A desktop pinch inside the zoom limits can still show the page rubber-
    // banded past an edge (rubberClamp in resolveGesturePreview) while the
    // commit puts it at the edge: that difference springs home too (#2335),
    // instead of dropping the page in one frame.
    const shownDrift = Boolean(g.elasticZoom) && (
      Math.abs(preview.shownX - (preview.committedAnchorX - preview.left)) > 0.5
      || Math.abs(preview.shownY - (preview.committedAnchorY - preview.top)) > 0.5);
    if (g.elastic || easingUnder || shownDrift || (g.elasticZoom && Math.abs(preview.displayScale / newScale - 1) > 1e-4)) {
      // What the fingers were shown minus what is committed, pivoting on the
      // fingers' point: drawn as a transform and eased away (no jump). A
      // still-running ease is nested exactly as the last frame drew it.
      const scroller = scrollerRef.current;
      elasticRef.current = composeReleaseLeftover({
        ax: preview.committedAnchorX,
        ay: preview.committedAnchorY,
        z: preview.displayScale / newScale,
        tx: preview.shownX - (preview.committedAnchorX - preview.left),
        ty: preview.shownY - (preview.committedAnchorY - preview.top),
        anim: null,
      }, easingUnder, {
        scrollShiftX: preview.left - (scroller ? scroller.scrollLeft : preview.left),
        scrollShiftY: preview.top - (scroller ? scroller.scrollTop : preview.top),
      });
      releaseElastic();
    }
    if (Math.abs(newScale - oldScale) < 1e-6) {
      // Same scale (a two-finger pan, or pinching on at a limit): no layout
      // commit will run the anchor effect, so place the scroll here.
      const el = scrollerRef.current;
      if (el) {
        const planLeft = preview.left;
        const planTop = preview.top;
        el.scrollLeft = planLeft;
        el.scrollTop = planTop;
        const e = (g.elastic || g.elasticZoom || easingUnder) ? elasticRef.current : null;
        if (e) {
          e.tx += el.scrollLeft - planLeft;
          e.ty += el.scrollTop - planTop;
          if (e.anim) { e.anim.tx0 = e.tx; e.anim.ty0 = e.ty; }
        }
      }
      setLiveZoom(1);
      setLiveGestureFrame((frame) => frame + 1);
      return;
    }
    // Use the same clamped target scroll that the live CSS preview showed.
    // Re-deriving from the already-transformed viewport caused the release snap.
    pendingAnchorRef.current = { left: preview.left, top: preview.top, elastic: Boolean(g.elastic || easingUnder) };
    scaleRef.current = newScale;
    setScale(newScale);
    if (g.elastic) sideMeasureRef.current?.requestCentre();
    setLiveZoom(1);
  }, [releaseElastic, resolveGesturePreview, setZoomInteraction]);

  // ---- smooth zoom glide (owner 2026-10-07, Drawboard parity) --------------
  // "On Drawboard ... you can see it grow into it and shrink out of it. On ours
  // it snaps." A button / key press or a mouse-wheel notch no longer jumps: it
  // sets a target and the shown scale glides there on the same live-zoom
  // transform a pinch uses (gestureRef + liveZoomRef), anchored where that
  // gesture is anchored (view centre for buttons, the cursor for the wheel).
  // The real re-render (commitGesture) happens once, when it lands. Trackpad
  // pinches and reduced motion keep today's 1:1 / instant behaviour.
  // Where a new zoom gesture's scroll starts. Right after a commit the new
  // scale is set but React has not laid it out yet, so the scroller still
  // holds the OLD scroll: a wheel notch or press landing in that gap (common
  // with a glide on a heavy drawing) would anchor on the wrong point and fling
  // the page. The scroll the commit is about to apply is the true origin.
  const readZoomScrollOrigin = (el) => {
    const pending = pendingAnchorRef.current;
    if (pending && Number.isFinite(pending.left) && Number.isFinite(pending.top)) {
      return { left: Math.max(0, pending.left), top: Math.max(0, pending.top) };
    }
    return { left: el.scrollLeft, top: el.scrollTop };
  };

  const stopZoomGlideFrame = useCallback(() => {
    if (zoomGlideRafRef.current) cancelAnimationFrame(zoomGlideRafRef.current);
    zoomGlideRafRef.current = 0;
  }, []);

  const scheduleZoomGlideFrame = useCallback(() => {
    if (settleTimerRef.current) { clearTimeout(settleTimerRef.current); settleTimerRef.current = null; }
    if (!zoomGlideRafRef.current) {
      zoomGlideRafRef.current = requestAnimationFrame((now) => zoomGlideStepRef.current?.(now));
    }
  }, []);
  zoomGlideScheduleRef.current = scheduleZoomGlideFrame;

  const landZoomGlide = useCallback(() => {
    settleTimerRef.current = null;
    stopZoomGlideFrame();
    zoomGlideRef.current = null;
    commitGesture();
  }, [commitGesture, stopZoomGlideFrame]);

  zoomGlideStepRef.current = (now) => {
    zoomGlideRafRef.current = 0;
    const glide = zoomGlideRef.current;
    if (!glide || !gestureRef.current) { zoomGlideRef.current = null; return; }
    const next = stepZoomGlide(glide, now);
    zoomGlideRef.current = next;
    liveZoomRef.current = next.shown / scaleRef.current;
    // A jump to a search hit / Survey Marker (focusPageRect `animate`): the
    // target slides to the middle of the view while the page grows around it.
    if (next.pan) {
      const at = flyPanAt(next.pan, now);
      const g = gestureRef.current;
      g.currentCursorX = next.done ? next.pan.toX : at.x;
      g.currentCursorY = next.done ? next.pan.toY : at.y;
      setLiveGestureFrame((frame) => frame + 1);
    }
    setLiveZoom(liveZoomRef.current);
    if (!next.done) {
      zoomGlideRafRef.current = requestAnimationFrame((t) => zoomGlideStepRef.current?.(t));
      return;
    }
    // Landed. A wheel chase still waits out the usual settle after its last
    // notch (another may be on the way); a button glide commits at once.
    const wait = next.mode === 'chase'
      ? Math.max(0, SETTLE_MS - (performance.now() - (next.inputAt || 0)))
      : 0;
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = setTimeout(landZoomGlide, wait);
  };

  // Something else takes the page mid-glide (a scroll, a click or touch on the
  // page): commit what is SHOWN right now, synchronously, so that input starts
  // on a laid-out page and nothing jumps.
  zoomGlideFinishRef.current = () => {
    if (!zoomGlideRef.current) return false;
    if (settleTimerRef.current) { clearTimeout(settleTimerRef.current); settleTimerRef.current = null; }
    stopZoomGlideFrame();
    zoomGlideRef.current = null;
    flushSync(() => commitGesture());
    return true;
  };

  // An imperative zoom (fit, typed %, jump to a mark) replaces a running glide.
  zoomGlideCancelRef.current = () => {
    if (!zoomGlideRef.current) return;
    if (settleTimerRef.current) { clearTimeout(settleTimerRef.current); settleTimerRef.current = null; }
    stopZoomGlideFrame();
    zoomGlideRef.current = null;
    gestureRef.current = null;
    liveZoomRef.current = 1;
    setLiveZoom(1);
    setZoomInteraction(false);
  };

  useEffect(() => () => {
    if (zoomGlideRafRef.current) cancelAnimationFrame(zoomGlideRafRef.current);
    zoomGlideRafRef.current = 0;
    zoomGlideRef.current = null;
  }, []);

  // Zoom buttons and Ctrl/Cmd +/-: glide to `requested`, holding the middle of
  // the part of the viewer you can see (zoomToScale's anchor). A press during
  // the glide retargets it from what is shown. Returns false when the caller
  // should take the instant path instead.
  const glideZoomTo = useCallback((requested) => {
    const el = scrollerRef.current;
    const dims = dimsPtRef.current;
    const wanted = Number(requested);
    if (!el || !dims.length || !Number.isFinite(wanted) || wanted <= 0) return false;
    const glide = zoomGlideRef.current;
    // Reduced motion, or a pinch / trackpad zoom already live: the instant path.
    if (prefersReducedMotion() || (gestureRef.current && !glide)) return false;
    const maxScale = getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface);
    const minimumScale = getMinimumScaleForLayout(
      stackPtRef.current,
      containerHRef.current,
      layoutMetricsRef.current,
      floorWidth(containerWRef.current),
    );
    const target = Math.min(maxScale, Math.max(minimumScale, wanted));
    const now = performance.now();
    if (glide) {
      zoomGlideRef.current = retargetZoomGlide(glide, { to: target, now, mode: 'tween' });
    } else {
      const committed = scaleRef.current;
      if (Math.abs(target - committed) < 1e-4) return false;
      panMomentumRef.current?.cancel('zoom');
      const side = sideInsetRef.current;
      const bandW = Math.max(1, el.clientWidth - side.left - side.right);
      const inset = Math.min(topInsetRef.current, el.clientHeight);
      const cursorX = side.left + bandW / 2;
      const cursorY = inset + (el.clientHeight - inset) / 2;
      const origin = readZoomScrollOrigin(el);
      gestureRef.current = {
        regime: 'glide',
        originScale: committed,
        originCursorX: cursorX,
        originCursorY: cursorY,
        originContentX: origin.left + cursorX,
        originContentY: origin.top + cursorY,
      };
      // zoomGeneration contract: signal at zoom START, as every zoom does.
      cb.current.onZoomPhase?.('gesture-start', {
        atPct: Math.round(committed * 100),
        source: 'imperative',
      });
      setZoomInteraction(true);
      zoomGlideRef.current = createZoomGlide({ from: committed, to: target, now, mode: 'tween' });
    }
    scheduleZoomGlideFrame();
    return true;
  }, [isMobileSurface, scheduleZoomGlideFrame, setZoomInteraction]);

  // A click or touch on the page while a glide plays finishes it first.
  useEffect(() => {
    const onDown = (event) => {
      if (!zoomGlideRef.current) return;
      const el = scrollerRef.current;
      if (!el || !(event.target instanceof Node) || !el.contains(event.target)) return;
      zoomGlideFinishRef.current?.();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('touchstart', onDown, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('touchstart', onDown, { capture: true });
    };
  }, []);

  const checkpointPinchGesture = useCallback((touchState, center, distance) => {
    const gesture = gestureRef.current;
    if (!gesture || !touchState) return false;
    const fromScale = scaleRef.current;
    const preview = resolveGesturePreview(gesture, fromScale * liveZoomRef.current);
    if (!preview) return false;

    // Commit the exact preview currently under the fingers without ending the
    // zoom interaction. The next touch frame starts from this smaller layout,
    // so WebKit never downscales one enormous compositor layer for the whole
    // 800%-to-fit gesture.
    const elastic = Boolean(gesture.elastic);
    // fromLeft/fromTop: the scroll the running zoom ease (if any) was drawn
    // over, so its pivot can keep its place on screen across the rebase.
    const rebaseFrom = scrollerRef.current;
    pendingAnchorRef.current = {
      left: preview.left,
      top: preview.top,
      elastic,
      fromLeft: rebaseFrom ? rebaseFrom.scrollLeft : preview.left,
      fromTop: rebaseFrom ? rebaseFrom.scrollTop : preview.top,
    };
    scaleRef.current = preview.targetScale;
    setScale(preview.targetScale);
    // Phone: keep showing the same (possibly past-the-limit) scale after the
    // rebase, so the zoom resistance carries on without a step.
    const shownZoom = elastic ? preview.displayScale / preview.targetScale : 1;
    liveZoomRef.current = shownZoom;
    setLiveZoom(shownZoom);

    touchState.startDistance = Math.max(1, distance);
    touchState.rawBaseScale = elastic && Number.isFinite(touchState.rawScale)
      ? touchState.rawScale
      : preview.targetScale;
    touchState.lastCenterX = center.x;
    touchState.lastCenterY = center.y;
    gestureRef.current = elastic
      ? {
        // Keep following the SAME content point (even one pulled past an
        // edge) so the rubber band carries straight on through the rebase.
        elastic: true,
        originScale: preview.targetScale,
        originCursorX: center.x,
        originCursorY: center.y,
        currentCursorX: center.x,
        currentCursorY: center.y,
        originContentX: preview.fingerContentX,
        originContentY: preview.fingerContentY,
        originScrollLeft: preview.left,
        originScrollTop: preview.top,
      }
      : {
        originScale: preview.targetScale,
        originCursorX: center.x,
        originCursorY: center.y,
        currentCursorX: center.x,
        currentCursorY: center.y,
        originContentX: preview.left + center.x,
        originContentY: preview.top + center.y,
      };
    postNativePdfDiagnostic('pinch-rebase', {
      fromPct: Math.round(fromScale * 100),
      toPct: Math.round(preview.targetScale * 100),
      floor: fromScale > MOBILE_LIVE_ZOOM_REBASE_SCALE ? MOBILE_LIVE_ZOOM_REBASE_MIN : MOBILE_LIVE_ZOOM_HARD_FLOOR,
      pageCount: numPagesRef.current,
    });
    return true;
  }, [resolveGesturePreview]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      const normalizedDelta = normalizeWheelDelta(e.deltaY, e.deltaMode, el.clientHeight);
      const regime = e.deltaMode === 0 && Math.abs(normalizedDelta) < 50 ? 'trackpad' : 'notch';
      if (!gestureRef.current) {
        // A zoom-limit ease from the previous pinch is still running: it keeps
        // easing on top of this gesture (composed in the render, folded into
        // the next leftover at the commit), so nothing snaps.
        const origin = readZoomScrollOrigin(el);
        gestureRef.current = {
          regime,
          // Desktop trackpad pinch (owner 2026-10-02): past min/max zoom it
          // overshoots with the phone's resistance and springs back on release.
          elasticZoom: regime === 'trackpad' && !isMobileSurface && !prefersReducedMotion(),
          rawScale: scaleRef.current,
          originScale: scaleRef.current,
          originCursorX: cursorX,
          originCursorY: cursorY,
          originContentX: origin.left + cursorX,
          originContentY: origin.top + cursorY,
        };
        // Stage 3: a zoom gesture has started — let the host flush in-progress
        // Canvas drawing before the page hosts re-layout on settle.
        cb.current.onZoomPhase?.('gesture-start', {
          atPct: Math.round(scaleRef.current * 100),
          source: 'wheel',
        });
        setZoomInteraction(true);
      }
      const committed = scaleRef.current;
      const maxScale = getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface);
      const minimumScale = getMinimumScaleForLayout(
        stackPtRef.current,
        containerHRef.current,
        layoutMetricsRef.current,
        floorWidth(containerWRef.current),
      );
      const g = gestureRef.current;
      // A mouse-wheel notch (owner 2026-10-07): adds to the glide's target and
      // the shown scale chases it, anchored under the cursor. Pushing past
      // min/max zoom gives a crisp elastic notch bounce instead of a dead wall.
      if (regime === 'notch' && !g.elasticZoom && !prefersReducedMotion()) {
        const glide = zoomGlideRef.current;
        const baseScale = glide ? glide.target : committed * liveZoomRef.current;
        const unclampedTarget = getWheelZoomScale(baseScale, {
          deltaY: e.deltaY,
          maximumDelta: 1000,
          deltaMode: e.deltaMode,
          viewportHeight: el.clientHeight,
          minimumScale: 1e-6,
          maximumScale: Number.POSITIVE_INFINITY,
        });
        const target = Math.min(maxScale, Math.max(minimumScale, unclampedTarget));
        const now = performance.now();
        const overMax = unclampedTarget > maxScale * (1 + 1e-4);
        const underMin = unclampedTarget < minimumScale * (1 - 1e-4);
        if (overMax || underMin) {
          const origin = readZoomScrollOrigin(el);
          const excessLog = Math.abs(Math.log(unclampedTarget / Math.max(1e-6, target)));
          kickZoomNotchBounce({
            direction: overMax ? 1 : -1,
            intensity: Math.max(0.45, Math.min(1.4, excessLog / 0.14)),
            ax: origin.left + cursorX,
            ay: origin.top + cursorY,
            now,
          });
        } else if (zoomNotchBounceRef.current?.active()) {
          stopZoomNotchBounce(false);
        }
        const next = glide
          ? retargetZoomGlide(glide, { to: target, now, mode: 'chase' })
          : createZoomGlide({ from: committed * liveZoomRef.current, to: target, now, mode: 'chase' });
        next.inputAt = now;
        zoomGlideRef.current = next;
        zoomGlideScheduleRef.current?.();
        return;
      }
      // A trackpad tick during a glide or notch bounce carries on 1:1 from what is shown.
      if (zoomNotchBounceRef.current?.active()) stopZoomNotchBounce(false);
      if (zoomGlideRef.current) {
        if (zoomGlideRafRef.current) cancelAnimationFrame(zoomGlideRafRef.current);
        zoomGlideRafRef.current = 0;
        zoomGlideRef.current = null;
      }
      let nextScale = getWheelZoomScale(g.elasticZoom ? g.rawScale : committed * liveZoomRef.current, {
        deltaY: e.deltaY,
        // Rate per EVENT, like Walkthu (owner 2026-10-02): a pixel delta under
        // 50 is a pinch tick, a bigger one or a line/page delta is a notch, so
        // a notch inside a pinch stream never takes the 4x faster pinch rate.
        maximumDelta: 1000,
        deltaMode: e.deltaMode,
        viewportHeight: el.clientHeight,
        minimumScale: g.elasticZoom ? 1e-6 : minimumScale,
        maximumScale: g.elasticZoom ? Number.POSITIVE_INFINITY : maxScale,
      });
      // elasticZoom: bound raw excess near the asymptote and unwind immediately
      // when reversing direction so pinching back in never hits a dead-zone.
      if (g.elasticZoom) {
        const factor = nextScale / Math.max(1e-6, g.rawScale);
        const stepped = stepRubberScale(g.rawScale, factor, minimumScale, maxScale);
        nextScale = stepped.rawScale;
        g.rawScale = nextScale;
      }
      const previewScale = g.elasticZoom ? rubberScale(nextScale, minimumScale, maxScale) : nextScale;
      liveZoomRef.current = previewScale / committed;
      if (!wheelRafRef.current) wheelRafRef.current = requestAnimationFrame(applyWheelZoom);
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      const overshooting = g.elasticZoom
        && (previewScale > maxScale * (1 + 1e-4) || previewScale < minimumScale * (1 - 1e-4));
      settleTimerRef.current = setTimeout(commitGesture, overshooting ? ZOOM_OVERSHOOT_SETTLE_MS : SETTLE_MS);
    };
    // macOS Safari reports exact trackpad pinch lift via gestureend: spring
    // back at 0 ms instead of waiting out the wheel settle timeout.
    const onGestureEnd = () => {
      if (!gestureRef.current?.elasticZoom) return;
      if (settleTimerRef.current) { clearTimeout(settleTimerRef.current); settleTimerRef.current = null; }
      commitGesture();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gestureend', onGestureEnd, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gestureend', onGestureEnd);
      if (wheelRafRef.current) cancelAnimationFrame(wheelRafRef.current);
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      setZoomInteraction(false);
    };
  }, [applyWheelZoom, commitGesture, isMobileSurface, kickZoomNotchBounce, setZoomInteraction, stopZoomNotchBounce]);

  // Desktop edge bounce (owner 2026-10-02: "I wish the desktop version had the
  // same slingshot/spring back effect when scrolling to extents"). Scrolling
  // inside the document stays the browser's own (this listener only reads
  // positions); a wheel/trackpad delta that runs past an edge is handed to the
  // shared controller, the ONE owner of the overscroll offset, and drawn as
  // wheelShiftRef on top of the content node's transform, so annotations move
  // with the pages and nothing re-lays out. html/body keep
  // overscroll-behavior: none (index.html), so only the document inside the
  // viewer ever bounces. Reduced motion: hard clamp.
  // Owner 2026-10-04 ("it gets stuck sometimes"): every stretch now has a way
  // home - the idle timer, the controller's own watchdog, and window blur / tab
  // hide / a press on the viewer / a zoom starting all release it into the
  // spring (never an instant snap), and unmount clears it.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || isMobileSurface) return undefined;
    const overscroll = createWheelOverscroll({ mac: nativeBounceOn });
    // Nightly `native-bounce` above: the Safari / Chrome Mac rubber band (lets
    // go the moment the fingers lift; see createMacWheelOverscroll).
    let lastAxis = 'y';
    const rails = createAxisSnap(WHEEL_AXIS_SNAP);
    const hasOwnWheelScroller = (target, root) => {
      for (let node = target; node && node !== root && node.nodeType === 1; node = node.parentElement) {
        if (node.isContentEditable || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT') return true;
        if (node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1) {
          const { overflowX, overflowY } = getComputedStyle(node);
          if (/auto|scroll/.test(overflowX) || /auto|scroll/.test(overflowY)) return true;
        }
      }
      return false;
    };
    let raf = 0;
    let idleTimer = 0;
    let restoreLeft = null;
    const show = (x, y) => {
      const prev = wheelShiftRef.current;
      if (prev.x === x && prev.y === y) return false;
      wheelShiftRef.current = { x, y };
      return true;
    };
    const paint = (now) => {
      raf = 0;
      const shown = overscroll.frame(now);
      const changed = show(shown.active ? -shown.x : 0, shown.active ? -shown.y : 0);
      if (shown.active) raf = requestAnimationFrame(paint);
      if (changed) paintLiveFrame();
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
    const release = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = 0;
      overscroll.release(performance.now());
      if (overscroll.active()) schedule();
    };
    const onWheel = (e) => {
      // A plain scroll while a zoom glide plays: land the glide where it is
      // shown first, then scroll the laid-out page as usual.
      if (!(e.ctrlKey || e.metaKey) && zoomGlideRef.current) zoomGlideFinishRef.current?.();
      // Zoom (ctrl/cmd+wheel) owns the gesture: a stretch springs home under it.
      if (e.ctrlKey || e.metaKey || gestureRef.current) { if (overscroll.active()) release(); return; }
      let dx = normalizeWheelDelta(e.deltaX, e.deltaMode, el.clientWidth);
      let dy = normalizeWheelDelta(e.deltaY, e.deltaMode, el.clientHeight);
      if (e.shiftKey && dx === 0) { dx = dy; dy = 0; }
      const now = e.timeStamp || performance.now();
      const notch = e.deltaMode !== 0 || Math.max(Math.abs(dx), Math.abs(dy)) >= 50;
      const maxLeft = getHorizontalScrollMax(scaleRef.current);
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
      // Axis rules (docs/VIEWER-PAN-ZOOM-RULES.md): a touchpad scroll that
      // is almost straight runs on a rail, and a page that fits sideways
      // never scrolls or stretches sideways. Wherever the browser could move
      // the page sideways (zoomed in, or a side panel's scroll room) the
      // viewer scrolls every touchpad event itself: Chrome only lets a
      // stream's later events be cancelled if its first one was, so rails
      // that skipped "already straight" events would come and go mid-swipe.
      // With no sideways scroll at all the browser keeps scrolling on its own.
      const range = getHorizontalPanRange();
      let ruledX = dx;
      let ruledY = dy;
      if (!notch && maxLeft > 0.5 && !range.fits) ({ dx: ruledX, dy: ruledY } = rails.step(dx, dy, now));
      ruledX = limitHorizontalDelta(ruledX, el.scrollLeft, range);
      // A live form field or list box under the pointer that can scroll on
      // its own keeps the wheel (PdfjsFormLayer's textarea / select).
      const takeOver = maxLeft > 0.5 && (!notch || ruledX !== dx || ruledY !== dy)
        && !hasOwnWheelScroller(e.target, el);
      const manual = takeOver && e.cancelable;
      if (manual) {
        e.preventDefault();
      } else if (takeOver && range.fits && ruledX !== dx && restoreLeft === null) {
        // Too late to stop the browser: put a locked page back before the
        // next paint.
        restoreLeft = el.scrollLeft + ruledX;
        requestAnimationFrame(() => {
          if (restoreLeft !== null) el.scrollLeft = restoreLeft;
          restoreLeft = null;
        });
      }
      dx = ruledX;
      dy = ruledY;
      const scrollManually = (byX, byY) => {
        if (byX) el.scrollLeft += byX;
        if (byY) el.scrollTop += byY;
      };
      if (prefersReducedMotion()) { if (manual) scrollManually(dx, dy); return; }
      const left = Math.min(Math.max(0, el.scrollLeft), maxLeft);
      const top = Math.min(Math.max(0, el.scrollTop), maxTop);
      if (!dx && !dy) {
        // An empty event is how Chrome on Windows says the fingers lifted.
        if (nativeBounceOn) {
          overscroll.wheel('x', { delta: 0, room: 0, dimension: 1, now });
          overscroll.wheel('y', { delta: 0, room: 0, dimension: 1, now });
          if (overscroll.active()) schedule();
        }
        return;
      }
      // Keep the wheel stream cancelable whenever we are already overscrolling
      // or pushing past an edge so Chrome never switches mid-gesture to
      // non-cancelable native scroll when pulling back in with fingers down.
      const roomX = dx > 0 ? maxLeft - left : left;
      const roomY = dy > 0 ? maxTop - top : top;
      const hittingEdge = (!range.fits && dx !== 0 && Math.abs(dx) > roomX)
        || (dy !== 0 && Math.abs(dy) > roomY);
      const edgeManual = !manual && e.cancelable
        && (overscroll.active() || hittingEdge)
        && !hasOwnWheelScroller(e.target, el);
      if (edgeManual) e.preventDefault();
      const ownsScroll = manual || edgeManual;
      const feedX = !range.fits && dx !== 0;
      const feedY = dy !== 0;
      if (feedY) lastAxis = 'y';
      else if (feedX) lastAxis = 'x';
      const resX = feedX
        ? overscroll.wheel('x', {
          delta: dx,
          room: roomX,
          dimension: el.clientWidth,
          notch,
          cancelable: e.cancelable,
          now,
        })
        : { prevent: false, scrollBy: 0 };
      const resY = feedY
        ? overscroll.wheel('y', {
          delta: dy,
          room: roomY,
          dimension: el.clientHeight,
          notch,
          cancelable: e.cancelable,
          now,
        })
        : { prevent: false, scrollBy: 0 };
      if (resX.prevent || resY.prevent) {
        if (e.cancelable) e.preventDefault();
        const scrollX = resX.prevent ? resX.scrollBy : (ownsScroll ? dx : 0);
        const scrollY = resY.prevent ? resY.scrollBy : (ownsScroll ? dy : 0);
        scrollManually(scrollX, scrollY);
      } else if (ownsScroll) {
        scrollManually(dx, dy);
      }
      if (overscroll.active()) schedule();
      if (idleTimer) clearTimeout(idleTimer);
      const idleMs = nativeBounceOn ? WHEEL_OVERSCROLL_MAC_IDLE_MS : WHEEL_OVERSCROLL_IDLE_MS;
      idleTimer = setTimeout(() => {
        idleTimer = 0;
        overscroll.idle(performance.now());
        if (overscroll.active()) schedule();
      }, idleMs);
    };
    const onVisibility = () => { if (document.hidden) release(); };
    const onPress = () => { if (overscroll.active()) release(); };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onPress, { capture: true, passive: true });
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', onVisibility);
      if (idleTimer) clearTimeout(idleTimer);
      if (raf) cancelAnimationFrame(raf);
      overscroll.reset();
      if (show(0, 0)) setLiveGestureFrame((frame) => frame + 1);
    };
  }, [getHorizontalPanRange, getHorizontalScrollMax, isMobileSurface, nativeBounceOn, paintLiveFrame]);

  // ---- pan: Space always overrides the active tool; writes are rAF-batched --
  const setPanInteraction = useCallback((active) => {
    if (panInteractionRef.current === active) return;
    panInteractionRef.current = active;
    if (active) markMoving(); else scheduleRasterQuietPump();
    if (document.documentElement) {
      if (active) document.documentElement.dataset.surveyPdfjsPanActive = 'true';
      else delete document.documentElement.dataset.surveyPdfjsPanActive;
    }
    cb.current.onPanStateChange?.(active);
    window.dispatchEvent(new Event(active ? PAN_START_EVENT : PAN_END_EVENT));
  }, [markMoving, scheduleRasterQuietPump]);

  const panShieldRef = useRef(null);
  const updatePanPresentation = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const dragging = Boolean(panPointerRef.current);
    const armed = spacePanRef.current || interactionModeRef.current === 'Pan';
    el.dataset.spacePan = dragging ? 'dragging' : (armed ? 'armed' : 'off');
    // The rules that reach every mark (the style block below) hang on
    // data-pan-hand, which a drag leaves alone: on a sheet with 1,500 marks
    // working out every element's look again held each grab and each let-go
    // for ~190 ms. The closed hand is panShieldRef's, a sheet laid on top.
    if (armed) el.dataset.panHand = 'true'; else delete el.dataset.panHand;
    // It goes before the let-go's own click is aimed, so a click still finds
    // the mark under it.
    if (panShieldRef.current) panShieldRef.current.style.pointerEvents = dragging ? 'auto' : 'none';
    // Held Space pans from anywhere; the Pan tool lets a selection's grabbers
    // keep their own cursor (the style block below).
    el.dataset.panSource = spacePanRef.current ? 'space' : 'tool';
    el.style.cursor = armed ? 'grab' : '';
    // Pan over text: while the I-beam shows (or a Pan text selection is live)
    // no ancestor of the text may be user-select:none, or the browser refuses
    // or drops the selection. Presses that pan still preventDefault.
    const noSelect = armed && panTextStateRef.current === 'off';
    el.style.userSelect = noSelect ? 'none' : '';
    // Owner 2026-10-13: Safari / iPad WebKit only honour the prefixed form.
    el.style.webkitUserSelect = noSelect ? 'none' : '';
  }, []);

  // Phone one-finger pan past an edge (owner 2026-10-02, Drawboard parity):
  // the scroll stops at the edge and the rest of the finger travel moves the
  // page with iOS rubber-band resistance, drawn as a transform (no layout).
  // Desktop Pan-tool / Space drags use it too (owner 2026-10-07: the same
  // spring at both extents on phone and desktop). `sync`: called from rAF,
  // paint the transform in this same frame as the scroll write.
  const applyElasticPan = useCallback((dx, dy, sync = false) => {
    const paint = sync ? paintLiveFrame : () => setLiveGestureFrame((frame) => frame + 1);
    const el = scrollerRef.current;
    if (!el) return;
    const excess = panExcessRef.current;
    // Pure step per axis (elasticEdges.js); a page that fits has no scroll
    // range, so all of the finger's travel is excess in the finger's direction.
    // Sideways, a page that fits does not move or stretch at all (only out
    // from under a panel): docs/VIEWER-PAN-ZOOM-RULES.md.
    // Safari scrolls by whole pixels: the fraction it drops is kept for the
    // next move, or a slow drag falls behind the finger (KAL-986).
    const range = getHorizontalPanRange();
    const fromLeft = el.scrollLeft + (excess.owedX || 0);
    const fromTop = el.scrollTop + (excess.owedY || 0);
    const sx = range.fits
      ? { scroll: el.scrollLeft + limitHorizontalDelta(-dx, el.scrollLeft, range), excess: 0, shown: 0 }
      : resolveElasticPanStep({
        scroll: fromLeft, max: range.hi, excess: excess.x, delta: dx, dimension: containerWRef.current,
      });
    const sy = resolveElasticPanStep({
      scroll: fromTop, max: el.scrollHeight - el.clientHeight, excess: excess.y, delta: dy, dimension: containerHRef.current,
    });
    if (Math.abs(el.scrollLeft - sx.scroll) > 0.01) el.scrollLeft = sx.scroll;
    if (Math.abs(el.scrollTop - sy.scroll) > 0.01) el.scrollTop = sy.scroll;
    const owed = (left) => (Math.abs(left) < 1 ? left : 0);
    excess.owedX = range.fits ? 0 : owed(sx.scroll - el.scrollLeft);
    excess.owedY = owed(sy.scroll - el.scrollTop);
    excess.x = sx.excess;
    excess.y = sy.excess;
    if (touchPanOverEaseRef.current) {
      // The bounce keeps easing on its own; the edge offset rides on top.
      panEdgeRef.current.set(sx.shown, sy.shown);
      panEdgeShownRef.current = { x: sx.shown, y: sy.shown };
      paint();
      return;
    }
    if (!excess.x && !excess.y && !elasticRef.current) return;
    // A zoom-limit ease still running under this pan finishes on its own.
    if (!excess.x && !excess.y && elasticRef.current?.anim) return;
    elasticRef.current = {
      ax: 0,
      ay: 0,
      z: 1,
      tx: sx.shown,
      ty: sy.shown,
      anim: null,
    };
    if (!excess.x && !excess.y) elasticRef.current = null;
    paint();
  }, [getHorizontalPanRange, paintLiveFrame]);

  // The over-the-bounce pan edge offset springs home on its own clock.
  const stepPanEdge = useCallback(() => {
    panEdgeRafRef.current = 0;
    const shown = panEdgeRef.current.frame(performance.now());
    panEdgeShownRef.current = { x: shown.x, y: shown.y };
    if (shown.active && !panEdgeRef.current.held()) panEdgeRafRef.current = requestAnimationFrame(stepPanEdge);
    paintLiveFrame();
  }, [paintLiveFrame]);
  const releasePanEdge = useCallback(({ vx = 0, vy = 0 } = {}) => {
    if (!panEdgeRef.current.held()) return;
    panEdgeRef.current.release(performance.now(), { vx, vy });
    if (!panEdgeRafRef.current) panEdgeRafRef.current = requestAnimationFrame(stepPanEdge);
  }, [stepPanEdge]);

  // A pan starting (finger on the phone, Pan-tool / Space drag on desktop):
  // a page still springing home is caught where it is, as the finger excess
  // past the edge. Reduced motion keeps the hard edge. (Was inside the phone
  // touch effect; shared so desktop drags spring the same way.)
  const beginElasticPan = useCallback(() => {
    panAxisSnapRef.current.reset();
    const elastic = !prefersReducedMotion();
    const caught = catchElastic();
    touchPanElasticRef.current = elastic;
    // Landing during a zoom-limit bounce: the bounce runs on, this pan's
    // edge offset rides on top of it (and catches a previous one mid-spring).
    touchPanOverEaseRef.current = elastic && Boolean(caught.easing);
    if (touchPanOverEaseRef.current && panEdgeRef.current.active()) {
      if (panEdgeRafRef.current) cancelAnimationFrame(panEdgeRafRef.current);
      panEdgeRafRef.current = 0;
      const held = panEdgeRef.current.frame(performance.now());
      panEdgeRef.current.set(held.x, held.y);
      caught.x = held.x;
      caught.y = held.y;
    }
    panExcessRef.current = elastic
      ? {
        x: inverseRubberBand(-caught.x, containerWRef.current),
        y: inverseRubberBand(-caught.y, containerHRef.current),
      }
      : { x: 0, y: 0 };
    if (!elastic && (caught.x || caught.y)) stopElastic();
  }, [catchElastic, stopElastic]);

  // A pan let go (finger lifted / mouse released) at release speed (vx, vy)
  // px/ms in the finger's direction. Returns the speeds the glide should
  // start with. An axis pulled past an edge carries its speed on
  // (resolveEdgeRelease) instead of dropping it - the old dead stop in the
  // release frame was the "stuck in the middle" (owner 2026-10-07).
  const releaseElasticPan = useCallback((vx, vy) => {
    const elasticPan = touchPanElasticRef.current;
    const pulled = panExcessRef.current;
    const overEase = touchPanOverEaseRef.current;
    touchPanElasticRef.current = false;
    panExcessRef.current = { x: 0, y: 0 };
    touchPanOverEaseRef.current = false;
    const held = elasticRef.current && !elasticRef.current.anim ? elasticRef.current : null;
    const shown = overEase ? panEdgeShownRef.current : { x: held?.tx || 0, y: held?.ty || 0 };
    const el = scrollerRef.current;
    const decide = (excess, shownPx, velocity, dimension, scroll, max) => (elasticPan && excess
      ? resolveEdgeRelease({
        shown: shownPx,
        excess,
        velocity,
        dimension,
        room: shownPx > 0 ? max - scroll > 1 : scroll > 1,
        glideTauMs: PAN_MOMENTUM_DEFAULTS.decayTauMs,
      })
      : { glide: velocity, spring: 0 });
    const rx = decide(pulled.x, shown.x, vx, containerWRef.current, el?.scrollLeft || 0, getHorizontalScrollMax(scaleRef.current));
    const ry = decide(pulled.y, shown.y, vy, containerHRef.current, el?.scrollTop || 0, el ? el.scrollHeight - el.clientHeight : 0);
    releasePanEdge({ vx: rx.spring, vy: ry.spring });
    // A bounce already animating keeps its own clock (re-releasing it
    // restarted the 250 ms ease: a visible pause, then a second start).
    // The first spring frame moves one frame on, like the glide's.
    if (elasticPan && held) releaseElastic({ kind: 'spring', vx: rx.spring, vy: ry.spring, lead: 1000 / 60 });
    return { vx: rx.glide, vy: ry.glide, elastic: elasticPan };
  }, [getHorizontalScrollMax, releaseElastic, releasePanEdge]);
  useEffect(() => () => {
    if (panEdgeRafRef.current) cancelAnimationFrame(panEdgeRafRef.current);
  }, []);

  // A frame's worth of drag travel, kept on its rail (utils/panAxisRules.js).
  // A page locked sideways needs no rail: its up/down part moves as it is.
  const railPanDelta = useCallback((delta) => {
    if (!delta.x && !delta.y) return delta;
    if (getHorizontalPanRange().fits) return delta;
    const railed = panAxisSnapRef.current.step(delta.x, delta.y, performance.now());
    return { x: railed.dx, y: railed.dy };
  }, [getHorizontalPanRange]);

  const flushPan = useCallback(() => {
    if (panRafRef.current) {
      cancelAnimationFrame(panRafRef.current);
      panRafRef.current = 0;
    }
    const el = scrollerRef.current;
    const delta = railPanDelta(panDeltaRef.current);
    panDeltaRef.current = { x: 0, y: 0 };
    if (!el || (!delta.x && !delta.y)) return;
    if (touchPanElasticRef.current) { applyElasticPan(delta.x, delta.y); return; }
    el.scrollLeft += limitHorizontalDelta(-delta.x, el.scrollLeft, getHorizontalPanRange());
    el.scrollTop -= delta.y;
    clampHorizontalScroll();
  }, [applyElasticPan, clampHorizontalScroll, getHorizontalPanRange, railPanDelta]);

  const schedulePan = useCallback((dx, dy) => {
    panDeltaRef.current.x += dx;
    panDeltaRef.current.y += dy;
    if (panRafRef.current) return;
    panRafRef.current = requestAnimationFrame(() => {
      panRafRef.current = 0;
      const el = scrollerRef.current;
      const delta = railPanDelta(panDeltaRef.current);
      panDeltaRef.current = { x: 0, y: 0 };
      if (!el) return;
      if (touchPanElasticRef.current) { applyElasticPan(delta.x, delta.y, true); return; }
      el.scrollLeft += limitHorizontalDelta(-delta.x, el.scrollLeft, getHorizontalPanRange());
      el.scrollTop -= delta.y;
      clampHorizontalScroll();
    });
  }, [applyElasticPan, clampHorizontalScroll, getHorizontalPanRange, railPanDelta]);

  const restorePanInteraction = useCallback(() => {
    setPanInteraction(spacePanRef.current || Boolean(panPointerRef.current));
  }, [setPanInteraction]);

  const markPanCoast = useCallback((left, top) => {
    const marker = nativePanCoastMarkerRef.current;
    if (!marker) return;
    const origin = panCoastOriginRef.current;
    marker.setAttribute(
      'aria-label',
      `PDF pan coast distance ${Math.round(Math.abs(left - origin.left))} ${Math.round(Math.abs(top - origin.top))}`,
    );
  }, []);

  // Kept fresh during render (same pattern as cb/scaleRef above) so the single
  // long-lived momentum runner never closes over a stale callback identity.
  panMomentumHooksRef.current.clamp = clampHorizontalScroll;
  panMomentumHooksRef.current.range = getHorizontalPanRange;
  panMomentumHooksRef.current.restore = restorePanInteraction;
  panMomentumHooksRef.current.mark = markPanCoast;
  // Phone only: a flick that runs into an edge hands its speed to the edge
  // spring (the page travels a little past and settles back) instead of
  // stopping dead. Desktop coasts never set coastElasticRef.
  panMomentumHooksRef.current.bounce = (clipX, clipY) => {
    const coast = coastElasticRef.current;
    if (!coast) return;
    let vx = 0;
    let vy = 0;
    // How long the page has already been past the edge in this frame (the
    // part of the frame's glide the scroller could not take): the bounce
    // starts that far along and is drawn in this same frame. It used to start
    // from 0 on the NEXT frame, so the page stood still for 1-2 frames at the
    // edge before it bounced (owner 2026-10-07, "it gets stuck").
    let lead = 0;
    // Under a pixel is only Safari's rounding (it scrolls by whole pixels),
    // not an edge.
    if (!coast.kickedX && Math.abs(clipX) >= 1 && coast.vx) {
      coast.kickedX = true;
      vx = capBounceVelocity(coast.vx * 1000, containerWRef.current);
      lead = Math.max(lead, Math.abs(clipX) / Math.abs(coast.vx));
    }
    if (!coast.kickedY && Math.abs(clipY) >= 1 && coast.vy) {
      coast.kickedY = true;
      vy = capBounceVelocity(coast.vy * 1000, containerHRef.current);
      lead = Math.max(lead, Math.abs(clipY) / Math.abs(coast.vy));
    }
    if (!vx && !vy) return;
    const frameNow = Number(document.timeline?.currentTime) || performance.now();
    const current = elasticRef.current && Math.abs(elasticRef.current.z - 1) < 1e-4 ? elasticRef.current : null;
    // The other axis, if it is still springing, keeps its speed.
    const running = current ? elasticSpringVelocityAt(frameNow) : { vx: 0, vy: 0 };
    elasticRef.current = { ax: 0, ay: 0, z: 1, tx: current?.tx || 0, ty: current?.ty || 0, anim: null };
    releaseElastic({
      kind: 'spring',
      vx: vx || running.vx,
      vy: vy || running.vy,
      startAt: frameNow - Math.min(40, lead),
      now: frameNow,
    });
  };
  panMomentumHooksRef.current.velocity = (vx, vy) => {
    const fast = glideTouchRef.current && Math.hypot(vx || 0, vy || 0) >= GLIDE_MOUNT_HOLD_SPEED;
    if (fast) fastGlideRef.current = true;
    else if (fastGlideRef.current) {
      // Slowed down: mount what is on screen now, the overscan a page a frame.
      fastGlideRef.current = false;
      mountCatchUpRef.current = { step: true, frame: 0 };
      recomputeWindowRef.current?.();
    }
    const settling = glideTouchRef.current && !elasticRef.current?.anim && isGlideSlowEnoughToSharpen(vx, vy);
    const startedSettling = settling && !glideSettlingRef.current;
    glideSettlingRef.current = settling;
    if (startedSettling) window.dispatchEvent(new Event(GLIDE_SETTLING_EVENT));
    // Each slow frame re-checks the draw order (pages it brings on screen
    // and the held sharpen turns may go now).
    if (settling) rasterQueueRef.current?.pump();
    const coast = coastElasticRef.current;
    if (!coast) return;
    if (vx) coast.vx = vx;
    if (vy) coast.vy = vy;
  };

  const getPanMomentumRunner = useCallback(() => {
    if (panMomentumRef.current) return panMomentumRef.current;
    panMomentumRef.current = createPanMomentumRunner({
      getScroll: () => {
        const el = scrollerRef.current;
        return { left: el?.scrollLeft || 0, top: el?.scrollTop || 0 };
      },
      scrollBy: (dx, dy) => {
        const el = scrollerRef.current;
        if (!el) return;
        const beforeLeft = el.scrollLeft;
        const beforeTop = el.scrollTop;
        // A page that fits sideways glides only up and down, and never
        // bounces off a side it was never allowed to reach.
        const stepX = limitHorizontalDelta(dx, beforeLeft, panMomentumHooksRef.current.range?.());
        el.scrollLeft += stepX;
        el.scrollTop += dy;
        panMomentumHooksRef.current.clamp?.();
        panMomentumHooksRef.current.bounce?.(stepX - (el.scrollLeft - beforeLeft), dy - (el.scrollTop - beforeTop));
      },
      onFrame: ({ left, top, vx, vy }) => {
        panMomentumHooksRef.current.mark?.(left, top);
        panMomentumHooksRef.current.velocity?.(vx, vy);
      },
      onSettle: () => {
        glideSettlingRef.current = false;
        if (fastGlideRef.current) {
          fastGlideRef.current = false;
          mountCatchUpRef.current = { step: true, frame: 0 };
          recomputeWindowRef.current?.();
        }
        panMomentumHooksRef.current.restore?.();
      },
    });
    return panMomentumRef.current;
  }, []);

  // Stopping a glide must never invent a PAN_END. When a coast was actually
  // running, cancel() -> onSettle -> restorePanInteraction() already re-derives
  // the state from the live space/pointer refs. When nothing was coasting there
  // is no glide to end, so we only re-derive the same way: a wheel tick while
  // Space is held must leave pan armed instead of firing a spurious PAN_END and
  // re-rendering every overlay.
  // @returns {boolean} true when a running coast was actually interrupted.
  const cancelPanInertia = useCallback((endInteraction = true) => {
    const runner = panMomentumRef.current;
    const wasRunning = Boolean(runner?.isRunning());
    runner?.cancel();
    if (endInteraction && !wasRunning) restorePanInteraction();
    return wasRunning;
  }, [restorePanInteraction]);

  // UX: driving the viewport scrollbars takes the surface from a coast. Passing
  // false because grabbing the shuttle is not a pan end - a held Space stays
  // armed, so letting go of the thumb leaves the page pannable.
  const stopGlideForScrollbar = useCallback(() => { cancelPanInertia(false); }, [cancelPanInertia]);

  // Release a pan drag while still moving and the page keeps gliding, decaying
  // to rest on the same curve mobile has always used. Bounds are respected by
  // the runner: a coast into an edge stops instead of banking velocity.
  const startPanInertia = useCallback((fingerVelocityX, fingerVelocityY, { elastic = false, touch = false } = {}) => {
    glideTouchRef.current = touch;
    glideSettlingRef.current = false;
    coastElasticRef.current = elastic
      ? { vx: fingerVelocityX, vy: fingerVelocityY, kickedX: false, kickedY: false }
      : null;
    const el = scrollerRef.current;
    panCoastOriginRef.current = { left: el?.scrollLeft || 0, top: el?.scrollTop || 0 };
    markPanCoast(panCoastOriginRef.current.left, panCoastOriginRef.current.top);
    // Finger and mouse share one glide (utils/panMomentum.js); a finger's
    // runs on to iOS's stop (TOUCH_PAN_MOMENTUM, Drawboard's iPhone app).
    const started = getPanMomentumRunner().start(fingerVelocityX, fingerVelocityY, touch ? TOUCH_PAN_MOMENTUM : undefined);
    if (started) setPanInteraction(true);
    else restorePanInteraction();
    return started;
  }, [getPanMomentumRunner, markPanCoast, restorePanInteraction, setPanInteraction]);

  // `glide: true` is passed only by a real pointerup that ended a drag. Every
  // other caller (space release, tool change, pointercancel, unmount) stops
  // dead, because those are not a hand letting go of a moving page.
  const finishPan = useCallback((options) => {
    const glide = options?.glide === true;
    flushPan();
    const pointer = panPointerRef.current;
    const el = scrollerRef.current;
    panPointerRef.current = null;
    if (pointer && el) {
      try { el.releasePointerCapture(pointer.id); } catch { /* already released */ }
    }
    updatePanPresentation();
    const measured = glide && pointer ? panVelocityRef.current.release(options?.at ?? performance.now()) : null;
    // The glide runs along the rail the drag ended on.
    const release = measured ? { ...measured, ...panAxisSnapRef.current.release(measured.vx, measured.vy) } : null;
    panVelocityRef.current.reset();
    // A mouse drag past an edge springs home like a finger (any release; a
    // stop-dead one from rest), and its glide bounces off the far edge.
    if (pointer && touchPanElasticRef.current) {
      const elastic = releaseElasticPan(release?.vx || 0, release?.vy || 0);
      if (release && startPanInertia(elastic.vx, elastic.vy, { elastic: true })) return;
      setPanInteraction(spacePanRef.current);
      return;
    }
    if (release && startPanInertia(release.vx, release.vy)) return;
    setPanInteraction(spacePanRef.current);
  }, [flushPan, releaseElasticPan, setPanInteraction, startPanInertia, updatePanPresentation]);

  useEffect(() => {
    // KAL-503: Space presses a focused button, tab, switch or menu item in a
    // dialog or menu, or a button reached with Tab (spaceKeyControls.js).
    const focusModality = createFocusModalityTracker();
    let spaceForControl = false;
    const activateSpacePan = (event) => {
      if (!isSpaceKey(event)) return;
      // Every open tab keeps its viewer; only the front one answers keys
      // (docs/TAB-SWITCHING.md S6). A tab behind used to arm its own pan and,
      // on a quick tap, flip its tool to Pan.
      if (isInTabBehind(scrollerRef.current)) return;
      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;
      if (areaSelectRunning()) return;
      if (!spacePanRef.current && spaceBelongsToFocusedControl(document.activeElement, { tabbedTo: focusModality.tabbedTo() })) {
        spaceForControl = true;
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (spacePanRef.current) return;
      spacePanRef.current = true;
      // Drawboard audit C6: remember when Space went down, so a quick tap
      // (no drag) can toggle Pan on release. A hold behaves as before.
      spacePressRef.current = {
        at: performance.now(),
        dragged: false,
        blocked: isSpaceTapBlockedTarget(event.target) || isSpaceTapBlockedTarget(document.activeElement),
      };
      setPanInteraction(true);
      updatePanPresentation();
    };
    const releaseSpacePan = (event) => {
      if (event?.type === 'keyup' && !isSpaceKey(event)) return;
      // A tab behind holds no pan of its own, and must not cancel the key-up
      // that presses a focused button in the front tab.
      if (event?.type === 'keyup' && !spacePanRef.current && isInTabBehind(scrollerRef.current)) return;
      // Space in a form field is the field's own: a browser ticks a check box
      // on this key-up, so cancelling it left the box empty.
      if (event?.type === 'keyup' && !spacePanRef.current && isEditableTarget(event.target)) return;
      const passedToControl = spaceForControl;
      spaceForControl = false;
      if (event?.type === 'keyup' && !passedToControl) {
        event.preventDefault();
        event.stopPropagation();
      }
      const press = spacePressRef.current;
      spacePressRef.current = null;
      if (!spacePanRef.current && !panPointerRef.current) return;
      const tapped = event?.type === 'keyup' && spacePanRef.current && press && !press.blocked
        && isSpaceTap({ downAt: press.at, upAt: performance.now(), dragged: press.dragged || Boolean(panPointerRef.current) });
      spacePanRef.current = false;
      finishPan();
      setPanInteraction(false);
      if (tapped) cb.current.onSpaceTap?.(event.timeStamp);
    };
    const onVisibilityChange = () => {
      if (document.hidden) releaseSpacePan();
    };
    window.addEventListener('keydown', activateSpacePan, true);
    window.addEventListener('keyup', releaseSpacePan, true);
    window.addEventListener('pointerdown', focusModality.onPointerDown, true);
    window.addEventListener('keydown', focusModality.onKeyDown, true);
    window.addEventListener('blur', releaseSpacePan);
    window.addEventListener('pagehide', releaseSpacePan);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', activateSpacePan, true);
      window.removeEventListener('keyup', releaseSpacePan, true);
      window.removeEventListener('pointerdown', focusModality.onPointerDown, true);
      window.removeEventListener('keydown', focusModality.onKeyDown, true);
      window.removeEventListener('blur', releaseSpacePan);
      window.removeEventListener('pagehide', releaseSpacePan);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      spacePanRef.current = false;
      finishPan();
      setPanInteraction(false);
    };
  }, [finishPan, setPanInteraction, updatePanPresentation]);

  // Pan over text (owner 2026-10-14, Drawboard parity; utils/panTextSelect.js):
  // a mouse or pen resting 200 ms on text shows the I-beam and its press-drag
  // selects text; off the text, or before the rest, a press pans as before.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !panTextHoverSelect) return undefined;
    let timer = 0;
    let overText = false;
    let press = null;
    // The last hover position, for the rest timer's mark check (no target:
    // resolveAnnotationAt finds the page by elementsFromPoint).
    let lastPoint = null;
    const setState = (next) => {
      if (panTextStateRef.current === next) return;
      panTextStateRef.current = next;
      if (next === 'off') delete el.dataset.panText; else el.dataset.panText = next;
      updatePanPresentation();
    };
    let leaveTimer = 0;
    const stopLeave = () => { window.clearTimeout(leaveTimer); leaveTimer = 0; };
    const stopTimer = () => { window.clearTimeout(timer); timer = 0; };
    const hoverFor = (event, onText) => resolvePanTextHover({
      toolIsPan: interactionModeRef.current === 'Pan',
      spaceHeld: spacePanRef.current || Boolean(panPointerRef.current),
      pointerType: event.pointerType,
      buttons: event.buttons,
      overText: onText,
      state: panTextStateRef.current,
      selectionLive: hasLivePdfTextSelection(window.getSelection?.()),
    });
    const onMove = (event) => {
      const glyph = isPanTextTarget(event.target);
      lastPoint = { clientX: event.clientX, clientY: event.clientY };
      // A mark over the text owns the hover (owner 2026-10-22). The hit test
      // walks the page's marks, so a move asks only while the I-beam shows
      // (onto a mark it goes at once); the rest timer asks when it fires.
      const onMark = panTextStateRef.current === 'on'
        && panTextMarkAtRef.current?.(event) === true;
      const onText = glyph && !onMark;
      // A gap between text boxes on a line: off text only once the pointer
      // stays off it for PAN_TEXT_LEAVE_GRACE_MS (Bugbot #832). Onto a mark
      // the I-beam goes at once, so a press there never selects text.
      if (!onMark && panTextLeaveWaits({
        toolIsPan: interactionModeRef.current === 'Pan',
        spaceHeld: spacePanRef.current || Boolean(panPointerRef.current),
        pointerType: event.pointerType,
        buttons: event.buttons,
        overText: onText,
      }) && (overText || timer || panTextStateRef.current === 'on')) {
        if (!leaveTimer) {
          const { pointerType } = event;
          leaveTimer = window.setTimeout(() => {
            leaveTimer = 0;
            overText = false;
            const late = hoverFor({ pointerType, buttons: 0 }, false);
            if (late.stopTimer) stopTimer();
            setState(late.state);
          }, PAN_TEXT_LEAVE_GRACE_MS);
        }
        return;
      }
      stopLeave();
      overText = onText;
      const next = hoverFor(event, overText);
      if (next.stopTimer) stopTimer();
      setState(next.state);
      if (next.startTimer && !timer) {
        timer = window.setTimeout(() => {
          timer = 0;
          if (overText && !spacePanRef.current && !panPointerRef.current
            && panTextMarkAtRef.current?.(lastPoint) !== true) setState('on');
        }, PAN_TEXT_HOVER_MS);
      }
    };
    const onLeave = () => {
      overText = false;
      stopLeave();
      stopTimer();
      if (panTextStateRef.current === 'on') {
        setState(hasLivePdfTextSelection(window.getSelection?.()) ? 'keep' : 'off');
      }
    };
    // A click (no drag) on the page away from the text clears a Pan selection,
    // like a click on the page under Text Select.
    const onDown = (event) => {
      press = {
        x: event.clientX,
        y: event.clientY,
        onText: isPanTextTarget(event.target) && panTextMarkAtRef.current?.(event) !== true,
      };
    };
    const onUp = (event) => {
      const start = press;
      press = null;
      // Any live Pan selection, not only in 'keep': within the leave grace the
      // state can still read 'on' when the click lands off text (Bugbot #832).
      if (!start || start.onText || panTextStateRef.current === 'off') return;
      if (!hasLivePdfTextSelection(window.getSelection?.())) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > PAN_TEXT_CLICK_SLOP_PX) return;
      try { window.getSelection?.()?.removeAllRanges?.(); } catch { /* noop */ }
    };
    const onSelectionChange = () => {
      const live = hasLivePdfTextSelection(window.getSelection?.());
      setState(resolvePanTextSelectionChange({ state: panTextStateRef.current, selectionLive: live }));
    };
    // Scroll or zoom under a still pointer moves the text away from it, and
    // no pointermove says so: drop the I-beam until the next move re-checks
    // (Codex #832). Not mid-press: a text drag that autoscrolls keeps going.
    const onScroll = () => {
      if (press || panTextStateRef.current !== 'on') return;
      overText = false;
      stopLeave();
      stopTimer();
      setState(hasLivePdfTextSelection(window.getSelection?.()) ? 'keep' : 'off');
    };
    el.addEventListener('pointermove', onMove, { capture: true, passive: true });
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    el.addEventListener('pointerup', onUp, { capture: true, passive: true });
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      stopTimer();
      stopLeave();
      el.removeEventListener('pointermove', onMove, true);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('selectionchange', onSelectionChange);
      setState('off');
    };
  }, [panTextHoverSelect, updatePanPresentation]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;

    // drawboardAudit C3/C5 (docs/GESTURE-CONTRACT.md): besides the Pan tool and
    // a held Space, a press in the grey margin around the pages (the scroller
    // or the content node itself - never a page, a mark or a control) and a
    // middle-button drag pan with ANY tool, without changing it. A finger in
    // Pencil-only mode on this pointer-driven surface pans too (it reaches us
    // through the pencil gate, which kept it from the tools).
    const isGutterPress = (event) => event.target === el
      || (event.target === contentRef.current && contentRef.current != null);
    const isMiddlePress = (event) => event.pointerType === 'mouse' && event.button === 1;
    const onPointerDown = (event) => {
      // Pan over text with the I-beam showing: the press selects text.
      if (panTextOwnsPress({
        toolIsPan: interactionModeRef.current === 'Pan',
        spaceHeld: spacePanRef.current,
        state: panTextStateRef.current,
        pointerType: event.pointerType,
        button: event.button,
        // A glyph only: the text layer root also takes presses while the
        // I-beam shows, and a press on its blank part must still pan (Codex #832).
        // A mark over the glyph takes the press (owner 2026-10-22).
        onTextLayer: isPanTextTarget(event.target) && panTextMarkAtRef.current?.(event) !== true,
      })) return;
      const armed = spacePanRef.current || interactionModeRef.current === 'Pan';
      const route = resolveViewerPressRoute({
        pointerType: event.pointerType,
        button: event.button,
        panArmed: armed,
        onGutter: isGutterPress(event),
      });
      if (route !== 'pan') return;
      // A finger only arrives here from the pencil gate on the pointer-driven
      // surface; a touch surface (phone, tablet, touch laptop - the touch
      // handlers below, which also reject palms) pans fingers itself. Not
      // data-mobile-pdf-surface: since layout detection that is the phone
      // LAYOUT only, and an iPad's palm in Pencil-only mode panned here.
      if (event.pointerType === 'touch' && el.getAttribute('data-touch-pdf-surface') === 'true') return;
      const middle = isMiddlePress(event);
      // Pan owns blank document space, never native controls layered over it.
      // Preventing pointerdown on a PDF form widget/link suppresses its focus,
      // click, and change sequence entirely on desktop.
      // UX 2026-09-15 (Drawboard parity): AcroForm widgets stay fully live under
      // Pan — a click toggles a checkbox / focuses a text field, and a drag on a
      // widget does NOT pan. isEditableTarget only inspects the DIRECT target,
      // so a click that lands on the <section> wrapper's padding rather than on
      // its <input> used to be swallowed by the pan preventDefault.
      // `[data-pan-interactive="true"]` is the general seam: stamp it on
      // anything that must eat the gesture instead of panning. It is NOT on
      // annotation carriers — Drawboard pans from an unselected annotation, so
      // that drag has to keep reaching this scroller.
      // Owner 2026-10-07 ("it's panning and dragging it at the same time"):
      // a press the selection grab claimed (hooks/useSelectionGrabHandoff —
      // it runs first, on window capture) drags only the mark. Any press still
      // catches a glide in flight: the page must not keep coasting under a
      // mark being dragged.
      // The middle button pans from anywhere (marks, links, widgets): it never
      // means "use this control" here, and it must never draw.
      if (!middle && (isSelectionGrabPress(event)
        || isEditableTarget(event.target)
        || isLiveFormWidgetTarget(event.target)
        || event.target?.closest?.('a[href], .linkAnnotation, [data-element-id="link"], [data-text-markup-link]')
        || event.target?.closest?.('[data-pan-interactive="true"]'))) {
        if (panMomentumRef.current?.isRunning()) cancelPanInertia();
        return;
      }
      if (middle && isEditableTarget(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      // A new grab always beats an in-flight glide.
      cancelPanInertia();
      panPointerRef.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      };
      // A drag while Space is down makes that press a hold, never a tap.
      if (spacePressRef.current) spacePressRef.current.dragged = true;
      // Same rubber band as the phone: catches a page still springing home.
      beginElasticPan();
      panVelocityRef.current.start(event.clientX, event.clientY, panEventTime(event));
      try { el.setPointerCapture(event.pointerId); } catch { /* not capturable */ }
      setPanInteraction(true);
      updatePanPresentation();
    };
    const onPointerMove = (event) => {
      const pointer = panPointerRef.current;
      if (!pointer || pointer.id !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      panVelocityRef.current.move(event.clientX, event.clientY, panEventTime(event));
      schedulePan(dx, dy);
    };
    const onPointerUp = (event) => {
      const pointer = panPointerRef.current;
      if (!pointer || pointer.id !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      finishPan({ glide: true, at: panEventTime(event) });
    };
    const onPointerAbort = (event) => {
      const pointer = panPointerRef.current;
      if (!pointer || pointer.id !== event.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      finishPan();
    };
    // Any wheel/trackpad scroll takes the page back: the browser's own
    // scrolling must never fight a coast. Passive, so native scrolling and the
    // ctrl+wheel zoom path are both left exactly as they were.
    const onWheelStopGlide = () => { cancelPanInertia(); };
    // So does any press, whatever tool it is for (a finger's: onTouchStart
    // below): the page must not slide on under a new Rectangle, a text
    // selection or a menu.
    const onPressStopGlide = (event) => {
      if (event.pointerType !== 'touch' && panMomentumRef.current?.isRunning()) cancelPanInertia();
    };
    // #2338: a plain wheel while a panel's band re-fit waits to lay out. The
    // anchor effect would write the scroll planned before the wheel and wipe
    // it, so note where the wheel started; the effect keeps what the wheel
    // scrolled on top of the plan.
    const onWheelDuringRefit = (event) => {
      const pending = pendingAnchorRef.current;
      if (pending?.layoutMotion && !pending.wheelFrom && !(event.ctrlKey || event.metaKey)) {
        pending.wheelFrom = { left: el.scrollLeft, top: el.scrollTop };
      }
    };
    // C5: no browser autoscroll circle and no middle-click "open link in a
    // new tab" inside the viewer - the middle button is a pan here.
    const stopMiddleDefault = (event) => {
      if (event.button !== 1 || isEditableTarget(event.target)) return;
      event.preventDefault();
    };
    // Pencil-only fingers on this surface (see utils/pencilMode.js).
    const unsubscribeGated = subscribeGatedPointers((event, kind) => {
      if (kind !== 'finger' || !el.contains(event.target)) return;
      if (event.type === 'pointerdown') onPointerDown(event);
      else if (event.type === 'pointermove') onPointerMove(event);
      else if (event.type === 'pointerup') onPointerUp(event);
      else if (event.type === 'pointercancel') onPointerAbort(event);
    });

    el.addEventListener('pointerdown', onPressStopGlide, { capture: true, passive: true });
    el.addEventListener('pointerdown', onPointerDown, { capture: true, passive: false });
    el.addEventListener('pointermove', onPointerMove, { capture: true, passive: false });
    el.addEventListener('pointerup', onPointerUp, { capture: true, passive: false });
    el.addEventListener('pointercancel', onPointerAbort, { capture: true, passive: false });
    el.addEventListener('lostpointercapture', onPointerAbort, { capture: true, passive: false });
    el.addEventListener('wheel', onWheelStopGlide, { capture: true, passive: true });
    el.addEventListener('wheel', onWheelDuringRefit, { capture: true, passive: true });
    el.addEventListener('mousedown', stopMiddleDefault, { capture: true, passive: false });
    el.addEventListener('auxclick', stopMiddleDefault, { capture: true, passive: false });
    return () => {
      unsubscribeGated();
      el.removeEventListener('mousedown', stopMiddleDefault, true);
      el.removeEventListener('auxclick', stopMiddleDefault, true);
      el.removeEventListener('pointerdown', onPressStopGlide, true);
      el.removeEventListener('pointerdown', onPointerDown, true);
      el.removeEventListener('pointermove', onPointerMove, true);
      el.removeEventListener('pointerup', onPointerUp, true);
      el.removeEventListener('pointercancel', onPointerAbort, true);
      el.removeEventListener('lostpointercapture', onPointerAbort, true);
      el.removeEventListener('wheel', onWheelStopGlide, true);
      el.removeEventListener('wheel', onWheelDuringRefit, true);
      cancelPanInertia();
      finishPan();
    };
  }, [beginElasticPan, cancelPanInertia, finishPan, schedulePan, setPanInteraction, updatePanPresentation]);

  useEffect(() => {
    if (interactionMode !== 'Pan' && !spacePanRef.current && panPointerRef.current) {
      finishPan();
    } else {
      updatePanPresentation();
    }
  }, [finishPan, interactionMode, updatePanPresentation]);

  // Mobile interaction contract: one finger performs the active tool; two
  // fingers always pan/pinch the PDF. Safari's page pinch and native text/image
  // callouts are cancelled only inside this viewer surface.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !touchSurface) return undefined;

    const setMobileTouchMode = (mode) => {
      if (mode) el.dataset.mobileTouchMode = mode;
      else delete el.dataset.mobileTouchMode;
    };

    // KAL-975: a finger's touchend goes to the element it landed on. One that
    // landed on a picked mark's Move button or a bar (outside the scroller), or
    // on a grip that has since left the page, ends where the scroller never
    // hears it, and the pinch stayed stuck. So the pinch also listens on the
    // elements its own fingers landed on (hearLostPinchEnd, below).
    const pinchFingerTargets = new Set();
    const heardEnds = new WeakSet();
    const releasePinchFingers = () => {
      pinchFingerTargets.forEach((target) => {
        target.removeEventListener('touchend', hearLostPinchEnd);
        target.removeEventListener('touchcancel', hearLostPinchEnd);
      });
      pinchFingerTargets.clear();
    };
    const watchPinchFingers = (touches) => {
      Array.from(touches || []).forEach(({ target }) => {
        if (!target?.addEventListener || pinchFingerTargets.has(target)) return;
        pinchFingerTargets.add(target);
        target.addEventListener('touchend', hearLostPinchEnd, { passive: false });
        target.addEventListener('touchcancel', hearLostPinchEnd, { passive: false });
      });
    };
    const startPinch = (touches) => {
      if (!touches || touches.length < 2) return;
      watchPinchFingers(touches);
      const rect = el.getBoundingClientRect();
      const center = getTouchCenter(touches, rect);
      const distance = Math.max(1, getTouchDistance(touches));
      // Phone rubber band (owner 2026-10-02): edges and zoom limits give with
      // resistance during the pinch. Reduced motion keeps the hard clamp.
      const elastic = !prefersReducedMotion();
      // A one-finger pull that becomes a pinch, or fingers landing on a page
      // still springing home, start from what is shown: the content point
      // under the fingers is taken past the edge by the inverse rubber band.
      const caught = catchElastic();
      const pulled = panExcessRef.current;
      panExcessRef.current = { x: 0, y: 0 };
      touchPanElasticRef.current = false;
      // A pull held on top of a bounce is carried by `pulled` into the pinch.
      if (touchPanOverEaseRef.current && panEdgeRef.current.held()) {
        panEdgeRef.current.set(0, 0);
        panEdgeShownRef.current = { x: 0, y: 0 };
      }
      touchPanOverEaseRef.current = false;
      const freeShiftX = elastic ? (pulled.x || inverseRubberBand(-caught.x, containerWRef.current)) : 0;
      const freeShiftY = elastic ? (pulled.y || inverseRubberBand(-caught.y, containerHRef.current)) : 0;
      if (!elastic && (caught.x || caught.y)) stopElastic();
      mobileTouchRef.current = {
        mode: 'pinch',
        startDistance: distance,
        rawBaseScale: scaleRef.current,
        rawScale: scaleRef.current,
        lastCenterX: center.x,
        lastCenterY: center.y,
        // Where the fingers' point sits from the fingers' true centre. A finger
        // lifting or landing mid-gesture moves the true centre in one step;
        // this offset takes that step back out, so the page never jumps.
        cursorOffsetX: 0,
        cursorOffsetY: 0,
        minPresentedLiveZoom: 1,
      };
      // The fingers' point is tracked like a one-finger pan, so letting go
      // while it moves glides on (iOS).
      panVelocityRef.current.start(center.x, center.y, performance.now());
      gestureRef.current = {
        elastic,
        originScale: scaleRef.current,
        originCursorX: center.x,
        originCursorY: center.y,
        currentCursorX: center.x,
        currentCursorY: center.y,
        originContentX: el.scrollLeft + freeShiftX + center.x,
        originContentY: el.scrollTop + freeShiftY + center.y,
        originScrollLeft: el.scrollLeft,
        originScrollTop: el.scrollTop,
      };
      // The leftover is now part of the live preview (a zoom-limit ease is
      // not: it keeps easing on top of the pinch).
      if (elasticRef.current && !caught.easing) { elasticRef.current = null; }
      liveZoomRef.current = 1;
      setLiveZoom(1);
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      window.dispatchEvent(new Event(PINCH_START_EVENT));
      cb.current.onZoomPhase?.('gesture-start', {
        atPct: Math.round(scaleRef.current * 100),
        source: 'pinch',
      });
      postNativePdfDiagnostic('pinch-start', {
        atPct: Math.round(scaleRef.current * 100),
        cursorX: Math.round(center.x),
        cursorY: Math.round(center.y),
      });
      if (nativeLiveZoomFloorRef.current) {
        nativeLiveZoomFloorRef.current.setAttribute('aria-label', 'PDF live zoom floor 1.00');
      }
      setZoomInteraction(true);
      setPanInteraction(true);
      setMobileTouchMode('pinch');
    };

    // drawboardAudit C2 (docs/GESTURE-CONTRACT.md): in Pencil-only mode a
    // finger never runs the tool - it pans/pinches exactly as under the Pan
    // tool - while an Apple Pencil (a touch with touchType 'stylus') keeps
    // the tool. Its pointer events never reach the tools (utils/pencilMode.js).
    const fingerActsAsPan = (event) => isPencilOnly() && Boolean(event?.touches)
      && !hasStylusTouch(event.touches) && !hasStylusTouch(event.changedTouches);
    const isNativeInteractionTarget = (target, event) => {
      const nativeTarget = target?.nodeType === 3 ? target.parentElement : target;
      if (isEditableTarget(nativeTarget)) return true;
      // A tap that lands in a widget's own box but beside its control (the
      // section's padding, or the pointer-events:none chrome SVG) must still
      // reach the control's section instead of being preventDefault()ed into a
      // pan. isEditableTarget only sees the <input>/<select>/<textarea> itself.
      if (isLiveFormWidgetTarget(nativeTarget)) return true;
      if (nativeTarget?.closest?.(PAN_THROUGH_LINK_SELECTOR)) return true;
      // Mobile mirror of the desktop pan bail-out above. The form-widget half
      // of it is isLiveFormWidgetTarget() just above — one definition, not two
      // drifting selectors. `[data-pan-interactive="true"]` is the general
      // seam: stamp it on anything that must eat the gesture instead of
      // panning. Never on an annotation carrier — Drawboard pans from an
      // unselected annotation, so that drag has to reach the scroller.
      const interactive = nativeTarget?.closest?.('[data-pan-interactive="true"]');
      // The sheet the Comment tool lays over the page is a tool's, not a
      // control: two fingers zoom through it, as with every other tool.
      if (interactive && !interactive.hasAttribute('data-page-pins-layer')
        && !(fingerActsAsPan(event) && interactive.hasAttribute('data-svg-annotation-layer'))) return true;
      // Pencil-only mode: a finger is the Pan tool, so the Text Select layer
      // is not its native target (an Apple Pencil still selects text).
      if (fingerActsAsPan(event)) return false;
      // One finger picks words; two zoom through them, as with every tool.
      return interactionModeRef.current === 'TextSelection' && !(event?.touches?.length >= 2)
        && Boolean(nativeTarget?.closest?.('.textLayer, .pdfjsTextLayer, .annotationLayer, [data-shape-kind^="text-markup-"]'));
    };

    // UX 2026-09-15 — a one-finger drag that STARTS on a live form widget.
    //
    // Reference behaviour (Drawboard PDF on a phone): touching a field and
    // dragging scrolls the document, exactly like touching anywhere else. Only
    // a TAP belongs to the control. Bailing out of the whole touch pipeline on
    // the widget — which is right for the tap — left that drag doing nothing at
    // all: touch-action is none on the scroller, so the page could not move
    // natively either, and a field near the bottom of a page became a dead
    // patch you could not scroll off.
    //
    // So the press is held as a tap candidate, the control is left alone, and
    // the moment the finger travels past the tap slop the gesture is promoted
    // to an ordinary page pan (inertia and all). A finger that never travels
    // lifts with the native click intact and focuses/toggles the field.
    const WIDGET_TAP_TO_PAN_SLOP_PX = 8;

    let widgetTapCandidate = null;
    let widgetTapPromotedToPan = false;

    // A one-finger pan ends: glide with the release velocity (zero = stop).
    const endTouchPan = (velocityX, velocityY) => {
      mobileTouchRef.current = null;
      suppressMobileTouchUntilRef.current = performance.now() + 180;
      setMobileTouchMode(null);
      flushPan();
      // Let go while pulled past an edge: that axis carries its speed on
      // (glide back in, or the edge spring) - see releaseElasticPan. The
      // glide runs along the rail the drag ended on.
      const railed = panAxisSnapRef.current.release(velocityX, velocityY);
      const release = releaseElasticPan(railed.vx, railed.vy);
      releaseLayoutShift();
      startPanInertia(release.vx, release.vy, { elastic: release.elastic, touch: true });
    };

    // A finger lifts or lands while a pinch runs (iOS UIScrollView): the
    // gesture goes on with the fingers left on the glass. One finger left
    // keeps the zoom and moves the page; a finger landing again picks the
    // zoom up from where it is. The fingers' point carries on from where it
    // was, so nothing jumps.
    const rebasePinchFingers = (touchState, touches) => {
      if (!touchState || !touches?.length) return;
      const rect = el.getBoundingClientRect();
      const lastX = Number.isFinite(touchState.lastCenterX) ? touchState.lastCenterX : 0;
      const lastY = Number.isFinite(touchState.lastCenterY) ? touchState.lastCenterY : 0;
      if (touches.length >= 2) {
        const center = getTouchCenter(touches, rect);
        touchState.startDistance = Math.max(1, getTouchDistance(touches));
        touchState.rawBaseScale = gestureRef.current?.elastic && Number.isFinite(touchState.rawScale)
          ? touchState.rawScale
          : scaleRef.current * liveZoomRef.current;
        touchState.cursorOffsetX = lastX - center.x;
        touchState.cursorOffsetY = lastY - center.y;
        return;
      }
      touchState.cursorOffsetX = lastX - (touches[0].clientX - rect.left);
      touchState.cursorOffsetY = lastY - (touches[0].clientY - rect.top);
    };

    // Both fingers lifted while the fingers' point was moving: the page
    // glides on like a one-finger flick. A zoom change lays the page out
    // again first (pendingAnchorRef), so the glide waits for that layout
    // and starts at the speed it would have by then. A zoom that went past a
    // limit or an edge springs home instead (no glide).
    const glideAfterPinch = (vx, vy) => {
      if (elasticRef.current || !shouldStartPanMomentum(vx, vy, PAN_MOMENTUM_DEFAULTS)) return;
      const liftedAt = performance.now();
      const go = () => {
        if (mobileTouchRef.current || gestureRef.current) return; // a new touch took over
        const waited = performance.now() - liftedAt;
        if (pendingAnchorRef.current && waited < 400) { requestAnimationFrame(go); return; }
        const k = decayFactor(waited);
        startPanInertia(vx * k, vy * k, { elastic: !prefersReducedMotion(), touch: true });
      };
      // Same zoom (a two-finger pan): the scroll is already placed, so the
      // glide starts now, with no still frame between the lift and the glide.
      go();
    };

    // Keep rejected contacts out of pan and pinch until they leave the glass.
    const rejectedTouches = new Set();
    const acceptedTouches = (list) => Array.from(list || []).filter((touch) => !rejectedTouches.has(touch.identifier));
    const isPalmOnlyChange = (event) => {
      const changed = event.changedTouches;
      return Boolean(changed?.length && acceptedTouches(changed).length === 0);
    };

    const onTouchStart = (event) => {
      for (const touch of Array.from(event.changedTouches || [])) {
        if (isStylusPalm(touch)) rejectedTouches.add(touch.identifier);
        else rejectedTouches.delete(touch.identifier);
      }
      if (isPalmOnlyChange(event)) {
        event.preventDefault();
        return;
      }
      const touches = acceptedTouches(event.touches);
      widgetTapCandidate = null;
      widgetTapPromotedToPan = false;
      // Owner 2026-10-07 ("it's panning and dragging it at the same time"): a
      // finger on the selected mark or its handles belongs to the selection
      // grab (hooks/useSelectionGrabHandoff claims it on pointerdown) - it
      // drags only the mark. Every press catches a glide still in flight.
      // (Two fingers keep the pinch path below.)
      if (touches.length === 1 && isSelectionGrabPress(event)) {
        if (panMomentumRef.current?.isRunning()) cancelPanInertia();
        return;
      }
      if (isNativeInteractionTarget(event.target, event)) {
        if (panMomentumRef.current?.isRunning()) cancelPanInertia();
        const nativeTarget = event.target?.nodeType === 3 ? event.target.parentElement : event.target;
        // Same for a link (Appetize iOS run 2026-10-06: a pull past the top
        // edge that started on the page's link did nothing at all; Chromium
        // even opened the link at the end of the drag). Only a tap is the
        // link's; the click after a promoted drag is eaten by
        // stopPostGestureClick below.
        if (touches.length === 1
          && interactionModeRef.current === 'Pan'
          && (isLiveFormWidgetTarget(nativeTarget) || nativeTarget?.closest?.(PAN_THROUGH_LINK_SELECTOR))) {
          const touch = touches[0];
          widgetTapCandidate = { startX: touch.clientX, startY: touch.clientY };
        }
        return;
      }
      if (isPencilOnly() || isPenDown() || hasStylusTouch(touches)) {
        const route = resolveTouchStartRoute({
          touches,
          changedTouches: acceptedTouches(event.changedTouches),
          penDown: isPenDown(),
          toolIsPan: interactionModeRef.current === 'Pan',
        });
        if (route === 'ignore' || route === 'pen-tool') {
          event.preventDefault();
          const mode = mobileTouchRef.current?.mode;
          // A pinch already under way keeps going; the pen waits.
          if (mode === 'pinch' || mode === 'pinch-release') return;
          // The pen owns the glass: a finger pan stops where it is (no glide).
          if (mode === 'pan') { panVelocityRef.current.reset(); endTouchPan(0, 0); }
          if (route === 'pen-tool') {
            mobileTouchRef.current = { mode: 'tool' };
            setMobileTouchMode('tool');
          } else if (mobileTouchRef.current?.mode !== 'tool') {
            // A finger resting while the pen writes: no pan, no pinch, no tool.
            mobileTouchRef.current = { mode: 'ignore' };
            setMobileTouchMode('ignore');
          }
          return;
        }
      }
      cancelPanInertia();
      // Required by Safari to stop native page zoom / Tab Expose and the
      // long-press loupe before either recognizer claims the sequence.
      event.preventDefault();
      if (touches.length >= 2) {
        event.stopPropagation();
        if (mobileTouchRef.current?.mode === 'pinch') rebasePinchFingers(mobileTouchRef.current, touches);
        else startPinch(touches);
        return;
      }
      // A pen drag the pointer path already pans (Pan tool, the grey margin)
      // is not panned a second time by the pen's own touch stream (iOS).
      if (touches.length === 1 && panPointerRef.current && hasStylusTouch(touches)) return;
      // C3: a finger that lands in the grey margin around the pages pans with
      // any tool, like the Pan tool (the tools have nothing to do there).
      const onGutter = event.target === el || (contentRef.current != null && event.target === contentRef.current);
      if (touches.length === 1
        && (interactionModeRef.current === 'Pan' || fingerActsAsPan(event) || (onGutter && !hasStylusTouch(touches)))) {
        event.stopPropagation();
        const touch = touches[0];
        // Velocity sampling lives in the shared flick tracker so touch and
        // mouse panning release with identical numbers.
        panVelocityRef.current.start(touch.clientX, touch.clientY, panEventTime(event));
        mobileTouchRef.current = { mode: 'pan' };
        beginElasticPan();
        setPanInteraction(true);
        setMobileTouchMode('pan');
        return;
      }

      if (touches.length === 1) {
        // A pull left held past an edge with no gesture driving it (its touch
        // end was lost) springs home now instead of staying there.
        if (elasticRef.current && !elasticRef.current.anim && !gestureRef.current) releaseElastic();
        mobileTouchRef.current = { mode: 'tool' };
        setMobileTouchMode('tool');
      }
    };

    const onTouchMove = (event) => {
      if (isPalmOnlyChange(event)) {
        event.preventDefault();
        return;
      }
      const touches = acceptedTouches(event.touches);
      if (widgetTapCandidate) {
        if (touches.length !== 1) { widgetTapCandidate = null; return; }
        const touch = touches[0];
        const travelled = Math.hypot(
          touch.clientX - widgetTapCandidate.startX,
          touch.clientY - widgetTapCandidate.startY,
        );
        if (travelled <= WIDGET_TAP_TO_PAN_SLOP_PX) return; // still a tap — leave the control alone
        // Promote to an ordinary page pan, seeded from where the finger landed
        // so the first frame does not jump.
        const { startX, startY } = widgetTapCandidate;
        widgetTapCandidate = null;
        widgetTapPromotedToPan = true;
        cancelPanInertia();
        // The finger is scrolling, not selecting the field's text — drop
        // anything the first few pixels started selecting.
        try { window.getSelection?.()?.removeAllRanges?.(); } catch { /* ignore */ }
        event.preventDefault();
        event.stopPropagation();
        panVelocityRef.current.start(startX, startY, panEventTime(event));
        mobileTouchRef.current = { mode: 'pan' };
        beginElasticPan();
        setPanInteraction(true);
        setMobileTouchMode('pan');
        const { dx, dy } = panVelocityRef.current.move(touch.clientX, touch.clientY, panEventTime(event));
        schedulePan(dx, dy);
        return;
      }
      if (isNativeInteractionTarget(event.target, event) && !widgetTapPromotedToPan) return;
      event.preventDefault();
      // While the pen is on the glass (either mode, P3) or a resting finger
      // was set aside, no finger pans or pinches - the pen's own contact keeps
      // going to the tool below.
      if (mobileTouchRef.current?.mode !== 'pinch'
        && (mobileTouchRef.current?.mode === 'ignore' || hasStylusTouch(touches) || isPenDown())) return;
      if (touches.length >= 2) {
        event.stopPropagation();
        if (mobileTouchRef.current?.mode !== 'pinch') startPinch(touches);
        const touchState = mobileTouchRef.current;
        if (!touchState || touchState.mode !== 'pinch') return;

        const rect = el.getBoundingClientRect();
        const center = getTouchCenter(touches, rect);
        center.x += touchState.cursorOffsetX || 0;
        center.y += touchState.cursorOffsetY || 0;
        panVelocityRef.current.move(center.x, center.y, panEventTime(event));
        const committedScale = scaleRef.current;
        const maxScale = getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface);
        const distance = Math.max(1, getTouchDistance(touches));
        const minimumScale = getMinimumScaleForLayout(
          stackPtRef.current,
          containerHRef.current,
          layoutMetricsRef.current,
          floorWidth(containerWRef.current),
        );
        // The fingers' own zoom, carried across mid-gesture rebases. Past the
        // min/max the phone shows it with growing resistance (Drawboard:
        // max x1.8, min x0.43 ceilings); reduced motion clamps hard.
        const rawBaseScale = Number.isFinite(touchState.rawBaseScale) ? touchState.rawBaseScale : committedScale;
        const rawScale = rawBaseScale * (distance / touchState.startDistance);
        touchState.rawScale = rawScale;
        const shownScale = gestureRef.current?.elastic
          ? rubberScale(rawScale, minimumScale, maxScale)
          : Math.max(minimumScale, Math.min(maxScale, rawScale));
        const nextLiveZoom = shownScale / committedScale;

        // Deep zoom keeps the tight 0.67 checkpoint that stopped WKWebView
        // dying at 800%; ordinary zoom levels only rebase past the hard floor,
        // so a normal pinch-out is one smooth transform (no mid-gesture commit).
        const rebaseFloor = committedScale > MOBILE_LIVE_ZOOM_REBASE_SCALE
          ? MOBILE_LIVE_ZOOM_REBASE_MIN
          : MOBILE_LIVE_ZOOM_HARD_FLOOR;
        if (nextLiveZoom < rebaseFloor) {
          // Do not publish the unsafe ratio to React/CSS. Commit that anchored
          // scale directly, rebase the gesture, and keep following the fingers.
          liveZoomRef.current = nextLiveZoom;
          touchState.minPresentedLiveZoom = Math.min(
            touchState.minPresentedLiveZoom || 1,
            rebaseFloor,
          );
          if (nativeLiveZoomFloorRef.current) {
            nativeLiveZoomFloorRef.current.setAttribute(
              'aria-label',
              `PDF live zoom floor ${touchState.minPresentedLiveZoom.toFixed(2)}`,
            );
          }
          if (gestureRef.current?.elastic) {
            // Rebase on where the fingers are NOW, so the next frame (which
            // starts from this centre) continues without a one-frame step.
            gestureRef.current.currentCursorX = center.x;
            gestureRef.current.currentCursorY = center.y;
          }
          checkpointPinchGesture(touchState, center, distance);
          return;
        }
        liveZoomRef.current = nextLiveZoom;
        touchState.minPresentedLiveZoom = Math.min(touchState.minPresentedLiveZoom || 1, nextLiveZoom);
        if (nativeLiveZoomFloorRef.current) {
          nativeLiveZoomFloorRef.current.setAttribute(
            'aria-label',
            `PDF live zoom floor ${touchState.minPresentedLiveZoom.toFixed(2)}`,
          );
        }

        // Keep the committed scroll position stable while fingers are down.
        // The CSS preview now owns both scale and translation; on release the
        // exact same clamped target scroll is committed in one layout write.
        touchState.lastCenterX = center.x;
        touchState.lastCenterY = center.y;
        if (gestureRef.current) {
          gestureRef.current.currentCursorX = center.x;
          gestureRef.current.currentCursorY = center.y;
        }

        if (!wheelRafRef.current) wheelRafRef.current = requestAnimationFrame(applyWheelZoom);
        return;
      }

      const touchState = mobileTouchRef.current;
      if (touchState?.mode === 'pinch' && touches.length === 1) {
        // One finger left on the glass after a pinch keeps moving the page at
        // the zoom the pinch reached (iOS); it was frozen before.
        event.stopPropagation();
        const rect = el.getBoundingClientRect();
        const x = touches[0].clientX - rect.left + (touchState.cursorOffsetX || 0);
        const y = touches[0].clientY - rect.top + (touchState.cursorOffsetY || 0);
        touchState.lastCenterX = x;
        touchState.lastCenterY = y;
        if (gestureRef.current) {
          gestureRef.current.currentCursorX = x;
          gestureRef.current.currentCursorY = y;
        }
        panVelocityRef.current.move(x, y, panEventTime(event));
        if (!wheelRafRef.current) wheelRafRef.current = requestAnimationFrame(applyWheelZoom);
        return;
      }
      if (touchState?.mode === 'pinch' || touchState?.mode === 'pinch-release') {
        event.stopPropagation();
        return;
      }
      // Whatever the engine's touch / pointer event order, once the selection
      // grab owns this finger the page stops: the pan ends where it is, with
      // no glide, and the mark alone follows the finger.
      if (touchState?.mode === 'pan' && isSelectionGrabPress(event)) {
        panVelocityRef.current.reset();
        endTouchPan(0, 0);
        return;
      }
      if (touchState?.mode === 'pan' && touches.length === 1) {
        event.stopPropagation();
        const touch = touches[0];
        const { dx, dy } = panVelocityRef.current.move(touch.clientX, touch.clientY, panEventTime(event));
        schedulePan(dx, dy);
        return;
      }
      // Tool gestures continue to the native Fabric/SVG handlers.
    };

    const isPinching = () => mobileTouchRef.current?.mode === 'pinch' || mobileTouchRef.current?.mode === 'pinch-release';
    const onTouchEnd = (event) => {
      heardEnds.add(event);
      const touches = acceptedTouches(event.touches);
      if (touches.length === 0) releasePinchFingers();
      const palmOnly = isPalmOnlyChange(event);
      for (const touch of Array.from(event.changedTouches || [])) rejectedTouches.delete(touch.identifier);
      if (palmOnly) {
        event.preventDefault();
        return;
      }
      if (widgetTapCandidate) {
        // A tap that never travelled: hands off, so the browser's own click
        // focuses the text field or toggles the checkbox.
        widgetTapCandidate = null;
        return;
      }
      if (isNativeInteractionTarget(event.target, event) && !widgetTapPromotedToPan && !isPinching()) return;
      if (touches.length === 0) widgetTapPromotedToPan = false;
      event.preventDefault();
      const touchState = mobileTouchRef.current;
      if (!touchState) return;

      if (touchState.mode === 'tool') {
        mobileTouchRef.current = null;
        setMobileTouchMode(null);
        return;
      }
      // Pencil-only: a finger set aside while the pen wrote stays ignored
      // until every finger has lifted.
      if (touchState.mode === 'ignore') {
        if (touches.length === 0) {
          mobileTouchRef.current = null;
          setMobileTouchMode(null);
        }
        return;
      }

      event.stopPropagation();
      if (touchState.mode === 'pinch' || touchState.mode === 'pinch-release') {
        const transition = resolvePinchEndTransition(touchState.mode, touches.length);
        if (transition.rebase) {
          rebasePinchFingers(touchState, touches);
          return;
        }
        const release = transition.glide
          ? panVelocityRef.current.release(panEventTime(event), TOUCH_PAN_MOMENTUM)
          : { vx: 0, vy: 0 };
        panVelocityRef.current.reset();
        mobileTouchRef.current = transition.nextMode ? { mode: transition.nextMode } : null;
        suppressMobileTouchUntilRef.current = performance.now() + 450;
        setMobileTouchMode(transition.nextMode);
        setPanInteraction(false);
        if (transition.commit) commitGesture();
        releaseLayoutShift();
        if (transition.glide) glideAfterPinch(release.vx, release.vy);
        return;
      }

      if (touchState.mode === 'pan' && touches.length === 0) {
        const { vx: velocityX, vy: velocityY } = panVelocityRef.current.release(panEventTime(event), TOUCH_PAN_MOMENTUM);
        endTouchPan(velocityX, velocityY);
      }
    };

    // A function declaration: the pinch start above names it. The scroller's
    // own capture listener runs first and stops what it handled.
    function hearLostPinchEnd(event) {
      if (heardEnds.has(event) || !isPinching()) return;
      onTouchEnd({
        touches: event.touches,
        changedTouches: event.changedTouches,
        timeStamp: event.timeStamp,
        target: el,
        preventDefault: () => event.preventDefault(),
        stopPropagation() {},
      });
    }

    const stopNativeGesture = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const stopNativeSelection = (event) => {
      if (isNativeInteractionTarget(event.target)) return;
      // Pan over text: a resting mouse / pen (an iPad trackpad) selects text.
      if (event.type === 'selectstart' && panTextStateRef.current === 'on') return;
      event.preventDefault();
    };
    const stopPostGestureClick = (event) => {
      if (performance.now() >= suppressMobileTouchUntilRef.current) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const stopPinchPointer = (event) => {
      if (event.pointerType !== 'touch') return;
      if (mobileTouchRef.current?.mode !== 'pinch' && performance.now() >= suppressMobileTouchUntilRef.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    // Owner 2026-10-04 ("it gets stuck sometimes"): when the system takes the
    // touch away without a touchend/touchcancel (app switch, notification
    // shade, focus loss), end the gesture like a cancel, so a pull past an
    // edge or a pinch past a limit springs home instead of hanging there.
    const abortTouch = () => {
      rejectedTouches.clear();
      if (!mobileTouchRef.current) return;
      onTouchEnd({ touches: [], target: el, preventDefault() {}, stopPropagation() {} });
    };
    const onVisibilityAbort = () => { if (document.hidden) abortTouch(); };
    window.addEventListener('blur', abortTouch);
    window.addEventListener('pagehide', abortTouch);
    document.addEventListener('visibilitychange', onVisibilityAbort);
    // A pen landing while a finger pans (either mode, P3) (a pen that sends no
    // stylus touches - Android, Windows, tests) stops the pan where it is and
    // sets that finger aside, so the page never slides under the pen.
    const unsubscribePenDown = subscribeGatedPointers((_event, kind) => {
      if (kind !== 'pen-down' || mobileTouchRef.current?.mode !== 'pan') return;
      panVelocityRef.current.reset();
      endTouchPan(0, 0);
      mobileTouchRef.current = { mode: 'ignore' };
      setMobileTouchMode('ignore');
    });

    const eventTargets = [el, nativePinchSurfaceRef.current].filter(Boolean);
    eventTargets.forEach((target) => {
      target.addEventListener('touchstart', onTouchStart, { capture: true, passive: false });
      target.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
      target.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
      target.addEventListener('touchcancel', onTouchEnd, { capture: true, passive: false });
      target.addEventListener('gesturestart', stopNativeGesture, { capture: true, passive: false });
      target.addEventListener('gesturechange', stopNativeGesture, { capture: true, passive: false });
      target.addEventListener('gestureend', stopNativeGesture, { capture: true, passive: false });
      // A touchscreen laptop's mouse keeps its own selection, right-click
      // and drag; these guards are for touch-first devices.
      if (isMobileSurface) {
        target.addEventListener('selectstart', stopNativeSelection, true);
        target.addEventListener('contextmenu', stopNativeSelection, true);
        target.addEventListener('dragstart', stopNativeSelection, true);
      }
      target.addEventListener('click', stopPostGestureClick, true);
      target.addEventListener('pointermove', stopPinchPointer, true);
      target.addEventListener('pointerup', stopPinchPointer, true);
      target.addEventListener('pointercancel', stopPinchPointer, true);
    });

    return () => {
      unsubscribePenDown();
      releasePinchFingers();
      window.removeEventListener('blur', abortTouch);
      window.removeEventListener('pagehide', abortTouch);
      document.removeEventListener('visibilitychange', onVisibilityAbort);
      eventTargets.forEach((target) => {
        target.removeEventListener('touchstart', onTouchStart, true);
        target.removeEventListener('touchmove', onTouchMove, true);
        target.removeEventListener('touchend', onTouchEnd, true);
        target.removeEventListener('touchcancel', onTouchEnd, true);
        target.removeEventListener('gesturestart', stopNativeGesture, true);
        target.removeEventListener('gesturechange', stopNativeGesture, true);
        target.removeEventListener('gestureend', stopNativeGesture, true);
        target.removeEventListener('selectstart', stopNativeSelection, true);
        target.removeEventListener('contextmenu', stopNativeSelection, true);
        target.removeEventListener('dragstart', stopNativeSelection, true);
        target.removeEventListener('click', stopPostGestureClick, true);
        target.removeEventListener('pointermove', stopPinchPointer, true);
        target.removeEventListener('pointerup', stopPinchPointer, true);
        target.removeEventListener('pointercancel', stopPinchPointer, true);
      });
      mobileTouchRef.current = null;
      touchPanElasticRef.current = false;
      touchPanOverEaseRef.current = false;
      panExcessRef.current = { x: 0, y: 0 };
      setMobileTouchMode(null);
      cancelPanInertia();
    };
  }, [applyWheelZoom, beginElasticPan, cancelPanInertia, catchElastic, checkpointPinchGesture, commitGesture, flushPan, isMobileSurface, releaseElastic, releaseElasticPan, releaseLayoutShift, schedulePan, setPanInteraction, setZoomInteraction, startPanInertia, stopElastic, touchSurface]);

  // Long-press → context menu (Phase D parity; docs/GESTURE-CONTRACT.md L1).
  // Isolated, additive and passive: this effect only OBSERVES touches and pen
  // pointers (it never preventDefaults or stops propagation), so it cannot
  // disturb the pan/pinch/tool contract above.
  // A finger or pen held still for 380ms synthesizes a `contextmenu` MouseEvent
  // at the press point; the app-wide right-click dispatcher
  // (utils/contextMenuDiagnostics.js) then resolves the target and opens the
  // annotation / paste / region menu — reusing the exact desktop handlers, so
  // sync/CRDT sees identical operations. Movement beyond 10px, a second finger,
  // or lift-off before the timer cancels the press (utils/touchLongPress.js).
  //
  // Every touch screen, not only the phone (Drawboard touch audit 2026-10-13,
  // T1): iPads and touch laptops use the desktop layout, where a finger had no
  // other way to reach Delete / Duplicate / Lock / Arrange. Pencil only: a
  // finger navigates (P2), so only the pen's long press opens the menu. A pen
  // that sends no touch events (Windows / Surface pens) is heard through its
  // pointer events; an Apple Pencil sends both and simply re-arms the same press.
  //
  // Demo reference: mobile-expo-go/App.tsx wires per-target long-press —
  // annotation 320ms (866-895), canvas paste 360ms (897-915), region 420ms
  // (679-699). We resolve the target AFTER the press (canvas-presentation gives
  // no per-annotation DOM to pre-detect), so a single 380ms threshold covers
  // all three rather than three separate delays.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !touchSurface || !mobileLongPressContextMenu) return undefined;

    // Synthesize a right-click at the held point on whatever element is
    // topmost there. The dispatcher reads clientX/clientY + composedPath /
    // elementsFromPoint, so a real MouseEvent on the hit element resolves
    // the page + annotation/region exactly as a desktop right-click would.
    // The event carries the input so the menu takes its 44px touch rows.
    const press = createLongPressTracker({
      onFire: ({ x, y, input }) => {
        // A move the press started under the finger is dropped first (L1).
        window.dispatchEvent(new CustomEvent('survey-long-press', { detail: { x, y, input } }));
        const target = document.elementFromPoint(x, y) || el;
        const ev = new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: x,
          clientY: y,
          button: 2,
        });
        target.dispatchEvent(markLongPressEvent(ev, input));
      },
    });
    const drawMode = () => (isPencilOnly() ? DRAW_MODES.PEN : DRAW_MODES.TOUCH);

    // Resize/rotation handles own the entire touch sequence. Never arm the
    // annotation long-press menu beneath them; WebKit otherwise may surface
    // its native Page/Paste callout during a deliberate slow transform.
    // UX 2026-09-16: the invisible 44 pt pad behind each grabber counts as
    // the grabber for this rule. Without it a finger that landed on the pad
    // (which is the normal way to grab a handle by touch) armed the
    // long-press menu underneath instead of starting the transform.
    // A selected poly's side has its own long-press "Add point here" menu.
    const onHandle = (target) => Boolean(target?.closest?.(`${PRESS_HANDLE_SELECTOR}, [data-poly-edge-hit]`));
    // The browser's own long press never opens a menu over a drag.
    let landed = null;
    let wander = 0;
    const onBrowserPress = (event) => {
      if (!el.contains(event.target) || isTypingTarget(event)) return;
      if (!dropsBrowserLongPress(event, wander)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    const onStart = (event) => {
      landed = event.touches[0];
      wander = 0;
      if (event.touches.length !== 1) { press.cancel(); return; }
      if (onHandle(event.target)) { press.cancel(); return; }
      const t = event.touches[0];
      // A resting palm never opens the page menu (Drawboard audit C1).
      if (isStylusPalm(t)) { press.cancel(); return; }
      const input = hasStylusTouch(event.touches) ? 'pen' : 'touch';
      if (!longPressMayArm(input, drawMode())) { press.cancel(); return; }
      press.start(t.clientX, t.clientY, input);
    };
    const onMove = (event) => {
      if (event.touches.length !== 1) { press.cancel(); return; }
      const t = event.touches[0];
      if (landed) wander = Math.max(wander, Math.hypot(t.clientX - landed.clientX, t.clientY - landed.clientY));
      press.move(t.clientX, t.clientY);
    };
    const cancel = () => press.cancel();
    // Pen pointers (a pen that sends no touch events). Fingers stay on the
    // touch stream above; a mouse never arms (it has the right button).
    let penId = null;
    const onPenDown = (event) => {
      if (event.pointerType !== 'pen') return;
      if (event.button !== 0 || onHandle(event.target)) { penId = null; press.cancel(); return; }
      penId = event.pointerId;
      press.start(event.clientX, event.clientY, 'pen');
    };
    const onPenMove = (event) => {
      if (pointerDrivesLongPress(event, penId)) press.move(event.clientX, event.clientY);
    };
    const onPenEnd = (event) => {
      if (!pointerDrivesLongPress(event, penId)) return;
      if (event.pointerType === 'pen') penId = null;
      press.cancel();
    };

    // passive:true — guarantees we never interfere with the active touch contract.
    el.addEventListener('touchstart', onStart, { capture: true, passive: true });
    el.addEventListener('touchmove', onMove, { capture: true, passive: true });
    el.addEventListener('touchend', cancel, { capture: true, passive: true });
    el.addEventListener('touchcancel', cancel, { capture: true, passive: true });
    window.addEventListener('contextmenu', onBrowserPress, true);
    el.addEventListener('pointerdown', onPenDown, { capture: true, passive: true });
    el.addEventListener('pointermove', onPenMove, { capture: true, passive: true });
    el.addEventListener('pointerup', onPenEnd, { capture: true, passive: true });
    el.addEventListener('pointercancel', onPenEnd, { capture: true, passive: true });
    return () => {
      press.cancel();
      el.removeEventListener('touchstart', onStart, true);
      el.removeEventListener('touchmove', onMove, true);
      el.removeEventListener('touchend', cancel, true);
      el.removeEventListener('touchcancel', cancel, true);
      window.removeEventListener('contextmenu', onBrowserPress, true);
      el.removeEventListener('pointerdown', onPenDown, true);
      el.removeEventListener('pointermove', onPenMove, true);
      el.removeEventListener('pointerup', onPenEnd, true);
      el.removeEventListener('pointercancel', onPenEnd, true);
    };
  }, [touchSurface, mobileLongPressContextMenu]);

  // ---- imperative zoom / nav -----------------------------------------------
  const zoomToScale = useCallback((target, options = {}) => {
    const el = scrollerRef.current;
    if (!el) return;
    let newScale = target;
    const isFit = target === 'fit' || target === 'fitw' || target === 'fith';
    if (isFit && (isInTabBehind(el) || !(el.clientWidth > 0 && el.clientHeight > 0))) {
      pendingViewportFitRef.current = { source: latestActiveSourceRef.current, target, options };
      return;
    }
    // A manual zoom supersedes a pending initial fit, including saved-view restores.
    pendingViewportFitRef.current = null;
    // RULED 2026-09-23 (coordinator: auto refits keep the view; fits use the
    // band between panels). `auto` = a re-fit the app runs by itself after a
    // layout change (panel open/close, window resize, tab switch, template
    // open) — see refitAfterLayoutChange below. Only a fit YOU pick (menu,
    // button, space jump, first open) lands the current page.
    const auto = isFit && options?.auto === true;
    // KAL-1022: a trackpad swipe still running must not drag the page off a fit you ask for.
    if (isFit && !auto) dropSwipe(el);
    // A re-fit to the band between the side panels (refitForBand above): it
    // re-sizes even though the viewer itself did not change, and centres the
    // page in the band, keeping the vertical position.
    const band = auto && options?.band === true;
    // A row just turned to, or its real size just read (refitRow): it lands
    // too, at its top or its foot.
    const rowLanding = auto && !band ? options?.landing : undefined;
    // Fits and the zoom buttons work in the part of the viewer you can SEE:
    // below any tool strips and between any open side panels.
    const side = sideInsetRef.current;
    const bandW = Math.max(1, el.clientWidth - side.left - side.right);
    // UX 2026-09-23 (owner: right rail audit): a fit is measured against the
    // page you are LOOKING AT. It used pageSizes[range[0]] — the first MOUNTED
    // page, an overscan page above the view — so on a mixed-size set (portrait
    // cover, landscape sheets) Fit width on sheet 3 sized to the portrait cover
    // and the sheet ran 632px off each side. dims are already rotation-applied.
    // An automatic re-fit keeps measuring the page the last fit was taken on,
    // so scrolling from a portrait cover to a landscape sheet and then opening
    // a panel does not halve the zoom.
    const lastFit = lastFitRef.current;
    const fitPageNumber = auto && lastFit ? lastFit.pageIndex + 1 : (currentPageRef.current || 1);
    const requestedIndex = Math.max(0, Math.min(dimsPtRef.current.length - 1, fitPageNumber - 1));
    const pageIndex = dimsPtRef.current[requestedIndex]?.hidden
      ? Math.max(0, dimsPtRef.current.findIndex((dim) => !dim.hidden))
      : requestedIndex;
    if (isFit) {
      const metrics = layoutMetricsRef.current;
      // A spread view fits the whole row (both pages), as Drawboard does.
      // Horizontal's one row is the whole document: it fits the page, or
      // in Double, Cover and Grid the page's column (#2052).
      const rowDim = spreadPlaceRef.current && !spreadPlaceRef.current.strip ? stackPtRef.current[rowLeader(pageIndex)] : null;
      const columnDim = stripColumnBox(spreadPlaceRef.current, dimsPtRef.current, pageIndex);
      const pageDim = columnDim || (rowDim && !rowDim.hidden ? rowDim : dimsPtRef.current[pageIndex]) || { w: 612, h: 792 };
      // Every column fits at one zoom: a page alone in a short column must
      // not fit by itself and lose the grid (#2282).
      const fitDim = (columnDim && stripFullColumnBox(spreadPlaceRef.current, dimsPtRef.current)) || pageDim;
      const d = { ...fitDim, w: resolveFitPageWidth({ phone: phoneLayout, mode: target, pageWidth: fitDim.w, widestPageWidth: widestPagePtRef.current }) };
      const fitRecord = {
        mode: target,
        viewW: el.clientWidth,
        viewH: el.clientHeight,
        pageW: d.w,
        pageH: d.h,
        pageIndex,
        bandW,
        phone: phoneLayout ? 1 : 0,
        // A panel took room from this fit, whoever asked for it (a document
        // reopened with its panel open too), so closing the panel gives the
        // page its full fit back.
        bandDriven: band || bandW < el.clientWidth - 1,
      };
      // Opening or closing a panel does not change the viewer's own size
      // (panels float over it), so an automatic re-fit then has nothing to do
      // and the page stays exactly where it is.
      // The window went from phone to wide (or back) and this layout has not
      // changed over yet: the fit in the new layout follows (see below).
      if (auto && !band && lastFit && isPhoneLayout() !== phoneLayout) return;
      if (auto && !band && !shouldAutoRefit(lastFit, fitRecord)) return;
      lastFitRef.current = fitRecord;
      newScale = computeFitScale({
        mode: target === 'fitw' ? 'fitWidth' : target === 'fith' ? 'fitHeight' : 'fitPage',
        pageW: d.w,
        pageH: d.h,
        viewportW: bandW,
        // Merge 2026-09-23: fit into the part you can SEE, below any tool
        // strips over the top of the viewer.
        viewportH: Math.max(1, el.clientHeight - topInsetRef.current),
        padX: metrics.padX,
        gap: metrics.gap,
        padTop: metrics.padTop,
        padBottom: metrics.padBottom,
      });
    }
    const before = scaleRef.current;
    if (isFit && !band && startFitRef.current === 'done') {
      if (!auto) startFitRef.current = null;
      if (lastFitRef.current) lastFitRef.current.scale = before;
      return;
    }
    // KAL-819: where the page is on screen before a band re-fit (see the end).
    // Read from the page itself: the side room is not in the layout's row box.
    const { bandRefitGlides } = options ?? {};
    const flipFromNode = band && bandRefitGlides && !prefersReducedMotion()
      ? el.querySelector(`.survey-pdfjs-page-div[data-page-number="${pageIndex + 1}"]`)
      : null;
    const flipFrom = flipFromNode ? flipFromNode.getBoundingClientRect() : null;
    const flipView = flipFrom ? el.getBoundingClientRect() : null;
    // A glide still running (the panel turned back mid-slide) draws the page
    // at its old target times the leftover zoom: start from that drawn size,
    // not the target, or the page snaps before it glides back.
    const flipShownZ = flipFrom && elasticRef.current?.stallSafe ? (elasticRef.current.z || 1) : 1;
    // Zoom buttons and fits hold the middle of the VISIBLE area still.
    const inset = Math.min(topInsetRef.current, el.clientHeight);
    // Nobody has scrolled yet and no other move is waiting (see firstFit below).
    const untouched = el.scrollTop === 0 && !pendingAnchorRef.current;
    // (Or the last fit's own landing is still on its way: a turned phone can
    // fit twice in a row.)
    // A view that changed size may have cut the scroll already: ask where it
    // stood before that.
    const steady = steadyScrollRef.current;
    const cut = steady && steady.scale === before && el.scrollTop < steady.top
      && (el.clientWidth !== containerWRef.current || el.clientHeight !== containerHRef.current);
    const topBefore = cut ? steady.top : el.scrollTop;
    const atLastLanding = lastFit?.landedTop != null && (pendingAnchorRef.current
      ? pendingAnchorRef.current === lastFit.landingAnchor
      : performance.now() - (lastFit.stoodAt ?? -Infinity) < 1000
        || Math.abs(topBefore - (cut ? lastFit.landedTop : Math.min(lastFit.landedTop, el.scrollHeight - el.clientHeight))) < 2);
    applyAnchoredScale(newScale, side.left + bandW / 2, inset + (el.clientHeight - inset) / 2);
    if (isFit && lastFitRef.current) lastFitRef.current.scale = scaleRef.current;
    // A panel that closes again puts the page back where it was before it
    // opened, unless somebody moved it since (utils/bandReturn.js). So does a
    // phone turned on its side and back, or a window sized and sized back.
    if ((band || (auto && lastFit && !rowLanding)) && pendingAnchorRef.current && Math.abs(scaleRef.current - before) > 1e-4) {
      const step = bandReturnStep(bandReturnRef.current, {
        fromScale: before,
        toScale: scaleRef.current,
        scrollTop: topBefore,
        maxTop: el.scrollHeight - el.clientHeight,
        ...(band ? null : { sameScale: 1e-6 }),
      });
      bandReturnRef.current = step.next;
      if (step.top != null) pendingAnchorRef.current = { ...pendingAnchorRef.current, top: step.top, pageIndex };
      else if (band) {
        // Growing round the middle pushed the top of the page you read under
        // the tool strips (a thumbnail picked, then Pages closed). A top that
        // was in sight stays in sight.
        const read = Math.max(0, (currentPageRef.current || 1) - 1);
        const roomWas = topAt(read, before) - topBefore - inset;
        const top = topAt(read, scaleRef.current) - inset
          - Math.min(roomWas, layoutMetricsRef.current.gap * scaleRef.current);
        if (roomWas >= -1 && roomWas < el.clientHeight - inset && pendingAnchorRef.current.top > top) {
          pendingAnchorRef.current = { ...pendingAnchorRef.current, top: Math.max(0, top) };
        }
      }
      requestAnimationFrame(() => requestAnimationFrame(() => { step.next.rest = el.scrollTop; }));
    }
    // An automatic re-fit stops here: the visible middle stays put. The first
    // fit since the document opened still lands across: a panel open at load
    // can be measured before it, so no band re-fit follows to move the page
    // out from under the panel.
    const firstFit = auto && !band && !lastFit;
    // It also lands the top when the document still sits at its very start: a
    // one-page sheet held by the view's middle kept its foot under the phone's
    // bottom bar (KAL-975). A reopened document's own scroll is left alone.
    // And it lands again when nobody scrolled since the last fit landed: a
    // phone turned on its side kept the page low, its foot under the bar.
    const landsTop = (target !== 'fitw' || rowLanding) && !band && (!firstFit || untouched);
    // A document that came back after a reload stands where it was left.
    if (isFit && startFitRef.current) {
      if (!auto) startFitRef.current = null;
      return;
    }
    if (!isFit || (auto && !band && !firstFit && !atLastLanding && !rowLanding) || !dimsPtRef.current.length) return;
    // The size this landing is for: a turn re-fits before React has laid out
    // the new height, and the old one centred the page in the wrong place.
    if (el.clientHeight > 0) containerHRef.current = el.clientHeight;
    // A fit you pick lands the page. Fit page / Fit height promise the whole
    // page height on screen: its own top gap just below any tool strips, which
    // with the fitted scale leaves the matching gap at the bottom. Anchoring on
    // the view centre alone left half of the next page showing after a fit.
    // Every fit also centres the page in the band between the side panels.
    // The typed page jump uses this same landing (Drawboard parity,
    // pageNavigationMath.resolveFitPageLanding).
    const s = scaleRef.current;
    // In a spread view the fit lands the whole row, centred in the band.
    const box = rowBoxAtScaleRef.current(pageIndex, s);
    if (!box) return;
    // A column fit (Across Double, Cover or Grid) lands the column's top.
    const columnLift = stripColumnBox(spreadPlaceRef.current, dimsPtRef.current, pageIndex)
      ? (spreadPlaceRef.current.offsetY?.[pageIndex] || 0) * s
      : 0;
    const landing = resolveFitPageLanding({
      pageTop: topAt(pageIndex, s) - columnLift,
      pageLeft: box.left,
      pageWidth: box.width,
      gap: layoutMetricsRef.current.gap * s,
      topInset: inset,
      viewportWidth: el.clientWidth,
      insets: side,
      maxScrollLeft: getHorizontalScrollMax(s),
    });
    const landTop = !landsTop ? null
      : target === 'fitw' && rowLanding === 'bottom' ? Number.MAX_SAFE_INTEGER : landing.scrollTop;
    const landLeft = landing.scrollLeft;
    // Where it really came to rest: the scroll range may end above the landing.
    if (landTop != null && lastFitRef.current) {
      const landed = lastFitRef.current;
      requestAnimationFrame(() => requestAnimationFrame(() => { if (!landed.pageLeft) landed.landedTop = el.scrollTop; }));
    }
    if (Math.abs(scaleRef.current - before) > 1e-4 && pendingAnchorRef.current) {
      pendingAnchorRef.current = {
        ...pendingAnchorRef.current,
        ...(landTop != null ? { top: landTop } : null),
        left: landLeft,
        pageIndex,
      };
    } else {
      // Chunk 6: the typed page jump glides; the Fit page it asks for right
      // after (same zoom) moves where that glide ends instead of jumping.
      if (landTop != null) {
        if (pageGlideRef.current?.isRunning()) pageGlideRef.current.retarget(Math.max(0, landTop));
        else el.scrollTop = Math.max(0, landTop);
      }
      // A band re-fit that keeps the zoom only moves the page sideways, and
      // the centring glide that follows every band re-fit (centreInBand)
      // carries it to this same spot; writing it here jumped the page in one
      // frame (Dec 2: 100 px at 390 wide, opening the panel again after a
      // Fit page taken with it open).
      if (!band) el.scrollLeft = landLeft;
      // A zoom that has not laid out yet (the first fit, when a panel was
      // open at load) would land its older anchor over this one on commit and
      // leave the page under the panel.
      if (pendingAnchorRef.current) {
        pendingAnchorRef.current = {
          ...pendingAnchorRef.current,
          ...(landTop != null ? { top: landTop } : null),
          left: landLeft,
        };
      }
    }
    if (landTop != null && lastFitRef.current) {
      const landed = lastFitRef.current;
      landed.landedTop = pendingAnchorRef.current ? landTop : el.scrollTop;
      landed.landingAnchor = pendingAnchorRef.current;
    }
    // KAL-819 (owner 2026-11-17: every app must feel right, motion
    // included): a panel opening or closing re-fits the page in one commit,
    // as before, but it no longer snaps. The new layout is drawn from where
    // the page was (the same leftover transform a zoom-limit ease uses) and
    // eases into place, pivoting on the one point that carries the old box
    // straight onto the new one, so no second glide is needed to centre it.
    const anchor = pendingAnchorRef.current;
    if (flipFrom?.width > 0 && anchor && Math.abs(s - before) > 1e-4) {
      // The page's new width; a band re-fit centres it in the band.
      const toWidth = flipFrom.width * (s / (before * flipShownZ));
      if (toWidth > 0) {
        const pivotX = resolveRefitPivotX({
          fromLeft: flipFrom.left - flipView.left,
          fromWidth: flipFrom.width,
          toLeft: side.left + (bandW - toWidth) / 2,
          toWidth,
          fallback: side.left + bandW / 2,
        });
        const pivotY = inset + (el.clientHeight - inset) / 2;
        const z = (before * flipShownZ) / s;
        // Up and down the page may land somewhere else than about the middle
        // of the view (bandReturn puts it back where it was): the ride starts
        // from where it was drawn (KAL-1054: it leapt 60 px down on closing).
        const ty = resolveRefitLift({
          fromTop: flipFrom.top - flipView.top,
          toTop: topAt(pageIndex, s) - anchor.top,
          pivotY,
          z,
        });
        stopElastic(false);
        elasticRef.current = {
          ax: pivotX + anchor.left,
          ay: pivotY + anchor.top,
          z,
          tx: 0,
          ty,
          anim: null,
          stallSafe: true,
          // Beside the panel's slide: start on the same frame (no lead).
          withSlide: true,
          slide: options?.slide,
        };
        // The anchor folds any scroll clamp into this leftover (no jump).
        anchor.elastic = true;
        releaseElastic();
      }
    }
  }, [applyAnchoredScale, getPageLeftAtScale, getHorizontalScrollMax, phoneLayout, releaseElastic, stopElastic]);
  zoomToScaleRef.current = zoomToScale;

  // Nightly 'zoom-to-area' (Drawboard PDF Pro trial audit 2026-11-09):
  // Ctrl+Shift+drag (⌘+Shift on a Mac) on bare page draws a box, and letting
  // go zooms so the box fills the visible part of the viewer. Capture phase,
  // so no tool also starts a stroke; Escape drops the box.
  const [zoomToAreaOn] = useState(() => isFeatureOn('zoom-to-area'));
  useEffect(() => {
    const el = scrollerRef.current;
    if (!zoomToAreaOn || !el || typeof document === 'undefined') return undefined;
    let drag = null;
    const drawBox = () => {
      if (!drag) return;
      const b = boxBetween(drag.from, drag.to);
      Object.assign(drag.node.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    };
    const end = () => {
      if (!drag) return;
      drag.node.remove();
      try { el.releasePointerCapture?.(drag.pointerId); } catch { /* already released */ }
      drag = null;
    };
    const onDown = (event) => {
      if (drag || !isZoomToAreaStart(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const node = document.createElement('div');
      node.setAttribute('data-zoom-area-box', 'true');
      Object.assign(node.style, {
        position: 'fixed', zIndex: '5600', pointerEvents: 'none', boxSizing: 'border-box',
        border: '1px solid var(--accent)', background: 'color-mix(in srgb, var(--accent) 12%, transparent)',
      });
      document.body.appendChild(node);
      drag = { pointerId: event.pointerId, from: { x: event.clientX, y: event.clientY }, to: { x: event.clientX, y: event.clientY }, node };
      try { el.setPointerCapture?.(event.pointerId); } catch { /* not capturable */ }
      drawBox();
    };
    const onMove = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      drag.to = { x: event.clientX, y: event.clientY };
      drawBox();
    };
    const onUp = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      event.stopPropagation();
      const box = boxBetween(drag.from, { x: event.clientX, y: event.clientY });
      end();
      if (box.width < ZOOM_AREA_MIN_PX || box.height < ZOOM_AREA_MIN_PX) return;
      const rect = el.getBoundingClientRect();
      const side = sideInsetRef.current;
      const inset = Math.min(topInsetRef.current, el.clientHeight);
      const plan = zoomToAreaPlan({
        box: { left: box.left - rect.left, top: box.top - rect.top, width: box.width, height: box.height },
        view: { left: side.left, top: inset, width: Math.max(1, el.clientWidth - side.left - side.right), height: Math.max(1, el.clientHeight - inset) },
        scale: scaleRef.current,
      });
      if (!plan) return;
      const before = scaleRef.current;
      applyAnchoredScale(plan.scale, plan.anchor.x, plan.anchor.y);
      if (scaleRef.current !== before && pendingAnchorRef.current) {
        pendingAnchorRef.current = {
          ...pendingAnchorRef.current,
          left: pendingAnchorRef.current.left + plan.shift.dx,
          top: pendingAnchorRef.current.top + plan.shift.dy,
        };
      } else {
        el.scrollBy({ left: plan.shift.dx, top: plan.shift.dy });
      }
    };
    const onCancel = (event) => { if (drag && event.pointerId === drag.pointerId) end(); };
    const onKey = (event) => {
      if (drag && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); end(); }
    };
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointermove', onMove, true);
    el.addEventListener('pointerup', onUp, true);
    el.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      end();
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointermove', onMove, true);
      el.removeEventListener('pointerup', onUp, true);
      el.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [zoomToAreaOn, applyAnchoredScale]);

  // Phone: the open-time fit used page 1's size (the other sizes load behind
  // it). When a wider page arrives and you have not zoomed yet, fit again so
  // the widest sheet's edges are on screen (resolveFitPageWidth).
  useLayoutEffect(() => {
    const openFit = phoneOpenFitScaleRef.current;
    if (openFit == null) return;
    if (!phoneLayout || Math.abs(scaleRef.current - openFit) > 1e-6) {
      phoneOpenFitScaleRef.current = null;
      return;
    }
    zoomToScale('fit', { auto: true });
    phoneOpenFitScaleRef.current = scaleRef.current;
  }, [layout.widestPt, phoneLayout, zoomToScale]);

  // The same off the phone: the fit taken as the document opened knew only page
  // 1's size. Once the fitted row's real size is in, fit it again; it lands if
  // it still stands where the fit or a page jump put it.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    const fit = lastFitRef.current;
    const arriving = sizesArrivingRef.current;
    sizesArrivingRef.current = false;
    if (!arriving || phoneLayout || !el || !fit) return;
    const s = scaleRef.current;
    const page = Math.max(0, (currentPageRef.current || 1) - 1);
    const landedAt = topAt(page, s) - Math.min(topInsetRef.current, el.clientHeight) - layoutMetricsRef.current.gap * s;
    refitRow(el.scrollTop < 1 || Math.abs(el.scrollTop - landedAt) < 2 ? 'top' : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageSizes]);

  // A folding phone opened, or a window pulled from phone width to wide: the
  // resize comes before the layout has changed over, and a fit then left the
  // page at the phone's 390px. That fit is skipped, and this one, in the new
  // layout, takes its place, unless you zoomed since. The pages lie quite
  // differently, so it lands the page you are on, as picking the fit does.
  const fittedLayoutRef = useRef(phoneLayout);
  useLayoutEffect(() => {
    if (fittedLayoutRef.current === phoneLayout) return undefined;
    fittedLayoutRef.current = phoneLayout;
    const raf = requestAnimationFrame(() => {
      const el = scrollerRef.current;
      const lastFit = lastFitRef.current;
      if (!el || !lastFit || isInTabBehind(el) || !(el.clientWidth > 0) || gestureRef.current) return;
      const before = scaleRef.current;
      if (Math.abs(before - lastFit.scale) > 1e-3) return;
      autoFitModeRef.current = lastFit.mode;
      zoomToScaleRef.current?.(lastFit.mode);
      if (Math.abs(scaleRef.current - before) <= 1e-4) autoFitModeRef.current = null;
      sideMeasureRef.current?.requestCentre();
    });
    return () => cancelAnimationFrame(raf);
  }, [phoneLayout]);

  useLayoutEffect(() => {
    const pending = pendingViewportFitRef.current;
    const el = scrollerRef.current;
    if (!pending || pending.source !== activeSource || !pageSizes.length
      || isInTabBehind(el) || !(el?.clientWidth > 0 && el.clientHeight > 0)) return;
    zoomToScale(pending.target, pending.options);
  }, [activeSource, containerW, containerH, pageSizes, viewportFitRevision, zoomToScale]);
  // Coming to the front: its size did not change (a tab behind keeps its
  // layout), so no ResizeObserver fires. Resume a fit asked for while behind
  // in this same frame.
  useLayoutEffect(() => {
    if (tabActive && pendingViewportFitRef.current) setViewportFitRevision((revision) => revision + 1);
    // Back at the front: measure the panels again (they may have opened or
    // closed while it was behind) and centre the page between them.
    if (tabActive) {
      sideMeasureRef.current?.schedule();
      sideMeasureRef.current?.requestCentre();
    }
  }, [tabActive]);

  // ---- jump to a search hit / Survey Marker (owner 2026-11-09) -------------
  // focusPageRect `animate`: the scroll step's glides (viewerFlyTo.js). A token
  // per jump, so a newer jump, a pinch or a scroll stops an older one.
  const flightRef = useRef({ token: 0, glides: [] });
  const cancelFlight = useCallback(() => {
    const flight = flightRef.current;
    flight.token += 1;
    const glides = flight.glides;
    flight.glides = [];
    glides.forEach((glide) => glide?.cancel('cancel'));
  }, []);
  // Glide the scroll position to (left, top) on both axes at once; `then` runs
  // once both land, unless the person (or anything else) took over first.
  const glideFlight = useCallback((horizontalMaxAt, left, top, screenW, screenH, token, then) => {
    const el = scrollerRef.current;
    if (!el || flightRef.current.token !== token) return;
    const startScale = scaleRef.current;
    const maxLeft = horizontalMaxAt(startScale);
    const targets = {
      left: Math.min(Math.max(0, left), maxLeft),
      top: Math.min(Math.max(0, top), Math.max(0, el.scrollHeight - el.clientHeight)),
    };
    let open = 0;
    let failed = false;
    const finish = (reason) => {
      open -= 1;
      if (reason !== 'done' && reason !== 'instant') failed = true;
      if (open > 0) return;
      detectCurrentPage();
      if (flightRef.current.token !== token) return;
      flightRef.current.glides = [];
      if (failed) { cancelFlight(); return; }
      then?.();
    };
    const axes = ['top', 'left'].filter((axis) => {
      const now = axis === 'left' ? el.scrollLeft : el.scrollTop;
      return Math.abs(targets[axis] - now) >= 0.5;
    });
    if (!axes.length) { then?.(); return; }
    open = axes.length;
    pageGlideRef.current?.cancel('cancel');
    pageGlideRef.current = null;
    axes.forEach((axis) => {
      const controller = startPageGlide({
        el,
        to: targets[axis],
        axis,
        screen: axis === 'left' ? screenW : screenH,
        durationMs: FLY_SCROLL_MS,
        shouldStop: () => Math.abs(scaleRef.current - startScale) > 1e-4
          || Boolean(zoomGlideRef.current)
          || Boolean(gestureRef.current),
        onEnd: finish,
      });
      if (controller) flightRef.current.glides.push(controller);
    });
  }, [cancelFlight, detectCurrentPage]);

  // RULED 2026-09-28 owner: History option A — clicking a History row takes
  // you to the mark: its page, zoomed so the mark fills about 40% of the part
  // of the viewer you can see, centred there (prototype history-A.html
  // targetFor(); Miro "zoom to object"). Never zooms out past fitting the
  // whole page, and never in past 4x that fit, so a tiny counter does not
  // blow up to full magnification. `rect` is in page units (the annotation
  // layer's viewBox). Goes through applyAnchoredScale, so it signals
  // gesture-start (zoomGeneration) like every other imperative zoom.
  // Options: `fill` (share of the free view the mark takes), `maxScale` (a
  // zoom ceiling in place of 4x the page fit: Locate on page zooms to the
  // marker's extents), and `leftInset` / `rightInset` / `topInset` /
  // `bottomInset` for covers the viewer does not track itself (the phone's
  // tool strip and sheets); the side panels and tool strips it does track
  // always count.
  const turnPagedRowRef = useRef(null);
  const focusPageRectRef = useRef(null);
  const focusPageRect = useCallback((pageNumber, rect, options = {}) => {
    const el = scrollerRef.current;
    const dims = dimsPtRef.current;
    if (!el || !dims.length || !rect) return false;
    const i = Math.max(0, Math.min(dims.length - 1, (Number(pageNumber) || 1) - 1));
    const d = dims[i];
    const x = Number(rect.x);
    const y = Number(rect.y);
    const w = Math.max(8, Number(rect.width) || 0);
    const h = Math.max(8, Number(rect.height) || 0);
    if (![x, y, w, h].every(Number.isFinite)) return false;
    // Page by page: only the row in front is laid out. Turn to the page's row,
    // then go to the spot once that row stands.
    pendingFocusRef.current = null;
    if (turnPagedRowRef.current(i + 1)) {
      pendingFocusRef.current = () => focusPageRectRef.current(i + 1, rect, options);
      return true;
    }
    // A newer jump replaces one still moving: an older jump's scroll stops, and
    // its pan + zoom (or any zoom glide) lands where it is shown, so this one
    // starts from a laid-out page and can move smoothly too.
    cancelFlight();
    if (options.animate === true) zoomGlideFinishRef.current?.();
    cancelPanInertia(false);
    const extra = (key) => Math.max(0, Number(options[key]) || 0);
    const side = {
      left: Math.max(sideInsetRef.current.left, extra('leftInset')),
      right: Math.max(sideInsetRef.current.right, extra('rightInset')),
    };
    const inset = Math.min(Math.max(topInsetRef.current, extra('topInset')), el.clientHeight);
    const bandW = Math.max(1, el.clientWidth - side.left - side.right);
    // A sheet covering the bottom of the viewer (the phone History sheet)
    // shrinks the part you can see; the mark lands in what is left.
    const bottomInset = Math.max(0, Math.min(el.clientHeight - inset - 80, Number(options.bottomInset) || 0));
    const bandH = Math.max(1, el.clientHeight - inset - bottomInset);
    const metrics = layoutMetricsRef.current;
    // The page fit (the zoom floor and the base of the ceiling) is the view
    // without the bottom sheet: fitted to the short strip above the phone
    // Survey sheet the page shrank so far it could not scroll the mark up
    // into that strip, and it stayed behind the sheet.
    const fitScale = computeFitScale({
      mode: 'fitPage',
      pageW: d.w,
      pageH: d.h,
      viewportW: bandW,
      viewportH: bandH + bottomInset,
      padX: metrics.padX,
      gap: metrics.gap,
      padTop: metrics.padTop,
      padBottom: metrics.padBottom,
    });
    const fill = Number(options.fill) > 0 ? Number(options.fill) : 0.4;
    const wanted = Math.min((bandW * fill) / w, (bandH * fill) / h);
    const ceiling = Math.min(
      getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface),
      Number(options.maxScale) > 0
        ? Number(options.maxScale)
        : fitScale * (Number(options.maxFitMultiple) > 0 ? Number(options.maxFitMultiple) : 4),
    );
    // `scale`: the caller already picked the zoom (a search hit reads at a
    // set text size), held under `maxFitMultiple` x the page fit but never
    // below the zoom you are at; otherwise the mark fills `fill` of the free
    // view, between the page fit and the ceiling.
    let target;
    if (options.keepZoom) target = scaleRef.current;
    else if (Number(options.scale) > 0) {
      target = Number(options.scale);
      if (Number(options.maxFitMultiple) > 0) {
        target = Math.min(target, Math.max(scaleRef.current, fitScale * Number(options.maxFitMultiple)));
      }
    } else target = Math.max(fitScale, Math.min(wanted, ceiling));
    // A bottom sheet over the last page: the viewer has no scroll room below
    // it, so the page must be tall enough under the mark to fill the space
    // from the strip's middle to the bottom, or the mark stops behind the
    // sheet (phone "Locate on page" on a one-page sheet).
    // (Pages hidden by an active Space add no height, so the last SHOWN page counts.)
    // Only for a zoom this jump picks itself (not a search hit's set reading
    // size), and never past this jump's own ceiling: a mark at the very foot
    // of the page would otherwise send the view to the maximum zoom.
    const lastShown = !dims.slice(i + 1).some((dim) => !dim.hidden);
    if (bottomInset > 0 && !options.keepZoom && !(Number(options.scale) > 0) && lastShown) {
      const below = d.h - (y + h / 2);
      const room = el.clientHeight - (inset + bandH / 2) - (Number(metrics.padBottom) || 0);
      if (below > 0 && room > 0) target = Math.max(target, Math.min(room / below, ceiling));
    }
    const cx = x + w / 2;
    const cy = y + h / 2;
    const viewCx = side.left + bandW / 2;
    const viewCy = inset + bandH / 2;

    // Owner 2026-11-09: the jump moves there instead of cutting to it
    // (viewerFlyTo.js has the rules). A page hidden by an active Space, a zoom
    // still being laid out or a live pinch takes the instant path below.
    const canFly = options.animate === true
      && !prefersReducedMotion()
      && !d.hidden
      && !gestureRef.current
      && !pendingAnchorRef.current;
    if (canFly) {
      const maxScale = getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface);
      const minimumScale = getMinimumScaleForLayout(
        stackPtRef.current,
        containerHRef.current,
        layoutMetricsRef.current,
        floorWidth(containerWRef.current),
      );
      const finalScale = Math.min(maxScale, Math.max(minimumScale, target));
      const token = flightRef.current.token;
      const isCurrent = () => flightRef.current.token === token;
      const pointAt = (s) => ({
        x: getPageLeftAtScale(i, s) + cx * s,
        y: topAt(i, s) + cy * s,
      });
      const band = { left: side.left, top: inset, width: bandW, height: bandH };
      // The room the open phone Survey sheet adds under the pages
      // (mobileSurveyPanel.css). Without it the fly put the page back to where
      // the pages alone can scroll, and the mark stopped behind the sheet.
      const content = contentRef.current;
      const roomBelow = roomBelowPages({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        pagesBottom: content ? content.offsetTop + content.offsetHeight : NaN,
      });

      // Step 2: pan + zoom at once, on the live-zoom transform; one re-render
      // when it lands (commitGesture, through the zoom glide's own landing).
      const fly = () => {
        if (!isCurrent()) return;
        const s0 = scaleRef.current;
        const p = pointAt(s0);
        const sx = p.x - el.scrollLeft;
        const sy = p.y - el.scrollTop;
        if (Math.abs(finalScale - s0) < 1e-4) {
          // Same zoom: a plain glide across and down.
          glideFlight(getHorizontalScrollMax, p.x - viewCx, p.y - viewCy, bandW, bandH, token, null);
          return;
        }
        const now = performance.now();
        const durationMs = flyDurationMs({
          fromScale: s0,
          toScale: finalScale,
          panPx: Math.hypot(viewCx - sx, viewCy - sy),
          screenPx: Math.max(bandW, bandH),
        });
        panMomentumRef.current?.cancel('zoom');
        gestureRef.current = {
          regime: 'glide',
          originScale: s0,
          originCursorX: sx,
          originCursorY: sy,
          originContentX: p.x,
          originContentY: p.y,
          currentCursorX: sx,
          currentCursorY: sy,
          roomBelow,
        };
        // zoomGeneration contract: signal at zoom START, as every zoom does.
        cb.current.onZoomPhase?.('gesture-start', {
          atPct: Math.round(s0 * 100),
          source: 'imperative',
        });
        setZoomInteraction(true);
        const glide = createZoomGlide({ from: s0, to: finalScale, now, mode: 'tween', durationMs });
        glide.pan = { fromX: sx, fromY: sy, toX: viewCx, toY: viewCy, t0: now, durationMs };
        zoomGlideRef.current = glide;
        scheduleZoomGlideFrame();
      };

      // Step 1: not on screen → scroll to it first, at the zoom you are at.
      const p0 = pointAt(scaleRef.current);
      const onScreen = isPointInBand(p0.x - el.scrollLeft, p0.y - el.scrollTop, band);
      if (onScreen) fly();
      else glideFlight(getHorizontalScrollMax, p0.x - viewCx, p0.y - viewCy, bandW, bandH, token, fly);
      return true;
    }

    const before = scaleRef.current;
    if (Math.abs(target - before) > 1e-4) applyAnchoredScale(target, viewCx, viewCy);
    const s = scaleRef.current;
    const left = getPageLeftAtScale(i, s) + cx * s - viewCx;
    const top = topAt(i, s) + cy * s - viewCy;
    if (Math.abs(s - before) > 1e-4 && pendingAnchorRef.current) {
      pendingAnchorRef.current = { left, top, pageIndex: i };
    } else {
      el.scrollLeft = Math.min(Math.max(0, left), getHorizontalScrollMax(s));
      el.scrollTop = Math.min(Math.max(0, top), Math.max(0, el.scrollHeight - el.clientHeight));
    }
    return true;
  }, [applyAnchoredScale, cancelFlight, cancelPanInertia, getPageLeftAtScale, getHorizontalScrollMax, glideFlight, isMobileSurface, scheduleZoomGlideFrame, setZoomInteraction]);
  focusPageRectRef.current = focusPageRect;

  // Spotlight (Nightly flag 'spotlight', annotationSpotlight.js). While this
  // tab is in front the viewer tells the spotlight what you see (the view box
  // in page units, measured from the scroller, never zoom x page size) and
  // shows a presenter's box by fitting it into your own view. A pan, wheel,
  // pinch or zoom key of yours pauses following.
  const [spotlightOn] = useState(() => isFeatureOn('spotlight'));
  const spotlightViewRef = useRef(null);
  spotlightViewRef.current = {
    readView: () => {
      const el = scrollerRef.current;
      const dims = dimsPtRef.current;
      if (!el || !dims.length) return null;
      const s = scaleRef.current;
      if (!(s > 0)) return null;
      const side = sideInsetRef.current;
      const inset = Math.min(topInsetRef.current, el.clientHeight);
      const bandW = Math.max(1, el.clientWidth - side.left - side.right);
      const bandH = Math.max(1, el.clientHeight - inset);
      // Across, and beside each other (Double, Cover, Grid), the page is found by x too.
      const i = pageUnderContentY(el.scrollTop + inset + bandH / 2, s, el.scrollLeft + side.left + bandW / 2);
      if (!dims[i] || dims[i].hidden) return null;
      return {
        page: i + 1,
        rect: {
          x: (el.scrollLeft + side.left - getPageLeftAtScale(i, s)) / s,
          y: (el.scrollTop + inset - topAt(i, s)) / s,
          width: bandW / s,
          height: bandH / s,
        },
      };
    },
    showView: (page, rect) => {
      const dims = dimsPtRef.current;
      if (!dims.length || !(Number(page) >= 1) || Number(page) > dims.length) return false;
      return focusPageRect(page, rect, { fill: 1, maxScale: Number.MAX_SAFE_INTEGER });
    },
  };
  useEffect(() => {
    const el = scrollerRef.current;
    if (!spotlightOn || !tabActive || !el || typeof window === 'undefined') return undefined;
    const off = registerSpotlightViewer({
      readView: () => spotlightViewRef.current?.readView() ?? null,
      showView: (page, rect) => spotlightViewRef.current?.showView(page, rect) === true,
    });
    // On window, first in the capture order: the viewer's own gesture code
    // may stop a touch or wheel before it reaches the scroller.
    const inViewer = (event) => event.target instanceof Node && el.contains(event.target);
    const moved = (event) => { if (inViewer(event)) spotlightViewMovedByHand(); };
    const onPointerDown = (event) => {
      if (!inViewer(event)) return;
      if (event.pointerType === 'touch' || event.button === 1 || interactionModeRef.current === 'Pan') spotlightViewMovedByHand();
    };
    const onKey = (event) => {
      const t = event.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) return;
      const zoomKey = (event.ctrlKey || event.metaKey) && ['+', '=', '-', '_', '0'].includes(event.key);
      if (zoomKey || ['PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) spotlightViewMovedByHand();
    };
    const passive = { passive: true, capture: true };
    window.addEventListener('wheel', moved, passive);
    window.addEventListener('touchstart', moved, passive);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      off();
      window.removeEventListener('wheel', moved, passive);
      window.removeEventListener('touchstart', moved, passive);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [spotlightOn, tabActive]);

  // Drawboard canvas audit chunk 6: glide scrollTop to `top` over 250 ms
  // (utils/pageScrollGlide.js has the rules), or point a glide already running
  // at it. `holdsPage`: a page jump, whose target page stays the current page
  // while it glides. Stops by itself on a wheel, press, touch, zoom or any
  // other scroll write; reduced motion lands at once.
  const glideScrollTopTo = useCallback((top, { holdsPage = false } = {}) => {
    const el = scrollerRef.current;
    if (!el) return;
    const running = pageGlideRef.current;
    if (running?.isRunning()) {
      pageGlideHoldsPageRef.current = holdsPage;
      if (running.retarget(top)) return;
    }
    const startScale = scaleRef.current;
    const startAnchor = pendingAnchorRef.current;
    let controller = null;
    pageGlideHoldsPageRef.current = holdsPage;
    controller = startPageGlide({
      el,
      to: top,
      // The part of the view below any tool strips.
      screen: Math.max(1, el.clientHeight - Math.min(topInsetRef.current, el.clientHeight)),
      // A zoom took over (its anchor or its glide now owns the scroll position).
      shouldStop: () => Math.abs(scaleRef.current - startScale) > 1e-4
        || Boolean(zoomGlideRef.current)
        || Boolean(pendingAnchorRef.current && pendingAnchorRef.current !== startAnchor),
      onEnd: () => {
        if (pageGlideRef.current === controller) pageGlideRef.current = null;
        pageGlideHoldsPageRef.current = false;
        detectCurrentPage();
      },
    });
    pageGlideRef.current = controller;
  }, [detectCurrentPage]);

  const cancelPageGlide = useCallback(() => {
    pageGlideRef.current?.cancel('cancel');
    pageGlideRef.current = null;
    pageGlideHoldsPageRef.current = false;
  }, []);

  // `options.smooth`: glide there (Previous / Next page, the typed page jump, a
  // page thumbnail, PageUp / PageDown). Everything else lands at once, as before.
  // Continuous off (KAL-712): goToPage's turn to another row. True when the
  // page sits in a row not on screen (the row turns); false lets the jump
  // scroll within the row on screen as usual.
  turnPagedRowRef.current = (n, options) => {
    const el = scrollerRef.current;
    const tops = topsRef.current;
    const paged = pagedViewRef.current ? pagedRowsRef.current : null;
    const wanted = Math.max(1, Math.min(tops.length, Number(n) || 1));
    if (!el || !paged || paged.index < 0 || paged.rows[paged.index].includes(wanted)) return false;
    cancelPageGlide();
    cancelPanInertia(false);
    pagedLandingRef.current = options?.landing === 'bottom' ? 'bottom' : 'top';
    setSoloPage(wanted);
    if (currentPageRef.current !== wanted) {
      const prev = currentPageRef.current;
      currentPageRef.current = wanted;
      cb.current.onPageChanged?.({
        currentPageNumber: wanted,
        previousPageNumber: prev ?? null,
        pageCount: numPagesRef.current,
        raw: { scrollTop: el.scrollTop },
      });
    }
    return true;
  };

  const goToPage = useCallback((n, options) => {
    // A zoom glide still playing lands first (where it is shown), so the jump
    // is measured on the laid-out page and the glide's commit cannot undo it.
    zoomGlideFinishRef.current?.();
    const el = scrollerRef.current;
    const tops = topsRef.current;
    if (!el || !tops.length) return false;
    // Continuous off (KAL-712): a page in another row turns to that row.
    if (turnPagedRowRef.current(n, options)) return true;
    const smooth = options?.smooth === true;
    if (!smooth) cancelPageGlide();
    // UX: Previous/Next page, the page-number field, a sidebar thumbnail, a
    // bookmark jump and a search hit all land here. A coast still writing
    // scrollTop every frame would drag the page straight back off the target,
    // so the glide always loses to a deliberate navigation. Passing false keeps
    // a held Space / live drag armed: navigating is not a pan end.
    cancelPanInertia(false);
    const i = Math.max(0, Math.min(tops.length - 1, (Number(n) || 1) - 1));
    // tops are raw-content-space; padTop shifts the painted page down by that much.
    // (When padTop > 0 the whole doc fits and maxTop clamps this to 0 anyway.)
    // UX 2026-09-23: the page lands with its own (zoom-proportional) top gap
    // showing (owner: right rail audit), just BELOW any tool strips over the
    // viewer (owner: scroll the page out from under toolbars).
    const landingTop = resolvePageLandingScrollTop({
      padTop: padTopRef.current,
      pageTop: (tops[i] - layoutMetricsRef.current.gap * scaleRef.current),
      fixedTopInset: layoutMetricsRef.current.padTop,
      overlayInset: topInsetRef.current,
    });
    if (!smooth) el.scrollTop = landingTop;
    // KAL-1048: a jump right after a fit (a document reopened on page 2) moves
    // on before the fit reads where it came to rest. That spot is the new
    // page's, so the next window resize would land the fitted page there again
    // and throw the reader back to page 1.
    if (lastFitRef.current && lastFitRef.current.pageIndex !== i) lastFitRef.current.pageLeft = true;
    // Horizontal (KAL-713): the pages run across, so the jump lands across.
    el.scrollLeft = stripViewRef.current
      ? pageScrollLeftRef.current(i)
      : Math.min(el.scrollLeft, getHorizontalScrollMax(scaleRef.current));
    // The page you asked for IS the current page (the scroll event that
    // follows keeps it while it stays fully visible), so the rail never shows
    // a neighbour after a jump — including at the end of the document, where
    // the last pages cannot scroll to the top of the view.
    if (currentPageRef.current !== i + 1) {
      const prev = currentPageRef.current;
      currentPageRef.current = i + 1;
      cb.current.onPageChanged?.({
        currentPageNumber: i + 1,
        previousPageNumber: prev ?? null,
        pageCount: numPagesRef.current,
        raw: { scrollTop: el.scrollTop },
      });
    }
    if (smooth) glideScrollTopTo(landingTop, { holdsPage: true });
    return true;
  }, [cancelPanInertia, cancelPageGlide, getHorizontalScrollMax, glideScrollTopTo]);
  landAtPlaceRef.current = (place) => {
    if (Number.isFinite(place.x) && Number.isFinite(place.y)) {
      focusPageRect(place.page, { x: place.x - 4, y: place.y - 4, width: 8, height: 8 }, { keepZoom: true });
    } else goToPage(place.page);
  };

  // Continuous off (KAL-712): Drawboard turns one row per wheel notch. While
  // the row can still scroll that way (zoomed in) the wheel scrolls it; at
  // its edge the wheel turns the row instead. One notch is one row; a
  // touchpad swipe turns one row, and its coasting tail turns nothing.
  // Capture, so the scroll and edge-stretch handlers never see a turn.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !pagedView) return undefined;
    let lockUntil = 0;
    let swept = 0;
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey || gestureRef.current) return;
      const dy = normalizeWheelDelta(e.deltaY, e.deltaMode, el.clientHeight);
      if (!dy || Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) return;
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
      // A row that fits the view turns on every notch (the few pixels of
      // room round it are not worth a notch); a taller one scrolls to its edge.
      const rowH = Math.max(0, ...stackPtRef.current.filter((dim) => !dim.hidden).map((dim) => dim.h)) * scaleRef.current;
      const fits = rowH <= el.clientHeight - Math.min(topInsetRef.current, el.clientHeight) + 1;
      if (!fits && (dy > 0 ? el.scrollTop < maxTop - 1 : el.scrollTop > 1)) { swept = 0; return; }
      e.preventDefault();
      e.stopImmediatePropagation();
      const now = e.timeStamp || performance.now();
      const touchpad = e.deltaMode === 0 && Math.abs(dy) < 50;
      if (now < lockUntil) {
        if (touchpad) lockUntil = now + 220;
        return;
      }
      swept += dy;
      if (touchpad && Math.abs(swept) < 60) return;
      swept = 0;
      lockUntil = now + (touchpad ? 220 : 120);
      const next = pagedStepRef.current(dy > 0 ? 1 : -1);
      if (next != null && next !== currentPageRef.current) goToPage(next, { landing: dy > 0 ? 'top' : 'bottom' });
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => el.removeEventListener('wheel', onWheel, true);
  }, [pagedView, goToPage]);

  // Horizontal (KAL-713): when the pages fit the view's height, an up /
  // down wheel scrolls across, so a plain mouse wheel
  // still reads through the pages. Taller pages scroll down first as usual;
  // sideways touchpad swipes and Shift + wheel already scroll across.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !stripView) return undefined;
    const onWheel = (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || gestureRef.current) return;
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      // Fits: the row is no taller than the view below the tool strips (the
      // strips' own scroll room above page 1 is not room to read down).
      const rowH = Math.max(0, ...stackPtRef.current.filter((dim) => !dim.hidden).map((dim) => dim.h)) * scaleRef.current;
      if (rowH > el.clientHeight - Math.min(topInsetRef.current, el.clientHeight) + 1) return;
      const dy = normalizeWheelDelta(e.deltaY, e.deltaMode, el.clientWidth);
      if (!dy) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const maxLeft = getHorizontalScrollMax(scaleRef.current);
      el.scrollLeft = Math.min(maxLeft, Math.max(0, el.scrollLeft + dy));
    };
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    return () => el.removeEventListener('wheel', onWheel, true);
  }, [stripView, getHorizontalScrollMax]);

  // Chunk 6: PageUp / PageDown move one view (the part below the tool strips)
  // on the same 250 ms glide, wherever the focus is - unless it is in a field,
  // a menu or another scrolling list, which keep the key. Drawboard does the
  // same; before this the key did nothing once a toolbar button had focus.
  // Presses while gliding add up (each counts from where the glide is going).
  // Launch polish 2026-11-02 (old idea #816): Home / End glide to the first /
  // last page the same way, as in Acrobat and Drawboard. A toolbar, tab strip
  // or radio group that moves focus with Home / End keeps the key.
  // Nightly 'page-turn-keys' (Drawboard PDF Pro push 2026-11-12): with no mark
  // picked, Left / Right and Shift+Up / Down turn to the previous / next page
  // (a picked mark keeps the arrows for nudging).
  const [pageTurnKeysOn] = useState(() => isFeatureOn('page-turn-keys'));
  const [drawboardShiftArrowsOn] = useState(() => isFeatureOn('drawboard-keys'));
  useEffect(() => {
    const onKeyDown = (event) => {
      const isPageKey = event.key === 'PageDown' || event.key === 'PageUp';
      const isEndKey = event.key === 'Home' || event.key === 'End';
      const turn = pageTurnKeysOn ? pageTurnStep(event, { shiftArrows: !drawboardShiftArrowsOn }) : 0;
      if (!isPageKey && !isEndKey && !turn) return;
      // A picked mark nudges; a text selection grows with Shift + arrows.
      // (A plain Left / Right still turns the page over a leftover selection.)
      if (turn && (hasAnyPageSelection() || (event.shiftKey && window.getSelection?.()?.isCollapsed === false))) return;
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const el = scrollerRef.current;
      if (!el || !el.isConnected || isInTabBehind(el) || el.clientHeight <= 0 || el.getClientRects().length === 0) return;
      const target = event.target instanceof Element ? event.target : null;
      // A text mark's editor lives inside the scroller, so check typing first:
      // Home / End / PgUp / PgDn move the caret there, never the page.
      if (target && (isEditableTarget(target) || isEditableTarget(document.activeElement))) return;
      if (target && target !== document.body && target !== document.documentElement && !el.contains(target)) {
        if (target.closest('[role="menu"], [role="listbox"], [role="slider"], [role="dialog"], [role="alertdialog"], dialog, [role="tree"], [role="grid"]')) return;
        if (isEndKey && target.closest('[role="toolbar"], [role="tablist"], [role="radiogroup"], [role="menubar"], [role="spinbutton"]')) return;
        for (let node = target; node && node !== document.body; node = node.parentElement) {
          const overflowY = window.getComputedStyle(node).overflowY;
          if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) return;
        }
      }
      if (isEndKey) {
        const last = numPagesRef.current || topsRef.current.length;
        if (!(last > 0)) return;
        event.preventDefault();
        goToPage(event.key === 'Home' ? 1 : last, { smooth: true });
        return;
      }
      if (turn) {
        if (target && target.closest('[role="toolbar"], [role="tablist"], [role="radiogroup"], [role="menubar"], [role="spinbutton"], [role="slider"]')) return;
        const last = numPagesRef.current || topsRef.current.length;
        // A spread view turns a whole row (Double: 1 → 3), as Drawboard does.
        const next = Math.min(last, Math.max(1, pagedStepRef.current(turn) ?? steppedSpreadPage(spreadPlaceRef.current, currentPageRef.current || 1, turn)));
        event.preventDefault();
        if (next !== currentPageRef.current) goToPage(next, { smooth: true });
        return;
      }
      event.preventDefault();
      zoomGlideFinishRef.current?.();
      cancelPanInertia(false);
      const screen = Math.max(1, el.clientHeight - Math.min(topInsetRef.current, el.clientHeight));
      const running = pageGlideRef.current;
      const from = running?.isRunning() ? running.target : el.scrollTop;
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
      // Continuous off (KAL-712): at the row's edge the key turns the row.
      const down = event.key === 'PageDown';
      const rowH = Math.max(0, ...stackPtRef.current.filter((dim) => !dim.hidden).map((dim) => dim.h)) * scaleRef.current;
      if (pagedViewRef.current && (rowH <= screen + 1 || (down ? from >= maxTop - 1 : from <= 1))) {
        const next = pagedStepRef.current(down ? 1 : -1);
        if (next != null && next !== currentPageRef.current) goToPage(next, { landing: down ? 'top' : 'bottom' });
        return;
      }
      // Horizontal (KAL-713): pages that fit the height turn one page across.
      if (stripViewRef.current && rowH <= screen + 1) {
        const last = numPagesRef.current || topsRef.current.length;
        const next = Math.min(last, Math.max(1, (currentPageRef.current || 1) + (down ? 1 : -1)));
        if (next !== currentPageRef.current) goToPage(next);
        return;
      }
      const to = Math.min(maxTop, Math.max(0, from + (event.key === 'PageDown' ? screen : -screen)));
      glideScrollTopTo(to, { holdsPage: false });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancelPanInertia, glideScrollTopTo, goToPage, pageTurnKeysOn, drawboardShiftArrowsOn]);

  // Drawboard keys (Nightly 'drawboard-keys'): Shift+Up / Down go to the
  // previous / next page on the same glide. Shift+arrows also nudge a picked
  // mark by 10 (that handler claims the key), so the page only turns when
  // nothing else took the press; fields and menus keep it.
  const [drawboardKeysOn] = useState(() => isFeatureOn('drawboard-keys'));
  useEffect(() => {
    if (!drawboardKeysOn) return undefined;
    const onKeyDown = (event) => {
      const step = pageStepForKey(event);
      if (!step || event.defaultPrevented) return;
      const el = scrollerRef.current;
      if (!el || !el.isConnected || isInTabBehind(el) || el.clientHeight <= 0 || el.getClientRects().length === 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target && (isEditableTarget(target) || isEditableTarget(document.activeElement))) return;
      if (target?.closest?.('[role="menu"], [role="listbox"], [role="slider"], [role="dialog"], [role="alertdialog"], dialog, [role="tree"], [role="grid"], [role="radiogroup"], [role="tablist"]')) return;
      setTimeout(() => {
        if (event.defaultPrevented) return;
        const last = numPagesRef.current || topsRef.current.length;
        const next = pagedStepRef.current(step) ?? (spreadPlaceRef.current
          ? Math.min(last, Math.max(1, steppedSpreadPage(spreadPlaceRef.current, currentPageRef.current || 1, step)))
          : steppedPage(currentPageRef.current, step, last));
        if (next && next !== currentPageRef.current) goToPage(next, { smooth: true });
      }, 0);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawboardKeysOn, goToPage]);

  // A glide never outlives the viewer.
  useEffect(() => () => { pageGlideRef.current?.cancel('cancel'); }, []);

  // ---- onZoomChanged (settle only — scale changes only on commit) ----------
  useLayoutEffect(() => {
    if (prevScaleRef.current == null) { prevScaleRef.current = scale; return; }
    if (Math.abs(prevScaleRef.current - scale) > 1e-4) {
      const from = prevScaleRef.current;
      prevScaleRef.current = scale;
      cb.current.onZoomChanged?.({
        zoomValue: Math.round(scale * 100),
        raw: { fromPct: Math.round(from * 100), toPct: Math.round(scale * 100), scale },
        fitMode: autoFitModeRef.current,
      });
      autoFitModeRef.current = null;
    }
  }, [scale]);

  // ---- build + diff-emit the {pageNumber: element} map ----------------------
  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    const next = {};
    root.querySelectorAll('.survey-pdfjs-page-div[data-page-number]').forEach((el) => {
      const pageNumber = Number(el.getAttribute('data-page-number'));
      if (Number.isFinite(pageNumber) && pageNumber > 0 && el.isConnected) next[pageNumber] = el;
    });
    pageContainerMapRef.current = next;
    const prev = lastEmittedMapRef.current;
    const prevKeys = Object.keys(prev);
    const nextKeys = Object.keys(next);
    let changed = prevKeys.length !== nextKeys.length;
    if (!changed) { for (const k of nextKeys) { if (prev[k] !== next[k]) { changed = true; break; } } }
    if (changed) {
      lastEmittedMapRef.current = next;
      cb.current.onPageContainersChange?.({ ...next }, { reason: 'layout', count: nextKeys.length });
    }
  }, [range, numPages, scale]);

  useEffect(() => {
    const mountedPages = [];
    for (let index = range[0]; index <= range[1]; index += 1) {
      if (index >= 0 && index < numPages) mountedPages.push(index + 1);
    }
    cb.current.onMountedPagesChange?.(mountedPages);
  }, [numPages, range]);

  // ---- thumbnails -----------------------------------------------------------
  const getThumbnailDataUrl = useCallback(async (pageNumber, opts = {}) => {
    const pdf = pdfRef.current;
    const n = Number(pageNumber);
    if (!pdf || !Number.isFinite(n) || n < 1) return null;
    const targetWidth = Math.max(1, Math.round(Number(opts.targetWidth) || 160));
    const cacheKey = `${n}:${targetWidth}`;
    if (thumbCacheRef.current.has(cacheKey)) return thumbCacheRef.current.get(cacheKey);
    try {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: targetWidth / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext('2d', { alpha: false });
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const url = canvas.toDataURL('image/jpeg', 0.7);
      thumbCacheRef.current.set(cacheKey, url);
      return url;
    } catch {
      return null;
    }
  }, []);

  const onRaster = useCallback((idx) => {
    cb.current.onPageRendered?.({ pageNumber: idx + 1, timestamp: performance.now() });
  }, []);

  // ---- imperative handle: the full engine contract -------------------------
  useImperativeHandle(ref, () => {
    const noop = () => {};
    return {
      // navigation
      goToPage,
      focusPageRect,
      goToBookmarkSource: () => false, // Stage 4 — caller falls back to goToPage
      resolveBookmarkPageFromSource: () => null,
      navigationModule: { goToPage },
      // state getters (method + property forms)
      getPageCount: () => numPagesRef.current || 0,
      getCurrentPage: () => currentPageRef.current || 1,
      // Next / Previous in a spread view move a whole row (Double 1 → 3,
      // Grid of 4: 1 → 5); null in Single, where a step is one page.
      getSteppedPage: (step) => pagedStepRef.current(step) ?? (spreadPlaceRef.current
        ? steppedSpreadPage(spreadPlaceRef.current, currentPageRef.current || 1, step)
        : null),
      getZoomValue: () => Math.round((scaleRef.current || 1) * 100),
      // The spot of the page in the middle of the view, in page points.
      getPlace: () => {
        const view = spotlightViewRef.current?.readView();
        const el = scrollerRef.current;
        const sizes = view && packPageSizes(pageSizesNowRef.current);
        return view ? {
          page: view.page,
          x: Math.round(view.rect.x + view.rect.width / 2),
          y: Math.round(view.rect.y + view.rect.height / 2),
          fit: { scale: Math.round(scaleRef.current * 1e6) / 1e6, w: el.clientWidth, h: el.clientHeight },
          ...(sizes ? { sizes } : {}),
        } : null;
      },
      // The scale a zoom glide is heading to (null when none plays): the next
      // zoom step counts from here, so quick presses add up like slow ones.
      getZoomGlideTarget: () => (zoomGlideRef.current ? zoomGlideRef.current.target : null),
      getMinimumScale: () => getMinimumScaleForLayout(
        stackPtRef.current,
        containerHRef.current,
        layoutMetricsRef.current,
        floorWidth(containerWRef.current),
      ),
      getMaximumScale: () => getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface),
      get pageCount() { return numPagesRef.current || 0; },
      get currentPageNumber() { return currentPageRef.current || 1; },
      get zoomValue() { return Math.round((scaleRef.current || 1) * 100); },
      get element() { return scrollerRef.current; },
      get viewerBase() {
        return {
          getZoomFactor: () => scaleRef.current || 1,
          pageSize: dimsPtRef.current.map((d) => ({ width: d.w, height: d.h })),
        };
      },
      // per-page DOM resolution (overlay-pinning seam)
      getPageContainer: (page) => {
        const target = Number(page);
        if (!Number.isFinite(target) || target < 1) return null;
        const known = pageContainerMapRef.current[target];
        if (known?.isConnected) return known;
        const root = contentRef.current;
        return root?.querySelector(`.survey-pdfjs-page-div[data-page-number="${target}"]`) || null;
      },
      getPageContainers: () => ({ ...pageContainerMapRef.current }),
      getViewerContainer: () => scrollerRef.current,
      getPageLayerContainer: () => contentRef.current,
      getPageOverlayHost: (page) => {
        const target = Number(page);
        if (!Number.isFinite(target) || target < 1) return null;
        const pageDiv = pageContainerMapRef.current[target]
          || contentRef.current?.querySelector(`.survey-pdfjs-page-div[data-page-number="${target}"]`);
        return pageDiv?.querySelector?.('[data-pdfjs-page-overlay-host="true"]') || null;
      },
      // zoom
      magnificationModule: {
        // { animate: true } (zoom buttons, Ctrl/Cmd +/-): glide there.
        zoomTo: (pct, options) => {
          const s = Number(pct) / 100;
          if (!Number.isFinite(s)) return;
          if (options?.animate) dropSwipe(scrollerRef.current);
          if (options?.animate && glideZoomTo(s)) return;
          zoomToScale(s);
        },
        fitToPage: () => zoomToScale('fit'),
        fitToWidth: () => zoomToScale('fitw'),
        fitToHeight: () => zoomToScale('fith'),
        // RULED 2026-09-23 (coordinator: auto refits keep the view; fits use
        // the band between panels): the layout-driven re-fit (PDFViewer's
        // applyLayoutDrivenZoom). It never lands the page, and does nothing at
        // all unless the viewer's own size or the fitted page's size changed.
        refitAfterLayoutChange: (target) => {
          if (target === 'fit' || target === 'fitw' || target === 'fith') zoomToScale(target, { auto: true });
        },
        initiateMouseZoom: (x, y, pct) => { const s = Number(pct) / 100; if (Number.isFinite(s)) applyAnchoredScale(s, Number(x) || 0, Number(y) || 0); },
      },
      // document / thumbnails / bookmarks
      load: (source, password = '') => { setActiveSource(source); setActivePassword(password || ''); },
      saveAsBlob: async () => null,            // Stage 4 (export path uses pdf-lib elsewhere)
      print: () => false,                       // Stage 4.4
      getThumbnailDataUrl,
      getPDFBookmarks: () => bookmarksRef.current.slice(),
      // text search — Stage 4.1
      findTextAsync: async () => null,
      searchText: () => false,
      refreshTextSearchHighlights: () => false,
      searchToMatch: async () => false,
      cancelTextSearch: noop,
      // text selection + markup — Stage 4.2
      selectTextMarkupAtPoint: () => null,
      selectTextMarkupAtClientPoint: () => null,
      deleteSelectedTextMarkupAnnotation: () => false,
      eraseTextMarkupAtPoints: () => 0,
      clearTextSelection: noop,
      textSelectionModule: { clearTextSelection: noop },
      // form fields — Stage 4.3 / 4.5
      setDesignerMode: () => false,
      setFormFieldMode: () => false,
      addFormField: () => null,
      updateFormField: () => false,
      deleteFormField: () => false,
      selectFormField: () => false,
      getFormFieldCollection: () => [],
    };
  }, [goToPage, focusPageRect, zoomToScale, glideZoomTo, applyAnchoredScale, getThumbnailDataUrl]);

  // Page previews kept on the device and drawn on their own threads
  // (utils/pagePreviewSession.js 2026-11-09, utils/pageDrawPool.js KAL-1002).
  // A reopened file shows every page's preview at once; a new one gets them
  // from the page drawing workers beside the page draws, instead of in line
  // with them on this thread (heavy sheets: ~1-3 s each, so pages scrolled
  // into view right after opening stayed white). The same workers draw the
  // pages on screen while they are small (PdfPageCanvas drawFar). Phones,
  // small computers and files the workers cannot open keep the in-line
  // prefetch below.
  const [previewWorker, setPreviewWorker] = useState('off'); // 'pending' | 'on' | 'off'
  // { canDraw, draw, preview } once a file's bytes are here; a new object for
  // each file that joins, so pages waiting on this thread move over.
  const [farDraws, setFarDraws] = useState(null);
  const previewKitRef = useRef(null); // { sessions: Map<doc, session>, pool }
  useEffect(() => () => {
    const kit = previewKitRef.current;
    previewKitRef.current = null;
    kit?.sessions.forEach((session) => session.stop());
    kit?.pool?.stop();
  }, []);
  useEffect(() => {
    const pdf = pdfRef.current;
    if (!pdf || pageSizes.length === 0) return undefined;
    const useWorker = !isMobileSurface && pageThumbWorkerSupported();
    if (!previewKitRef.current) {
      previewKitRef.current = {
        sessions: new Map(),
        pool: useWorker ? createPageDrawPool({
          rendererOptions: {
            workerSrc: new URL(pdfWorker, window.location.href).href,
            options: pdfjsAssetOptions(pdfjsLib),
          },
        }) : null,
      };
    }
    const { sessions, pool } = previewKitRef.current;
    const fileKey = (doc) => rasterDocBasePrefix(doc);
    // One session per file: a set can come from several (pagePreviewSource).
    const sources = pageSizes.map((_, index) => pagePreviewSource(pdf, index));
    const docs = new Set(sources.map((source) => source?.doc).filter(Boolean));
    for (const [doc, session] of sessions) {
      if (docs.has(doc)) continue;
      session.stop();
      sessions.delete(doc);
      pool?.removeFile(fileKey(doc));
    }
    for (const doc of docs) {
      if (sessions.has(doc)) continue;
      const source = latestActiveSourceRef.current;
      const sourceBytes = source instanceof Uint8Array || source instanceof ArrayBuffer ? source : null;
      sessions.set(doc, createPagePreviewSession(doc, { source: sourceBytes, onDevice: pdf.keepPreviews !== false }));
      // 'pending' (in-line prefetch held) only when the bytes are here now: a
      // streamed file's worker waits for the whole download (up to 30 s), and
      // the in-line prefetch covers that wait until the worker says 'on'.
      setPreviewWorker(useWorker && sourceBytes ? 'pending' : 'off');
    }
    let cancelled = false;
    const docKey = rasterDocKey(pdf);
    const maxBytes = pageThumbsMaxBytes(isMobileSurface);
    const pageIdOf = (index) => `${docKey}:${pageViewKey(pdf, index)}:r${rotation}`;
    const indexByPageId = new Map();
    for (let index = 0; index < pageSizes.length; index += 1) indexByPageId.set(pageIdOf(index), index);
    const focusIndex = () => Math.max(0, (currentPageRef.current || 1) - 1);
    // Pages on screen first, then the nearest the reader.
    const rankOf = (index) => {
      const [first, last] = visiblePageRangeRef.current;
      const onScreen = first < 0 || (index >= first && index <= last);
      return (onScreen ? 0 : 1e6) + Math.abs(index - focusIndex());
    };
    // Pages a worker is drawing for the screen: each leaves a preview too.
    const asked = new Map();
    const api = {
      preview: (doc, index) => pageThumbGet(rasterPageId(doc, index, 0)),
      canDraw: (doc, index) => {
        const source = pagePreviewSource(doc, index);
        return Boolean(source && pool?.hasFile(fileKey(source.doc)));
      },
      draw: (doc, index, { scale, rotation: turn = 0, ...rest }) => {
        const source = pagePreviewSource(doc, index);
        if (!source || !pool) return { promise: Promise.resolve(null), cancel() {} };
        const job = pool.draw({
          rank: () => rankOf(index),
          ...rest,
          file: fileKey(source.doc),
          pageNumber: source.page,
          scale,
          rotation: (source.rot + turn + 360) % 360,
        });
        if (rest.kind !== 'prefetch') {
          asked.set(index, (asked.get(index) || 0) + 1);
          job.promise.then(() => {
            asked.set(index, asked.get(index) - 1);
            // After the page has kept its preview.
            setTimeout(drawMissing, 0);
          });
        }
        return job;
      },
    };
    if (pool) setPageFarDraws(pdf, api);
    // Every new preview of this set is kept for the next open.
    const keepNew = (pageId, entry, meta) => {
      if (meta?.fromDevice) return;
      const source = sources[indexByPageId.get(pageId)];
      if (!source) return;
      sessions.get(source.doc)?.keep(previewStoreKey(source, rotation), { canvas: entry.canvas, blob: meta?.blob || null, scale: entry.scale });
    };
    PAGE_THUMB_LISTENERS.add(keepNew);
    const plan = () => planThumbPrefetch(pageSizes, {
      focus: focusIndex(),
      maxBytes: maxBytes * 0.8,
      skip: (index) => Boolean(pageThumbGet(pageIdOf(index))),
    });
    // 1. Previews kept on the device, nearest the reader first.
    const showKept = async (doc, session) => {
      const kept = await session.kept();
      if (cancelled || !kept.length) return;
      const byKey = new Map(kept.map((row) => [row.pageKey, row]));
      const rowOf = (index) => (sources[index]?.doc === doc ? byKey.get(previewStoreKey(sources[index], rotation)) : null);
      const order = plan().filter(rowOf);
      for (let at = 0; at < order.length && !cancelled; at += 8) {
        const chunk = order.slice(at, at + 8);
        const bitmaps = await Promise.all(chunk.map((index) => decodeKeptPreview(rowOf(index))));
        bitmaps.forEach((bitmap, k) => {
          if (!bitmap) return;
          const { scale } = rowOf(chunk[k]);
          if (!cancelled && scale > 0) pageThumbOffer(pageIdOf(chunk[k]), bitmap, scale, scale, maxBytes, { fromDevice: true });
          try { bitmap.close?.(); } catch { /* noop */ }
        });
      }
    };
    // 2. The rest from the workers, a few at a time, nearest the reader first.
    const drawing = new Set();
    const failed = new Set();
    let opening = docs.size;
    const drawMissing = () => {
      if (cancelled) return;
      const missing = pool && !pool.dead && failed.size < 3
        ? plan().filter((i) => !failed.has(i) && !drawing.has(i) && !asked.get(i) && api.canDraw(pdf, i))
        : [];
      // One worker is left for a page that comes on screen.
      const room = Math.max(1, (pool?.size() || 1) - 1) - drawing.size;
      missing.slice(0, Math.max(0, room)).forEach((index) => {
        drawing.add(index);
        const pageId = pageIdOf(index);
        const thumbScale = thumbRasterScale(pageSizes[index]?.w, pageSizes[index]?.h);
        api.draw(pdf, index, { scale: thumbScale, rotation, kind: 'prefetch', encode: true }).promise.then((result) => {
          drawing.delete(index);
          // A page the workers cannot draw is left to the viewer's own draw.
          if (!result) failed.add(index);
          else if (!cancelled && !pageThumbGet(pageId)) {
            pageThumbOffer(pageId, result.bitmap, thumbScale, thumbScale, maxBytes, { blob: result.blob });
          }
          drawMissing();
        });
      });
      // Every preview drawn (or the workers keep failing): the in-line
      // prefetch covers any page that still lacks one.
      if (!opening && !drawing.size && ![...asked.values()].some(Boolean)) setPreviewWorker('off');
    };
    for (const [doc, session] of sessions) {
      showKept(doc, session).catch(() => { /* none kept */ }).then(async () => {
        const bytes = pool ? await session.drawBytes() : null;
        if (cancelled || session.stopped) return;
        opening -= 1;
        if (bytes) {
          pool.addFile(fileKey(doc), bytes);
          setPreviewWorker('on');
          setFarDraws({ ...api });
        }
        drawMissing();
      });
    }
    return () => {
      cancelled = true;
      PAGE_THUMB_LISTENERS.delete(keepNew);
      setPageFarDraws(pdf, null);
    };
  }, [pageSizes, rotation, isMobileSurface]);

  // Owner 2026-10-07 (far zoom: "maybe a more blurry version"): draw every
  // page's small thumbnail ahead of need, nearest the reader first, at the
  // lowest priority of the shared drawing queue (kind 'prefetch': it waits
  // for every page on screen, pauses while anything moves the page, and stops
  // the moment another page asks for a draw). So zooming out over a set of
  // drawings, or flinging through them, shows each page at once (soft until
  // its sharp draw lands) instead of a white slab. Pages already drawn sharp
  // get theirs from that draw for free (pageThumbOffer).
  useEffect(() => {
    const pdf = pdfRef.current;
    const queue = rasterQueueRef.current;
    if (!pdf || !queue || pageSizes.length === 0) return undefined;
    // The preview worker draws them (or is opening): not in line here.
    if (previewWorker !== 'off') return undefined;
    let cancelled = false;
    let turn = null;
    let task = null;
    const docKey = rasterDocKey(pdf);
    const maxBytes = pageThumbsMaxBytes(isMobileSurface);
    const pageIdOf = (index) => `${docKey}:${pageViewKey(pdf, index)}:r${rotation}`;
    const run = async () => {
      const plan = planThumbPrefetch(pageSizes, {
        focus: Math.max(0, (currentPageRef.current || 1) - 1),
        maxBytes: maxBytes * 0.8,
        skip: (index) => Boolean(pageThumbGet(pageIdOf(index))),
      });
      for (let at = 0; at < plan.length && !cancelled;) {
        const index = plan[at];
        const pageId = pageIdOf(index);
        const size = pageSizes[index];
        const thumbScale = thumbRasterScale(size?.w, size?.h);
        if (pageThumbGet(pageId) || !(thumbScale > 0)) { at += 1; continue; }
        // A sharper bitmap of it is already kept: shrink that, no draw.
        const kept = pickRasterSource(pageRasterCacheCandidates(pageId), thumbScale);
        if (kept.use && kept.action !== 'placeholder') {
          pageThumbOffer(pageId, kept.use.canvas, kept.use.scale, thumbScale, maxBytes);
          at += 1;
          continue;
        }
        turn = queue.request(index, { kind: 'prefetch', onPreempt: () => { try { task?.cancel(); } catch { /* noop */ } } });
        await turn.ready;
        if (cancelled) return;
        if (!turn.claim() || pageThumbGet(pageId)) { turn.release(); turn = null; continue; }
        let target = null;
        try {
          const page = await pdf.getPage(index + 1);
          const marksInThePage = await pageRenderOptions(page);
          if (cancelled) return;
          const viewport = page.getViewport({ scale: thumbScale, rotation: page.rotate + rotation });
          target = document.createElement('canvas');
          target.width = Math.max(1, Math.floor(viewport.width));
          target.height = Math.max(1, Math.floor(viewport.height));
          task = page.render({
            canvasContext: target.getContext('2d', { alpha: false }),
            viewport,
            ...marksInThePage,
          });
          const myTurn = turn;
          task.onContinue = (resume) => myTurn.continue(resume);
          await task.promise;
          task = null;
          if (cancelled) return;
          pageThumbOffer(pageId, target, thumbScale, thumbScale, maxBytes);
          notePageDrawn(pdf, index, pageCacheKeep(isMobileSurface));
          at += 1;
        } catch (error) {
          task = null;
          // Stopped for a page that needed the turn: ask again later.
          if (error?.name !== 'RenderingCancelledException') at += 1;
        } finally {
          if (target) releaseRasterCanvas(target);
          turn?.release();
          turn = null;
        }
      }
    };
    // After the pages on screen have had their first turn.
    const timer = window.setTimeout(() => { run().catch(() => { /* a closed document */ }); }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      try { task?.cancel(); } catch { /* noop */ }
      turn?.release();
    };
  }, [pageSizes, rotation, isMobileSurface, previewWorker]);

  // WebMCP: let a browser AI agent read the page count and move pages.
  useEffect(() => registerAgentViewer({
    getPageCount: () => numPagesRef.current,
    getCurrentPage: () => currentPageRef.current || 1,
    goToPage,
  }), [goToPage]);

  // DEV only: the zoom-perf scenario (debug/scenarios/zoom-perf.mjs) sets
  // exact zoom levels through this; never present in a production build.
  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') return undefined;
    const api = {
      zoomTo: (target) => zoomToScale(target),
      goToPage,
      getScale: () => scaleRef.current,
      getMinimumScale: () => getMinimumScaleForLayout(
        stackPtRef.current, containerHRef.current, layoutMetricsRef.current, floorWidth(containerWRef.current),
      ),
      getMaximumScale: () => getMaximumScaleForLayout(dimsPtRef.current, isMobileSurface),
      rasterQueue: () => rasterQueueRef.current,
      getPdf: () => pdfRef.current,
      rasterCacheBytes: () => pageRasterCacheBytes,
      thumbs: () => ({ count: PAGE_THUMBS.size, bytes: pageThumbBytesTotal }),
      // Why page draws are held right now (a stuck flag keeps pages soft).
      holdState: () => ({
        zoom: Boolean(zoomInteractionRef.current),
        touch: mobileTouchRef.current?.mode || null,
        pan: Boolean(panInteractionRef.current),
        elastic: Boolean(elasticRef.current?.anim),
        sinceScroll: Math.round(performance.now() - lastScrollAtRef.current),
      }),
    };
    window.__pdfjsViewerPerf = api;
    return () => { if (window.__pdfjsViewerPerf === api) delete window.__pdfjsViewerPerf; };
  }, [zoomToScale, goToPage, isMobileSurface]);

  const loading = pageSizes.length === 0;
  // DetailTile reads the live zoom it is drawn under from this ref; the signal
  // re-runs its scheduling (see DetailTile).
  tileLiveZoomRef.current = liveZoom;
  const tileLiveZoomSignal = isMobileSurface ? (liveZoom === 1 ? 1 : 0) : liveZoom;
  const nativePinchE2E = import.meta.env.DEV
    && typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).has('nativePinchE2E');
  const nativePinchSessionIdRef = useRef(`pdf-viewer-${Date.now()}-${Math.random().toString(16).slice(2)}`);

  // Live zoom previews the exact future layout: scale around the content point
  // captured under the original centroid, translate it toward the moving two-
  // finger centroid, then clamp that translation to the future scroll bounds.
  // Thus fitting axes stay centered, overflowing axes pan with both fingers,
  // and release commits the same scroll target without a hydration/snap frame.
  let liveTransformOrigin = '0 0';
  let liveTranslateX = 0;
  let liveTranslateY = 0;
  let renderedLiveZoom = liveZoom;
  let livePreview = null;
  const zoomGesture = gestureRef.current;
  if (zoomGesture) {
    const preview = resolveGesturePreview(zoomGesture, scale * liveZoom);
    liveTransformOrigin = preview
      ? `${preview.anchorX}px ${preview.anchorY - layout.padTop}px`
      : `${zoomGesture.originContentX}px ${zoomGesture.originContentY - layout.padTop}px`;
    if (preview) {
      livePreview = preview;
      // displayScale is targetScale except on the phone past a zoom limit.
      renderedLiveZoom = preview.displayScale / scale;
      liveTranslateX = preview.translateX;
      liveTranslateY = preview.translateY;
    }
  } else if (elasticRef.current) {
    // Phone rubber band: the page pulled past an edge or zoom limit, easing
    // home over the committed layout (pivot in the content node's own box).
    const elastic = elasticRef.current;
    liveTransformOrigin = `${elastic.ax}px ${elastic.ay - layout.padTop}px`;
    // A re-fit riding a panel's slide: its animation draws the scale and
    // translate about this same origin, so the inline transform stays still.
    if (!elastic.waapi) {
      renderedLiveZoom = elastic.z;
      liveTranslateX = elastic.tx;
      liveTranslateY = elastic.ty;
    }
  }
  // A zoom-limit ease still running when a new pinch / ctrl+wheel starts keeps
  // easing ON TOP of the new gesture (owner 2026-10-04: it used to be cut off,
  // a one-frame snap of up to x1.8). One composed transform, same origin.
  const easeUnderGesture = zoomGesture && livePreview ? elasticRef.current : null;
  if (easeUnderGesture) {
    const composed = composeElasticTransform(
      { ox: livePreview.anchorX, oy: livePreview.anchorY, s: renderedLiveZoom, tx: liveTranslateX, ty: liveTranslateY },
      { ox: easeUnderGesture.ax, oy: easeUnderGesture.ay, s: easeUnderGesture.z, tx: easeUnderGesture.tx, ty: easeUnderGesture.ty },
    );
    renderedLiveZoom = composed.s;
    liveTranslateX = composed.tx;
    liveTranslateY = composed.ty;
  }
  // Desktop mouse-wheel Ctrl+wheel zoom-limit notch bounce: composed on top of
  // whatever else is showing, pivoting under the cursor.
  const zoomNotch = zoomNotchVisualRef.current;
  if (zoomNotch && Math.abs(zoomNotch.z - 1) > 1e-4) {
    if (!zoomGesture && !elasticRef.current) {
      liveTransformOrigin = `${zoomNotch.ax}px ${zoomNotch.ay - layout.padTop}px`;
      renderedLiveZoom = zoomNotch.z;
    } else {
      const baseOx = zoomGesture
        ? (livePreview ? livePreview.anchorX : zoomGesture.originContentX)
        : (elasticRef.current ? elasticRef.current.ax : zoomNotch.ax);
      const baseOy = zoomGesture
        ? (livePreview ? livePreview.anchorY : zoomGesture.originContentY)
        : (elasticRef.current ? elasticRef.current.ay : zoomNotch.ay);
      const composed = composeElasticTransform(
        { ox: baseOx, oy: baseOy, s: renderedLiveZoom, tx: liveTranslateX, ty: liveTranslateY },
        { ox: zoomNotch.ax, oy: zoomNotch.ay, s: zoomNotch.z, tx: 0, ty: 0 },
      );
      renderedLiveZoom = composed.s;
      liveTranslateX = composed.tx;
      liveTranslateY = composed.ty;
    }
  }
  // Desktop wheel/trackpad edge overscroll: its own offset (one owner, the
  // wheel controller), added on top of whatever else is showing.
  const wheelShift = wheelShiftRef.current;
  if (wheelShift.x || wheelShift.y) {
    liveTranslateX += wheelShift.x;
    liveTranslateY += wheelShift.y;
  }
  // Phone: a viewer resize under the finger, held then gliding home.
  if (layoutShiftYRef.current) liveTranslateY += layoutShiftYRef.current;
  // Phone: a one-finger pull past an edge made during a zoom-limit bounce,
  // drawn on top of the bounce (it never replaces it).
  const panEdgeShown = panEdgeShownRef.current;
  if (panEdgeShown.x || panEdgeShown.y) {
    liveTranslateX += panEdgeShown.x;
    liveTranslateY += panEdgeShown.y;
  }

  // The page list does not depend on the live zoom (the content node's
  // transform carries the preview), so a pinch frame re-renders ONE element,
  // not every page div of a long document (owner 2026-09-30: smooth pinch).
  // On desktop the tile signal is the live zoom itself, so this still follows
  // it there for DetailTile's progressive sharpening.
  const pageNodes = useMemo(() => pageSizes.map((s, i) => {
    const dim = layout.dims[i];
    const left = getPageLeftAtScale(i, scale);
    const top = layout.tops[i];
    const mounted = !dim.hidden && i >= range[0] && i <= range[1];
    return (
      <div
        key={i}
        data-page-number={i + 1}
        data-page-mirror-h={pageTransformations[i + 1]?.mirrorH ? 'true' : undefined}
        data-page-mirror-v={pageTransformations[i + 1]?.mirrorV ? 'true' : undefined}
        data-page-mounted={mounted ? 'true' : 'false'}
        className="survey-pdfjs-page-div"
        id={`${viewerId}_pageDiv_${i}`}
        style={{
          position: 'absolute',
          display: dim.hidden ? 'none' : undefined,
          left,
          top,
          width: dim.w * scale,
          height: dim.h * scale,
          // Page grid overlay (src/styles/pageGrid.css) sizes its cells by this.
          '--survey-page-scale': scale,
          background: '#fff',
          transform: pageTransformations[i + 1]?.mirrorH || pageTransformations[i + 1]?.mirrorV
            ? `scale(${pageTransformations[i + 1]?.mirrorH ? -1 : 1}, ${pageTransformations[i + 1]?.mirrorV ? -1 : 1})`
            : undefined,
          // The light look swaps in a hairline (styles.css): a dark grey
          // frame round white paper read as heavy there (visitor walk, Nov 17).
          boxShadow: phoneLayout
            ? 'var(--phone-page-frame, 0 0 0 1px var(--text-2), 0 10px 28px rgba(0,0,0,0.35))'
            : undefined,
        }}
      >
        {mounted ? (
          <>
            <PdfPageCanvas
              pdf={pdfRef.current}
              pageIndex={i}
              pageW={s.w}
              pageH={s.h}
              renderScale={scale}
              rotation={rotation}
              onRaster={onRaster}
              isMobileSurface={isMobileSurface}
              rasterQueue={rasterQueueRef.current}
              farDraws={farDraws}
            />
            <DetailTile
              pdf={pdfRef.current}
              pageIndex={i}
              scale={scale}
              rotation={rotation}
              liveZoomRef={tileLiveZoomRef}
              liveZoomSignal={tileLiveZoomSignal}
              interactionRef={panInteractionRef}
              glideSettlingRef={glideSettlingRef}
              scrollerRef={scrollerRef}
              isMobileSurface={isMobileSurface}
            />
            {(textSelectionLayerActive || panTextHoverSelect)
              && (textWantedPage === i + 1 || pageTextIsPickable(s.w, s.h, scale, { isPhone: isMobileSurface, asked: textSelectionLayerActive })) && (
              <PdfjsTextLayer
                pdf={pdfRef.current}
                pageNumber={i + 1}
                scale={scale}
                rotation={rotation}
                interactive={textSelectionLayerInteractive}
                panHover={panTextHoverSelect && !textSelectionLayerActive}
                onTextAvailability={onTextAvailability}
              />
            )}
          </>
        ) : (
          <div style={{ width: '100%', height: '100%', background: '#fff' }} />
        )}
        <div
          data-pdfjs-page-overlay-host="true"
          data-overlay-page={i + 1}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: textSelectionLayerActive ? 41 : 30,
            overflow: 'visible',
          }}
        />
      </div>
    );
  }), [pageSizes, layout, scale, range, pageTransformations, viewerId, isMobileSurface, phoneLayout, onRaster, rotation,
    textSelectionLayerActive, textSelectionLayerInteractive, panTextHoverSelect, onTextAvailability, textWantedPage, tileLiveZoomSignal,
    getPageLeftAtScale, farDraws]);

  const scrollbarPreviewMetrics = livePreview ? (() => {
    const targetScale = livePreview.targetScale;
    const metrics = layoutMetricsRef.current;
    const gapPx = metrics.gap * targetScale;
    let rawHeight = metrics.padTop + gapPx;
    layout.stack.forEach((dim) => {
      if (dim.hidden) return;
      rawHeight += dim.h * targetScale + gapPx;
    });
    rawHeight += metrics.padBottom;
    const contentWidth = resolveDocumentColumnWidth({
      viewportWidth: containerW,
      widestPageWidth: layout.widestPt * targetScale,
      padX: metrics.padX,
    }) + sideRoom.left + sideRoom.right;
    const previewPlacement = resolveVerticalPlacement({
      containerHeight: containerH,
      rawTotalHeight: rawHeight,
      topRoom,
    });
    const contentHeight = previewPlacement.padTop + previewPlacement.contentHeight;
    return {
      viewportWidth: containerW,
      viewportHeight: containerH,
      contentWidth,
      contentHeight,
      scrollLeft: livePreview.left,
      scrollTop: livePreview.top,
    };
  })() : null;

  return (
    <>
    <div
      ref={scrollerRef}
      id={viewerId}
      className={`${className}${isMobileSurface ? ' survey-pdfjs-mobile-surface' : ''}`}
      data-mobile-pdf-surface={phoneLayout ? 'true' : 'false'}
      data-touch-pdf-surface={touchSurface ? 'true' : 'false'}
      data-hold-pages={holdPagesForMarks ? 'true' : undefined}
      data-text-selection={interactionMode === 'TextSelection' ? 'true' : 'false'}
      // Read by the shared dismiss rules (src/components/dismissRules.js, R2):
      // with a popover open, a press on the bare page only closes it — except
      // under Pan, whose press never marks and must keep panning.
      data-interaction-mode={interactionMode}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'auto',
        // Every zoom and re-fit puts the page back itself. Firefox then moved it
        // once more to keep its own anchor: up to 220 px when a panel opened.
        overflowAnchor: 'none',
        // The area round the page is --surface-0 on every platform (owner
        // 2026-10-02, one surface rule; desktop was --surface-1).
        background: 'var(--surface-0)',
        contain: 'strict',
        // Mouse/trackpad: the edge bounce is drawn by the wheel handler, so
        // the browser's own (Safari) rubber band is off to avoid a double one.
        overscrollBehavior: finePointer && !isMobileSurface ? 'none' : 'contain',
        WebkitOverflowScrolling: 'touch',
        touchAction: touchSurface ? 'none' : 'pan-x pan-y pinch-zoom',
        WebkitTouchCallout: isMobileSurface ? 'none' : undefined,
        WebkitUserSelect: isMobileSurface && interactionMode !== 'TextSelection' ? 'none' : undefined,
        WebkitUserDrag: isMobileSurface ? 'none' : undefined,
        userSelect: isMobileSurface && interactionMode !== 'TextSelection' ? 'none' : undefined,
        ...style
      }}
    >
      {nativePinchE2E && (
        <>
          {createPortal(
            <button
              ref={nativePinchSurfaceRef}
              type="button"
              aria-label="PDF gesture surface"
              tabIndex={-1}
              style={{
                position: 'fixed', left: '15vw', top: '15vh', width: '70vw', height: '60vh',
                zIndex: 2147483646, opacity: 0.001, touchAction: 'none',
              }}
            />,
            document.body,
          )}
          <span
            aria-label={`PDF viewer session ${nativePinchSessionIdRef.current}`}
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          />
          <span
            aria-label={`PDF zoom scale ${Math.round(scale * 100)}`}
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          />
          <span
            ref={nativeScrollMarkerRef}
            aria-label="PDF scroll position 0 0"
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          />
          <span
            ref={nativeAnchorMarkerRef}
            aria-label="PDF anchor settle error 0.00"
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          />
          <span
            ref={nativePanCoastMarkerRef}
            aria-label="PDF pan coast distance 0 0"
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          />
          <span
            ref={nativeLiveZoomFloorRef}
            aria-label="PDF live zoom floor 1.00"
            style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          />
        </>
      )}
      <style>{`
        [data-mobile-pdf-surface],
        [data-mobile-pdf-surface] > [data-pdfjs-content] { cursor: grab; }
        :where([data-mobile-pdf-surface] .survey-pdfjs-page-div) { cursor: auto; }
        /* Pan is a selection mode (Drawboard): under the Pan TOOL a selected
           mark's grabbers still resize / turn / re-aim it, so they keep the
           cursor they declare (utils/handleCursors.js). Held Space pans from
           anywhere, so it keeps the hand everywhere. The :where() keeps this
           rule as weak as a plain "armed *" so the I-beam and link rules
           still win over it. */
        [data-pan-hand],
        [data-pan-hand] *:where(:not([data-pan-source='tool'] svg[data-svg-annotation-layer] :is([data-resize-handle], [data-handle-hit-pad], [data-line-grabber], [data-handle], [data-rotation-handle], [data-rotation-handle] *, [data-add-vertex], [data-add-vertex] *, [data-callout-handle-overlay] :is([data-callout-part='knee'], [data-callout-part='arrowTip'])))) { cursor: grab !important; }
        /* Pan opens links on a click, so a link shows the hand (utils/linkClickPolicy.js). */
        [data-pan-hand] :is([data-text-markup-link], [data-pdfjs-link-layer] a) { cursor: pointer !important; }
        /* Under the Pan tool a click goes into a form field, so it shows the
           text cursor, and the hand on a box, button or list (KAL-1001). */
        [data-pan-hand][data-pan-source='tool'] .pdfjsFormLayer section :is(input, textarea) { cursor: text !important; }
        [data-pan-hand][data-pan-source='tool'] .pdfjsFormLayer section :is(select, input[type='checkbox'], input[type='radio'], input[type='button'], a, button) { cursor: pointer !important; }
        /* docs/GESTURE-CONTRACT.md P7: with Pan (or Space) a press-drag pans and
           selects nothing, except under Pan once a mouse / pen has rested on
           text (data-pan-text, utils/panTextSelect.js - owner 2026-10-14,
           Drawboard parity). Fields and the text editor keep their own caret. */
        [data-pan-hand]:not([data-pan-text]) :not(input, textarea, select, [contenteditable='true'], [contenteditable='true'] *) {
          -webkit-user-select: none !important;
          user-select: none !important;
        }
        html[data-survey-pdfjs-pan-active='true'] [data-eraser-cursor] { display: none !important; }
        .survey-pdfjs-mobile-surface,
        .survey-pdfjs-mobile-surface canvas,
        .survey-pdfjs-mobile-surface svg,
        .survey-pdfjs-mobile-surface img,
        .survey-pdfjs-mobile-surface .textLayer {
          -webkit-user-select: none !important;
          user-select: none !important;
          -webkit-touch-callout: none !important;
          -webkit-user-drag: none !important;
        }
        .survey-pdfjs-mobile-surface[data-text-selection='true'],
        .survey-pdfjs-mobile-surface[data-pan-text] {
          -webkit-user-select: text !important;
          user-select: text !important;
          -webkit-touch-callout: default !important;
        }
        .survey-pdfjs-mobile-surface input,
        .survey-pdfjs-mobile-surface textarea,
        .survey-pdfjs-mobile-surface [contenteditable='true'] {
          -webkit-user-select: text !important;
          user-select: text !important;
          -webkit-touch-callout: default !important;
        }
        .survey-pdfjs-mobile-surface .pdfjsTextLayer.is-interactive,
        .survey-pdfjs-mobile-surface .pdfjsTextLayer.is-interactive :is(span, br) {
          -webkit-user-select: text !important;
          user-select: text !important;
          -webkit-touch-callout: default !important;
          -webkit-user-drag: auto !important;
        }
      `}</style>
      {loading ? (
        // Owner 2026-10-04: the same quiet state as the rest of the open; it
        // keeps the words already on screen (or shows nothing on a fast open).
        <QuietLoading />
      ) : (
        <div
          ref={contentRef}
          data-pdfjs-content="true"
          data-pdfjs-live-zoom={renderedLiveZoom !== 1 ? 'true' : 'false'}
          style={{
            position: 'relative', width: layout.contentW, height: layout.contentHeight,
            // padTop vertically centers a document shorter than the viewport via
            // margin (not scroll → scrollTop stays >= 0). Overflow docs get padTop=0.
            marginTop: layout.padTop,
            transform: renderedLiveZoom !== 1 || liveTranslateX || liveTranslateY
              ? `translate(${liveTranslateX}px, ${liveTranslateY}px) scale(${renderedLiveZoom})`
              : 'none',
            // transformOrigin is in the content node's OWN box space. On an overflowing
            // axis it is cursor-anchored (originContentX/Y captured in scroll space, Y
            // shifted by marginTop=padTop); on a fitting axis it is pinned to the
            // viewport centre so the page stays locked centred with no drift/snap. See
            // the liveTransformOrigin computation above for the full UX rationale.
            transformOrigin: liveTransformOrigin,
            // A mobile content node represents the full multi-page document.
            // `will-change: transform` can retain that huge promoted layer even
            // after a pinch settles, exhausting WKWebView across repeated deep
            // zoom cycles. WebKit promotes the active transform on demand; do
            // not ask it to keep the document layer resident.
            // Desktop keeps the document on its own layer all the time (owner
            // 2026-10-07, smooth zoom): promoting it at the first frame of a
            // zoom made that frame stall (~0.5 s on Package 2 in a slow test
            // browser) and dropping it at the commit cost a second stall, so a
            // glide started with a hitch. Chrome tiles the layer like the
            // scroller's own, so it holds no more than the visible area.
            willChange: isMobileSurface ? 'auto' : 'transform',
          }}
        >
          {pageNodes}
        </div>
      )}
    </div>
    <div ref={panShieldRef} aria-hidden="true" style={{ position: 'absolute', inset: 0, cursor: 'grabbing', pointerEvents: 'none' }} />
    <ViewportScrollbars
      scrollerRef={scrollerRef}
      previewMetrics={scrollbarPreviewMetrics}
      contentKey={`${layout.contentW}|${layout.contentHeight}|${layout.padTop}|${renderedLiveZoom}|${liveTranslateX}|${liveTranslateY}|${numPages}`}
      disabled={isMobileSurface}
      onScrollbarGrab={stopGlideForScrollbar}
      isBandMotionActive={isBandMotionActive}
    />
    </>
  );
});

export default PdfjsViewerContainer;
