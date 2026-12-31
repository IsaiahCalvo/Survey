/*
 * One tool's settings drawer (KAL-1064): what the tool can be set to, what each
 * row shows, and the rows themselves. The phone's strip reads the same settings,
 * so the strip and the drawer can never disagree.
 *
 * Walkthru runs this file as it is (it hands over an `api` with the same names),
 * so a drawer is changed here once for both apps. The card it stands in, with
 * its slide, dim and Back, belongs to each app.
 *
 * `api.host` is for an app that keeps some of a tool's choices itself. When it is
 * there it decides which of these rows show, and holds their values:
 *   title                      the drawer's name
 *   measure                    what a measuring tool measures (MEASURE_LABELS)
 *   penType {value, onPick}    the Type row
 *   hatch   {value, onPick}    the Hatch row
 *   curve   {on, set}          the Curve button
 *   endings {start, end, pick} the Endings rows
 *   cloudOnly                  a tool that only draws clouds: Bump, no Style
 *   maxWidth, minOpacity       the app's own limits (minOpacity is 0 to 1)
 */
import { useEffect, useRef, useState } from 'react';
import CloudBumpInput from '../components/CloudBumpInput.jsx';
import Expander from '../components/Expander.jsx';
import { SheetCountButton, SheetCounts } from './SheetCounts.jsx';
import Icon from '../Icons';
import { COUNTER_SIZE_MAX, COUNTER_SIZE_MIN, ANNOTATION_WIDTH_DECIMALS } from '../utils/annotationSize';
import { PRESET_COLORS } from '../components/CompactColorPicker';
import { isFeatureOn } from '../featureFlags.js';
import LineEndingsPicker, { LineEndingsPanel, useLineEndingsControl } from '../components/LineEndingsPicker.jsx';
import { usePenType } from '../utils/penTypes.js';
import { setToolHatch, useToolHatch } from '../utils/toolHatch.js';
import { composeTextColor, splitTextColor } from '../utils/textColorOpacity';
import { resolveFontSizeDraft } from '../utils/fontSizeDraft.js';
import { PenTypeSegments, SheetHatchRow, SheetOpacitySlider, SheetPreview, SheetRow, SheetScaleSlider, SheetSection, SheetSegmented, SheetSizeField, SheetSwatchRow } from './MobileToolSheetControls';
import { ARROWHEAD_MENU_ORDER, ARROWHEAD_SHORT_LABELS } from '../components/Callout/types';
import MotionPresence from '../components/MotionPresence.jsx';
import { useTooltip } from '../components/Tooltip';
import SheetColorPicker from './SheetColorPicker.jsx';
import { colourLabel } from '../utils/quickStylePresets.js';
import { useMoreBelow } from '../hooks/useMoreBelow.js';
import { useBackLayer } from '../utils/backNavigation.js';
import { usePolylineCurve } from '../hooks/usePolylineCurve.js';
import { POLYLINE_CURVE_SET_EVENT } from '../utils/polySpline.js';
import { textAlignRowIsLive } from '../utils/textAlignGrid.js';

const WIDTH_TOOLS = new Set(['pen', 'highlighter', 'tape', 'rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'text', 'callout', 'counter']);
const FILL_TOOLS = new Set(['rect', 'ellipse', 'polygon', 'text', 'callout', 'counter']);
// UX 2026-09-09: polygon and polyline join the shape tools that get a border
// style picker on mobile, so their Cloud option has somewhere to live.
const BORDER_STYLE_TOOLS = new Set(['rect', 'ellipse', 'polygon', 'polyline', 'line', 'arrow', 'text', 'callout']);

// UX 2026-09-17 (owner): the settings sheet's palette opens with the same
// quick colours the strip's dots offer, then its own longer tail. Its old first
// three were a red that matched, a blue that did not (#4A90E2 against the dot's
// #0000FF) and a green that did not (#27C07D against #00FF00) — near-misses a
// single tap apart from the dots above them. Those are gone; the tail keeps the
// colours the dots do not carry.
// RESTORED 2026-09-23 (owner: "We had panels for every single annotation ...
// The only thing that we had fixed regarding this lower panel ... was the color
// picker"). The 2026-09-22 row-list rebuild deleted this palette with the
// panel's row of colour circles; both are back. The panel's big swatch opens the
// NEW shared picker sheet, which is the one change the owner asked for.
// Owner 2026-10-02 (Test 19): the row is EIGHT equal cells across the sheet's
// 16px gutter - seven colours and the custom colour - so it always fits the
// width exactly with every circle a 44px target. To make room for the custom
// cell the slate #1e293b left the row: it sat beside black and read as black
// on the dark sheet. It is still the text box's default colour; when it (or
// any colour not in the row) is in force, the custom cell shows it, ringed.
// Owner 2026-10-02 (phone/desktop consistency): ONE preset row everywhere -
// the desktop picker's eight (CompactColorPicker PRESET_COLORS, which opens
// with the three quick colours), then the custom cell. The phone's own tail
// (#F4D35E #ffffff #C7A7FF #FF8A3D) is gone; any of those is still one tap away
// in the custom cell's picker.
const MOBILE_ANNOTATION_COLORS = PRESET_COLORS;

// Human labels for the edit-sheet header, per tool. (demo AnnotationEditPanel
// titles the sheet with the annotation kind — App.tsx tool set.)
export const TOOL_LABELS = {
  pen: 'Pen',
  highlighter: 'Highlighter',
  rect: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
  polyline: 'Polyline',
  line: 'Line',
  arrow: 'Arrow',
  counter: 'Counter',
  text: 'Text',
  callout: 'Callout',
  // 2026-09-23: the eraser has a "..." and a settings panel like every tool.
  eraser: 'Eraser',
  tape: 'Tape',
};

/* A measuring tool's drawer says what it measures, not the shape it draws with
   (a Length is a line inside, an Area a polygon). KAL-1064. */
const MEASURE_LABELS = {
  length: 'Length',
  polylength: 'Polylength',
  perimeter: 'Perimeter',
  area: 'Area',
  wallArea: 'Wall area',
  volume: 'Volume',
  angle: 'Angle',
};
const MEASURE_SAMPLES = { wallArea: 'wall' };

// What a tool draws with until it has a color of its own.
const NEW_LINE_COLOR = '#ff0000';
const NEW_FILL_COLOR = '#ffffff';

export const toHexColor = (value, fallback = '#d8a84e') => {
  const source = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(source)) return source;
  if (/^#[0-9a-f]{3}$/i.test(source)) {
    return `#${source.slice(1).split('').map((char) => `${char}${char}`).join('')}`;
  }
  const rgb = source.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!rgb) return fallback;
  return `#${rgb.slice(1, 4).map((part) => Math.max(0, Math.min(255, Number(part))).toString(16).padStart(2, '0')).join('')}`;
};

/** A line at its real weight — 12px in a pill, 24px in a menu row (board 15). */
export const strokeSample = (width, length) => (
  <span
    style={{
      display: 'block',
      width: length,
      height: 0,
      borderTop: `${Math.max(1, Math.min(6, Number(width) || 1))}px solid currentColor`,
      borderRadius: 1,
    }}
  />
);

/* Board 15's four line-style samples, at the two lengths the board uses. Cloud
   is the Drawboard-style scallop: three bumps plus the two half-bumps that make
   the run read as a continuous edge. */
