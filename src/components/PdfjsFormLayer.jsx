import { useEffect, useMemo, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  forgetEchoedFormValues, formControlValue, formValuesBackToFile, pdfFormFieldFileValue,
  shouldApplyPersistedFormValue, showFormControlValue, splitPickedRows,
} from './pdfjsFormLocalValueGuard.js';
import { autoMultilineFontSize, fitMultilineFontSize, getPdfjsFormTextSizing, listBoxFontSize, multilineFitSignature } from './pdfjsFormTextSizing.js';
import { planWidgetChrome } from './pdfjsFormWidgetChrome.js';
import { pdfFormFieldAccessibleName } from './pdfjsFormFieldName.js';
import { forwardClickToFormWidget } from '../utils/formWidgetPointerTargets.js';
import { getPdfWidgetVisualStyle } from '../utils/pdfAnnotationImporter.js';

/**
 * PdfjsFormLayer — interactive form-field (Widget) overlay for one page under
 * the owned pdf.js engine (Phase 37 cutover). Promoted from the prototype
 * SpikeFormLayer.
 *
 * Turns on pdf.js's own AnnotationLayer for the page's form WIDGETS only (text
 * fields, checkboxes, radio buttons, dropdowns), rendered as real interactive
 * HTML inputs that read each widget's appearance + current value. /ReadOnly
 * widgets are rendered disabled by pdf.js automatically. Markup annotations are
 * deliberately excluded (the app draws those itself), so we filter to Widget to
 * avoid double-rendering.
 *
 * Values are bound to the document's shared annotationStorage. The parent wires
 * onFieldChange/Focus/Blur to capture edits for persistence, and feeds saved
 * values back through `persistedValues` so reloaded widgets show what the user
 * last typed/ticked (see PDFViewer form-field persistence, Stage 4.3).
 *
 * Scaling/rotation match PdfjsViewerContainer: rendered at the committed `scale`
 * with the intrinsic /Rotate baked by pdf.js (user-rotation 0). The widgets ride
 * the host's live-zoom CSS transform during a gesture and re-render crisp on the
 * committed scale, exactly like the page canvas.
 */

/* STACKING CONTRACT (2026-09-15, corrected) — THE WIDGET LAYER PAINTS UNDER THE
   ANNOTATION OVERLAY, IN EVERY TOOL. PAINT ORDER AND HIT TEST ARE SEPARATE
   QUESTIONS AND ARE ANSWERED SEPARATELY.

   Intended UX (owner; reference behaviour Drawboard PDF):
     - A form field is fillable without hunting for a mode: one click toggles a
       checkbox or focuses a text field in Pan AND in every Select-family mode,
       with no tool change and no selection chrome.
     - The user's own markup is ALWAYS on top. A pen stroke, a text box or a
       shape drawn across a field stays fully visible and stays selectable —
       markup is what the user made, a widget is document content underneath it.

   Those two do not fight, because paint order is z-index and the hit test is
   pointer routing. This layer therefore sits at 12, BELOW the per-page SVG
   annotation overlay wrapper (zIndex 100 in PDFViewer.jsx, same stacking
   context), and the overlay hands a click back down instead:
   SVGAnnotationLayer's root pointerdown remembers a press that landed on blank
   SVG space over a live widget (utils/formWidgetPointerTargets.js), and on
   pointerup, if the gesture never moved, it forwards focus/toggle to the
   control. A gesture that DID move is a marquee or lasso and is left alone, so
   a rubber band started inside a field's box still selects.

   DO NOT "fix" a swallowed widget click by raising this number again. Briefly
   trying 101 (above the overlay) made every annotation drawn over a field
   invisible and unclickable and turned a marquee started inside a field into
   native text selection — guarded now by tests/formLayerAnnotationStacking.test.mjs.

   The number is fixed, never tool-dependent: a widget that swapped above and
   below markup as the armed tool changed would read as a rendering bug. */
const FORM_LAYER_Z_INDEX = 12;

const LINK_SERVICE_STUB = {
  externalLinkTarget: null, externalLinkRel: null, externalLinkEnabled: false,
  getDestinationHash: () => '#', getAnchorUrl: () => '#', addLinkAttributes: () => {},
  goToDestination: () => {}, goToPage: () => {}, navigateTo: () => {},
  isPageVisible: () => true, isPageCached: () => true,
  executeNamedAction: () => {}, executeSetOCGState: () => {},
};

