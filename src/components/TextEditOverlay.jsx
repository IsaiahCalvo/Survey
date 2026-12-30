/**
 * TextEditOverlay — same-surface text editing for textboxes and callout text.
 *
 * Replaces FabricEditCanvas for editType 'text'. The old model kept an
 * invisible Fabric.js textbox (canvas-measured caret) over SVG-painted glyphs
 * (CSS-measured layout); the two engines could never agree on wrap points and
 * per-line steps, so the caret drifted from the letters. Here the caret and
 * the glyphs live in ONE contentEditable div styled by the exact same style
 * contract the SVG view renderers use (buildPlainTextContentStyle /
 * buildCalloutTextContentStyle from svgAnnotationRenderers.jsx), so they can
 * never disagree — this is how PDF tools with native-feeling text editing do
 * it (same-surface editing).
 *
 * While mounted:
 *  - the SVG hides the edited annotation's glyphs (hideText) but keeps
 *    painting its border/background from the liveBounds broadcast;
 *  - this overlay is the visible text surface; per-input it re-measures
 *    content height and broadcasts the same liveBounds payload
 *    FabricEditCanvas emitted (onLiveTextGrow) so the SVG box + callout
 *    leader line track growth;
 *  - it publishes the same {api, state} bridge to onRichTextEditorChange the
 *    AppShell formatting sub-row binds to.
 *
 * Commit JSON parity lives in src/utils/textEditCommit.js.
 *
 * Positioning: a wrapper fills the page overlay host (inset 0); inside it a
 * page-space div sized pageWidth×pageHeight carries transform:scale(sx, sy)
 * (container-aware: measured from the host's real offset size, per the
 * CLAUDE.md canvas-sizing rule — never pageSize×reportedZoom). Children are
 * laid out in raw page units, so CSS text layout happens at the SAME units
 * and scale the SVG foreignObject uses — pixel-identical wrap and line step.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { isTextColorValue } from '../utils/textColorOpacity';
import {
  buildPlainTextContentStyle,
  wordsOnPaper,
  buildCalloutTextContentStyle,
} from '../utils/svgAnnotationRenderers.jsx';
import {
  TEXT_PADDING,
  buildNewTextCommitJSON,
  buildExistingTextCommitJSON,
  shouldAutoFitExistingText,
  clampNewTextBoxToPage,
  textBoxTopOnPage,
} from '../utils/textEditCommit.js';
import { readTextboxAutoFit } from '../utils/annotationPreferences.js';
import { isFeatureOn } from '../featureFlags';
import { textWrapsWords } from '../utils/textWrapMode.js';
import { caretOffsetIn, createTypingHistory, placeCaretIn, typingUndoKey } from '../utils/typingUndo.js';
import { stampAnnotationCreationIdentity } from '../utils/annotationStorageIdentity.js';
import { shouldStampActiveRegionId } from '../utils/annotationVisibilityRules.js';
import { resolveCaretAnchorPoint } from '../utils/doubleTapEditEntry.js';
import Icon from '../Icons';
import { holdScreenSize } from '../utils/liveHandleZoom.js';
import { registerLightPopover } from './dismissRules.js';
import { mergeEditOntoCurrent } from '../utils/dragCommitMerge.js';
import {
  PAGE_CONTROL_GAP_PX,
  PAGE_CONTROL_EDGE_MARGIN_PX,
  TEXT_DESCENDER_RATIO,
  placeBesideMark,
  textEditMarkRect,
  visibleAreaInHost,
} from '../utils/pageAnchoredControls.js';
import { hasTextAlignRoom, textAlignColumn, textAlignRow } from '../utils/textAlignGrid.js';
import { calloutRowInset } from '../utils/selectedTextFormatting.js';
import { useTooltip } from './Tooltip';
import { isTypingTarget } from '../utils/typingTarget.js';

const DEFAULT_FONT_FAMILY = 'Helvetica';

// ---------------------------------------------------------------------------
// Confirm / discard buttons under the open editor.
//
// UX 2026-09-16 — Drawboard PDF parity. Drawboard puts an explicit round tick
// and cross pair (measured: 25x25, sitting under the text box) on every open
// text editor, so committing and discarding are both one obvious tap instead of
// folklore about which key does what. Survey showed nothing at all.
//
// The visible circles are 24px and the tap targets are 44px (Apple's minimum,
// and the number the phone research pass called out as the thing Survey keeps
// missing). Both numbers are SCREEN pixels, deliberately: these are controls,
// like selection handles and marquees, not annotation ink, so they stay the
// same physical size at every zoom (CLAUDE.md — only annotation visuals scale
// in page units).
// RULED 2026-09-23 (owner: "sized a little smaller ... not colliding with
// the text box"): 20px discs with a 10px glyph, clear of the box frame.
const ACTION_BUTTON_VISUAL = 20;
const ACTION_TOUCH_TARGET = 44;
const ACTION_PAIR_GAP = 8;
const ACTION_PAIR_WIDTH = ACTION_TOUCH_TARGET * 2 + ACTION_PAIR_GAP;
// UX 2026-09-16 — the tick and the cross are the SHARED Icon set's 'check' and
// 'close', not hand-drawn glyphs. They were first shipped hand-drawn on 12x12
// and 13x13 boxes at stroke 1.8 / 1.9 (3.6 and 3.8 once normalised onto the
// house 24 grid) — over twice the house 1.5 weight, and the matched pair did not
// even match itself. Drawing them through <Icon> puts them on the one grid and
// the one weight every other glyph in the app uses, at ONE box size, so the pair
// reads as part of the set. Never inline these two again.
const ACTION_GLYPH_SIZE = 10;
// Gap between the bottom of the text box's INK (its descender strip and border
// included - owner 2026-10-04: "colliding with the text box") and the top of
// the tap targets. The visible circle is centred in its 44px pad, so the
// ink-to-ink gap reads as ACTION_BOX_GAP + 12. Shared with every page-anchored
// control (utils/pageAnchoredControls.js).
const ACTION_BOX_GAP = PAGE_CONTROL_GAP_PX;
const ACTION_EDGE_MARGIN = PAGE_CONTROL_EDGE_MARGIN_PX;
// UX 2026-09-23 (owner: "that should never happen"): the tick/cross pair is
// part of the page, so it paints above the page and the text box and BELOW
// every bar, sheet, menu and modal. It used to sit at 2147483000 in a body
// portal, so with the phone's Font color sheet open the two discs showed on top
// of the sheet; then at 5100 in that portal. Since 2026-10-04 (owner: "they lag
// behind a little bit" when panning) the pair lives INSIDE the page, in this
// overlay's own wrapper, so the browser moves it with the page in the same
// frame. Inside the page it is under every chrome layer by construction (the
// viewer tab wrapper is a stacking context at z 5000, every bar and sheet sits
// above it); this local level only lifts it over the editor box beside it.
const ACTION_PAIR_Z_INDEX = 2;

// A callout's own settings while it is open for typing: the desktop row 2
// (Width, Style, Arrowhead, colour swatch) and the menus it opens. A press
// there edits the callout and does not end the typing.
const CALLOUT_SETTINGS_SELECTOR = [
  '[data-chrome-settings-holder]',
  '[data-annotation-dropdown-popover]',
  '[data-annotation-size-popover]',
  '[data-annotation-color-picker]',
].join(', ');

const isPresslessClick = (event) => event.type === 'click' && event.detail === 0;

const deepClone = (value) => JSON.parse(JSON.stringify(value));

// Shared 2D context for the new-text tight-fit width measurement. Canvas
// measureText tracks DOM text width closely for single-name fonts; the +2px
// breathing room in the commit builder absorbs sub-pixel disagreement.
let measureCtx = null;
const measureLineWidth = (text, { fontStyle, fontWeight, fontSize, fontFamily }) => {
  try {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = `${fontStyle || 'normal'} ${fontWeight || 'normal'} ${fontSize}px ${fontFamily || DEFAULT_FONT_FAMILY}`;
    let max = 0;
    for (const line of String(text).split('\n')) {
      const w = measureCtx.measureText(line).width;
      if (w > max) max = w;
    }
    return max;
  } catch {
    return 0;
  }
};

const calloutStylePatch = (key, val) => {
  switch (key) {
    case 'fontWeight': return { bold: val === 'bold' };
    case 'fontStyle': return { italic: val === 'italic' };
    case 'underline': return { underline: !!val };
    case 'linethrough': return { strikethrough: !!val };
    case 'textAlign': return { textAlign: val };
    case 'verticalAlign': return { verticalAlign: val };
    case 'fontFamily': return { fontFamily: val };
    case 'fontSize': return { fontSize: Number(val) || 12 };
    case 'fill': return { fontColor: val };
    default: return null;
  }
};

/** Whole-contents range — the historical select-all-on-open behaviour. */
function selectAllRange(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range;
}