const LINE_STYLE_SAMPLE_ICONS = {
  solid: 'lineSampleSolid',
  dashed: 'lineSampleDashed',
  dotted: 'lineSampleDotted',
  longDash: 'lineSampleLongDash',
  dashDot: 'lineSampleDashDot',
  cloud: 'lineSampleCloud',
};
// Owner 2026-10-02 (phone/desktop consistency): the samples are the desktop's
// own Icons.jsx drawings (the phone's cloud used to be a redrawn scallop).
const lineStyleSample = (style, length) => (
  <Icon name={LINE_STYLE_SAMPLE_ICONS[style] || 'lineSampleSolid'} size={length} color="currentColor" />
);

/* Board 15's arrowhead drawings — the head itself, on a shaft, so the menu reads
   as "what the end of my arrow will look like" rather than as a list of words.
   Keys are the app's own arrowhead vocabulary (ARROWHEAD_STYLES). */
const arrowheadSample = (style, size) => {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true };
  const stroke = { stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round', strokeLinejoin: 'round' };
  if (style === 'none') {
    return <svg {...common}><path d="M3 12H21" {...stroke} /></svg>;
  }
  if (style === 'vShape' || style === 'openTriangle') {
    return (
      <svg {...common}>
        <path d="M3 12H21" {...stroke} />
        <path d="M15 7L21 12L15 17" {...stroke} />
      </svg>
    );
  }
  if (style === 'openCircle') {
    return (
      <svg {...common}>
        <path d="M3 12H15" {...stroke} />
        <circle cx="18" cy="12" r="3" {...stroke} />
      </svg>
    );
  }
  if (style === 'square') {
    return (
      <svg {...common}>
        <path d="M3 12H15" {...stroke} />
        <rect x="15" y="9" width="6" height="6" {...stroke} />
      </svg>
    );
  }
  if (style === 'diamond') {
    return (
      <svg {...common}>
        <path d="M3 12H15" {...stroke} />
        <path d="M18 9L21 12L18 15L15 12Z" {...stroke} />
      </svg>
    );
  }
  if (style === 'horizontalLine') {
    return (
      <svg {...common}>
        <path d="M3 12H18" {...stroke} />
        <path d="M18 7.5V16.5" {...stroke} />
      </svg>
    );
  }
  if (style === 'slash') {
    return (
      <svg {...common}>
        <path d="M3 12H18" {...stroke} />
        <path d="M15 16.5L21 7.5" {...stroke} />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M3 12H16" {...stroke} />
      <path d="M13 8L19 12L13 16Z" fill="currentColor" {...stroke} />
    </svg>
  );
};

/* Board 16's Arrow-ends drawings: lucide move-right / move-horizontal / minus,
   all the same length so the three read as one control changing its ends.
   These are the SHARED glyphs from src/Icons.jsx, which the desktop pass added
   for the identical dropdown in its own bar (board 10) - so the bar and the
   sheet draw the same three arrows. The phone pass had them inline because that
   set had not landed yet.
   The sizes are the sheet's own: 15px in the pill's preview, 18px in a menu row,
   where board 15 draws a row's sample longer than the trigger's. */
const ARROW_ENDS_OPTIONS = [
  { value: 'end', label: 'End', icon: 'moveRight' },
  { value: 'both', label: 'Both', icon: 'moveHorizontal' },
  { value: 'none', label: 'None', icon: 'arrowEndsNone' },
].map((option) => ({
  ...option,
  preview: <Icon name={option.icon} size={15} color="currentColor" />,
  menuPreview: <Icon name={option.icon} size={18} color="currentColor" />,
}));

/* The desktop bar's own lists. Single-name fonts only: a CSS fallback stack
   drifts the Fabric text cursor (gotcha 2026-04-08). */
export const MOBILE_FONT_FAMILY_OPTIONS = ['Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana']
  .map((family) => ({ value: family, label: family }));

const MOBILE_FONT_SIZE_PRESETS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72];

/* The settings sheet shows all six fonts at once, each in its own face; the
   long two are shortened on the button (the accessible name stays the full
   one). */
const MOBILE_FONT_SHORT_NAMES = { 'Times New Roman': 'Times', 'Courier New': 'Courier' };

/* The numbers under each size slider, at even gaps (owner 2026-12-30). The ends
   are the tool's own limits; a cloud's Bump runs 1..20 (the desktop's clamp). */
const SHEET_SIZE_STOPS = {
  width: [1, 2, 5, 10, 20, 50],
  tape: [1, 2, 5, 10, 20, 50, 100],
  eraser: [1, 5, 10, 20, 50, 100],
  counter: [COUNTER_SIZE_MIN, 8, 16, 32, COUNTER_SIZE_MAX],
  bump: [1, 2, 5, 10, 20],
  text: [8, 12, 18, 36, 72],
};

/* Board 12 + the units ruling: a size field says "16 pt", never a bare "16". A
   size the presets do not hold — one typed on the desktop, one carried in by an
   imported mark — is prepended so the pill never lies about the text in force,
   exactly as the desktop dropdown does. */
export const mobileFontSizeOptions = (current) => {
  const size = Number(current);
  const live = Number.isFinite(size) ? size : 16;
  const sizes = MOBILE_FONT_SIZE_PRESETS.includes(live)
    ? MOBILE_FONT_SIZE_PRESETS
    : [live, ...MOBILE_FONT_SIZE_PRESETS];
  return sizes.map((value) => ({ value: String(value), label: `${value} pt` }));
};

/* The app's own alignment glyphs (src/Icons.jsx, drawn for board 12), one per
   choice in the settings panel's two alignment rows (owner 2026-10-02). The
   live text strip's button draws the nine spots with the current one lit, as
   the desktop bar's does (KAL-1024). */
const ALIGNMENT_ICONS = {
  left: 'alignLeft', center: 'alignCenter', right: 'alignRight',
  top: 'alignTop', middle: 'alignMiddle', bottom: 'alignBottom',
};

/* The Text card's "Text size" field. Review 2026-09-23: it used to save on
   every keystroke, so typing 24 on a picked text box saved 2 and then 24 (two
   undo steps, and collaborators saw 2pt text in between). It now keeps a draft
   while typing (and may be cleared), and saves once on blur or Enter,
   clamped to the live editor's 6-200 range; an empty or invalid draft puts
   the current size back.
   Hardening 2026-09-23: the iOS number keypad has no Enter and closing the
   sheet can unmount the field without a blur, which lost the typed size. A
   pending valid draft is now also saved when the field unmounts - once (the
   draft is cleared by whichever save runs first), clamped, and not at all
   when it equals the current size (resolveFontSizeDraft). */