let cssInjected = false;
function ensureFormLayerCss() {
  if (cssInjected || typeof document === 'undefined') return;
  cssInjected = true;
  const style = document.createElement('style');
  style.setAttribute('data-pdfjs-form-layer-css', '');
  style.textContent = `
    .pdfjsFormLayer {
      pointer-events: none;
      /* The page is white paper in dark mode too. Left dark, the browser draws
         an unpicked radio as a dark filled circle. */
      color-scheme: light;
      /* UX 2026-07-14 (zoom-scaling unification): pdf.js sizes widget text as
         calc(Xpx * var(--total-scale-factor)) but only consumes the variable —
         its own stylesheet (which defines it) is never imported here. Defining
         it from the --scale-factor this layer maintains is what stops those
         calc()s being invalid. Every CONTROL then pins it back to 1 (see the
         zoom contract below), so pdf.js's own sizes land in page units. */
      --total-scale-factor: var(--scale-factor, 1);
    }
    .pdfjsFormLayer section { position: absolute; pointer-events: auto; box-sizing: border-box; }
    /* A page the file itself turns (/Rotate): pdf.js places every field on the
       unturned page and leaves the turning to these rules of its own
       stylesheet, which is never imported here. A field with its own turn
       (/MK /R) carries the same attribute on its section. */
    .pdfjsFormLayer, .pdfjsFormLayer section { transform-origin: 0 0; }
    .pdfjsFormLayer[data-main-rotation="90"], .pdfjsFormLayer section[data-main-rotation="90"] { transform: rotate(90deg) translateY(-100%); }
    .pdfjsFormLayer[data-main-rotation="180"], .pdfjsFormLayer section[data-main-rotation="180"] { transform: rotate(180deg) translate(-100%, -100%); }
    .pdfjsFormLayer[data-main-rotation="270"], .pdfjsFormLayer section[data-main-rotation="270"] { transform: rotate(270deg) translateX(-100%); }
    .pdfjsFormLayer[data-interactive="false"] section { pointer-events: none; }

    /* ZOOM CONTRACT (2026-09-15, round 2) — THE CONTROL IS LAID OUT IN PAGE
       UNITS AND MAPPED ONTO THE PAGE BY ONE UNIFORM TRANSFORM.

       Round 1 multiplied every length by --total-scale-factor, which is the
       right number carried by the wrong mechanism: a used CSS length is
       resolved and snapped by the layout engine at the CURRENT zoom, so
       border widths quantised to whole device pixels (a 1-page-unit outline
       painted 0.5 CSS px from 48% through 94%, a 1.9x spread in painted width
       per page unit across the ladder) and the browser re-wrapped every
       multiline value at every scale (settled sizes drifting 16.5 vs 17, and
       up to 1.5 s of visible overflow after a step while a refit landed).

       Laying the control out at its PAGE box and scaling it with
       transform: scale(--scale-factor) moves the zoom AFTER layout, which is
       exactly what the SVG viewBox does for every other annotation kind: the
       browser wraps, measures and snaps once, in page units, and the zoom only
       rasterises the result. --total-scale-factor is pinned to 1 inside the
       control so pdf.js's own calc(Npx * var(--total-scale-factor)) writes
       (font-size, --comb-width) land in page units too, instead of being
       scaled twice. Nothing in here may reintroduce a zoom-dependent length. */
    /* The box is the paper's own: a drag on the corner grip pulled it off its outline. */
    .pdfjsFormLayer .textWidgetAnnotation textarea { resize: none; }
    .pdfjsFormLayer .textWidgetAnnotation input, .pdfjsFormLayer .textWidgetAnnotation textarea,
    .pdfjsFormLayer .choiceWidgetAnnotation select, .pdfjsFormLayer .buttonWidgetAnnotation input {
      --total-scale-factor: 1;
      position: absolute; left: 0; top: 0;
      width: calc(var(--pdf-widget-page-w, 0) * 1px);
      height: calc(var(--pdf-widget-page-h, 0) * 1px);
      transform: scale(var(--scale-factor, 1));
      transform-origin: 0 0;
      box-sizing: border-box; margin: 0; font: inherit;
      /* UX 2026-09-15 (owner: "when I zoom out, the content within checkboxes
         and text input fields does not stay aligned within the checkboxes or
         text input fields"): a form control is an INLINE-BLOCK replaced box by
         default, so it sits on its section's text baseline, and that strut is a
         fixed CSS px whatever the zoom is — so as the widget box shrank below
         it the control was pushed further and further down inside its own box
         (measured at 57%: the text field's control sat 7.1px low in an 11.3px
         box). Out-of-flow + block removes the inline formatting context
         entirely. */
      display: block;
      /* Page units: the gutter is the widget's own outline inset plus the
         2-unit text inset pdf.js itself assumes (AnnotationLayer BORDER_SIZE). */
      padding: calc(var(--pdf-widget-inset, 0) * 1px) calc((var(--pdf-widget-inset, 0) + 2) * 1px);
      background: rgba(60,130,255,0.06);
      /* The outline is SVG geometry in pdfWidgetChrome below. A CSS border here
         is the defect: Chromium floors it to whole device pixels. */
      border: 0;
      color: #111;
    }
    /* A field the file locks is not one to type in. */
    .pdfjsFormLayer section > :is(input, textarea, select):disabled { background: none; cursor: default; }
    /* One letter to a box. The control runs one box past its field, cut off
       there, so the gap after the last letter never scrolls the first ones out. */
    .pdfjsFormLayer .textWidgetAnnotation input.comb {
      width: calc(var(--pdf-widget-page-w, 0) * 1px + var(--comb-width));
      clip-path: inset(0 var(--comb-width) 0 0);
      font-family: monospace;
      letter-spacing: calc(var(--comb-width) - 1ch);
      padding-left: calc((var(--comb-width) - 1ch) / 2);
      padding-right: 0;
    }
    .pdfjsFormLayer .buttonWidgetAnnotation.checkBox input {
      appearance: none; -webkit-appearance: none;
      background-color: var(--pdf-widget-background, #fff) !important;
      /* The tick is SVG geometry too — a background image was sized as 82% of a
         padding box that the quantised borders were eating into, so the glyph
         swung 13–31% relative to the page across the ladder. */
      background-image: none !important;
      border: 0 !important;
      border-radius: 0;
      padding: 0;
    }
    /* Round, as in the PDF: the browser's own radio stood inside the field's square outline. */
    .pdfjsFormLayer .buttonWidgetAnnotation.radioButton input {
      appearance: none; -webkit-appearance: none;
      background: var(--pdf-widget-background, #fff) !important;
      border: 0 !important;
      border-radius: 50%;
      padding: 0;
    }

    /* One page-unit SVG per widget: the viewBox IS the widget's page box, so
       every stroke inside it holds its page ratio at any zoom and any device
       pixel ratio, exactly like SVGAnnotationLayer. */
    .pdfjsFormLayer .pdfWidgetChrome {
      position: absolute; left: 0; top: 0; width: 100%; height: 100%;
      pointer-events: none; overflow: visible;
    }
    /* #2221: a typing field takes no ring on its own (styles.css: a click
       must never draw one), so a keyboard user reaching a PDF text field saw
       only its thin blue edge. While focus moves by keyboard
       (focusRingSource.js), the field's section draws the same 2px ring as
       the checkbox beside it. On the section, not the control: the control is
       scaled by the zoom transform, which would thin the ring when zoomed out.
       #2387: a form field sits on the page's paper, not on the dark chrome,
       and the app's light grey ring measured 1.5:1 on white. On a PDF control
       the ring is two-tone: a dark 2px line (reads on white) inside a white
       edge (reads on a dark page), both fixed, as paper has no dark mode. It
       hugs the field, so it never covers the label over it. Every control's ring sits on its section,
       so it stays 2px wide when the page is zoomed out. */
    .pdfjsFormLayer section > :is(input[type='checkbox'], input[type='radio'], select):focus-visible {
      outline: none !important;
      box-shadow: none !important;
    }
    html[data-focus-ring='keyboard'] .pdfjsFormLayer section:has(> :is(input, textarea, select):focus-visible) {
      outline: 2px solid #131315;
      outline-offset: 0;
      box-shadow: 0 0 0 4px #fff;
    }
    /* A finger is wider than a 7px tick box on a phone at page fit. The room
       round a box lies under every field, so it never takes a neighbour's tap. */
    @media (pointer: coarse) {
      .pdfjsFormLayer { isolation: isolate; }
      .pdfjsFormLayer section::before { content: ''; position: absolute; z-index: -1; inset: -4px 0; }
      .pdfjsFormLayer .buttonWidgetAnnotation::before { inset: -6px; }
    }
    .pdfjsFormLayer .pdfWidgetTick { display: none; }
    .pdfjsFormLayer input:checked ~ .pdfWidgetChrome .pdfWidgetTick { display: block; }
  `;
  document.head.appendChild(style);
}