/**
 * The caret point for this editor, or null while it is still unlaid-out. The
 * anchor is stored as a fraction of the annotation's box, so it is re-resolved
 * against the editor's CURRENT rect — immune to any scroll the mount caused
 * (observed live: under Text Select the editor mounted 500px below the click,
 * and a raw client point landed nowhere near the glyphs).
 */
function caretPointFor(el, anchor) {
  if (!anchor) return null;
  const rect = el.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return null;
  const point = resolveCaretAnchorPoint(anchor, rect);
  if (!point) return null;
  // A click on the frame or outside the glyph box keeps the historical
  // select-all rather than snapping the caret to an arbitrary edge.
  if (point.x < rect.left || point.x > rect.right
    || point.y < rect.top || point.y > rect.bottom) return null;
  return point;
}

/**
 * Collapsed caret range at a client point, or null when the point resolves
 * outside this editor (stale coordinates, a point on the box border, a browser
 * without either caret-from-point API). Callers fall back to select-all, so a
 * null here is always safe.
 */
function caretRangeAt(el, point) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  try {
    let range = null;
    if (typeof document.caretRangeFromPoint === 'function') {
      range = document.caretRangeFromPoint(point.x, point.y);
    } else if (typeof document.caretPositionFromPoint === 'function') {
      const position = document.caretPositionFromPoint(point.x, point.y);
      if (position?.offsetNode) {
        range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
      }
    }
    if (!range || !el.contains(range.startContainer)) {
      // The native APIs hit-test the whole page, so anything painted above the
      // editor answers instead of us — notably the pdf.js text layer, which owns
      // pointer events under Text Select. Fall back to measuring our own glyphs,
      // which no stacking context can interfere with.
      return caretRangeByGeometry(el, point);
    }
    range.collapse(true);
    return range;
  } catch {
    return null;
  }
}

/** Longest string we will walk character-by-character to place a caret. */
const CARET_SCAN_CHAR_LIMIT = 2000;

/**
 * Caret range at a client point, measured from this editor's own text-node
 * geometry: the nearest character boundary, preferring the line the point is on.
 * Independent of z-order, pointer-events and any overlay above the editor.
 */
function caretRangeByGeometry(el, point) {
  const doc = el.ownerDocument;
  if (!doc?.createTreeWalker) return null;
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const probe = doc.createRange();
  let scanned = 0;
  let best = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.length || 0;
    scanned += length;
    if (scanned > CARET_SCAN_CHAR_LIMIT) return null;
    for (let offset = 0; offset <= length; offset += 1) {
      probe.setStart(node, offset);
      probe.collapse(true);
      const rect = probe.getBoundingClientRect();
      if (rect.height <= 0) continue;
      // Vertical distance dominates so a click always lands on the clicked LINE
      // first, then on the nearest character boundary within it.
      const dy = point.y < rect.top ? rect.top - point.y
        : point.y > rect.bottom ? point.y - rect.bottom : 0;
      const distance = dy * 10000 + Math.abs(point.x - rect.left);
      if (!best || distance < best.distance) best = { node, offset, distance };
    }
  }
  if (!best) return null;
  const range = doc.createRange();
  range.setStart(best.node, best.offset);
  range.collapse(true);
  return range;
}

