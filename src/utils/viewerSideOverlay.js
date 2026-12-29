/**
 * viewerSideOverlay.js — side panels that lie OVER the left or right edge of
 * the PDF scroll area, the scroll room the viewer adds so a page can be moved
 * out from under them, and where a fit puts the page between them.
 *
 * UX (coordinator 2026-09-23, right-rail audit follow-up — RULED 2026-09-23
 * (coordinator: auto refits keep the view; fits use the band between panels)):
 * the desktop Pages panel (~224px, left) and the Survey panel (~272px of the
 * viewer, right) float over the page instead of pushing it aside. So:
 *   • Fit page / Fit width / Fit height that YOU pick size the page to the band
 *     between the open panels (and below any tool strips) and centre it there;
 *   • opening or closing a panel never moves the page — the viewer adds (or
 *     keeps) horizontal scroll room the width of the panel, exactly like the
 *     top strips' room (src/utils/viewerTopOverlay.js), so you can scroll the
 *     page out from under a panel yourself;
 *   • room a closed panel no longer needs is given back only once it has
 *     scrolled off screen, so closing a panel never moves the page either.
 * Reference behaviour: Drawboard PDF — a side panel slides over the canvas and
 * nothing under it moves; a fit then fills the space you can still see.
 *
 * Panels opt in with the callback ref from useViewerSideOccluderRef(); only an
 * element whose data-viewer-occluder is 'side' at measure time counts (a
 * collapsed panel drops the attribute or sits outside the viewer). The same
 * attribute already steers the search-result centring
 * (resolveViewerOcclusionInsets in searchMatchNavigation.js).
 */
import { useCallback, useRef } from 'react';

const occluders = new Set();
const listeners = new Set();

const notify = () => {
  listeners.forEach((listener) => {
    try { listener(); } catch { /* a listener must never break a panel mount */ }
  });
};

export function registerViewerSideOccluder(element) {
  if (!element) return () => {};
  occluders.add(element);
  notify();
  return () => {
    if (occluders.delete(element)) notify();
  };
}

export function getViewerSideOccluders() {
  return Array.from(occluders);
}