// Reflect persisted form values onto the freshly built (or late-updated) inputs.
// Covers checkbox/radio booleans + any field the annotationStorage seed didn't
// drive, and never touches the element the user is actively editing.
function applyPersistedToInputs(div, seed, localDirtyValues) {
  if (!div || !Array.isArray(seed) || seed.length === 0) return;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  const elByFieldId = new Map();
  div.querySelectorAll('section[data-annotation-id]').forEach((section) => {
    const id = section.getAttribute('data-annotation-id');
    const el = section.querySelector('input, textarea, select');
    if (id && el) elByFieldId.set(id, el);
  });
  for (const pv of seed) {
    if (!pv || pv.fieldId == null) continue;
    if (!shouldApplyPersistedFormValue(localDirtyValues, pv.fieldId, pv.value)) continue;
    const el = elByFieldId.get(String(pv.fieldId));
    if (!el) continue;
    if (el.type === 'checkbox' || el.type === 'radio') {
      const want = !!pv.value;
      if (el.checked !== want) el.checked = want;
    } else {
      // Only typing is held back: a drop-down just picked keeps the focus, and
      // Undo must still show there.
      if (el === active && el.tagName !== 'SELECT') continue;
      showFormControlValue(el, pv.value);
    }
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
// The field chrome the app draws itself, in page units, for every widget the
// PDF did not give its own /MK border (text fields, dropdowns).
const FIELD_OUTLINE_PAGE_UNITS = 1;
const FIELD_OUTLINE_COLOR = 'rgba(60,130,255,0.55)';
const TICK_COLOR = '#000';

const percentOf = (declared, total) => {
  const raw = String(declared || '').trim();
  if (!raw.endsWith('%')) return NaN;
  const pct = parseFloat(raw);
  if (!Number.isFinite(pct) || !Number.isFinite(total)) return NaN;
  return (pct / 100) * total;
};

// Give every widget its page box and its page-unit chrome.
//
// WHY THE PAGE BOX COMES FROM pdf.js's OWN PERCENTAGE: pdf.js positions and
// sizes each <section> as a percentage of the layer, and the layer is the page
// host. `pct% x pageWidthPoints` is therefore the widget's exact page box, and
// `box x --scale-factor` is exactly the section's CSS size at every zoom — with
// no measurement, so no rounding creeps in as the reader zooms.
//
// WHY THE OUTLINES MOVE TO SVG: pdf.js writes the PDF's /BS width as a fixed
// `${data.borderStyle.width}px` inline style on the <section> and never
// revisits it, and round 1's fix (rewriting it as `width * scale` px on every
// resize) still went through a CSS border, which Chromium floors to whole
// device pixels — 0.5 CSS px for everything from 48% to 94% at dpr 2. As SVG
// geometry inside a page-unit viewBox the same outline holds its page ratio at
// every zoom and every dpr. Zeroing the CSS border also removes the border-box
// inset that used to walk the control's left edge 0.2% of the page width.
function installWidgetChrome(div, pageWidthPoints, pageHeightPoints, widgetMetaById) {
  div.querySelectorAll('section[data-annotation-id]').forEach((section) => {
    const meta = widgetMetaById.get(section.getAttribute('data-annotation-id')) || {};
    // The widget's own PDF rect is the backstop for the one case pdf.js leaves
    // the percentages unset (a widget with no /Rect). Without a page box the
    // control's page-unit width would resolve to 0 and the field would vanish,
    // so never leave it unset.
    const rectW = Array.isArray(meta.rect) ? Math.abs(Number(meta.rect[2]) - Number(meta.rect[0])) : NaN;
    const rectH = Array.isArray(meta.rect) ? Math.abs(Number(meta.rect[3]) - Number(meta.rect[1])) : NaN;
    const declaredW = percentOf(section.style.width, pageWidthPoints);
    const declaredH = percentOf(section.style.height, pageHeightPoints);
    const pageWidth = declaredW > 0 ? declaredW : rectW;
    const pageHeight = declaredH > 0 ? declaredH : rectH;
    if (!(pageWidth > 0) || !(pageHeight > 0)) return;

    const control = section.querySelector('input, textarea, select');
    const isRadio = control?.type === 'radio';
    const isCheckbox = control?.type === 'checkbox';

    const declaredContainer = parseFloat(section.style.borderWidth);
    const containerBorder = Number.isFinite(declaredContainer) && declaredContainer > 0 ? declaredContainer : 0;
    const containerColor = section.style.borderColor || '#000';
    // pdf.js expresses the PDF's /BS /S as CSS: 'dashed' for /D, and for /U
    // (underline) it sets ONLY borderBottomStyle, so only the bottom edge
    // painted. Carry both through, or an underlined widget would gain three
    // edges it never had.
    const containerDashed = section.style.borderStyle === 'dashed';
    const containerUnderline = !section.style.borderStyle && section.style.borderBottomStyle === 'solid';
    if (containerBorder > 0) section.style.borderWidth = '0px';

    let controlBorder = 0;
    let controlColor = FIELD_OUTLINE_COLOR;
    if (isCheckbox && meta.visualStyle) {
      // The section's outline is this same border: drawn twice, it was twice as thick as in the PDF.
      controlBorder = containerBorder > 0 ? 0 : Math.max(0, Number(meta.visualStyle.borderWidth) || 0);
      controlColor = meta.visualStyle.borderColor || '#000';
    } else if (isRadio) {
      if (meta.background) control.style.setProperty('--pdf-widget-background', meta.background);
      if (!containerBorder) controlBorder = FIELD_OUTLINE_PAGE_UNITS;
    } else if (control && !meta.readOnly) {
      // Blue says "type here". A field the file locks keeps the file's own border only.
      controlBorder = FIELD_OUTLINE_PAGE_UNITS;
    }

    const plan = planWidgetChrome({
      pageWidth, pageHeight, containerBorder, controlBorder, tick: isCheckbox,
    });
    if (!plan) return;

    section.style.setProperty('--pdf-widget-page-w', String(pageWidth));
    section.style.setProperty('--pdf-widget-page-h', String(pageHeight));
    section.style.setProperty('--pdf-widget-inset', String(plan.inset));
    // Read by the zoom-lock probes so a live measurement can normalise a
    // painted extent against the widget's page box without re-deriving it.
    section.dataset.pdfWidgetPageWidth = String(pageWidth);
    section.dataset.pdfWidgetPageHeight = String(pageHeight);

    if (plan.outlines.length === 0 && !plan.tick) return;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'pdfWidgetChrome');
    svg.setAttribute('viewBox', plan.viewBox);
    // The section's aspect ratio is this viewBox's by construction, so 'none'
    // only removes a sub-pixel letterbox; it never stretches the strokes.
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (const outline of plan.outlines) {
      const isContainer = outline.kind === 'container';
      const underline = isContainer && containerUnderline;
      const round = isRadio && !underline;
      const rect = document.createElementNS(SVG_NS, underline ? 'line' : round ? 'ellipse' : 'rect');
      if (underline) {
        const y = pageHeight - outline.strokeWidth / 2;
        rect.setAttribute('x1', '0'); rect.setAttribute('x2', String(pageWidth));
        rect.setAttribute('y1', String(y)); rect.setAttribute('y2', String(y));
      } else if (round) {
        rect.setAttribute('cx', String(pageWidth / 2));
        rect.setAttribute('cy', String(pageHeight / 2));
        rect.setAttribute('rx', String(outline.width / 2));
        rect.setAttribute('ry', String(outline.height / 2));
      } else {
        rect.setAttribute('x', String(outline.x));
        rect.setAttribute('y', String(outline.y));
        rect.setAttribute('width', String(outline.width));
        rect.setAttribute('height', String(outline.height));
      }
      if (isContainer && containerDashed) {
        rect.setAttribute('stroke-dasharray', `${3 * outline.strokeWidth} ${2 * outline.strokeWidth}`);
      }
      rect.setAttribute('fill', 'none');
      rect.setAttribute('stroke', isContainer ? containerColor : controlColor);
      rect.setAttribute('stroke-width', String(outline.strokeWidth));
      rect.setAttribute('data-pdf-widget-outline', outline.kind);
      svg.appendChild(rect);
    }
    // One box to a letter, as the PDF asks (a job number, a date).
    if (meta.comb && containerBorder > 0) {
      for (let cell = 1; cell < meta.comb; cell += 1) {
        const x = String((pageWidth * cell) / meta.comb);
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', x); line.setAttribute('x2', x);
        line.setAttribute('y1', '0'); line.setAttribute('y2', String(pageHeight));
        line.setAttribute('stroke', containerColor);
        line.setAttribute('stroke-width', String(containerBorder));
        line.setAttribute('data-pdf-widget-comb', String(cell));
        svg.appendChild(line);
      }
    }
    if (isRadio) {
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('class', 'pdfWidgetTick');
      dot.setAttribute('cx', String(pageWidth / 2));
      dot.setAttribute('cy', String(pageHeight / 2));
      dot.setAttribute('r', String(Math.min(pageWidth, pageHeight) * 0.25));
      dot.setAttribute('fill', TICK_COLOR);
      dot.setAttribute('data-pdf-widget-tick', 'true');
      svg.appendChild(dot);
    }
    if (plan.tick) {
      const tick = document.createElementNS(SVG_NS, 'polyline');
      tick.setAttribute('class', 'pdfWidgetTick');
      tick.setAttribute('points', plan.tick.pointsAttr);
      tick.setAttribute('fill', 'none');
      tick.setAttribute('stroke', TICK_COLOR);
      tick.setAttribute('stroke-width', String(plan.tick.strokeWidth));
      tick.setAttribute('stroke-linecap', 'round');
      tick.setAttribute('stroke-linejoin', 'round');
      tick.setAttribute('data-pdf-widget-tick', 'true');
      svg.appendChild(tick);
    }
    // Appended AFTER the control so `input:checked ~ .pdfWidgetChrome` can show
    // the tick with no JavaScript, and so the chrome paints over the control's
    // own background.
    section.appendChild(svg);
  });
}

// Fit every auto-fitting multiline widget's value inside its own box — ONCE,
// in page units.
//
// ZOOM CONTRACT (2026-09-15, round 2): this is not a per-zoom operation. The
// control is laid out at its page box and scaled by a transform, so
// scrollHeight/clientHeight (layout values, which transforms do not touch) are
// page units, the browser wraps the value exactly once, and the answer is the
// same number at 24% as at 447%. `multilineFitSignature` states what the answer
// may depend on — the page box, the starting size and the text — and a zoom
// changes none of them, so a zoom step does literally nothing here: no
// re-measure, no re-wrap, and no window in which the value overflows its box
// while a deferred refit lands. (v1 fitted once at mount at whatever zoom the
// field mounted at and clipped everywhere else; v2 refitted inside a
// requestAnimationFrame on every scale change, which left the value overflowing
// for up to 1.5 s after a step and let the browser re-wrap at each scale.)
function refitMultilineWidgets(targets) {
  if (!Array.isArray(targets) || targets.length === 0) return;
  for (const target of targets) {
    const el = target?.el;
    if (!el || !el.isConnected) continue;
    const signature = multilineFitSignature({
      pageWidth: target.pageWidth,
      pageHeight: target.pageHeight,
      startFontSize: target.startFontSize,
      value: el.value,
    });
    if (signature === target.signature) continue;
    // An auto-sized field starts from the lines it holds NOW, not from those it
    // held in the file: an empty notes field started at one huge line.
    const startFontSize = target.autoSized
      ? autoMultilineFontSize(target.pageHeight, el.value)
      : target.startFontSize;
    const fitted = fitMultilineFontSize({
      startFontSize,
      maxSteps: 200,
      measure: (fontSize) => {
        el.style.fontSize = `${fontSize}px`;
        return { scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      },
    });
    el.style.fontSize = `${fitted}px`;
    el.dataset.pdfWidgetFittedFontSize = String(fitted);
    target.signature = signature;
  }
}

export default function PdfjsFormLayer({
  pdf,
  pageNumber,
  scale = 1,
  interactive = true,
  // False for someone who may only look, or on a locked document: what they
  // typed would show here and never be saved. The fields show, locked.
  canFill = true,
  persistedValues,
  onFieldChange,
  onFieldFocus,
  onFieldBlur,
}) {
  const ref = useRef(null);
  // Keep the latest callbacks reachable from DOM listeners without re-rendering the layer.
  const cbRef = useRef({ onFieldChange, onFieldFocus, onFieldBlur });
  cbRef.current = { onFieldChange, onFieldFocus, onFieldBlur };
  // Latest persisted values reachable from the render effect WITHOUT adding them
  // to its deps — so a value edit never rebuilds the layer DOM (which would
  // detach listeners and drop the caret). A separate sync effect handles values
  // that arrive after mount (reload hydration / a collaborator's edit).
  const persistedRef = useRef(persistedValues);
  persistedRef.current = persistedValues;
  // A blur-save from one field can re-render persistedValues while another
  // field's newer edit is still inside the 400ms save debounce. Keep that
  // newer DOM value authoritative until the parent echoes it back; otherwise
  // the stale cross-field snapshot visibly flips a checkbox/text value back.
  const localDirtyValuesRef = useRef(new Map());
  // The saved values this layer last showed, and each field's own value in the
  // file: Undo takes a saved value away, and the field goes back to the file's.
  const shownSeedRef = useRef(new Map());
  const fileValuesRef = useRef(new Map());
  const multilineFitTargetsRef = useRef([]);
  const persistedSignature = useMemo(
    () => (Array.isArray(persistedValues)
      ? persistedValues.map((v) => `${v?.fieldId}=${v?.value}`).join('|')
      : ''),
    [persistedValues],
  );
  // Latest committed scale, used only as the initial render hint (the authority
  // for sizing is the ResizeObserver in the render effect, which measures the
  // page host). pdf.js sizes this whole layer as
  // `round(var(--scale-factor) * pagePoints)` and positions every widget as a
  // percentage of it, so ZOOM IS HANDLED BY UPDATING THE CSS VARIABLE ALONE —
  // never by tearing down + rebuilding the inputs, which would drop focus,
  // flicker, and lose in-flight edits during a pinch.
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  useEffect(() => { ensureFormLayerCss(); }, []);

  useEffect(() => {
    let cancelled = false;
    const div = ref.current;
    if (!div || !pdf || !pageNumber) return undefined;
    div.removeAttribute('data-persistence-ready');
    const detachers = [];

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled || !ref.current) return;
        const all = await page.getAnnotations({ intent: 'display' });
        if (cancelled || !ref.current) return;
        const widgets = all.filter((a) => a.subtype === 'Widget')
          .map((widget) => (canFill ? widget : { ...widget, readOnly: true }));
        div.innerHTML = '';
        if (!widgets.length) return;
        const widgetMetaById = new Map();
        for (const w of widgets) {
          widgetMetaById.set(w.id, {
            fieldName: w.fieldName ?? null,
            fieldType: w.fieldType ?? null,
            accessibleName: pdfFormFieldAccessibleName(w),
            fileValue: pdfFormFieldFileValue(w),
            radioGroup: w.radioButton ? w.fieldName : null,
            rect: Array.isArray(w.rect) ? w.rect : null,
            visualStyle: getPdfWidgetVisualStyle(w),
            background: w.backgroundColor ? `rgb(${[...w.backgroundColor].join(',')})` : null,
            textSizing: getPdfjsFormTextSizing(w),
            listFontSize: listBoxFontSize(w),
            manyRows: w.multiSelect === true,
            readOnly: w.readOnly === true,
            comb: w.comb === true && Number(w.maxLen) > 0 ? Number(w.maxLen) : 0,
          });
        }
        fileValuesRef.current = new Map([...widgetMetaById].map(([id, meta]) => [
          String(id), { value: meta.fileValue, group: meta.radioGroup },
        ]));
        const viewport = page.getViewport({ scale: scaleRef.current, rotation: page.rotate });
        div.style.setProperty('--scale-factor', String(scaleRef.current));

        // Seed saved values into the shared annotationStorage BEFORE render so
        // reloaded text widgets paint their persisted value rather than blank.
        const seedNow = Array.isArray(persistedRef.current) ? persistedRef.current : [];
        for (const pv of seedNow) {
          if (pv && pv.fieldId != null) {
            const value = widgetMetaById.get(String(pv.fieldId))?.manyRows ? splitPickedRows(pv.value) : pv.value;
            try { pdf.annotationStorage.setValue(String(pv.fieldId), { value }); } catch { /* ignore */ }
          }
        }

        const layer = new pdfjsLib.AnnotationLayer({ div, page, viewport });
        await layer.render({
          annotations: widgets,
          linkService: LINK_SERVICE_STUB,
          downloadManager: null,
          renderForms: true,
          annotationStorage: pdf.annotationStorage,
          imageResourcesPath: '',
          enableScripting: false,
          hasJSActions: false,
        });
        if (cancelled || !ref.current) return;

        // Page geometry for the whole layer. pdf.js's section percentages are
        // relative to the UNTURNED page (`rawDims`), so that is what turns them
        // into each widget's page box, and the size of this layer before its
        // turn. The host is the page as shown, so the measured scale below is
        // derived from the turned width.
        const baseViewport = page.getViewport({ scale: 1, rotation: page.rotate });
        const { pageWidth: pageWidthPoints, pageHeight: pageHeightPoints } = baseViewport.rawDims;
        const shownWidthPoints = baseViewport.width;
        // Only a sideways page needs a size of its own: the rest fill the host.
        if (baseViewport.rotation % 180 !== 0) {
          div.style.width = `calc(var(--scale-factor, 1) * ${pageWidthPoints}px)`;
          div.style.height = `calc(var(--scale-factor, 1) * ${pageHeightPoints}px)`;
        }

        // Page-unit box + page-unit SVG chrome for every widget. Runs BEFORE
        // anything measures a control, because it is what gives the control its
        // layout size.
        installWidgetChrome(div, pageWidthPoints, pageHeightPoints, widgetMetaById);

        // Wire interaction events for persistence. Values themselves live in
        // pdf.annotationStorage (pdf.js mirrors edits there automatically); these
        // listeners drive emit timing + focus state. The stable field key is the
        // widget id pdf.js stamps on each rendered section. We enrich the payload
        // with field name/type + PDF-space rect so the parent can build the
        // persisted carrier object and its bounds.
        const multilineFitTargets = [];
        multilineFitTargetsRef.current = multilineFitTargets;
        // A tap in the room round a small field (the ::before above) is the field's.
        const onRoomTap = (event) => {
          if (event.target?.matches?.('section[data-annotation-id]')) forwardClickToFormWidget(event.target);
        };
        div.addEventListener('click', onRoomTap);
        detachers.push(() => div.removeEventListener('click', onRoomTap));
        const inputs = div.querySelectorAll('input, textarea, select');
        inputs.forEach((el) => {
          const section = el.closest('section');
          const fieldId = section?.getAttribute('data-annotation-id') || el.id || null;
          const meta = widgetMetaById.get(fieldId) || {};
          // #2221: pdf.js gives the control no name of its own (the /TU goes
          // on the section's title only), so a screen reader said nothing.
          if (meta.accessibleName && !el.hasAttribute('aria-label')) {
            el.setAttribute('aria-label', meta.accessibleName);
          }
          if (meta.textSizing && el.tagName === 'TEXTAREA') {
            const startFontSize = meta.textSizing.fontSize;
            // PAGE UNITS, no calc: the control is laid out at its page box and
            // scaled by one transform, so a bare px here IS a page unit and the
            // glyph size per page unit is the same number at every zoom.
            el.style.fontSize = `${startFontSize}px`;
            // UX: a multi-line value must be fully visible in its box. The /DA
            // size (or the auto-size from the line count) is the starting
            // point, but a long line can wrap at that size and push the last
            // line out of view (E2E: "Third line" clipped while the file's own
            // stored picture fit). Shrink until the wrapped text fits — that is
            // what the stored appearance already shows in other viewers.
            multilineFitTargets.push({
              el,
              autoSized: meta.textSizing.autoSized,
              startFontSize,
              pageWidth: Number(section?.dataset.pdfWidgetPageWidth) || 0,
              pageHeight: Number(section?.dataset.pdfWidgetPageHeight) || 0,
              signature: null,
            });
          }
          // pdf.js sizes the rows of a drop-down but not those of a list box:
          // they came out at the browser's 16 px beside 10 pt fields.
          if (meta.listFontSize && el.tagName === 'SELECT') el.style.fontSize = `${meta.listFontSize}px`;
          if (meta.visualStyle && el.type === 'checkbox') {
            el.style.setProperty('--pdf-widget-background', meta.visualStyle.backgroundColor);
            // The outline and the tick are SVG now (installWidgetChrome); this
            // stays for the DOM-level E2E/diagnostic probes that read the
            // declared page-unit width straight off the control.
            el.dataset.pdfWidgetBorderWidth = String(meta.visualStyle.borderWidth);
            el.checked = meta.visualStyle.checked;
          }
          const readValue = () => {
            if (el.type === 'checkbox' || el.type === 'radio') return el.checked;
            return formControlValue(el);
          };
          const emit = (value) => ({
            fieldId,
            value,
            fieldName: meta.fieldName ?? null,
            fieldType: meta.fieldType ?? null,
            rect: meta.rect ?? null,
            element: el,
          });
          const recordLocalValue = () => {
            const value = readValue();
            if (fieldId != null) localDirtyValuesRef.current.set(String(fieldId), value);
            return value;
          };
          // Only a field that was changed is saved when it loses the caret:
          // clicking in and out used to add an empty step to Undo.
          let changedHere = false;
          const onInput = () => {
            changedHere = true;
            refitMultilineWidgets(multilineFitTargets);
            const value = recordLocalValue();
            cbRef.current.onFieldChange?.(emit(value));
          };
          const onChange = () => {
            changedHere = true;
            // React can echo the input event's persisted snapshot before the
            // browser dispatches checkbox change. Reuse the value captured by
            // input so that intermediate render cannot flip the DOM back.
            const key = fieldId == null ? null : String(fieldId);
            const value = key != null && localDirtyValuesRef.current.has(key)
              ? localDirtyValuesRef.current.get(key)
              : recordLocalValue();
            if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!value;
            cbRef.current.onFieldChange?.(emit(value));
          };
          const onFocus = () => cbRef.current.onFieldFocus?.({ fieldId, element: el });
          const onBlur = () => {
            if (!changedHere) return;
            changedHere = false;
            cbRef.current.onFieldBlur?.(emit(readValue()));
          };
          el.addEventListener('input', onInput);
          el.addEventListener('change', onChange);
          el.addEventListener('focus', onFocus);
          el.addEventListener('blur', onBlur);
          detachers.push(() => {
            el.removeEventListener('input', onInput);
            el.removeEventListener('change', onChange);
            el.removeEventListener('focus', onFocus);
            el.removeEventListener('blur', onBlur);
          });
        });

        // Post-render: paint persisted values onto the live inputs (covers
        // checkbox/radio + any field the storage seed didn't drive). Reload has
        // nothing focused, so saved values show immediately.
        applyPersistedToInputs(div, seedNow, localDirtyValuesRef.current);
        div.setAttribute('data-persistence-ready', 'true');

        // Lock the field layer to the ACTUAL page geometry, not the React scale
        // prop. On wheel/pinch zoom the engine resizes the page host but does NOT
        // update that prop (the heavy zoom-change handler is gated off under
        // pdf.js), which left the fields at the old size and offset from the page
        // — the "stops working after zoom" symptom. pdf.js sizes this layer as
        // round(--scale-factor * pagePoints); the parent overlay host always
        // tracks the page, so derive --scale-factor from the host's measured
        // width and recompute on every resize (button, wheel, pinch, window).
        // Inputs are never rebuilt, so focus/caret/in-flight edits survive zoom.
        const host = div.parentElement;
        const syncScaleFactor = () => {
          const w = host ? host.offsetWidth : 0;
          if (w > 0 && shownWidthPoints > 0) {
            const measuredScale = w / shownWidthPoints;
            // ONE number carries the zoom for this whole layer: pdf.js's
            // percentage geometry rides it, and every control's transform reads
            // it. Nothing else in the layer may look at the scale.
            div.style.setProperty('--scale-factor', String(measuredScale));
            // SYNCHRONOUS, and a no-op unless a widget's PAGE box actually
            // changed. The fit is zoom-invariant (see refitMultilineWidgets), so
            // a zoom step must not leave the value overflowing for even one
            // frame — which is precisely what the requestAnimationFrame this
            // replaced did: measured up to 1.5 s of overflow after a step.
            refitMultilineWidgets(multilineFitTargets);
          }
        };
        syncScaleFactor();
        if (host && typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(syncScaleFactor);
          ro.observe(host);
          detachers.push(() => { try { ro.disconnect(); } catch { /* noop */ } });
        }
      } catch { /* unsupported field, mid-unmount, etc. — never throw out of an overlay */ }
    })();

    return () => {
      cancelled = true;
      div.removeAttribute('data-persistence-ready');
      detachers.forEach((fn) => { try { fn(); } catch { /* noop */ } });
    };
    // NOTE: `scale` is deliberately NOT a dependency — zoom is ridden by the
    // ResizeObserver above (it only updates --scale-factor from the measured page
    // host). Rebuilding here on every zoom step is what made typing unreliable
    // after zooming, and the prop doesn't even update on wheel/pinch zoom.
  }, [pdf, pageNumber, canFill]); // eslint-disable-line react-hooks/exhaustive-deps

  // Late-hydration + collaborator sync: when persisted values change after the
  // layer has rendered, push them into annotationStorage AND the live inputs in
  // place — WITHOUT rebuilding the layer (which would drop the caret). The
  // focused element is skipped so active typing is never clobbered.
  useEffect(() => {
    const div = ref.current;
    if (!div || !pdf) return undefined;
    const saved = (Array.isArray(persistedValues) ? persistedValues : []).filter((pv) => pv?.fieldId != null);
    const shown = shownSeedRef.current;
    shownSeedRef.current = new Map(saved.map((pv) => [String(pv.fieldId), pv.value]));
    forgetEchoedFormValues(localDirtyValuesRef.current, shown);
    const seed = [...formValuesBackToFile(shown, shownSeedRef.current, fileValuesRef.current), ...saved];
    if (seed.length === 0) return undefined;
    for (const pv of seed) {
      if (pv && pv.fieldId != null) {
        try { pdf.annotationStorage.setValue(String(pv.fieldId), { value: pv.value }); } catch { /* ignore */ }
      }
    }
    applyPersistedToInputs(div, seed, localDirtyValuesRef.current);
    refitMultilineWidgets(multilineFitTargetsRef.current);
    return undefined;
    // persistedValues is read fresh whenever its signature changes.
  }, [pdf, pageNumber, persistedSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={ref}
      className="pdfjsFormLayer annotationLayer"
      data-pdfjs-form-layer={pageNumber}
      data-interactive={interactive ? 'true' : 'false'}
      style={{ position: 'absolute', inset: 0, zIndex: FORM_LAYER_Z_INDEX }}
    />
  );
}
