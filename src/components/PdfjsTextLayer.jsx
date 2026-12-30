// Selectable text overlay for one pdf.js page.
// ----------------------------------------------------------------------------
// Lays pdf.js's own renderTextLayer transparent <span>s over the page so native
// OS select + copy work — battle-tested glyph positioning, no Pdfjs. Sits
// inside the per-page overlay div, so it rides the glued-zoom transform on the
// app overlay root during a gesture and re-renders at the committed scale on
// settle. There is NO div-level zoom transform here — positioning is driven by
// the pdf.js viewport at the committed `scale` plus the `--scale-factor` var.
//
// Interactivity is gated by the caller (text-select tool only) so the layer
// never intercepts pointer events meant for the drawing canvas, form widgets,
// links, or pan — it is pointer-events:none unless explicitly interactive.
// Under Pan (`panHover`) only the glyph boxes take the hover; see
// utils/panTextSelect.js.
// ----------------------------------------------------------------------------
import { memo, useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  captureNativeSelectionSnapshot,
  getCaretBoundaryFromClientPoint,
  repairCollapsedTextDragSelection,
} from '../utils/nativeTextDragSelection';
import { readPdfjsTextContent } from '../utils/pdfjsTextContent';
import { END_OF_CONTENT_CSS, guardTextLayerDrag } from '../utils/textLayerEndOfContent';
import { keepTextLayer, restoreTextLayer, textContentInSlices, textLayerKey, whenViewerStill } from '../utils/pdfjsTextLayerCache';