function MobileFontSizeField({ value, onCommit }) {
  const [draft, setDraftState] = useState(null);
  // The draft is read from a ref so Enter-then-blur (or Escape-then-blur)
  // settles exactly once, whatever render the blur handler came from.
  const draftRef = useRef(null);
  const setDraft = (next) => {
    draftRef.current = next;
    setDraftState(next);
  };
  // The latest size and save callback, for the unmount save below.
  const latestRef = useRef({ value, onCommit });
  latestRef.current = { value, onCommit };
  // Picked boxes with different sizes (null) show none.
  const shown = draft ?? String(value ?? '');
  const commit = () => {
    const pending = draftRef.current;
    if (pending === null) return;
    setDraft(null);
    const fontSize = resolveFontSizeDraft(pending, value);
    if (fontSize !== null) onCommit?.(fontSize);
  };
  useEffect(() => () => {
    const pending = draftRef.current;
    draftRef.current = null;
    const fontSize = resolveFontSizeDraft(pending, latestRef.current.value);
    if (fontSize !== null) latestRef.current.onCommit?.(fontSize);
  }, []);
  return (
    <input
      inputMode="numeric"
      aria-label="Font size"
      placeholder={value === null ? 'Mixed' : undefined}
      value={shown}
      onChange={(event) => setDraft(event.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/* The Text card's alignment rows, shared by the settings panel (text defaults)
   and the live text-edit strip's alignment button (the editor's own state).
   `keepFocus` is the live editor's pointerdown guard; the defaults panel passes
   none. Labels are the panel's own ("Left horizontal alignment", US "Center"). */
export function MobileTextAlignmentCard({ textAlign = 'left', verticalAlign = 'top', onTextAlign, onVerticalAlign, keepFocus, canMoveUpDown = true }) {
  // One row (KAL-1064): across, then up and down, three each.
  return (
    <SheetSection className="mobile-tool-sheet__alignment">
      <SheetRow label="Align" className="is-pair">
        <div className="mobile-tool-sheet__seg mobile-pdf-text-defaults__alignments" role="toolbar" aria-label="Text alignment">
          {['left', 'center', 'right'].map((alignment) => (
            <button
              key={alignment}
              type="button"
              aria-label={`${alignment[0].toUpperCase()}${alignment.slice(1)} horizontal alignment`}
              aria-pressed={textAlign === alignment}
              className={textAlign === alignment ? 'is-active' : ''}
              onPointerDown={keepFocus}
              onClick={() => onTextAlign?.(alignment)}
            >
              <Icon name={ALIGNMENT_ICONS[alignment]} size={18} color="currentColor" />
            </button>
          ))}
        </div>
        {/* KAL-1024: callouts too. A box that hugs its words has nowhere to
            move them, so its other two rows are dimmed. */}
        <div className="mobile-tool-sheet__seg mobile-pdf-text-defaults__alignments" role="toolbar" aria-label="Vertical text alignment">
          {['top', 'middle', 'bottom'].map((alignment) => (
            <button
              key={alignment}
              type="button"
              aria-label={`${alignment === 'middle' ? 'Center' : `${alignment[0].toUpperCase()}${alignment.slice(1)}`} vertical alignment`}
              aria-pressed={verticalAlign === alignment}
              className={verticalAlign === alignment ? 'is-active' : ''}
              disabled={!textAlignRowIsLive(alignment, { verticalAlign, canMoveUpDown })}
              onPointerDown={keepFocus}
              onClick={() => onVerticalAlign?.(alignment)}
            >
              <Icon name={ALIGNMENT_ICONS[alignment]} size={18} color="currentColor" />
            </button>
          ))}
        </div>
      </SheetRow>
    </SheetSection>
  );
}

/* The Text side's Size row: the font-size presets as a slider and the typed
   field beside it (MobileFontSizeField keeps its save-once contract). A drag
   shows its value as it goes and saves ONCE on release, so dragging over a
   picked text box is one undo step, not one per preset passed. */
function MobileTextSizeRow({ value, onCommit }) {
  const [sliding, setSliding] = useState(null);
  const shown = sliding ?? value;
  return (
    <SheetRow label="Size" className="is-marked">
      <SheetScaleSlider
        ariaLabel="Text size"
        stops={SHEET_SIZE_STOPS.text}
        value={shown}
        unit="pt"
        onSlide={setSliding}
        onRelease={(fontSize) => {
          setSliding(null);
          if (fontSize !== Number(value)) onCommit?.(fontSize);
        }}
      />
      <label className="mobile-tool-sheet__field">
        <MobileFontSizeField value={shown} onCommit={onCommit} />
        <span aria-hidden="true">pt</span>
      </label>
    </SheetRow>
  );
}

// The drawer's preview; a line shows its own Start and End heads, a pen its type.
function ToolSheetPreview({ api, tool, endsOn, preview }) {
  const ends = useLineEndingsControl(api, tool);
  const ownPenType = usePenType();
  const penType = api.host ? api.host.penType?.value || 'basic' : ownPenType;
  const headed = endsOn && ends && !preview.measure && (preview.kind === 'line' || preview.kind === 'polyline');
  return (
    <SheetPreview
      {...preview}
      penType={isFeatureOn('pen-types') ? penType : 'basic'}
      ends={headed ? { start: ends.start, end: ends.end } : preview.ends}
    />
  );
}
/** What is open inside the drawer, and the tools' own remembered choices. */
export function useToolDrawer() {
  // The colour picker in the drawer's place: null | 'textColor' | 'fill' | 'stroke'.
  const [colorPicker, setColorPicker] = useState(null);
  // The Counter's list of counts, in the drawer's place.
  const [countsOpen, setCountsOpen] = useState(false);
  const [tab, setTab] = useState('text');
  const [colorSection, setColorSection] = useState('fill');
  const polylineCurve = usePolylineCurve();
  const toolHatch = useToolHatch();
  return {
    colorPicker, setColorPicker, countsOpen, setCountsOpen, tab, setTab, colorSection, setColorSection, polylineCurve, toolHatch,
  };
}

/** The drawer's own card: which rows it holds (its height), and whether the
    picker or the counts have its place. */
export function toolDrawerClass(tool, drawer, { isEraser, sheetTab, sheetPreview, colorPickerConfig }) {
  return `mobile-tool-sheet is-${isEraser ? 'eraser' : sheetTab} for-${sheetPreview.kind}${tool === 'callout' ? ' is-callout' : ''}${colorPickerConfig || drawer.countsOpen ? ' is-picking' : ''}`;
}

/** Everything the strip and the drawer show for `tool`, and what each change does. */
export function toolSettings(api, tool, drawer) {
  const { colorPicker, setColorPicker, tab: textDefaultsTab, colorSection: textShapeColorSection, polylineCurve, toolHatch } = drawer;
  const isEraser = tool === 'eraser';
  const host = api.host || null;
  // w41: the picked mark(s) decide what can change - a partly erased or
  // imported pen stroke has no width to set, and a mixed pick offers only what
  // at least one picked mark has (PDFViewer selectionCapabilities).
  const selectionCaps = api.selectionCapabilities || null;
  const showWidth = isEraser || (WIDTH_TOOLS.has(tool) && selectionCaps?.width !== false);
  const showFill = FILL_TOOLS.has(tool) && typeof api.handleFillColorChange === 'function';
  const showBorderStyle = BORDER_STYLE_TOOLS.has(tool) && typeof api.setLineBorderStyle === 'function'
    && selectionCaps?.lineStyle !== false;
  const showArrowhead = (tool === 'arrow' || tool === 'callout') && typeof api.setArrowheadStyle === 'function';
  // A measuring tool draws with a line, polyline or polygon but is its own tool:
  // its own name, its own sample, and no heads, curve or hatch to set.
  const measure = host ? host.measure || null : !api.selectionCount && ['line', 'polyline', 'polygon', 'rect'].includes(tool) ? (api.measureMode || null) : null;
  const lineEndingsOn = host ? Boolean(host.endings) : ['arrow', 'line', 'polyline'].includes(tool) && !measure && isFeatureOn('line-endings') && (api.selectionCount || 0) <= 1;
  const showStroke = !isEraser && (WIDTH_TOOLS.has(tool) || FILL_TOOLS.has(tool));
  const sizeLabel = isEraser || tool === 'counter' ? 'Size' : 'Width';
  const sizeValue = isEraser ? api.eraserSizeInputValue : api.strokeWidthInputValue;
  const sizeMin = tool === 'counter' ? COUNTER_SIZE_MIN : 1;
  const sizeMax = isEraser || tool === 'tape' ? 100 : tool === 'counter' ? COUNTER_SIZE_MAX : host?.maxWidth || 50;
  const handleSizeDraft = (value) => {
    const handler = isEraser ? api.handleEraserSizeInputChange : api.handleStrokeWidthInputChange;
    handler?.({ target: { value } });
  };
  const handleSizeCommit = (value) => {
    const handler = isEraser ? api.handleEraserSizeInputBlur : api.handleStrokeWidthInputBlur;
    handler?.({ currentTarget: { value } });
  };
  const handleSizeFocus = (focused) => {
    if (isEraser) api.setIsEraserSizeFocused?.(focused);
    else api.setIsStrokeWidthFocused?.(focused);
  };

  const textDefaults = api.textStyleDefaults || {
    fontColor: '#1e293b',
    fontFamily: 'Arial',
    fontSize: 16,
    bold: true,
    italic: false,
    underline: false,
    strike: false,
    textAlign: 'left',
    verticalAlign: 'top',
  };
  // UX 2026-09-23: with a text box or callout selected, PDFViewer publishes
  // ITS text style here and writes changes to it (utils/selectedTextFormatting);
  // `meta` is the colour picker's drag phase, so a drag is one undo step. The
  // third argument is ONLY what this control changed, so a picked mark is
  // patched with that alone (never this render's possibly stale other fields).
  const updateTextDefaults = (patch, meta) => api.onTextStyleDefaultsChange?.({ ...textDefaults, ...patch }, meta, patch);
  // 2026-07-12 (Phase E, demo parity — matrix §6): the full edit panel opens
  // for EVERY annotation tool (demo AnnotationEditPanel), not just text/callout.
  // Non-text tools show only the shape-side cards; the eraser shows its own card.
  const isTextTool = tool === 'text' || tool === 'callout';
  const sheetTitle = host?.title || MEASURE_LABELS[measure]
    || (tool === 'rect' && !api.selectionCount && api.lineBorderStyle === 'cloud' ? 'Cloud' : TOOL_LABELS[tool])
    || 'Annotation';
  // Effective panel tab: text/callout keep the Text/Shape segmented control;
  // pen/shape/counter force the shape-side cards.
  const sheetTab = isTextTool ? textDefaultsTab : 'shape';
  // Tools without a fill (pen/highlighter/line/arrow/polyline) collapse the
  // shape colour card to a single Stroke section (no Fill/Stroke sub-tabs).
  const hasFillSheet = FILL_TOOLS.has(tool);
  const shapeSection = hasFillSheet ? textShapeColorSection : 'stroke';
  const shapeColor = shapeSection === 'fill'
    ? toHexColor(api.fillColor, NEW_FILL_COLOR)
    : toHexColor(api.strokeColor, NEW_LINE_COLOR);
  const applyShapeColor = (color) => {
    if (shapeSection === 'fill') {
      api.handleFillColorChange?.(color);
      // A shape with no fill is a fill at 0% opacity, so a circle tapped on the
      // Fill tab would change a colour nobody can see. Picking a fill makes it
      // visible; a fill that already has a strength keeps it.
      if (Number(api.fillOpacity) === 0) api.handleFillOpacityChange?.(100);
    } else api.handleStrokeColorChange?.(color);
  };
  // A counter's two colours are its pin (the fill) and the number printed on it
  // (the stroke), so its second tab is "Number" - the same word the colour
  // picker's tab uses for it.
  const shapeSectionLabel = (section) => {
    if (section === 'fill') return 'Fill';
    // Owner 2026-09-23: one word app-wide - the colour picker's tabs say
    // "Border", so this panel does too (it said "Stroke").
    return tool === 'counter' ? 'Number' : 'Border';
  };
  // Owner 2026-10-02 (Test 19): a pen's colour row said "Border color". A line
  // tool has ONE colour and the sheet just calls it "Color"; the channel word
  // is only spoken where there are two (Fill / Border, Fill / Number).
  const channelWord = hasFillSheet ? shapeSectionLabel(shapeSection) : '';
  // The opacity of the channel the colour row is on - the same value and the
  // same write the shared colour picker's Opacity slider uses for that tab.
  const channelOpacity = Math.round(Number(shapeSection === 'fill' ? (api.fillOpacity ?? 100) : (api.strokeOpacity ?? 100)));
  const channelOpacityHandler = shapeSection === 'fill' ? api.handleFillOpacityChange : api.handleStrokeOpacityChange;
  const otherOpacityHandler = shapeSection === 'fill' ? api.handleStrokeOpacityChange : api.handleFillOpacityChange;
  const widthMixed = !!api.selectionMixed?.width;
  const textColor = splitTextColor(textDefaults.fontColor);
  // w41: picked marks with different line styles read "Mixed" (no row
  // chosen) until one style is picked for all of them.
  const lineStyleMixed = !!api.selectionMixed?.lineStyle;
  const lineStylePlaceholder = lineStyleMixed ? 'Mixed' : undefined;
  const lineStyleValue = lineStyleMixed
    ? ''
    : api.lineBorderStyle === 'cloud' && !api.supportsCloudStyle
    ? 'solid'
    : (api.lineBorderStyle || 'solid');
  // Nightly 'eraser-look': Drawboard's Full / Partial, Full first, each with
  // its icon (a whole stroke, a broken one).
  const eraserModeOptions = isFeatureOn('eraser-look')
    ? [
      { value: 'entire', label: 'Full', ariaLabel: 'Full Eraser', icon: 'eraserModeFull' },
      { value: 'partial', label: 'Partial', ariaLabel: 'Partial Eraser', icon: 'eraserModePartial' },
    ]
    : [
      { value: 'partial', label: 'Partial', ariaLabel: 'Partial erase' },
      { value: 'entire', label: 'Whole', ariaLabel: 'Erase the whole mark' },
    ];
  const lineStyleOptions = [
    { value: 'solid', label: 'Solid' },
    { value: 'dashed', label: 'Dashed' },
    { value: 'dotted', label: 'Dotted' },
    // Nightly 'line-dashes' (not on a callout).
    ...(isFeatureOn('line-dashes') && tool !== 'callout'
      ? [{ value: 'longDash', label: 'Long dash' }, { value: 'dashDot', label: 'Dash-dot' }]
      : []),
    /* Cloud is offered on every shape a revision cloud can enclose or trace and
       never on an arrow, a counter or a single straight line. supportsCloudStyle
       mirrors the desktop gate exactly. */
    ...(api.supportsCloudStyle ? [{ value: 'cloud', label: 'Cloud' }] : []),
  ].map((option) => ({
    ...option,
    preview: lineStyleSample(option.value, 18),
    menuPreview: lineStyleSample(option.value, 24),
  }));
  // 'pen-types': how the armed Pen or Highlighter's width behaves.
  const penTypeOffered = host ? Boolean(host.penType)
    : (tool === 'pen' || tool === 'highlighter') && api.activeTool === tool && isFeatureOn('pen-types');
  const curveOffered = host ? Boolean(host.curve) : polylineCurve.available && !measure && (tool === 'polyline' || api.selectedPolyline);
  const polylineCurved = Boolean(curveOffered && (host ? host.curve.on : api.selectedPolyline ? api.selectedPolyline.curved : polylineCurve.on));
  const setPolylineCurved = (curved) => {
    if (host) { host.curve.set(curved); return; }
    polylineCurve.set(curved);
    if (api.selectedPolyline) window.dispatchEvent(new CustomEvent(POLYLINE_CURVE_SET_EVENT, { detail: { curved } }));
  };
  // The picked shape's own hatch, or the one the next shapes take.
  const hatchOffered = host ? Boolean(host.hatch) : isFeatureOn('hatch-fill') && (api.selectionCount
    ? Boolean(api.selectedHatch && api.setSelectedHatch)
    : ['rect', 'ellipse', 'polygon'].includes(tool));
  const shownHatch = !hatchOffered ? 'none' : (host ? host.hatch.value : api.selectionCount ? api.selectedHatch.pattern : toolHatch) || 'none';
  const applyHatchChoice = (pattern) => {
    if (host) host.hatch.onPick(pattern);
    else if (api.selectionCount) api.setSelectedHatch(pattern);
    else setToolHatch(pattern);
  };
  const arrowheadValue = api.arrowheadStyle || 'solidTriangle';
  /* PASS 7 (boards 15 + 16): the six heads the boards offer, in board order,
     each named with ONE word — None, Solid, Open, Circle, Square, Bar. The list
     and the words are the shared ARROWHEAD_MENU_ORDER / ARROWHEAD_SHORT_LABELS
     (src/components/Callout/types.js), which the desktop bar reads too, so the
     phone sheet and the desktop pill can never name the same head differently.
     This used to hold the app's PROSE names, stretched longer still ("Solid
     Triangle", "Horizontal Line"), and a 96px field sliced them mid-word.
     An imported-only head (open triangle, diamond, slash) is prepended when it
     is the live one, exactly as the desktop bar does, so the pill never lies
     about the mark in force. */
  const arrowheadOptions = [
    ...(ARROWHEAD_MENU_ORDER.includes(arrowheadValue) ? [] : [arrowheadValue]),
    ...ARROWHEAD_MENU_ORDER,
  ].map((value) => ({
    value,
    label: ARROWHEAD_SHORT_LABELS[value] || 'Arrowhead',
    preview: arrowheadSample(value, 15),
    menuPreview: arrowheadSample(value, 20),
  }));
  // Board 16's Arrow ends: End / Both / None. "None" is the app's own
  // arrowhead style 'none' (no head at either end), "Both" is its arrowBothEnds
  // flag, and "End" is the plain one-headed arrow — the three states the arrow
  // already had, given the one control the board draws for them.
  const arrowEndsValue = arrowheadValue === 'none' ? 'none' : (api.arrowBothEnds ? 'both' : 'end');
  const applyArrowEnds = (next) => {
    // w41: several picked arrows take the ends in one write (each keeps its
    // own head style; see PDFViewer setGroupArrowEnds).
    if (typeof api.setGroupArrowEnds === 'function') {
      api.setGroupArrowEnds(next);
      return;
    }
    if (next === 'none') {
      api.setArrowBothEnds?.(false);
      api.setArrowheadStyle?.('none');
      return;
    }
    // Leaving "None" restores a visible head rather than silently keeping none.
    if (arrowheadValue === 'none') api.setArrowheadStyle?.('solidTriangle');
    api.setArrowBothEnds?.(next === 'both');
  };
  // Which board a tool's strip follows. Multi-colour tools show ONE combined
  // swatch instead of the three preset discs (owner ruling); the counter's
  // swatch is its pin with its number.
  const isMultiColour = FILL_TOOLS.has(tool);
  // A selected line / polygon / polyline / counter can switch from point
  // handles to a resize-and-rotate box. That used to be a bare diagonal-arrow
  // glyph on the strip that nobody could read (owner, 2026-09-22); it is a named
  // button in the settings panel's Handles card.
  const canResizeRotate = !!(api.canEnterBBoxEdit && api.onEnterBBoxEdit);
  // The live preview at the top of the sheet: what the tool will draw.
  const share = (percent) => Math.max(0, Math.min(1, (percent ?? 100) / 100));
  const samplePaint = {
    stroke: toHexColor(api.strokeColor, NEW_LINE_COLOR),
    strokeOpacity: share(api.strokeOpacity),
    fill: toHexColor(api.fillColor, NEW_FILL_COLOR),
    fillOpacity: hasFillSheet ? share(api.fillOpacity) : 0,
    width: api.strokeWidthInputValue,
    lineStyle: showBorderStyle ? lineStyleValue || 'solid' : 'solid',
    bump: api.cloudIntensity ?? 2,
  };
  const sampleKind = () => {
    if (isEraser) return { kind: 'eraser', width: sizeValue, mode: api.eraserMode === 'entire' ? 'entire' : 'partial' };
    if (isTextTool) {
      return {
        ...samplePaint,
        kind: tool === 'callout' ? 'callout' : 'text',
        ends: tool === 'callout' ? { start: 'none', end: api.arrowheadStyle || 'solidTriangle' } : null,
        text: {
          family: textDefaults.fontFamily || 'Arial',
          size: textDefaults.fontSize ?? 16,
          bold: textDefaults.bold,
          italic: textDefaults.italic,
          underline: textDefaults.underline,
          strike: textDefaults.strike,
          align: textDefaults.textAlign || 'left',
          vertical: textDefaults.verticalAlign || 'top',
          color: textColor.hex,
          opacity: textColor.opacity,
        },
      };
    }
    if (measure === 'length' || measure === 'polylength') return { ...samplePaint, kind: measure === 'length' ? 'line' : 'polyline', measure };
    if (measure) return { ...samplePaint, kind: 'measure', measure: MEASURE_SAMPLES[measure] || measure };
    if (tool === 'counter') return { ...samplePaint, kind: 'counter' };
    if (hasFillSheet) return { ...samplePaint, kind: 'shape', shape: tool, hatch: shownHatch };
    if (tool === 'polyline') return { ...samplePaint, kind: 'polyline', curved: polylineCurved };
    if (tool === 'line' || tool === 'arrow') {
      return { ...samplePaint, kind: 'line', ends: { start: 'none', end: tool === 'arrow' ? (api.arrowheadStyle || 'solidTriangle') : 'none' } };
    }
    return { ...samplePaint, kind: tool === 'highlighter' ? 'highlight' : 'stroke' };
  };
  const sheetPreview = sampleKind();

  const isCounterTool = tool === 'counter';
  const paintTabs = isMultiColour ? {
    // Owner 2026-09-23: Fill first, then Border, app-wide (the Templates order).
    items: [
      { id: 'fill', label: 'Fill' },
      { id: 'stroke', label: isCounterTool ? 'Number' : 'Border' },
    ],
    active: colorPicker,
    onSelect: (id) => setColorPicker(id),
  } : null;
  const colorPickerConfig = colorPicker === 'textColor'
    ? {
      title: 'Text color',
      // UX 2026-09-23: text colour carries its opacity (see fontColorLive).
      color: splitTextColor(textDefaults.fontColor).hex,
      opacity: splitTextColor(textDefaults.fontColor).opacity,
      showOpacity: true,
      minOpacity: 0.05,
      firstPreset: 'none',
      onChange: (hex, alpha, meta) => updateTextDefaults({
        fontColor: composeTextColor(hex, alpha > 0 ? alpha : splitTextColor(textDefaults.fontColor).opacity),
      }, meta),
    }
    : colorPicker === 'fill'
      ? {
        title: 'Color',
        tabs: paintTabs,
        color: toHexColor(api.fillColor, NEW_FILL_COLOR),
        opacity: Math.max(0, Math.min(1, (api.fillOpacity ?? 100) / 100)),
        showOpacity: typeof api.handleFillOpacityChange === 'function',
        firstPreset: 'transparent',
        // `meta` is the picker's drag phase (UX 2026-09-23): the colour write
        // settles, the opacity write after it commits the drag as one step.
        onChange: (hex, alpha, meta) => {
          api.handleFillColorChange?.(hex, meta?.phase === 'commit' ? { phase: 'settle' } : meta);
          api.handleFillOpacityChange?.(Math.round((alpha ?? 1) * 100), meta);
        },
      }
      : colorPicker === 'stroke'
        ? {
          title: 'Color',
          tabs: paintTabs,
          color: toHexColor(api.strokeColor, NEW_LINE_COLOR),
          opacity: Math.max(0, Math.min(1, (api.strokeOpacity ?? 100) / 100)),
          showOpacity: typeof api.handleStrokeOpacityChange === 'function',
          firstPreset: 'transparent',
          onChange: (hex, alpha, meta) => {
            api.handleStrokeColorChange?.(hex, meta?.phase === 'commit' ? { phase: 'settle' } : meta);
            api.handleStrokeOpacityChange?.(Math.round((alpha ?? 1) * 100), meta);
          },
        }
        : null;

  return {
    // False: nothing about this tool can be set, so it has no strip and no drawer.
    hasSettings: isEraser || showStroke || showFill || showBorderStyle || showArrowhead,
    isEraser, showWidth, showBorderStyle, showArrowhead, lineEndingsOn, showStroke, sizeLabel,
    sizeValue, sizeMin, sizeMax, handleSizeDraft, handleSizeCommit, handleSizeFocus, textDefaults,
    updateTextDefaults, isTextTool, sheetTitle, sheetTab, hasFillSheet, shapeSection, shapeColor,
    applyShapeColor, shapeSectionLabel, channelWord, channelOpacity, channelOpacityHandler, otherOpacityHandler,
    widthMixed, textColor, lineStylePlaceholder, lineStyleValue, eraserModeOptions,
    lineStyleOptions, penTypeOffered, curveOffered, polylineCurved, setPolylineCurved, hatchOffered, shownHatch,
    applyHatchChoice, arrowheadValue, arrowheadOptions, arrowEndsValue, applyArrowEnds,
    isMultiColour, canResizeRotate, sheetPreview, colorPickerConfig,
  };
}

/** The drawer's title, its rows, and the picker or the counts in their place. */
export default function ToolDrawer({ api, tool, drawer, settings, onClose }) {
  const tip = useTooltip();
  const { setColorPicker, countsOpen, setCountsOpen, tab: textDefaultsTab, setTab: setTextDefaultsTab, colorSection: textShapeColorSection, setColorSection: setTextShapeColorSection } = drawer;
  const {
    isEraser, showWidth, showBorderStyle, showArrowhead, lineEndingsOn, sizeLabel, sizeValue,
    sizeMin, sizeMax, handleSizeDraft, handleSizeCommit, handleSizeFocus, textDefaults,
    updateTextDefaults, isTextTool, sheetTitle, sheetTab, hasFillSheet, shapeSection, shapeColor,
    applyShapeColor, shapeSectionLabel, channelWord, channelOpacity, channelOpacityHandler, otherOpacityHandler,
    widthMixed, textColor, lineStyleValue, eraserModeOptions, lineStyleOptions, penTypeOffered, curveOffered,
    polylineCurved, setPolylineCurved, hatchOffered, shownHatch, applyHatchChoice, arrowheadValue,
    arrowheadOptions, arrowEndsValue, applyArrowEnds, canResizeRotate, sheetPreview,
    colorPickerConfig,
  } = settings;
  // The picker and the counts stand in the drawer's place. Coming back, focus
  // goes to what opened them, or to the sheet: left on a button that is gone,
  // Escape, Tab and VoiceOver would start from the page behind.
  const headerRef = useRef(null);
  const openerRef = useRef(null);
  const away = Boolean(colorPickerConfig) || countsOpen;
  // Android's Back is their Done, not the whole drawer's end.
  useBackLayer(away, () => { setColorPicker(null); setCountsOpen(false); });
  const goAway = (open) => { openerRef.current = document.activeElement; open(); };
  useEffect(() => {
    const opener = away ? null : openerRef.current;
    if (!away && !opener) return undefined;
    const frame = requestAnimationFrame(() => {
      const sheet = headerRef.current?.closest('[role="dialog"]');
      // The sheet first: a row still fading in can't take focus yet.
      sheet?.focus({ preventScroll: true });
      if (sheet?.contains(opener)) opener.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [away]);
  const scrollRef = useRef(null);
  useMoreBelow(scrollRef, true);
  return (
    <>
      {/* Owner 2026-09-30: no close X - a tap outside or a swipe down
          (anywhere on the sheet) closes it.
          Owner 2026-10-02 (Test 19): the title is the tool's name and
          nothing under it - "Focused on Shape" named a tab, not the tool,
          and read wrong on a pen. */}
      <header ref={headerRef} className="mobile-tool-sheet__header">
        <strong>{sheetTitle}</strong>
        {/* Shape / Text only for the text box and callout - the two tools
            that have both a box and the words in it. On the title's line,
            so it costs no row. */}
        {isTextTool && (
          <SheetSegmented
            kind="tab"
            className="mobile-tool-sheet__tabs"
            ariaLabel="Annotation settings section"
            value={textDefaultsTab}
            options={[
              { value: 'shape', label: 'Shape', ariaLabel: 'Shape settings' },
              { value: 'text', label: 'Text', ariaLabel: 'Text settings' },
            ]}
            onChange={setTextDefaultsTab}
          />
        )}
      </header>
      <div ref={scrollRef} className="mobile-pdf-text-defaults__scroll">
        <ToolSheetPreview api={api} tool={tool} endsOn={lineEndingsOn} preview={sheetPreview} />
        {isEraser ? (
          <SheetSection>
            <SheetRow label="Mode">
              <SheetSegmented
                ariaLabel="Eraser mode"
                value={api.eraserMode === 'entire' ? 'entire' : 'partial'}
                options={eraserModeOptions.map(({ icon, ...option }) => ({
                  ...option, preview: icon ? <Icon name={icon} size={18} color="currentColor" /> : null,
                }))}
                onChange={(mode) => api.setEraserMode?.(mode)}
              />
            </SheetRow>
            <SheetRow label="Size" className="is-marked">
              <SheetScaleSlider
                ariaLabel="Eraser size"
                stops={SHEET_SIZE_STOPS.eraser}
                value={sizeValue}
                onSlide={(size) => handleSizeDraft(String(size))}
                onRelease={(size) => { handleSizeDraft(String(size)); handleSizeCommit(String(size)); }}
              />
              <SheetSizeField
                label={sizeLabel}
                value={sizeValue}
                min={sizeMin}
                max={sizeMax}
                onDraft={handleSizeDraft}
                onCommit={handleSizeCommit}
                unit="pt"
                onFocusChange={handleSizeFocus}
              />
            </SheetRow>
          </SheetSection>
        ) : sheetTab === 'text' ? (
          <div className="mobile-tool-sheet__side" key="text">
            <SheetSection>
              <SheetSwatchRow
                colors={MOBILE_ANNOTATION_COLORS}
                value={textColor.hex}
                ariaLabel="Text color"
                swatchLabel={(color) => `Set Text color ${colourLabel(color)}`}
                customLabel="Open Text color picker"
                onPick={(color) => updateTextDefaults({ fontColor: composeTextColor(color, textColor.opacity) })}
                onCustom={() => goAway(() => setColorPicker('textColor'))}
              />
              {/* The text colour carries its opacity (UX 2026-09-23); the
                  picker's floor is 5%, so this slider's is too. */}
              <SheetOpacitySlider
                color={textColor.hex}
                value={Math.round(textColor.opacity * 100)}
                min={0.05}
                onChange={(percent, meta) => updateTextDefaults({ fontColor: composeTextColor(textColor.hex, percent / 100) }, meta)}
              />
            </SheetSection>
            <SheetSection>
              {/* KEPT from the 2026-09-22 row sheet: the font picker, on
                  the desktop bar's own list (single-name fonts only -
                  gotcha 2026-04-08). Six names, all on show, each in its
                  own face - no list leaving the sheet. */}
              <SheetRow label="Font" className="is-tall">
                <SheetSegmented
                  className="is-grid-3"
                  ariaLabel="Font"
                  value={textDefaults.fontFamily || 'Arial'}
                  options={MOBILE_FONT_FAMILY_OPTIONS.map(({ value }) => ({
                    value,
                    label: MOBILE_FONT_SHORT_NAMES[value] || value,
                    ariaLabel: value,
                    style: { fontFamily: value },
                  }))}
                  onChange={(fontFamily) => updateTextDefaults({ fontFamily })}
                />
              </SheetRow>
              <SheetRow label="Style">
                <div className="mobile-tool-sheet__seg mobile-pdf-text-defaults__format" role="toolbar" aria-label="Text formatting">
                  {[
                    ['formatBold', 'bold', 'Bold'],
                    ['formatItalic', 'italic', 'Italic'],
                    ['formatUnderline', 'underline', 'Underline'],
                    ['formatStrikethrough', 'strike', 'Strikethrough'],
                  ].map(([iconName, key, title]) => (
                    <button
                      key={key}
                      type="button"
                      className={`${key}${textDefaults[key] ? ' is-active' : ''}`}
                      aria-label={title}
                      aria-pressed={Boolean(textDefaults[key])}
                      onClick={() => updateTextDefaults({ [key]: !textDefaults[key] })}
                    >
                      <Icon name={iconName} size={16} />
                    </button>
                  ))}
                </div>
              </SheetRow>
              <MobileTextSizeRow
                value={textDefaults.fontSize === undefined ? 16 : textDefaults.fontSize}
                onCommit={(fontSize) => updateTextDefaults({ fontSize })}
              />
            </SheetSection>
            <MobileTextAlignmentCard
              // null: the picked boxes differ, so none is chosen.
              textAlign={textDefaults.textAlign === null ? null : textDefaults.textAlign || 'left'}
              verticalAlign={textDefaults.verticalAlign === null ? null : textDefaults.verticalAlign || 'top'}
              canMoveUpDown={textDefaults.canMoveUpDown !== false}
              onTextAlign={(textAlign) => updateTextDefaults({ textAlign })}
              onVerticalAlign={(verticalAlign) => updateTextDefaults({ verticalAlign })}
            />
          </div>
        ) : (
          <div className="mobile-tool-sheet__side" key="shape">
            {/* How the width behaves, Basic or Pressure, for the
                armed Pen or Highlighter. */}
            {penTypeOffered && (
              <SheetSection>
                <SheetRow label="Type">
                  <PenTypeSegments {...api.host?.penType} />
                </SheetRow>
              </SheetSection>
            )}

            {/* COLOR. A line tool has one colour (its stroke) and the row
                needs no name over it (KAL-1064) - a pen has no border. A shape, text box,
                callout or counter has two, picked with Fill / Border (Fill
                / Number on a counter) at the end of the label line. */}
            <SheetSection
              label={hasFillSheet ? 'Color' : ''}
              aside={hasFillSheet ? (
                <SheetSegmented
                  kind="tab"
                  className="is-compact"
                  ariaLabel="Shape color section"
                  value={textShapeColorSection}
                  options={['fill', 'stroke'].map((section) => ({
                    value: section,
                    label: shapeSectionLabel(section),
                    ariaLabel: `${shapeSectionLabel(section)} color`,
                  }))}
                  onChange={setTextShapeColorSection}
                />
              ) : null}
            >
              <SheetSwatchRow
                colors={MOBILE_ANNOTATION_COLORS}
                value={shapeColor}
                ariaLabel={channelWord ? `${channelWord} color` : 'Color'}
                swatchLabel={(color) => `Set ${channelWord ? `${channelWord} color` : 'color'} ${colourLabel(color)}`}
                customLabel={`Open ${channelWord ? `${channelWord} color` : 'color'} picker`}
                onPick={applyShapeColor}
                onCustom={() => goAway(() => setColorPicker(shapeSection))}
              />
              {/* A side with no opacity of its own (a count's number) keeps the
                  row, dimmed: the drawer's height never changes with the tab. */}
              {(typeof channelOpacityHandler === 'function' || (hasFillSheet && typeof otherOpacityHandler === 'function')) && (
                <SheetOpacitySlider
                  color={shapeColor}
                  idle={typeof channelOpacityHandler !== 'function'}
                  value={channelOpacity}
                  min={shapeSection === 'fill' ? 0 : api.host?.minOpacity || 0}
                  onChange={(percent, meta) => channelOpacityHandler?.(percent, meta)}
                />
              )}
            </SheetSection>

            {(showWidth || showBorderStyle) && (
              <SheetSection>
                {showWidth && (
                  <SheetRow label={tool === 'counter' ? 'Size' : 'Width'} className="is-marked">
                    {/* The width presets as a slider (no list that leaves
                        the sheet), and the TYPED value beside it - a width
                        the presets do not hold (a typed 40, a cloud's
                        2.5pt - tests/cloudFillKnockout) is still typed
                        here and still places the thumb. */}
                    <SheetScaleSlider
                      ariaLabel={tool === 'counter' ? 'Counter size' : 'Line width'}
                      stops={SHEET_SIZE_STOPS[tool === 'counter' || tool === 'tape' ? tool : 'width']}
                      // Owner 2026-12-21: a line width slides to any size.
                      decimals={tool === 'counter' ? 0 : ANNOTATION_WIDTH_DECIMALS}
                      value={widthMixed ? null : api.strokeWidthInputValue}
                      unit={tool === 'counter' ? '' : 'pt'}
                      onSlide={(width) => api.handleStrokeWidthInputChange?.({ target: { value: String(width) } })}
                      onRelease={(width) => {
                        api.handleStrokeWidthInputChange?.({ target: { value: String(width) } });
                        api.handleStrokeWidthInputBlur?.({ currentTarget: { value: String(width) } });
                      }}
                    />
                    <SheetSizeField
                      label={tool === 'counter' ? 'Size' : 'Width'}
                      mixed={widthMixed}
                      value={api.strokeWidthInputValue}
                      min={tool === 'counter' ? COUNTER_SIZE_MIN : 1}
                      max={sizeMax}
                      decimals={tool === 'counter' ? 0 : ANNOTATION_WIDTH_DECIMALS}
                      unit={tool === 'counter' ? '' : 'pt'}
                      onDraft={(value) => api.handleStrokeWidthInputChange?.({ target: { value } })}
                      onCommit={(value) => api.handleStrokeWidthInputBlur?.({ currentTarget: { value } })}
                      onFocusChange={(focused) => api.setIsStrokeWidthFocused?.(focused)}
                    />
                  </SheetRow>
                )}
                {showBorderStyle && !api.host?.cloudOnly && (
                  <SheetRow label="Style" className={curveOffered ? 'has-toggle' : ''}>
                    <SheetSegmented
                      ariaLabel="Stroke style"
                      value={lineStyleValue}
                      options={lineStyleOptions.map((option) => ({
                        value: option.value,
                        ariaLabel: option.label,
                        preview: lineStyleSample(option.value, 26),
                      }))}
                      onChange={(value) => api.setLineBorderStyle?.(value)}
                    />
                    {/* Curve ('spline-polyline'): the next polylines, and a
                        picked one, bend through their corners. One button
                        beside the styles, never a row of its own (owner
                        2026-12-30). */}
                    {curveOffered && (
                      <div className="mobile-tool-sheet__seg">
                        <button
                          type="button"
                          aria-label="Curve"
                          aria-pressed={polylineCurved}
                          className={polylineCurved ? 'is-active' : ''}
                          {...tip('Curve', 'above')}
                          onClick={() => setPolylineCurved(!polylineCurved)}
                        >
                          <Icon name="polylineCurve" size={22} color="currentColor" />
                        </button>
                      </div>
                    )}
                  </SheetRow>
                )}
                {/* Bump: between Style and Hatch on every shape and box
                    (owner 2026-12-30), folding open when Cloud is picked.
                    Same 1..20 clamp as the desktop bar. */}
                {showBorderStyle && api.supportsCloudStyle && api.setCloudIntensity && (
                  <Expander open={api.lineBorderStyle === 'cloud'}>
                    <SheetRow label="Bump">
                      <SheetScaleSlider
                        ariaLabel="Cloud bump"
                        stops={SHEET_SIZE_STOPS.bump}
                        showMarks={false}
                        value={api.cloudIntensity ?? 2}
                        onSlide={(value) => api.setCloudIntensity(value)}
                        onRelease={(value) => api.setCloudIntensity(value)}
                      />
                      <label className="mobile-tool-sheet__field">
                        <CloudBumpInput
                          aria-label="Cloud bump size"
                          // UX 2026-09-10: numeric chrome field - yields
                          // Enter / Escape to a click-to-place draft.
                          data-draft-yields-keys="true"
                          value={api.cloudIntensity ?? 2}
                          onCommit={api.setCloudIntensity}
                        />
                      </label>
                    </SheetRow>
                  </Expander>
                )}
                {hatchOffered && (
                  <SheetRow label="Hatch">
                    <SheetHatchRow value={shownHatch} onPick={applyHatchChoice} />
                  </SheetRow>
                )}
              </SheetSection>
            )}

            {/* Arrowhead (arrow, callout) and, for the arrow, its ends -
                End / Both / None, the IDENTICAL control the desktop bar
                carries. Every head is on show, drawn, not listed. */}
            {/* Nightly 'line-endings': Drawboard's Endings (Start | End,
                ten heads) for the Line and Arrow, as on the desktop. */}
            {lineEndingsOn && (
              <SheetSection>
                <LineEndingsPanel api={api} tool={tool} tip={tip} compact />
              </SheetSection>
            )}
            {showArrowhead && !lineEndingsOn && (
              <SheetSection>
                {tool === 'callout' && isFeatureOn('line-endings') ? (
                  <SheetRow label="Head">
                    <LineEndingsPicker
                      compact
                      side="end"
                      title="Head"
                      tip={tip}
                      control={{ start: 'none', end: arrowheadValue, pick: (_, style) => api.setArrowheadStyle?.(style) }}
                    />
                  </SheetRow>
                ) : (
                  <SheetRow label="Head">
                    <SheetSegmented
                      ariaLabel="Arrowhead"
                      value={arrowheadValue}
                      options={arrowheadOptions.map((option) => ({
                        value: option.value,
                        ariaLabel: option.label,
                        preview: arrowheadSample(option.value, 20),
                      }))}
                      onChange={(value) => api.setArrowheadStyle?.(value)}
                    />
                  </SheetRow>
                )}
                {tool === 'arrow' && typeof api.setArrowBothEnds === 'function' && (
                  <SheetRow label="Ends">
                    <SheetSegmented
                      ariaLabel="Arrow ends"
                      value={arrowEndsValue}
                      options={ARROW_ENDS_OPTIONS.map((option) => ({
                        value: option.value,
                        label: option.label,
                        preview: option.menuPreview,
                      }))}
                      onChange={applyArrowEnds}
                    />
                  </SheetRow>
                )}
              </SheetSection>
            )}

            {/* The count in use. Its button opens every count in the
                drawer's place (SheetCounts). */}
            {(tool === 'counter' || canResizeRotate) && (
              <SheetSection>
                {tool === 'counter' && (
                  <SheetRow label="Count" className="is-count">
                    <SheetCountButton api={api} onOpen={() => goAway(() => setCountsOpen(true))} />
                  </SheetRow>
                )}
                {/* A selected line / polygon / polyline / counter can
                    switch from point handles to a resize-and-rotate box. */}
                {canResizeRotate && (
                  <SheetRow label="Handles">
                    <button
                      type="button"
                      className="mobile-tool-sheet__action"
                      aria-label="Resize and rotate"
                      onClick={() => { onClose(); api.onEnterBBoxEdit(); }}
                    >
                      Resize and rotate
                    </button>
                  </SheetRow>
                )}
              </SheetSection>
            )}
          </div>
        )}
      </div>
      <MotionPresence open={Boolean(colorPickerConfig)} kind="state">
        {colorPickerConfig ? (
          <div className="mobile-tool-sheet__takeover">
            <SheetColorPicker insideSelector=".mobile-tool-sheet" config={colorPickerConfig} onDone={() => setColorPicker(null)} />
          </div>
        ) : null}
      </MotionPresence>
      <MotionPresence open={countsOpen} kind="state">
        {countsOpen ? (
          <div className="mobile-tool-sheet__takeover">
            <SheetCounts api={api} onDone={() => setCountsOpen(false)} />
          </div>
        ) : null}
      </MotionPresence>
    </>
  );
}
