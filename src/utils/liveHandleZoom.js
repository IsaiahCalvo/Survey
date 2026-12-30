/**
 * liveHandleZoom.js — keeps selection grabbers one screen size while the page
 * zooms (Drawboard PDF: handles never grow or shrink with a pinch).
 *
 * Grabbers are drawn in page units sized by the layer's `inverseScale` state.
 * That state is retuned only once the page is still (useSVGInteraction: a
 * retune re-renders the whole layer, too slow to run on every pinch frame).
 * Between, a pinch or Ctrl+wheel scales the page with a CSS transform and then
 * resizes it, so the grabbers grew to ~3x during a zoom-in, shrank on a
 * zoom-out, and snapped back up to a second later.
 *
 * This bridges that gap without React: it measures the svg's real on-screen
 * width each frame while something moves and writes the correction as the
 * `--handle-zoom-k` custom property on the svg. styles.css scales each grabber
 * by it around its own centre, so it stays on its point and keeps its size.
 * Only layers that show grabbers register, so a still page costs nothing.
 */
import { clampInverseScale } from './svgTransformMath.js';

export const HANDLE_ZOOM_VAR = '--handle-zoom-k';
const GRIP_ZOOM_VAR = '--move-grip-zoom-k';
const SETTLE_FRAMES = 30;

/** Page units per screen px for the svg as painted now (CSS transforms included). */
export function getLiveInverseScale(svgEl, viewBoxWidth) {
  const width = svgEl?.getBoundingClientRect?.().width;
  if (!(width > 0) || !(viewBoxWidth > 0)) return null;
  return viewBoxWidth / width;
}

/**
 * Factor that turns a grabber sized for `renderedInverseScale` into one sized
 * for `liveInverseScale`. Both go through the same zoom-out cap the renderer
 * uses, so past the cap grabbers shrink with the page exactly as at rest.
 */
export function getHandleZoomCompensation(liveInverseScale, renderedInverseScale) {
  if (!(liveInverseScale > 0) || !(renderedInverseScale > 0)) return 1;
  const k = clampInverseScale(liveInverseScale) / clampInverseScale(renderedInverseScale);
  return Number.isFinite(k) && k > 0 ? k : 1;
}

/**
 * The same for HTML controls that stand on the page (a comment's pin, the tick
 * and cross under a text box): they grew to five times their size in a zoom
 * and snapped back at its end (KAL-1053). A control takes
 * `scale: var(--screen-size-k, 1)` around the point it stands on.
 */
export const SCREEN_SIZE_VAR = '--screen-size-k';

/**
 * The style of a thin line on the page (a pick's frame, a grabber's stem) that
 * is `px` wide on screen at rest and in every frame of a zoom.
 * `non-scaling-stroke` holds only at rest: a pinch scales the page with a CSS
 * transform, which it does not see, so the line grew to five times its width
 * and a grabber's ring filled its middle (KAL-1053).
 */
export const screenLine = (px, inverseScale, dash = null) => {
  const size = (n) => `calc(${n * inverseScale}px * var(${GRIP_ZOOM_VAR}, 1))`;
  return { strokeWidth: size(px), ...(dash ? { strokeDasharray: dash.map(size).join(' ') } : null) };
};

// What is watched: an svg, a group inside one (`source` is its svg, whose width
// is measured) or an HTML layer -> { source, pageWidth, renderedInverseScale }.
const layers = new Map();
let frame = 0;
let quietFrames = 0;
let detach = null;

// While the factor is in play the svg also carries data-handle-zooming, which
// turns off the grabbers' hover easing (styles.css). It stays until the page
// has been quiet for SETTLE_FRAMES, past the frame the re-render lands in.
const writeFactor = (svgEl, property, k) => {
  const value = Math.abs(k - 1) < 0.002 ? '' : String(Math.round(k * 10000) / 10000);
  if (svgEl.style.getPropertyValue(property) === value) return false;
  if (value) {
    svgEl.style.setProperty(property, value);
    svgEl.setAttribute('data-handle-zooming', '');
  } else {
    svgEl.style.removeProperty(property);
  }
  return true;
};

const clearZooming = (svgEl) => {
  if (!svgEl.style.getPropertyValue(HANDLE_ZOOM_VAR) && !svgEl.style.getPropertyValue(GRIP_ZOOM_VAR)) svgEl.removeAttribute('data-handle-zooming');
};