// Inject the glyph-positioning + selection CSS once for the whole app.
// Exported for the text-search measurement layer (sidebar/SearchTextPanel.jsx),
// which renders its own off-screen pdf.js TextLayer and needs the same
// contract, or every measured match box comes out at the wrong place and size.
let stylesInjected = false;
export function ensureTextLayerStyles() {
  if (stylesInjected || typeof document === 'undefined') return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.setAttribute('data-pdfjs-text-layer', 'true');
  // These rules are pdf.js's own `.textLayer` contract (pdfjs-dist 6.x,
  // web/pdf_viewer.css), re-scoped to our class name. They are NOT decorative:
  // TextLayer.render() writes inline styles that DEPEND on them —
  //   width/height: round(down, var(--total-scale-factor) * <pt>px, var(--scale-round-x))
  //   span font-size: calc(var(--text-scale-factor) * var(--font-height))
  //   span transform: rotate(--rotate) scaleX(--scale-x) scale(--min-font-size-inv)
  // pdf.js's viewer defines the custom properties on `.pdfViewer .page`; this
  // overlay lives in the app's own page host instead, so it has to define them
  // itself. KAL-239: without them the round() was invalid, the layer collapsed
  // to 0x0, `overflow` clipped every glyph span out of existence and the spans
  // stacked at the page origin at the wrong size — nothing was selectable and
  // nothing was even hit-testable. Keep this block in sync when pdf.js is
  // upgraded (diff `.textLayer` in node_modules/pdfjs-dist/web/pdf_viewer.css).
  style.textContent = `
    .pdfjsTextLayer {
      color-scheme: only light;
      position: absolute;
      text-align: initial;
      inset: 0;
      overflow: clip;
      opacity: 1;
      line-height: 1;
      letter-spacing: normal;
      word-spacing: normal;
      -webkit-text-size-adjust: none;
      text-size-adjust: none;
      forced-color-adjust: none;
      transform-origin: 0 0;
      caret-color: CanvasText;
      z-index: 0;
      --user-unit: 1;
      --total-scale-factor: calc(var(--scale-factor) * var(--user-unit));
      --scale-round-x: 1px;
      --scale-round-y: 1px;
      --min-font-size: 1;
      --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size));
      --min-font-size-inv: calc(1 / var(--min-font-size));
    }
    .pdfjsTextLayer[data-main-rotation="90"] { transform: rotate(90deg) translateY(-100%); }
    .pdfjsTextLayer[data-main-rotation="180"] { transform: rotate(180deg) translate(-100%, -100%); }
    .pdfjsTextLayer[data-main-rotation="270"] { transform: rotate(270deg) translateX(-100%); }
    .pdfjsTextLayer :is(span, br) {
      color: transparent;
      position: absolute;
      white-space: pre;
      cursor: text;
      transform-origin: 0% 0%;
      -webkit-user-select: text;
      user-select: text;
    }
    .pdfjsTextLayer > :not(.markedContent),
    .pdfjsTextLayer .markedContent span:not(.markedContent) {
      z-index: 1;
      --font-height: 0;
      font-size: calc(var(--text-scale-factor) * var(--font-height));
      --scale-x: 1;
      --rotate: 0deg;
      transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
    }
    .pdfjsTextLayer .markedContent { display: contents; }
    .pdfjsTextLayer span[role="img"] { -webkit-user-select: none; user-select: none; cursor: default; }
    /* UX: the I-beam covers the WHOLE page in text-selection mode, not just the
       glyph boxes, so the mode reads as "you are selecting text here" even in
       the gaps between words. */
    /* Keep one-finger pan and native text selection, while allowing the page
       host to receive the browser's two-finger pinch gesture. */
    .pdfjsTextLayer.is-interactive { pointer-events: auto; cursor: text; z-index: 40; -webkit-user-select: text !important; user-select: text !important; touch-action: pan-x pan-y pinch-zoom; }
    .pdfjsTextLayer.is-interactive :is(span, br) { -webkit-user-select: text !important; user-select: text !important; -webkit-touch-callout: default !important; }
    .pdfjsTextLayer:not(.is-interactive) { pointer-events: none; }
    .pdfjsTextLayer:not(.is-interactive) :is(span, br) { -webkit-user-select: none; user-select: none; }
    /* Pan over text (utils/panTextSelect.js, owner 2026-10-14): under Pan the
       glyph boxes take the hover so a resting mouse / pen is seen over text;
       the layer itself stays see-through, so a press beside the text pans.
       The scroller's data-pan-text turns on the I-beam ('on') and keeps the
       text selectable while a Pan selection is live ('keep'). */
    .pdfjsTextLayer.is-pan-text :is(span, br) { pointer-events: auto; }
    .pdfjsTextLayer.is-pan-text span[role="img"] { pointer-events: none; }
    [data-pan-text='on'] .pdfjsTextLayer.is-pan-text { pointer-events: auto; }
    [data-pan-text='on'] .pdfjsTextLayer.is-pan-text,
    [data-pan-text='on'] .pdfjsTextLayer.is-pan-text * { cursor: text !important; }
    :is([data-pan-text='on'], [data-pan-text='keep']) .pdfjsTextLayer.is-pan-text :is(span, br) { -webkit-user-select: text !important; user-select: text !important; }
    .pdfjsTextLayer ::selection { background: rgba(58, 122, 254, 0.45); }
    .pdfjsTextLayer ::-moz-selection { background: rgba(58, 122, 254, 0.45); }
  ${END_OF_CONTENT_CSS}`;
  document.head.appendChild(style);
}