export function subscribeViewerSideOccluders(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Callback ref for a panel that can cover the side of the viewer. */
export function useViewerSideOccluderRef() {
  const releaseRef = useRef(null);
  return useCallback((element) => {
    releaseRef.current?.();
    releaseRef.current = element ? registerViewerSideOccluder(element) : null;
  }, []);
}

const finite = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

export const NO_SIDE_INSETS = Object.freeze({ left: 0, right: 0 });

/**
 * How many px of the left and right of the scroll area the side panels cover.
 * A panel counts when it covers most of the viewer's height and touches its
 * left or right edge. Always leaves at least `minVisible` px of width.
 */
export function computeSideOverlayInsets(scrollerRect, overlayRects = [], { minVisible = 80 } = {}) {
  if (!scrollerRect) return { left: 0, right: 0 };
  const cLeft = finite(scrollerRect.left);
  const cRight = finite(scrollerRect.right);
  const cTop = finite(scrollerRect.top);
  const cBottom = finite(scrollerRect.bottom);
  const width = cRight - cLeft;
  const height = cBottom - cTop;
  if (!(width > 0) || !(height > 0)) return { left: 0, right: 0 };
  let left = 0;
  let right = 0;
  // From each edge inward, so a panel that stands beside another panel counts
  // with it (the pinned Properties beside the open Survey panel).
  const rects = overlayRects.filter(Boolean);
  const inward = [
    ...rects.filter((rect) => finite(rect.left) <= cLeft + 1),
    ...rects.filter((rect) => finite(rect.left) > cLeft + 1).sort((a, b) => finite(b.right) - finite(a.right)),
  ];
  for (const rect of inward) {
    const l = Math.max(cLeft, finite(rect.left));
    const r = Math.min(cRight, finite(rect.right));
    const t = Math.max(cTop, finite(rect.top));
    const b = Math.min(cBottom, finite(rect.bottom));
    if (!(r - l > 1) || !(b - t > 1)) continue; // hidden, collapsed or outside the viewer
    if ((b - t) < height * 0.6) continue; // a popover, not a side panel
    if (l <= cLeft + 1) left = Math.max(left, r - cLeft);
    else if (r >= cRight - right - 1) right = Math.max(right, cRight - l);
  }
  if (width - left - right < minVisible) return { left: 0, right: 0 };
  return { left: Math.round(left), right: Math.round(right) };
}

/**
 * The horizontal scroll room to keep beside the document.
 *   • Growing (a panel opened or widened): take the new width at once. Left
 *     room is added in front of the content, so the caller moves scrollLeft by
 *     the same amount (compensateScrollLeftForSideRoom) and nothing moves.
 *     Right room is added after the content and needs no compensation.
 *   • Shrinking: only give back room that is off screen. Left room is off
 *     screen while scrollLeft is past it; right room is off screen while the
 *     view does not reach into it (`pageScrollMax` = the current page's scroll
 *     range WITHOUT the right room). Room still on screen stays, so the page
 *     never moves; it is given back as you scroll away from it.
 */
export function resolveSideRoom({
  room = NO_SIDE_INSETS,
  inset = NO_SIDE_INSETS,
  scrollLeft = 0,
  pageScrollMax = 0,
} = {}) {
  const curL = Math.max(0, finite(room?.left));
  const curR = Math.max(0, finite(room?.right));
  const wantL = Math.max(0, finite(inset?.left));
  const wantR = Math.max(0, finite(inset?.right));
  const sl = Math.max(0, finite(scrollLeft));
  const left = wantL >= curL ? wantL : curL - Math.min(curL - wantL, sl);
  // The right room starts where the page's own scroll range (which includes
  // the left room) ends. Left-room compensation moves scrollLeft and that end
  // by the same amount, so it can be judged before it.
  const rightVisible = Math.max(0, sl - Math.max(0, finite(pageScrollMax)));
  const right = wantR >= curR ? wantR : Math.max(wantR, Math.min(curR, rightVisible));
  return { left, right };
}

/** The scroll offset that keeps the page still when the LEFT room changes. */
export function compensateScrollLeftForSideRoom(scrollLeft, previousLeft, nextLeft) {
  return Math.max(0, finite(scrollLeft) + finite(nextLeft) - finite(previousLeft));
}

/**
 * The scrollLeft that centres a page in the band between the side panels.
 * `pageLeft` is the page's left edge in scroll-content coordinates (room
 * included), `insets` the live panel widths. Clamped to [0, maxScrollLeft].
 */
export function resolveBandCentreScrollLeft({
  pageLeft = 0,
  pageWidth = 0,
  viewportWidth = 0,
  insets = NO_SIDE_INSETS,
  maxScrollLeft = Infinity,
} = {}) {
  const bandLeft = finite(insets?.left);
  const bandRight = finite(viewportWidth) - finite(insets?.right);
  const target = finite(pageLeft) + finite(pageWidth) / 2 - (bandLeft + bandRight) / 2;
  const max = Number.isFinite(Number(maxScrollLeft)) ? Math.max(0, Number(maxScrollLeft)) : Infinity;
  return Math.min(max, Math.max(0, target));
}

/**
 * KAL-819: the one screen x that stays put while a page scales from the box
 * [fromLeft, fromLeft + fromWidth] to [toLeft, toLeft + toWidth] (screen px).
 * A zoom glide pivoting there lands the page exactly in its new box in one
 * motion, so a panel's re-fit never needs a second glide to re-centre it.
 * Returns `fallback` when the width does not change (no single pivot).
 */
export function resolveRefitPivotX({ fromLeft, fromWidth, toLeft, toWidth, fallback = 0 } = {}) {
  const l0 = finite(fromLeft);
  const w0 = finite(fromWidth);
  const l1 = finite(toLeft);
  const w1 = finite(toWidth);
  if (!(w0 > 0) || !(w1 > 0) || Math.abs(w0 - w1) < 0.5) return fallback;
  return (l1 * w0 - l0 * w1) / (w0 - w1);
}

/**
 * Whether an automatic (layout-driven) re-fit has anything to do.
 *
 * RULED 2026-09-23 (coordinator: auto refits keep the view; fits use the band
 * between panels). Opening or closing a panel, a template, a tab switch or a
 * strip calls the layout re-fit, but a panel FLOATS over the viewer: the
 * viewer itself did not change size, so the fitted zoom did not either and the
 * page must stay exactly where it is. Only a real change of the viewer's own
 * size (a window resize) or of the fitted page's size (rotation, the page
 * sizes arriving after load) re-fits — and then around the visible middle.
 * `last` is the record of the previous fit ({ mode, viewW, viewH, pageW, pageH,
 * phone }): the phone's layout (`phone` 1) fits by its own rules, so changing over
 * re-fits too.
 */
export function shouldAutoRefit(last, next, tolerance = 0.5) {
  if (!last || !next) return true;
  if (last.mode !== next.mode) return true;
  return ['viewW', 'viewH', 'pageW', 'pageH', 'phone'].some(
    (key) => Math.abs(finite(last[key]) - finite(next[key])) > tolerance,
  );
}

/**
 * Whether a side panel opening or closing should re-fit the page to the band
 * between the panels (desktop/tablet pass 2026-10-21, item 1: at 820px the
 * Survey panel and a left panel together left the fitted page half under the
 * panels with no re-fit). Only asked while the view is still the last fit
 * (no zoom since). Re-fits when:
 *   - the page now runs under a panel (outside the band), or
 *   - the band grew back after a fit made beside an open panel, so the page
 *     returns to its full fitted size when the panel closes.
 * A page that still sits clear of the panels never moves, as before.
 */
export function shouldRefitForBand({
  pageLeft = 0,
  pageWidth = 0,
  viewportWidth = 0,
  insets = NO_SIDE_INSETS,
  lastBandW = 0,
  bandDriven = false,
  tolerance = 1,
} = {}) {
  const bandLeft = finite(insets?.left);
  const bandRight = finite(viewportWidth) - finite(insets?.right);
  const bandW = bandRight - bandLeft;
  if (!(bandW > 0) || !(finite(pageWidth) > 0)) return false;
  const left = finite(pageLeft);
  const right = left + finite(pageWidth);
  if (left < bandLeft - tolerance || right > bandRight + tolerance) return true;
  return bandDriven === true && bandW > finite(lastBandW) + tolerance;
}

/**
 * How far up or down a re-fit's ride must start so the page is first drawn
 * where it was: its new top, sized by `z` about `pivotY`, against its old top.
 * All in px from the top of the scroll area.
 */
export function resolveRefitLift({ fromTop, toTop, pivotY = 0, z = 1 } = {}) {
  const lift = finite(fromTop) - (pivotY + (finite(toTop) - pivotY) * z);
  return Math.abs(lift) < 0.5 ? 0 : lift;
}