export default function TextEditOverlay({
  pageNumber,
  pageWidth,
  pageHeight,
  annotationData,
  annotationIndex,
  annotations,
  reactCalloutId = null,
  isNewText = false,
  clickPosition = null,
  // UX 2026-09-15 — where in the annotation's own box the double-click /
  // double-tap landed. The caret is placed at that spot instead of selecting the
  // whole string, matching Drawboard PDF (double-click a text box and you land
  // between the letters you clicked). Null for every other entry (toolbar
  // button, new-text creation), which keeps the old select-all.
  caretAnchor = null,
  textBoxWidth,
  // KAL-397: the dragged height of a NEW box. Kept only when Settings ->
  // Annotations -> "Fit text boxes to their text" is off.
  textBoxHeight,
  newTextStyle = null,
  // A new text box's border, width, background and dashes from the settings
  // row (textEditCommit newTextBoxPaint). Null keeps a black 1 pt border.
  newTextPaint = null,
  strokeColor,
  authorId = null,
  // KAL-88 — Decision 11 companion: survey/region scope inputs for NEW text.
  // Same sources of truth as SVGAnnotationLayer's creation commit (survey:
  // selectedModuleId; region: shouldStampActiveRegionId over the active
  // space/region), read at commit time so the stamp reflects current mode.
  selectedModuleId = null,
  selectedSpaceId = null,
  activeRegionId = null,
  spaces = [],
  isRegionOverlayEnabled = null,
  onLiveTextGrow,
  // Callouts only (owner Test 44): ({ width, height, fontSize }) -> { left, top }
  // in page units - where the growing box goes so it grows away from its
  // leader (PDFViewer -> selectedTextFormatting placeCalloutEditBox).
  placeCalloutBox = null,
  onRichTextEditorChange,
  onCalloutTextStyleChange,
  onEditCommit,
  onEditCancel,
  // w43: bump size when a NEW text box is drawn with the Style picker on
  // Cloud (its border is then the house revision cloud); null = plain border.
  newTextCloudIntensity = null,
}) {
  const tip = useTooltip();
  const isCallout = !!reactCalloutId;
  const pad = TEXT_PADDING;
  const padY = isCallout ? 0 : pad;

  // ---------------------------------------------------------------------
  // Immutable-per-mount edit context (the mount key remounts per target).
  // ---------------------------------------------------------------------
  const originalRef = useRef(null);
  const bridgeSourceKeyRef = useRef({});
  const styleRef = useRef(null);
  // Read at the moment of drawing: the box keeps the style it was drawn with.
  const newTextCloudIntensityRef = useRef(isNewText ? newTextCloudIntensity : null);
  const geomRef = useRef(null);
  // KAL-397: does this edit fit the box to its text on commit? Read once per
  // edit (the Settings switch, plus the box's own auto-fit mark when it is an
  // existing box) so the live box and the committed box agree.
  const autoFitRef = useRef(null);
  if (styleRef.current === null) {
    const src = annotationData || {};
    originalRef.current = annotationData ? deepClone(annotationData) : null;
    const autoFitPreference = readTextboxAutoFit();
    autoFitRef.current = isNewText
      ? autoFitPreference
      : shouldAutoFitExistingText({ original: originalRef.current, isCallout, preference: autoFitPreference });
    styleRef.current = isNewText
      ? {
        fontSize: Number(newTextStyle?.fontSize) || 16,
        fontFamily: newTextStyle?.fontFamily || DEFAULT_FONT_FAMILY,
        fontWeight: newTextStyle?.bold ? 'bold' : 'normal',
        fontStyle: newTextStyle?.italic ? 'italic' : 'normal',
        underline: Boolean(newTextStyle?.underline),
        linethrough: Boolean(newTextStyle?.strike),
        textAlign: newTextStyle?.textAlign || 'left',
        verticalAlign: newTextStyle?.verticalAlign || 'top',
        lineHeight: 1.16,
        // Plan 15-04 parity: new text's intended look — the SVG preview and
        // the committed annotation both use these.
        fill: newTextStyle?.fontColor || strokeColor || '#007AFF',
        stroke: newTextPaint?.stroke || '#000000',
        strokeWidth: newTextPaint?.strokeWidth ?? 1,
        backgroundColor: newTextPaint?.backgroundColor || null,
        strokeDashArray: newTextPaint?.strokeDashArray || null,
        // Beta 'word-wrap': a new box wraps at spaces (textWrapMode.js).
        wrapWords: isFeatureOn('word-wrap'),
      }
      : {
        fontSize: Number(src.fontSize) || 16,
        fontFamily: src.fontFamily || DEFAULT_FONT_FAMILY,
        fontWeight: src.fontWeight || 'normal',
        fontStyle: src.fontStyle || 'normal',
        underline: !!src.underline,
        linethrough: !!src.linethrough,
        textAlign: src.textAlign || 'left',
        verticalAlign: src.verticalAlign || (isCallout ? 'middle' : 'top'),
        lineHeight: Number(src.lineHeight) || 1.16,
        fill: (typeof src.fill === 'string' && src.fill !== 'rgba(0,0,0,0)') ? src.fill : '#1e293b',
        stroke: src.stroke,
        strokeWidth: src.strokeWidth,
        wrapWords: textWrapsWords(src),
      };
    const scaleX = Math.abs(Number(src.scaleX) || 1);
    const scaleY = Math.abs(Number(src.scaleY) || 1);
    const oneLineOuterH = (Number(isNewText ? newTextStyle?.fontSize : src.fontSize) || 16)
      * (isNewText ? 1.16 : (Number(src.lineHeight) || 1.16)) * 1.13 + 2 * padY;
    let newGeom = null;
    if (isNewText) {
      const outerW = Math.max(8 + 2 * pad, textBoxWidth || 160);
      const outerH = autoFitRef.current
        ? oneLineOuterH
        : Math.max(oneLineOuterH, Number(textBoxHeight) || 0);
      const { left, top } = clampNewTextBoxToPage({
        left: clickPosition?.x ?? 0,
        top: clickPosition?.y ?? 0,
        width: outerW,
        height: outerH,
        pageWidth,
        pageHeight,
      });
      newGeom = { left, top, outerW, outerH, angle: 0 };
    }
    geomRef.current = isNewText
      ? newGeom
      : {
        left: Number(src.left) || 0,
        top: Number(src.top) || 0,
        outerW: (Number(src.width) || 0) * scaleX,
        outerH: (Number(src.height) || 0) * scaleY,
        angle: Number(src.angle) || 0,
      };
    // An auto-fitting existing box may shrink while its text is deleted (the
    // commit fits it the same way), down to one line.
    if (!isNewText && autoFitRef.current) {
      geomRef.current.floorH = Math.min(geomRef.current.outerH, oneLineOuterH);
    }
  }

  // Live outer height (grows with content; floor = the mount-time height).
  const [liveOuterH, setLiveOuterH] = useState(geomRef.current.outerH);
  const liveOuterHRef = useRef(geomRef.current.outerH);
  const [, forceRender] = useState(0);
  const placeCalloutBoxRef = useRef(placeCalloutBox);
  placeCalloutBoxRef.current = placeCalloutBox;
  // A text box as it stood when the edit began (textBoxTopOnPage).
  const startBoxRef = useRef(null);
  if (startBoxRef.current === null) {
    const { top, outerH, angle } = geomRef.current;
    startBoxRef.current = { top, startHeight: outerH, angle };
  }
  // True once a callout's box has moved (grown away from its leader).
  const boxMovedRef = useRef(false);

  const wrapperRef = useRef(null);
  const editableRef = useRef(null);
  const boxRef = useRef(null);
  const committedRef = useRef(false);
  // Screen position of the tick/cross pair, in client px (see ACTION_* above).
  const [actionAnchor, setActionAnchor] = useState(null);

  // Container-aware effective scale from the page host's real size.
  const [effScale, setEffScale] = useState({ x: 1, y: 1 });
  useLayoutEffect(() => {
    const host = wrapperRef.current;
    if (!host) return undefined;
    const measure = () => {
      const w = host.offsetWidth;
      const h = host.offsetHeight;
      if (w > 0 && h > 0 && pageWidth > 0 && pageHeight > 0) {
        setEffScale((prev) => {
          const x = w / pageWidth;
          const y = h / pageHeight;
          return (prev.x === x && prev.y === y) ? prev : { x, y };
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [pageWidth, pageHeight]);

  // ---------------------------------------------------------------------
  // Text access — uncontrolled contentEditable (React never re-renders the
  // text node, so IME/undo/caret state is never clobbered).
  // ---------------------------------------------------------------------
  // Last text/height this editor actually observed.
  //
  // 2026-09-15 — DATA LOSS GUARD. The unmount flush ("unmount = commit") can run
  // after React has already detached the editable and nulled editableRef, which
  // is exactly what happens whenever something else clears editingAnnotation
  // first: PDFViewer's window-capture Escape / backdrop handler under the Select
  // family runs before this component's own document-capture listeners. Reading
  // '' off a dead element and committing it silently WIPED the annotation's
  // text (reproduced on base: double-click a text box in Rectangle Select, press
  // Escape, the text is gone). Commit what we last saw instead, and never commit
  // a value we never observed.
  const lastTextRef = useRef(null);
  const lastInnerHeightRef = useRef(0);
  // Nightly 'typing-undo': this editor's own word-by-word undo steps.
  const typingHistoryRef = useRef(null);

  const readText = () => {
    const el = editableRef.current;
    if (!el) return lastTextRef.current;
    // contentEditable=plaintext-only keeps '\n' text nodes under
    // white-space:pre-wrap; innerText also folds any stray <br> to '\n'.
    let t = el.innerText ?? '';
    t = t.replace(/\r\n?/g, '\n');
    // A trailing newline artifact appears when the last child is a <br>.
    if (t.endsWith('\n') && !(el.textContent || '').endsWith('\n')) t = t.slice(0, -1);
    lastTextRef.current = t;
    return t;
  };

  const measureNaturalInnerHeight = () => {
    const el = editableRef.current;
    if (!el) return lastInnerHeightRef.current;
    // scrollHeight is untransformed layout units — page units under the
    // scaled page-space container — and reports CONTENT height even when
    // the flex container would squeeze the item's box (getBoundingClientRect
    // measures the flexed box, which under-reported by whole lines).
    lastInnerHeightRef.current = el.scrollHeight;
    return lastInnerHeightRef.current;
  };

  // ---------------------------------------------------------------------
  // Live bounds broadcast — the exact payload FabricEditCanvas emitted, so
  // renderText/renderCallout box chrome + the callout leader line track the
  // edit with zero contract change.
  // ---------------------------------------------------------------------
  const broadcastLiveBounds = useCallback(() => {
    if (typeof onLiveTextGrow !== 'function') return;
    const s = styleRef.current;
    const g = geomRef.current;
    const text = readText();
    const naturalInnerH = measureNaturalInnerHeight();
    const floorH = g.floorH ?? g.outerH;
    const outerH = Math.max(naturalInnerH + 2 * padY, floorH);
    // A callout's box grows away from its leader: with the knee below, the
    // bottom edge stays and the top moves up (the knee and tip never move).
    let moved = false;
    if (isCallout && typeof placeCalloutBoxRef.current === 'function') {
      const pos = placeCalloutBoxRef.current({ width: g.outerW, height: outerH, fontSize: s.fontSize });
      if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)
        && (pos.left !== g.left || pos.top !== g.top)) {
        g.left = pos.left;
        g.top = pos.top;
        boxMovedRef.current = true;
        moved = true;
      }
    } else if (!isCallout) {
      // A box at the foot of the page moves up as its words grow.
      const top = textBoxTopOnPage({ ...startBoxRef.current, height: outerH, pageHeight });
      moved = top !== g.top;
      g.top = top;
    }
    if (outerH !== liveOuterHRef.current) {
      liveOuterHRef.current = outerH;
      setLiveOuterH(outerH);
    } else if (moved) {
      forceRender((n) => n + 1);
    }
    onLiveTextGrow({
      left: g.left,
      top: g.top,
      width: g.outerW,
      height: outerH,
      text,
      textLines: text.length ? text.split('\n') : [],
      fontSize: s.fontSize,
      lineHeight: s.lineHeight,
      fontWeight: s.fontWeight,
      fontStyle: s.fontStyle,
      underline: s.underline,
      linethrough: s.linethrough,
      textAlign: s.textAlign,
      verticalAlign: s.verticalAlign,
      fontFamily: s.fontFamily,
      fill: s.fill,
      ...(isNewText ? {
        stroke: s.stroke,
        strokeWidth: s.strokeWidth ?? 1,
        backgroundColor: s.backgroundColor,
        strokeDashArray: s.strokeDashArray,
        isCreating: true,
        cloudIntensity: newTextCloudIntensityRef.current,
      } : {}),
    });
  }, [onLiveTextGrow, isNewText, padY, isCallout, pageHeight]);

  // ---------------------------------------------------------------------
  // Rich-text bridge ({api, state}) — same keys the AppShell sub-row binds.
  // ---------------------------------------------------------------------
  const publishBridge = useCallback(() => {
    // Style changes publish after paint. A commit can happen before that queued
    // frame runs; never let the late frame resurrect a bridge we just cleared.
    if (committedRef.current) return;
    if (typeof onRichTextEditorChange !== 'function') return;
    const s = styleRef.current;
    // `meta` is the colour picker's drag phase (CompactColorPicker): a
    // callout's text colour drag previews per frame and records one undo step
    // on release (PDFViewer handleCalloutTextStyleChange).
    const applyStyle = (key, val, meta) => applyStyles({ [key]: val }, meta);
    const applyStyles = (changes, meta) => {
      if (committedRef.current) return;
      styleRef.current = { ...styleRef.current, ...changes };
      if (isCallout && typeof onCalloutTextStyleChange === 'function') {
        const patch = Object.assign({}, ...Object.entries(changes).map(([key, val]) => calloutStylePatch(key, val)));
        if (Object.keys(patch).length) onCalloutTextStyleChange(reactCalloutId, patch, meta);
      }
      forceRender((n) => n + 1);
      // Style changes reflow the text — re-measure + rebroadcast after paint.
      requestAnimationFrame(() => { broadcastLiveBounds(); publishBridge(); });
      // preventScroll: a bold/italic/size click must not scroll the page away
      // from the box being styled.
      // Owner 2026-10-02 (phone, Test 21): NOT from a phone panel. The colour
      // sheet (and the alignment sheet) pass { refocus: false }: on a touch
      // screen focusing the text raises the keyboard, so every swatch tap,
      // gradient drag and opacity drag brought the keyboard back up over the
      // sheet - and its rise lifted the sheet under the finger mid-drag. The
      // box stays in edit mode either way (only a commit ends the edit); the
      // keyboard simply stays down while the panel is in use.
      if (meta?.refocus === false) return;
      editableRef.current?.focus({ preventScroll: true });
    };
    const api = {
      toggleBold: () => applyStyle('fontWeight', styleRef.current.fontWeight === 'bold' ? 'normal' : 'bold'),
      toggleItalic: () => applyStyle('fontStyle', styleRef.current.fontStyle === 'italic' ? 'normal' : 'italic'),
      toggleUnderline: () => applyStyle('underline', !styleRef.current.underline),
      toggleStrike: () => applyStyle('linethrough', !styleRef.current.linethrough),
      setFontSize: (n) => applyStyle('fontSize', Math.max(6, Math.min(200, Math.round(Number(n) || 16)))),
      setTextAlign: (a, meta) => applyStyle('textAlign', ['left', 'center', 'right', 'justify'].includes(a) ? a : 'left', meta),
      setVerticalAlign: (v, meta) => applyStyle('verticalAlign', textAlignRow(v), meta),
      // Both at once (KAL-1024): one pick, one undo step.
      setAlign: ({ textAlign, verticalAlign }, meta) => applyStyles({
        textAlign: textAlignColumn(textAlign), verticalAlign: textAlignRow(verticalAlign),
      }, meta),
      // Single-name fonts only (fabric/CSS measurement contract, CLAUDE.md).
      setFontFamily: (f) => applyStyle('fontFamily', typeof f === 'string' && f.length > 0 && !f.includes(',') ? f : 'Arial'),
      // #rrggbb, or rgba() when the text colour carries an opacity
      // (utils/textColorOpacity, UX 2026-09-23).
      setFontColor: (c, meta) => applyStyle('fill', isTextColorValue(c) ? c : '#000000', meta),
      // w43: the tool bar's "Aa" hands the caret back to the text after it
      // shows or hides the formatting bar (it never closes the editor).
      focus: () => editableRef.current?.focus({ preventScroll: true }),
    };
    onRichTextEditorChange({
      sourceKey: bridgeSourceKeyRef.current,
      api,
      state: {
        bold: s.fontWeight === 'bold',
        italic: s.fontStyle === 'italic',
        underline: !!s.underline,
        strike: !!s.linethrough,
        fontSize: Math.round(Number(s.fontSize) || 16),
        textAlign: s.textAlign || 'left',
        verticalAlign: s.verticalAlign || 'top',
        fontFamily: s.fontFamily || 'Arial',
        fontColor: s.fill,
        // A box that hugs its words has nowhere to move them: the alignment
        // card dims its other rows (KAL-1024).
        canMoveUpDown: hasTextAlignRoom({
          outerHeight: liveOuterHRef.current, textHeight: lastInnerHeightRef.current, pad: isCallout ? calloutRowInset(s.fontSize) : padY,
        }),
      },
    });
  }, [onRichTextEditorChange, onCalloutTextStyleChange, isCallout, reactCalloutId, broadcastLiveBounds]);

  // Nightly 'typing-undo': show the previous (or next) word step in place.
  const applyTypingStep = (which) => {
    const history = typingHistoryRef.current;
    const el = editableRef.current;
    if (!history || !el || committedRef.current) return;
    const step = which === 'redo' ? history.redo() : history.undo();
    if (!step) return;
    el.textContent = step.text;
    lastTextRef.current = step.text;
    placeCaretIn(el, step.caret);
    broadcastLiveBounds();
    publishBridge();
  };
  const applyTypingStepRef = useRef(applyTypingStep);
  applyTypingStepRef.current = applyTypingStep;

  // ---------------------------------------------------------------------
  // Commit / cancel
  // ---------------------------------------------------------------------
  const commitAndClose = useCallback((opts = {}) => {
    if (committedRef.current) return;
    committedRef.current = true;
    // The formatting bridge represents an actively-mounted editor, not the
    // last editor state. Clear it at the commit boundary so a same-gesture
    // selection (notably a callout leader) cannot inherit the stale text strip
    // while React is still unmounting this overlay.
    if (typeof onRichTextEditorChange === 'function') onRichTextEditorChange(null);
    const s = styleRef.current;
    const g = geomRef.current;
    const text = readText();
    const naturalInnerH = measureNaturalInnerHeight();
    if (text == null) {
      // The editable is already detached and we never observed its text — there
      // is nothing to commit, and writing anything here could only destroy the
      // annotation. Close without touching the document.
      if (typeof onEditCancel === 'function') onEditCancel();
      return;
    }

    let json = null;
    const lines = text.split('\n');
    const perLine = s.fontSize * s.lineHeight * 1.13;
    const renderedLines = Math.max(lines.length, perLine > 0 ? Math.round(naturalInnerH / perLine) : 1);
    if (isNewText) {
      json = buildNewTextCommitJSON({
        text,
        left: g.left,
        top: g.top,
        innerWrapWidth: g.outerW - 2 * pad,
        maxLineWidth: measureLineWidth(text, s),
        lineCount: renderedLines,
        naturalInnerHeight: naturalInnerH,
        style: s,
        fill: s.fill,
        stroke: s.stroke || '#000000',
        strokeWidth: s.strokeWidth ?? 1,
        backgroundColor: s.backgroundColor,
        strokeDashArray: s.strokeDashArray,
        cloudIntensity: newTextCloudIntensityRef.current,
        autoFit: autoFitRef.current,
        minOuterHeight: g.outerH,
        selectedModuleId,
        stampRegionId: shouldStampActiveRegionId({
          regionId: activeRegionId,
          spaceId: selectedSpaceId,
          pageNumber,
          spaces,
          isRegionOverlayEnabled,
        }),
        activeRegionId,
      });
      if (!json) {
        // Blank new text — discard, same as the fabric path.
        if (typeof onEditCancel === 'function') onEditCancel();
        return;
      }
      json.top = textBoxTopOnPage({ ...startBoxRef.current, height: json.height, pageHeight });
      json = stampAnnotationCreationIdentity(json, { authorId });
    } else {
      json = buildExistingTextCommitJSON({
        original: originalRef.current,
        text,
        naturalInnerHeight: naturalInnerH,
        isCallout,
        style: s,
        autoFit: autoFitRef.current,
        maxLineWidth: autoFitRef.current ? measureLineWidth(text, s) : 0,
        lineCount: renderedLines,
      });
      if (!json) {
        if (typeof onEditCancel === 'function') onEditCancel();
        return;
      }
      // The callout box placed for its final size (grown away from its leader).
      if (isCallout && typeof placeCalloutBoxRef.current === 'function') {
        const pos = placeCalloutBoxRef.current({ width: json.width, height: json.height, fontSize: s.fontSize });
        if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)
          && (boxMovedRef.current || pos.left !== json.left || pos.top !== json.top)) {
          json.left = pos.left;
          json.top = pos.top;
        }
      } else if (!isCallout && !startBoxRef.current.angle) {
        const top = textBoxTopOnPage({
          ...startBoxRef.current, height: json.height * Math.abs(Number(json.scaleY) || 1), pageHeight,
        });
        if (top !== startBoxRef.current.top) json.top = top;
      }
    }

    const updated = deepClone(annotations || { objects: [] });
    if (!Array.isArray(updated.objects)) updated.objects = [];
    if (isNewText) {
      updated.objects.push(json);
    } else if (isCallout) {
      // Callout commits are re-synthesized by the viewer from this textbox
      // (and merged onto the live callout there).
      updated.objects[annotationIndex] = json;
    } else {
      // Per-field sync (2026-09-24): `json` was built from the object as it
      // was when editing started. Write only what this edit changed onto the
      // mark as it is NOW, so a collaborator's move / restyle made while the
      // user typed survives. Found by id: the index can shift meanwhile.
      const original = originalRef.current;
      const originalId = original?.data?.id ?? original?.id ?? null;
      const index = originalId != null
        ? updated.objects.findIndex((object) => (object?.data?.id ?? object?.id) === originalId)
        : annotationIndex;
      const merged = mergeEditOntoCurrent(index >= 0 ? updated.objects[index] : null, original, json);
      if (!merged) {
        // Someone else deleted it while it was being edited: nothing to save.
        if (typeof onEditCancel === 'function') onEditCancel();
        return;
      }
      updated.objects[index] = merged;
    }

    // Drawboard rule 10: the viewer keeps the box selected after an Escape
    // commit, so it is told how the edit ended.
    const commitMeta = { via: opts.via || null };
    if (opts.flush) {
      flushSync(() => onEditCommit(updated, commitMeta));
    } else {
      onEditCommit(updated, commitMeta);
    }
  }, [annotations, annotationIndex, isNewText, isCallout, onEditCommit, onEditCancel, onRichTextEditorChange, pad, authorId,
    // KAL-88 scope-stamp inputs — keep the commit closure stamping from
    // current values (the unmount flush reads via commitRef, which tracks
    // this callback).
    pageNumber, selectedModuleId, selectedSpaceId, activeRegionId, spaces, isRegionOverlayEnabled]);

  const cancelAndClose = useCallback(() => {
    if (committedRef.current) return;
    committedRef.current = true;
    if (typeof onRichTextEditorChange === 'function') onRichTextEditorChange(null);
    if (typeof onEditCancel === 'function') onEditCancel();
  }, [onEditCancel, onRichTextEditorChange]);

  const commitRef = useRef(commitAndClose);
  useEffect(() => { commitRef.current = commitAndClose; }, [commitAndClose]);
  const cancelRef = useRef(cancelAndClose);
  useEffect(() => { cancelRef.current = cancelAndClose; }, [cancelAndClose]);

  // ---------------------------------------------------------------------
  // Tick / cross placement (page space — see utils/pageAnchoredControls.js).
  //
  // Owner 2026-10-04: "When I pan around and scroll, that X and check mark
  // don't move perfectly with the page ... they lag behind a little bit."
  // The pair used to be a position:fixed body portal moved to the box's new
  // screen spot from a scroll listener / per-frame loop -> React state, so the
  // page was always drawn in its new place a frame (or more) before the pair
  // caught up — measured 15px behind on every wheel step on desktop. It now
  // sits in this overlay's own wrapper (the page's CSS pixels, outside the
  // scaled page-space div so it stays a constant 20/44px at every zoom), and
  // the browser moves it with the page in the same frame.
  //
  // JavaScript only picks the SIDE: under the box's visible ink (descender
  // strip and border included — it used to sit on a callout's bottom edge at
  // high zoom), flipping above it near the bottom of the page or of what the
  // user can see (visualViewport: on a phone the keyboard shrinks it), then to
  // its sides, and never across a callout's leader. A side change landing a
  // frame late is invisible; that is the only thing scroll still triggers.
  // ---------------------------------------------------------------------
  // The pair's presses stop AT the pair, natively: it now sits inside the page,
  // whose own native listeners (annotation hit-testing, long-press menu) run
  // before React's root-delegated handlers could stop anything.
  // preventDefault on mousedown keeps the caret and selection exactly where
  // they were — the button must not pull focus out of the editable before it
  // acts. pointerdown is deliberately NOT cancelled: cancelling it suppresses
  // the click these buttons run on.
  const actionPairRef = useRef(null);
  const hasActionPair = Boolean(actionAnchor);
  const actionClipRef = useRef(null);
  useLayoutEffect(() => (hasActionPair ? holdScreenSize(actionClipRef.current) : undefined), [hasActionPair]);
  useEffect(() => {
    const el = actionPairRef.current;
    if (!el) return undefined;
    const stop = (e) => { e.stopPropagation(); };
    const keepCaret = (e) => { e.preventDefault(); e.stopPropagation(); };
    el.addEventListener('pointerdown', stop);
    el.addEventListener('touchstart', stop, { passive: true });
    el.addEventListener('mousedown', keepCaret);
    return () => {
      el.removeEventListener('pointerdown', stop);
      el.removeEventListener('touchstart', stop);
      el.removeEventListener('mousedown', keepCaret);
    };
  }, [hasActionPair]);

  const actionSideRef = useRef(null);
  actionSideRef.current = actionAnchor?.side || null;
  const placeActionsRef = useRef(() => {});
  placeActionsRef.current = () => {
    const host = wrapperRef.current;
    if (!host || committedRef.current) return;
    const sx = effScale.x;
    const sy = effScale.y;
    const st = styleRef.current;
    const geom = geomRef.current;
    const cloudIntensity = isNewText
      ? newTextCloudIntensityRef.current
      : Number(originalRef.current?.data?.pdfCloudIntensity) || null;
    // Border ink outside the stored box: half the stroke (a callout's box
    // border is lineThickness, its textbox child carries 0.7 of it), plus the
    // crowns of a revision-cloud border.
    const strokeW = Number(st.strokeWidth) || (isCallout ? 1.4 : 1);
    const inkPad = (isCallout ? strokeW / 0.7 : strokeW) / 2
      + (cloudIntensity ? Math.min(24, 6 * cloudIntensity) : 0);
    const mark = textEditMarkRect({
      left: geom.left,
      top: geom.top,
      width: geom.outerW,
      // renderCallout never draws a box under 18 units tall.
      height: Math.max(isCallout ? 18 : 0, liveOuterHRef.current),
      angle: geom.angle,
      fontSize: st.fontSize,
      inkPad,
      scaleX: sx,
      scaleY: sy,
    });
    // A callout's leader (lines + arrowhead) as the SVG layer draws it, in
    // page units -> host px. The pair must not sit on it either.
    const avoid = [];
    if (isCallout && reactCalloutId != null) {
      const page = host.closest('.survey-pdfjs-page-div') || host.parentElement;
      const id = String(reactCalloutId).replace(/["\\]/g, '\\$&');
      const group = page?.querySelector?.(`[data-callout-id="${id}"]`);
      group?.querySelectorAll?.('line, polygon, polyline').forEach((el) => {
        if (el.closest('[data-callout-part="textBox"]')) return;
        let pts;
        if (el.tagName.toLowerCase() === 'line') {
          pts = [
            { x: Number(el.getAttribute('x1')), y: Number(el.getAttribute('y1')) },
            { x: Number(el.getAttribute('x2')), y: Number(el.getAttribute('y2')) },
          ];
        } else {
          const nums = String(el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
          pts = [];
          for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] });
        }
        const scaled = pts
          .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))
          .map((pt) => ({ x: pt.x * sx, y: pt.y * sy }));
        for (let i = 1; i < scaled.length; i += 1) avoid.push({ a: scaled[i - 1], b: scaled[i] });
        if (scaled.length > 2) avoid.push({ a: scaled[scaled.length - 1], b: scaled[0] });
      });
    }
    const next = placeBesideMark({
      mark,
      width: ACTION_PAIR_WIDTH,
      height: ACTION_TOUCH_TARGET,
      gap: ACTION_BOX_GAP,
      area: visibleAreaInHost(host, ACTION_EDGE_MARGIN),
      avoid,
      keepSide: actionSideRef.current,
    });
    // A slid spot is stored as its lane (the mark's width): CSS sticky slides
    // the pair along it, so a sideways scroll changes no state at all.
    const round = (v) => Math.round(v * 100) / 100;
    const left = round(next.span ? next.span.left : next.left);
    const top = round(next.top);
    const laneWidth = next.span ? round(next.span.width) : ACTION_PAIR_WIDTH;
    setActionAnchor((prev) => (
      prev && prev.left === left && prev.top === top && prev.side === next.side && prev.laneWidth === laneWidth
        ? prev
        : { left, top, side: next.side, laneWidth, sticky: Boolean(next.span) }
    ));
  };
  // When the box changes (typing grows it, a size change, the zoom settles):
  // place before paint, then once more after the SVG layer has redrawn the
  // callout leader from the new live bounds. Deliberately NOT on every render:
  // an every-render layout effect that sets state hit React's update-depth
  // limit mid-zoom.
  useLayoutEffect(() => {
    placeActionsRef.current();
    const frame = requestAnimationFrame(() => placeActionsRef.current());
    return () => cancelAnimationFrame(frame);
  }, [liveOuterH, effScale.x, effScale.y, styleRef.current.fontSize, styleRef.current.strokeWidth]);
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; placeActionsRef.current(); });
    };
    const host = wrapperRef.current;
    const ro = host && typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    if (ro && host) ro.observe(host);
    // These only re-pick the SIDE (near an edge of what is visible); the
    // position itself rides the page with no JavaScript at all.
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
    window.visualViewport?.addEventListener?.('resize', schedule);
    window.visualViewport?.addEventListener?.('scroll', schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      ro?.disconnect();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.visualViewport?.removeEventListener?.('resize', schedule);
      window.visualViewport?.removeEventListener?.('scroll', schedule);
    };
  }, []);

  // On-screen keyboard reveal.
  //
  // UX 2026-09-16 — on a phone the keyboard slides up over the bottom of the
  // screen; if the box you are typing in is down there you end up typing blind.
  // Since 2026-09-30 (owner: "the keyboard must never cover what you type
  // into", everywhere) this is done by the ONE shared mechanism in
  // src/mobile/keyboardViewport.js, not by a reveal of this editor's own: the
  // box below carries data-keyboard-reveal-target plus a margin for the
  // tick/cross pair, and the controller scrolls the PDF viewer by the SMALLEST
  // amount that brings both above the keyboard - a frame after the inset lands,
  // again while you type (a callout growing a line), and never on desktop (no
  // keyboard, no inset). data-keyboard-reveal-defer keeps it out of the
  // focus-time pass: the editor focuses before its final on-page box is
  // applied, and a reveal against that stale box is what once jumped the page.
  // The tick/cross pair is clamped separately above, so it stays reachable.

  // Mount: seed text, focus, select-all for existing text (parity with the
  // fabric path's enterEditing + selectAll), initial broadcasts.
  //
  // When the editor was opened by a double-click / double-tap we then collapse
  // that select-all to a caret at the click point (Drawboard parity: you land
  // between the letters you clicked). This CANNOT be done in the same tick:
  // the editor's final on-page position is applied after this effect, so a
  // synchronous caretRangeFromPoint resolves against a stale box and always
  // answers offset 0 (observed live 2026-09-15). Retry for a few frames until
  // the box actually contains the click point; if it never does, the select-all
  // above simply stands — every failure path is the old behaviour.
  useEffect(() => {
    const el = editableRef.current;
    let caretFrame = 0;
    let onHistoryInput = null;
    if (el) {
      el.textContent = isNewText ? '' : String(annotationData?.text ?? '');
      typingHistoryRef.current = isFeatureOn('typing-undo') ? createTypingHistory(el.textContent) : null;
      // The Edit menu's Undo / Redo (and a phone's shake or three-finger swipe)
      // arrive as a native beforeinput, which React's onBeforeInput never sees.
      if (typingHistoryRef.current) {
        onHistoryInput = (e) => {
          const t = e.inputType;
          if (t !== 'historyUndo' && t !== 'historyRedo') return;
          e.preventDefault();
          applyTypingStepRef.current(t === 'historyUndo' ? 'undo' : 'redo');
        };
        el.addEventListener('beforeinput', onHistoryInput);
      }
      // preventScroll — 2026-09-15. Focusing a contentEditable makes the browser
      // reveal it, and the editor mounts before its final on-page box is
      // applied, so the reveal was computed against the wrong rectangle: a
      // double-click on a callout near the bottom of a page at ~195% jumped the
      // viewer ~430px and scrolled the callout the user had just aimed at clean
      // off the screen.
      //
      // Intended UX: opening an editor never moves the page. You double-clicked
      // something you could see; it stays where it is. The caret placement
      // below (and the browser's own caret-follow while typing) still reveals
      // the caret when it truly leaves the viewport.
      el.focus({ preventScroll: true });
      if (!isNewText && el.firstChild) {
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(selectAllRange(el));
        if (caretAnchor) {
          const placeCaret = (attempt) => {
            caretFrame = 0;
            const node = editableRef.current;
            if (!node || committedRef.current) return;
            const point = caretPointFor(node, caretAnchor);
            const range = point ? caretRangeAt(node, point) : null;
            if (!range) {
              if (attempt < 3) caretFrame = requestAnimationFrame(() => placeCaret(attempt + 1));
              return;
            }
            const live = window.getSelection();
            live?.removeAllRanges();
            live?.addRange(range);
          };
          caretFrame = requestAnimationFrame(() => placeCaret(0));
        }
      }
    }
    broadcastLiveBounds();
    publishBridge();
    return () => {
      if (caretFrame) cancelAnimationFrame(caretFrame);
      if (onHistoryInput) el?.removeEventListener('beforeinput', onHistoryInput);
      // Unmount = commit, not cancel (tool switch, page virtualization,
      // zoom-driven remount) — mirror of the fabric onBeforeDispose flush.
      commitRef.current({ flush: true });
      if (typeof onRichTextEditorChange === 'function') onRichTextEditorChange(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escape COMMITS (capture, before app-level hotkeys); click-outside commits.
  //
  // UX 2026-09-16 — Drawboard PDF contract: Escape closes the editor and KEEPS
  // what you typed. Measured in the Drawboard web reference pass: "Escape —
  // KEEPS the text; box stays with the typed content." Survey used to throw the
  // text away, which is the one text behaviour a user cannot recover from.
  // Discarding is now reachable only through the explicit cross button beside
  // the tick, where the user is asking for it. An empty new box still
  // disappears: commitAndClose routes blank new text to onEditCancel, so
  // Escape on an untouched box leaves no stray annotation behind.
  //
  // flush: true — PDFViewer's select-family "clear everything" Escape listener
  // is registered on window/capture, so it runs BEFORE this document/capture
  // one and can null editingAnnotation in the same event. Committing
  // synchronously puts the annotation in the page JSON before React unmounts
  // this overlay, so persistence never depends on the unmount flush winning a
  // race against a detached editable.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        commitRef.current({ flush: true, via: 'escape' });
      }
    };
    const onDocPointerDown = (e) => {
      // The second finger of a zoom ends no typing (the first one is judged in
      // dismissRules.js, on its release).
      if (e.pointerType === 'touch' && e.isPrimary === false) return;
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (t.closest('[data-text-edit-overlay]')) return;
      // Formatting sub-row + mini toolbar buttons must not commit-and-close
      // (same opt-out attribute contract as FabricEditCanvas).
      if (t.closest('[data-rich-text-toolbar]') || t.closest('[data-mini-toolbar]') || t.closest('[data-font-color-picker]')) return;
      // A callout's own settings (row 2 and its menus) edit THIS callout.
      if (isCallout && t.closest(CALLOUT_SETTINGS_SELECTOR)) {
        settingsPressRef.current = true;
        return;
      }
      commitRef.current(isPresslessClick(e) ? { flush: true } : undefined);
    };
    // VoiceOver, Voice Control and switches click with no press before it, so
    // nothing above ends the typing: Undo then took back an older mark while
    // the box stayed open. Commit at once, so the click acts on the page with
    // these words already on it.
    const onPresslessClick = (e) => { if (isPresslessClick(e)) onDocPointerDown(e); };
    document.addEventListener('click', onPresslessClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    // POINTERDOWN, not only mousedown. The editor can now be opened while the
    // Pan tool is armed (double-click to edit, 2026-09-15), and the pdf.js
    // scroller preventDefault()s pointerdown while panning — which per the
    // Pointer Events spec suppresses the compatibility mouse events entirely.
    // With a mousedown-only listener, clicking away in Pan never committed and
    // the editor stayed open (observed live). mousedown is kept as a belt-and-
    // braces second path; commitAndClose is idempotent via committedRef.
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('mousedown', onDocPointerDown, true);
    // A reload or a closed tab never unmounts this editor, so the words typed
    // were lost (KAL-1052). beforeunload comes first and leaves the save the
    // most time; an iPhone sends only pagehide.
    const onLeave = () => commitRef.current({ flush: true });
    window.addEventListener('beforeunload', onLeave, true);
    window.addEventListener('pagehide', onLeave, true);
    // A phone ends an app in the background with no word at all: going behind
    // is the last it hears (KAL-1018). The box stays selected, so Edit text
    // goes on from there. A computer keeps the page, and keeps typing.
    const onBehind = () => {
      if (document.visibilityState === 'hidden' && window.matchMedia?.('(pointer: coarse), (hover: none)')?.matches) {
        commitRef.current({ flush: true, via: 'escape' });
      }
    };
    // On window, first: the savers listen for the same event on the document.
    window.addEventListener('visibilitychange', onBehind, true);
    return () => {
      window.removeEventListener('visibilitychange', onBehind, true);
      window.removeEventListener('beforeunload', onLeave, true);
      window.removeEventListener('pagehide', onLeave, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('mousedown', onDocPointerDown, true);
      document.removeEventListener('click', onPresslessClick, true);
    };
  }, []);

  // Dismiss rule R3 (owner 2026-09-23; src/components/dismissRules.js,
  // docs/DISMISS-RULES.md): while you are typing here, the first press outside
  // the editor ENDS the typing (commits, as the listener above always did) and
  // does nothing else — it does not select the annotation under it, switch the
  // tool, press the toolbar button or start a new mark. Controls that act on
  // the text (the formatting bar, the mini toolbar, the font colour picker —
  // the same opt-outs as above), other popover openers and other text fields
  // keep working at once. Registered with the shared guard because that runs
  // on window/capture, before every canvas listener that would otherwise act
  // on the same press. Escape stays with the listener above (it commits).
  useEffect(() => registerLightPopover({
    kind: 'typing',
    close: () => commitRef.current(),
    contains: (target) => Boolean(target?.closest?.('[data-text-edit-overlay]')),
    typingField: () => (committedRef.current ? null : editableRef.current),
    keepsTypingInPinch: true,
    endTyping: (event) => commitRef.current(event?.key === 'Escape' ? { via: 'escape' } : undefined),
    passes: (target) => Boolean(target?.closest?.('[data-rich-text-toolbar], [data-mini-toolbar], [data-font-color-picker]'))
      || (isCallout && Boolean(target?.closest?.(CALLOUT_SETTINGS_SELECTOR))),
    escape: false,
  }), []);

  // #1664: on a phone the box can open without its field holding focus; a
  // letter then ran a tool shortcut (E: Eraser) and the tool switch threw the
  // new box away. While this editor is open, typing outside a field goes into
  // it: focusing it inside the keydown lets that same key land there.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (committedRef.current || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (typeof event.key !== 'string' || event.key.length !== 1) return;
      if (isTypingTarget(document.activeElement)) return;
      const field = editableRef.current;
      if (!field?.isConnected) return;
      field.focus({ preventScroll: true });
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Owner 2026-10-04: while a callout is open for typing, row 2 keeps the
  // Callout tool's settings (Width, Style, Arrowhead, colour) and they change
  // THIS callout (PDFViewer: the callout being typed in stands in for the
  // pick). A press there passes (above); once its menu closes, focus that
  // landed back on a row-2 control returns to the text so typing carries on.
  const settingsPressRef = useRef(false);
  useEffect(() => {
    if (!isCallout) return undefined;
    const onFocusIn = (e) => {
      if (!settingsPressRef.current || committedRef.current) return;
      const t = e.target;
      if (!(t instanceof Element) || !t.closest('[data-chrome-settings-holder]')) return;
      // A menu still open owns the focus (keyboard choice in it); only a
      // trigger left holding focus after its menu closed hands it back.
      if (document.querySelector('[data-annotation-dropdown-popover], [data-annotation-size-popover]')) return;
      requestAnimationFrame(() => {
        if (committedRef.current) return;
        if (document.querySelector('[data-annotation-dropdown-popover], [data-annotation-size-popover]')) return;
        editableRef.current?.focus({ preventScroll: true });
      });
    };
    const onKeyDown = (e) => { if (e.key === 'Tab') settingsPressRef.current = false; };
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isCallout]);

  // ---------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------
  const s = styleRef.current;
  const g = geomRef.current;
  const outerH = liveOuterH;
  const innerW = Math.max(0, g.outerW - 2 * pad);
  const descender = s.fontSize * 0.35;

  const contentStyle = isCallout
    ? buildCalloutTextContentStyle({
      innerWidth: innerW,
      boxHeightWithDescenders: outerH + descender,
      textAlign: s.textAlign,
      verticalAlign: s.verticalAlign,
      fontSize: s.fontSize,
      fontFamily: s.fontFamily,
      // UX (2026-07-17): pass the style flags through so the editor shows
      // bold/italic/underline/strikethrough live — the committed SVG render
      // now draws them too (buildCalloutTextContentStyle), so edit and view
      // stay visually identical (no style pop when leaving edit mode).
      fontWeight: s.fontWeight,
      fontStyle: s.fontStyle,
      underline: s.underline,
      linethrough: s.linethrough,
      color: s.fill,
      lineHeight: s.lineHeight,
      wrapWords: !!s.wrapWords,
    })
    : buildPlainTextContentStyle({
      innerWidth: innerW,
      innerDisplayHeight: Math.max(0, outerH - 2 * pad) + descender,
      fontSize: s.fontSize,
      fontFamily: s.fontFamily,
      fontWeight: s.fontWeight,
      fontStyle: s.fontStyle,
      color: s.fill,
      textAlign: s.textAlign,
      verticalAlign: s.verticalAlign,
      underline: s.underline,
      linethrough: s.linethrough,
      lineHeight: s.lineHeight,
      wrapWords: !!s.wrapWords,
    });

  return (
    <div
      ref={wrapperRef}
      data-text-edit-overlay
      data-page-number={pageNumber}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'visible',
        pointerEvents: 'none',
        zIndex: 101,
        // UX (2026-07-17): the editor overlay must never act as the viewer's
        // scroll anchor. Callout text is vertically centered (justifyContent
        // 'center' in buildCalloutTextContentStyle), so each wrap transiently
        // shifts the text block up half a line during the forced layout in
        // broadcastLiveBounds (scrollHeight read runs before React commits the
        // grown container height); Chrome's scroll anchoring compensated by
        // scrolling the WHOLE PAGE up ~8px per wrap while typing in a callout.
        // Plain text is top-aligned so its text block never moves — that's why
        // textboxes never scrolled. Opting the overlay subtree out of anchor
        // candidacy makes callout typing behave exactly like textbox typing:
        // page stays still while the box is visible, and native caret-follow
        // (untouched by overflow-anchor) still reveals the caret when it truly
        // crosses the viewport edge — same as the textbox path. Verified with
        // scrollTop instrumentation both ways; do NOT re-add anchoring here.
        overflowAnchor: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: pageWidth,
          height: pageHeight,
          transform: `scale(${effScale.x}, ${effScale.y})`,
          transformOrigin: '0 0',
          pointerEvents: 'none',
        }}
      >
        <div
          ref={boxRef}
          data-keyboard-reveal-target=""
          data-keyboard-reveal-defer=""
          // The pair sits under the box's descender strip, which grows with zoom.
          data-keyboard-reveal-margin={ACTION_BOX_GAP + ACTION_TOUCH_TARGET + ACTION_EDGE_MARGIN + Math.ceil(s.fontSize * TEXT_DESCENDER_RATIO * effScale.y)}
          // #1664: a finger on the box must reach it, not pan the page (the
          // scroller lets [data-pan-interactive] presses through), and a tap
          // on its padding focuses the field: touch may send no mousedown.
          data-pan-interactive="true"
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' || e.target === editableRef.current) return;
            if (editableRef.current?.contains(e.target)) return;
            editableRef.current?.focus({ preventScroll: true });
          }}
          onMouseDown={(e) => {
            // Clicks in the gutter/padding keep focus in the editor.
            if (e.target !== editableRef.current) {
              e.preventDefault();
              // preventScroll: clicking the box's own padding must not move the
              // page under the user's finger.
              editableRef.current?.focus({ preventScroll: true });
            }
          }}
          style={{
            position: 'absolute',
            left: g.left,
            top: g.top,
            width: g.outerW,
            height: outerH,
            transform: g.angle ? `rotate(${g.angle}deg)` : undefined,
            transformOrigin: 'center center',
            pointerEvents: 'auto',
            cursor: 'text',
            // The SVG paints border/background from the liveBounds broadcast;
            // this box stays chromeless so there is exactly one visible box.
            background: 'transparent',
          }}
        >
          <div
            data-callout-row={isCallout ? s.verticalAlign || 'middle' : undefined}
            // Dark pages: black words typed on the page show in soft white.
            data-words-on-paper={wordsOnPaper(isNewText
              ? s.backgroundColor
              : (annotationData?.backgroundColor || annotationData?.data?.boxFill))}
            style={{
              position: 'absolute',
              left: pad,
              top: padY,
              ...contentStyle,
              // The editor must never clip the caret while a growth broadcast
              // is in flight; the SVG box clips the committed view instead.
              overflow: 'visible',
            }}
          >
            <div
              ref={editableRef}
              contentEditable="plaintext-only"
              suppressContentEditableWarning
              // Owner 2026-11-12: spelling correction everywhere, text marks
              // included (red underlines while typing; fixes on right-click
              // and from the phone keyboard).
              spellCheck
              onInput={(e) => {
                const history = typingHistoryRef.current;
                if (history) history.record(readText() ?? '', caretOffsetIn(editableRef.current), e.nativeEvent?.inputType);
                broadcastLiveBounds();
                publishBridge();
              }}
              onKeyDown={(e) => {
                const which = typingHistoryRef.current ? typingUndoKey(e) : null;
                if (which) { e.preventDefault(); e.stopPropagation(); applyTypingStep(which); }
              }}

              style={{
                width: '100%',
                outline: 'none',
                caretColor: '#007AFF',
                minHeight: '1em',
                // Never let the flex column squeeze the editor's box below
                // its content — vertical centering must center the REAL text
                // block, and height measurement reads this element.
                flexShrink: 0,
                // Inherit every text property from the shared style contract
                // container above — declaring none here is the point.
              }}
            />
          </div>
        </div>
      </div>
      {/* UX 2026-09-17 (revision-2 palette): the tick/cross pair below is the
          app's ONE light-surface control — a white disc and a blue disc drawn on
          the page, not on app chrome. tokens.css is a dark-surface set: its
          lightest ink is 1.8:1 on white and --text-disabled "fails contrast on
          purpose", so neither can ring or fill a control a user must see and tap.
          The rings and the cross therefore keep their literals (#cbd5e1 ring and
          #475569 cross on white, #1d4ed8 ring on the #2563eb tick). Guarded by
          tests/textEditActionDiscPalette.test.mjs. */}
      {actionAnchor && (
        // A page-sized clip box: the pair can never stick out past the page
        // and grow the PDF scroller's scroll area (which would move what is
        // visible, which would move the pair...). Placement keeps it on the
        // page anyway; this makes that a guarantee.
        <div
          ref={actionClipRef}
          data-page-anchored-controls-clip
          style={{
            position: 'absolute',
            inset: 0,
            overflow: 'clip',
            contain: 'paint',
            pointerEvents: 'none',
            zIndex: ACTION_PAIR_Z_INDEX,
          }}
        >
          {/* The lane: where the pair sits on the page. Usually exactly the
              pair; under a box wider than the screen it spans the box and the
              pair slides along it with CSS sticky (no JavaScript per scroll). */}
          <div
            data-text-edit-actions-lane
            style={{
              position: 'absolute',
              left: actionAnchor.left,
              top: actionAnchor.top,
              width: actionAnchor.laneWidth,
              height: ACTION_TOUCH_TARGET,
              pointerEvents: 'none',
            }}
          >
          <div
            ref={actionPairRef}
            // data-text-edit-overlay: the outside-click commit handler treats
            // anything inside the overlay as "still editing" (the pair sits in
            // the wrapper that carries it, and keeps its own copy so that never
            // depends on where it is mounted).
            data-text-edit-overlay
            data-text-edit-actions
            data-page-anchored-control="text-edit-actions"
            data-action-side={actionAnchor.side}
            // In the page, the PDF scroller's own press handling sees these
            // taps first: this is its documented "a control, not the page"
            // seam, so a tap is never turned into a pan (whose touchstart
            // preventDefault would swallow the click on an iPhone).
            data-pan-interactive="true"
            style={{
              // Page CSS px inside this overlay's wrapper (not the scaled
              // page-space div), so the browser carries it with the page and it
              // stays a constant 20/44px at every zoom.
              position: actionAnchor.sticky ? 'sticky' : 'relative',
              left: actionAnchor.sticky ? ACTION_EDGE_MARGIN : 0,
              right: actionAnchor.sticky ? ACTION_EDGE_MARGIN : undefined,
              margin: actionAnchor.sticky ? '0 auto' : 0,
              width: ACTION_PAIR_WIDTH,
              height: ACTION_TOUCH_TARGET,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: ACTION_PAIR_GAP,
              pointerEvents: 'auto',
              zIndex: ACTION_PAIR_Z_INDEX,
              // One screen size through a zoom, held at the edge nearest the box.
              transform: 'scale(var(--screen-size-k, 1))',
              transformOrigin: actionPairOrigin(actionAnchor.side),
            }}
            // Press handling is native (see the actionPairRef effect): inside
            // the page, the page's own native listeners would otherwise see
            // the press before React's root handlers could stop it.
          >
            <button
              type="button"
              // UX: cross = discard. Reverts to the text the box had when this
              // edit began; on a brand-new box (or a brand-new callout) there
              // was no earlier text, so the box is removed instead. Matches
              // Drawboard, which pairs its tick with a cross that throws the
              // edit away.
              {...tip('Discard changes', 'below')}
              aria-label="Discard changes"
              data-text-edit-action="discard"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); cancelRef.current(); }}
              style={ACTION_TAP_PAD_STYLE}
            >
              <span style={actionDiscStyle('#ffffff', '#cbd5e1')}>
                <Icon name="close" size={ACTION_GLYPH_SIZE} color="#475569" />
              </span>
            </button>
            <button
              type="button"
              // UX: tick = keep. Same commit the Escape key and a click outside
              // the box perform, given its own button so committing is never a
              // guess. Drawboard reference: round tick under the open text box.
              {...tip('Keep text', 'below')}
              aria-label="Keep text"
              data-text-edit-action="keep"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); commitRef.current({ flush: true }); }}
              style={ACTION_TAP_PAD_STYLE}
            >
              <span style={actionDiscStyle('#2563eb', '#1d4ed8')}>
                <Icon name="check" size={ACTION_GLYPH_SIZE} color="#ffffff" />
              </span>
            </button>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}

// The 44px tap target itself is invisible — the user sees only the 24px disc
// the button wraps (see ACTION_* constants and the Drawboard note above). Its
// hover, press, focus ring and where the disc sits in it: states.css.
const actionPairOrigin = (side = '') => {
  if (side === 'right') return '0 50%';
  if (side === 'left') return '100% 50%';
  const x = side.endsWith('-start') ? '0' : side.endsWith('-end') ? '100%' : '50%';
  return `${x} ${side.startsWith('above') ? '100%' : '0'}`;
};

const ACTION_TAP_PAD_STYLE = {
  width: ACTION_TOUCH_TARGET,
  height: ACTION_TOUCH_TARGET,
  margin: 0,
  border: 'none',
  background: 'transparent',
  display: 'flex',
  alignItems: 'center',
  cursor: 'pointer',
  WebkitTapHighlightColor: 'transparent',
};

function actionDiscStyle(background, borderColor) {
  return {
    width: ACTION_BUTTON_VISUAL,
    height: ACTION_BUTTON_VISUAL,
    borderRadius: '50%',
    background: `var(--disc-fill, ${background})`,
    border: `1px solid ${borderColor}`,
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 1px 3px rgba(15,23,42,0.28)',
  };
}