const syncLayer = (svgEl) => {
  const entry = layers.get(svgEl);
  if (!entry || !svgEl.isConnected) return false;
  if (entry.screenSize) {
    // An HTML layer over the page: laid out at its real size, shown scaled.
    const shown = svgEl.getBoundingClientRect().width;
    return writeFactor(svgEl, SCREEN_SIZE_VAR, shown > 0 && svgEl.offsetWidth > 0 ? svgEl.offsetWidth / shown : 1);
  }
  const live = getLiveInverseScale(entry.source, entry.pageWidth);
  const rendered = entry.renderedInverseScale;
  if (entry.onLive) return entry.onLive(live);
  const handlesChanged = writeFactor(svgEl, HANDLE_ZOOM_VAR, getHandleZoomCompensation(live, rendered));
  // Move stays finger-sized even beyond the dots' zoom-out cap.
  const gripChanged = writeFactor(svgEl, GRIP_ZOOM_VAR, live > 0 && rendered > 0 ? live / rendered : 1);
  return handlesChanged || gripChanged;
};

const tick = () => {
  frame = 0;
  let changed = false;
  let moving = false;
  layers.forEach((_, svgEl) => {
    if (syncLayer(svgEl)) changed = true;
    if (svgEl.closest?.('[data-pdfjs-moving="true"]')) moving = true;
  });
  quietFrames = changed || moving ? 0 : quietFrames + 1;
  if (layers.size && quietFrames < SETTLE_FRAMES) frame = requestAnimationFrame(tick);
  else layers.forEach((_, svgEl) => clearZooming(svgEl));
};

const wake = () => {
  quietFrames = 0;
  if (!frame && layers.size && typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(tick);
};

const attach = () => {
  if (typeof window === 'undefined') return () => {};
  const options = { capture: true, passive: true };
  const events = ['wheel', 'touchmove', 'gesturechange', 'scroll', 'resize', 'survey-pdfjs-pinch-start'];
  events.forEach((name) => window.addEventListener(name, wake, options));
  // Resize and ancestor-style callbacks run before the next paint, so the
  // correction lands in the very frame the page changes size (a rAF of our
  // own can run before the viewer's and trail it by a frame).
  const syncNow = () => { layers.forEach((_, svgEl) => syncLayer(svgEl)); wake(); };
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(syncNow) : null;
  const ancestors = typeof MutationObserver === 'function' ? new MutationObserver(syncNow) : null;
  const moving = typeof MutationObserver === 'function' ? new MutationObserver(wake) : null;
  moving?.observe?.(document.documentElement, { attributes: true, attributeFilter: ['data-pdfjs-moving'], subtree: true });
  return {
    resize,
    // The pinch preview scales a page wrapper with an inline transform.
    // MutationObserver has no unobserve, so it is rebuilt when a layer leaves.
    watchAncestors() {
      if (!ancestors) return;
      ancestors.disconnect?.();
      layers.forEach((_, svgEl) => {
        for (let el = svgEl.parentElement; el && el !== document.body; el = el.parentElement) {
          ancestors.observe?.(el, { attributes: true, attributeFilter: ['style'] });
        }
      });
    },
    off() {
      events.forEach((name) => window.removeEventListener(name, wake, options));
      resize?.disconnect?.();
      moving?.disconnect?.();
      ancestors?.disconnect?.();
    },
  };
};

/**
 * Register (or update) a layer that shows grabbers. `renderedInverseScale` is
 * the value its grabbers were last drawn with. Call from a layout effect so
 * the correction lands in the same frame as the re-render. `onLive` is told
 * the live page units per pixel instead, and answers whether it changed.
 */
export function trackHandleZoom(svgEl, { pageWidth, renderedInverseScale, screenSize = false, source = svgEl, onLive = null }) {
  if (!svgEl) return;
  const isNew = !layers.has(svgEl);
  layers.set(svgEl, { source, pageWidth, renderedInverseScale, screenSize, onLive });
  if (!detach) detach = attach();
  if (isNew) {
    detach.resize?.observe?.(source);
    detach.watchAncestors();
  }
  if (!onLive) syncLayer(svgEl);
  wake();
}

/** Keep the controls inside `el`, a layer as wide as its page, one screen size. Call the answer to stop. */
export function holdScreenSize(el) {
  if (!el) return undefined;
  trackHandleZoom(el, { screenSize: true });
  return () => untrackHandleZoom(el);
}

export function untrackHandleZoom(svgEl) {
  if (!svgEl || !layers.has(svgEl)) return;
  const { source } = layers.get(svgEl);
  layers.delete(svgEl);
  if (![...layers.values()].some((entry) => entry.source === source)) detach?.resize?.unobserve?.(source);
  writeFactor(svgEl, HANDLE_ZOOM_VAR, 1);
  writeFactor(svgEl, GRIP_ZOOM_VAR, 1);
  writeFactor(svgEl, SCREEN_SIZE_VAR, 1);
  svgEl.removeAttribute('data-handle-zooming');
  detach?.watchAncestors();
  if (!layers.size && detach) {
    detach.off();
    detach = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }
}