// TextLayer sets data-main-rotation from this viewport. The CSS above applies
// pdf.js's matching root transform so intrinsic /Rotate pages align with the canvas.
function PdfjsTextLayer({ pdf, pageNumber, scale, rotation = 0, interactive = false, panHover = false, onTextAvailability }) {
  const ref = useRef(null);
  const wasInteractiveRef = useRef(interactive);
  // Under Pan alone the layer only serves the hover (utils/panTextSelect.js),
  // so it is built when the browser is idle: building it measures every glyph
  // run (~130 ms of measureText on the 240-sheet set), which ran inside the
  // open and every zoom. Text Select still builds at once.
  const idleOnlyRef = useRef(false);
  idleOnlyRef.current = panHover && !interactive;
  const buildNowRef = useRef(null);
  useEffect(() => { if (interactive) buildNowRef.current?.(); }, [interactive]);

  useEffect(() => { ensureTextLayerStyles(); }, []);

  // Leaving text-select mode: drop any lingering OS selection so a persisted highlight
  // can't swallow the first click of the next tool. Only fires on the true→false edge,
  // never on mount, so it can't clobber a selection being made elsewhere.
  useEffect(() => {
    if (wasInteractiveRef.current && !interactive) {
      try { window.getSelection?.()?.removeAllRanges?.(); } catch { /* noop */ }
    }
    wasInteractiveRef.current = interactive;
  }, [interactive]);

  useEffect(() => {
    const el = ref.current;
    if (!interactive || !el || typeof document === 'undefined') return undefined;
    const unguardDrag = guardTextLayerDrag(el);
    let drag = null;
    let repairFrame = 0;
    const clearDrag = () => { drag = null; };
    const completeDrag = (completedDrag, clientX, clientY) => {
      if (Math.hypot(clientX - completedDrag.x, clientY - completedDrag.y) < 2) return;
      window.cancelAnimationFrame(repairFrame);
      // Run on the first animation frame (after mouseup settles and strictly
      // before useTextHighlightMode's two-frame apply), avoiding 4ms timer races.
      repairFrame = window.requestAnimationFrame(() => {
        repairCollapsedTextDragSelection({
          documentRef: document,
          windowRef: window,
          selectionSnapshot: completedDrag.selectionSnapshot,
          startBoundary: completedDrag.boundary,
          startClientPoint: { x: completedDrag.x, y: completedDrag.y },
          endClientPoint: { x: clientX, y: clientY },
        });
      });
    };
    const onPointerDown = (event) => {
      if (event.isPrimary === false || event.button !== 0 || event.pointerType === 'touch') return;
      const boundary = getCaretBoundaryFromClientPoint(document, event.clientX, event.clientY, el);
      if (!boundary || !el.contains(boundary.node)) return;
      drag = {
        pointerId: event.pointerId,
        boundary,
        selectionSnapshot: captureNativeSelectionSnapshot(window.getSelection?.()),
        x: event.clientX,
        y: event.clientY,
      };
    };
    const onPointerUp = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const completedDrag = drag;
      clearDrag();
      completeDrag(completedDrag, event.clientX, event.clientY);
    };
    const onTouchStart = (event) => {
      if (event.touches.length !== 1) { clearDrag(); return; }
      const touch = event.touches[0];
      const boundary = getCaretBoundaryFromClientPoint(document, touch.clientX, touch.clientY, el);
      if (!boundary || !el.contains(boundary.node)) return;
      drag = {
        touchId: touch.identifier,
        boundary,
        selectionSnapshot: captureNativeSelectionSnapshot(window.getSelection?.()),
        x: touch.clientX,
        y: touch.clientY,
      };
    };
    const onTouchEnd = (event) => {
      if (!drag || drag.touchId == null) return;
      const touch = Array.from(event.changedTouches || [])
        .find((candidate) => candidate.identifier === drag.touchId);
      if (!touch) return;
      const completedDrag = drag;
      clearDrag();
      completeDrag(completedDrag, touch.clientX, touch.clientY);
    };
    el.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerup', onPointerUp, true);
    // UX: Escape must cancel native drag repair too, or mouseup recreates
    // the range after the shared select-family handler cancelled it.
    const cancelSelectionGesture = (event) => {
      if (!drag) return;
      event.detail.cancelled = true;
      clearDrag();
      window.cancelAnimationFrame(repairFrame);
    };
    window.addEventListener('survey-cancel-selection-gesture', cancelSelectionGesture);
    document.addEventListener('pointercancel', clearDrag, true);
    document.addEventListener('touchstart', onTouchStart, true);
    document.addEventListener('touchend', onTouchEnd, true);
    document.addEventListener('touchcancel', clearDrag, true);
    return () => {
      unguardDrag();
      window.cancelAnimationFrame(repairFrame);
      el.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('survey-cancel-selection-gesture', cancelSelectionGesture);
      document.removeEventListener('pointercancel', clearDrag, true);
      document.removeEventListener('touchstart', onTouchStart, true);
      document.removeEventListener('touchend', onTouchEnd, true);
      document.removeEventListener('touchcancel', clearDrag, true);
    };
  }, [interactive]);

  // A zoom changes only `--scale-factor`: every size and place in the layer
  // hangs on it. The layer stays and takes the new value. Built again, it took
  // the picked words with it: they were let go at the end of every zoom.
  const latestRef = useRef(null);
  latestRef.current = { pdf, pageNumber, scale, rotation };
  const carriedRef = useRef(null);
  useEffect(() => {
    let cancelled = false;
    let task = null;
    let idleId = null;
    // A built layer is kept when this page leaves and put back when it comes
    // back at the same size (utils/pdfjsTextLayerCache.js).
    const el = ref.current;
    const key = textLayerKey(pageNumber, scale, rotation);
    let built = null;
    const build = async () => {
      buildNowRef.current = null;
      if (!el || !pdf) return;
      try {
        // Reading the text runs on the pdf.js worker that also draws the
        // pages: while the viewer moves, the pages scrolling into view go
        // first (99-sheet set: they stayed white for seconds).
        const scroller = el.closest?.('[data-touch-pdf-surface]') || null;
        await whenViewerStill(scroller);
        if (cancelled || !ref.current) return;
        const page = await pdf.getPage(pageNumber);
        if (cancelled || !ref.current) return;
        // WebKit's ReadableStream lacks async iteration on some supported iOS
        // builds. pdf.js getTextContent() uses `for await`, so read the same
        // public stream through its widely supported reader API instead.
        const textContent = await readPdfjsTextContent(page);
        onTextAvailability?.(pageNumber, textContent);
        if (cancelled || !ref.current) return;
        const viewport = page.getViewport({ scale, rotation: page.rotate + rotation });
        // Laid out in a layer outside the page, then moved in whole. pdf.js
        // measures each run on a canvas that is in the page, so with the runs
        // going into the page too, every measure restyled the page first:
        // 14 s of a frozen page for 33 sheets (KAL-1002).
        const outside = el.cloneNode(false);
        // pdf.js positions glyphs using this CSS var; it must equal viewport.scale.
        outside.style.setProperty('--scale-factor', String(scale));
        // Fed a slice per task: measuring every glyph run of a page in one
        // task held the page (~1 s a page on a slow PC).
        // Slices wait while the viewer moves too: laying out a page's text
        // mid-scroll cost ~1 s of frames per 3 s of scrolling (36-sheet set).
        task = new pdfjsLib.TextLayer({
          textContentSource: textContentInSlices(textContent, { waitForStill: () => whenViewerStill(scroller) }),
          container: outside,
          viewport,
        });
        await task.render();
        if (cancelled || !ref.current) return;
        // The size, the turn and the variables pdf.js wrote on it.
        el.setAttribute('style', outside.getAttribute('style') || '');
        el.setAttribute('data-main-rotation', outside.getAttribute('data-main-rotation') || '0');
        el.replaceChildren(...outside.childNodes);
        if (!cancelled) built = textContent;
      } catch { /* cancelled or unsupported render — ignore */ }
    };
    const carried = carriedRef.current;
    carriedRef.current = null;
    const restored = !carried && el ? restoreTextLayer(pdf, key, el) : null;
    if (carried) {
      el.style.setProperty('--scale-factor', String(scale));
      built = carried;
    } else if (restored) {
      built = restored;
      onTextAvailability?.(pageNumber, restored);
    } else if (idleOnlyRef.current && typeof requestIdleCallback === 'function') {
      idleId = requestIdleCallback(() => { idleId = null; void build(); }, { timeout: 2000 });
      buildNowRef.current = () => {
        if (idleId == null) return;
        cancelIdleCallback(idleId);
        idleId = null;
        void build();
      };
    } else {
      void build();
    }
    return () => {
      cancelled = true;
      buildNowRef.current = null;
      if (idleId != null) cancelIdleCallback(idleId);
      try { task?.cancel?.(); } catch { /* noop */ }
      if (!built) return;
      const now = latestRef.current;
      if (now.scale !== scale && now.pdf === pdf && now.pageNumber === pageNumber && now.rotation === rotation) carriedRef.current = built;
      else keepTextLayer(pdf, key, el, built);
    };
  }, [pdf, pageNumber, scale, rotation, onTextAvailability]);

  return <div ref={ref} className={`pdfjsTextLayer${interactive ? ' is-interactive' : ''}${panHover ? ' is-pan-text' : ''}`} />;
}

// memo: the viewer re-renders every live-zoom frame; the text layer only
// depends on its own props (owner 2026-09-30: smooth pinch).
export default memo(PdfjsTextLayer);
