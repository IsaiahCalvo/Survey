/**
 * Callout Types and Defaults
 * Ported from reference Callout app (TypeScript to JavaScript)
 */
import { isFeatureOn } from '../../featureFlags.js';
import { lineStyleForDash } from '../../utils/lineStyleOptions.js';

/**
 * Arrowhead style options
 */
export const ARROWHEAD_STYLES = {
  NONE: 'none',
  SOLID_TRIANGLE: 'solidTriangle',
  V_SHAPE: 'vShape',
  OPEN_CIRCLE: 'openCircle',
  OPEN_TRIANGLE: 'openTriangle',
  HORIZONTAL_LINE: 'horizontalLine',
  // PDF /LE Diamond and /LE Slash drawn as themselves (owner ruling 2026-09-03:
  // never substitute a V for what the file asked for).
  DIAMOND: 'diamond',
  SLASH: 'slash',
  // PDF /LE Square: a square centred on the endpoint (was drawn as a bar).
  SQUARE: 'square',
  // PDF /LE ROpenArrow / RClosedArrow: heads that point back into the line
  // (Nightly 'line-endings', Drawboard's grid offers both).
  R_OPEN_ARROW: 'rOpenArrow',
  R_CLOSED_ARROW: 'rClosedArrow'
};

export const ARROWHEAD_STYLE_LABELS = {
  [ARROWHEAD_STYLES.NONE]: 'None',
  [ARROWHEAD_STYLES.SOLID_TRIANGLE]: 'Solid triangle',
  [ARROWHEAD_STYLES.V_SHAPE]: 'V-shape',
  [ARROWHEAD_STYLES.OPEN_CIRCLE]: 'Open circle',
  [ARROWHEAD_STYLES.OPEN_TRIANGLE]: 'Open triangle',
  [ARROWHEAD_STYLES.HORIZONTAL_LINE]: 'Horizontal line',
  [ARROWHEAD_STYLES.DIAMOND]: 'Diamond',
  [ARROWHEAD_STYLES.SLASH]: 'Slash',
  [ARROWHEAD_STYLES.SQUARE]: 'Square',
  [ARROWHEAD_STYLES.R_OPEN_ARROW]: 'Reverse open arrow',
  [ARROWHEAD_STYLES.R_CLOSED_ARROW]: 'Reverse closed arrow'
};

/**
 * PASS 7 (boards 15 and 16, owner ruling): the names the ARROWHEAD PICKER shows.
 *
 * INTENDED UX: every arrowhead is ONE word, because the pill that holds it is
 * 90px on the desktop bar and 96px in the phone sheet, and a two-word name fits
 * neither. The phone sheet was showing "Solid Triangle" sliced at the field's
 * edge, so the pill reported a head the user could not read. The drawing beside
 * each word already says "triangle"; the word only has to say WHICH one.
 *
 * The longer names in ARROWHEAD_STYLE_LABELS above stay where prose wants them
 * (history entries, descriptions of an imported mark); only pickers use these.
 *
 * ARROWHEAD_MENU_ORDER is the six heads a user may CHOOSE, in board order. The
 * three left out — open triangle, diamond, slash — only ever arrive from an
 * imported PDF, so a picker PREPENDS whichever of them is live instead of
 * offering them. Both chrome files read this one list, so the desktop bar and
 * the phone sheet cannot drift apart on either the words or the order.
 */
export const ARROWHEAD_SHORT_LABELS = {
  [ARROWHEAD_STYLES.NONE]: 'None',
  // Owner 2026-10-26: "Filled", not "Solid" - the line style beside it
  // already says Solid, and the two read as one setting.
  [ARROWHEAD_STYLES.SOLID_TRIANGLE]: 'Filled',
  [ARROWHEAD_STYLES.V_SHAPE]: 'Open',
  [ARROWHEAD_STYLES.OPEN_CIRCLE]: 'Circle',
  [ARROWHEAD_STYLES.SQUARE]: 'Square',
  [ARROWHEAD_STYLES.HORIZONTAL_LINE]: 'Bar',
  // Imported-only heads, one word each so a prepended row fits the pill too.
  [ARROWHEAD_STYLES.OPEN_TRIANGLE]: 'Triangle',
  [ARROWHEAD_STYLES.DIAMOND]: 'Diamond',
  [ARROWHEAD_STYLES.SLASH]: 'Slash',
  [ARROWHEAD_STYLES.R_OPEN_ARROW]: 'Reverse',
  [ARROWHEAD_STYLES.R_CLOSED_ARROW]: 'Reverse fill'
};

export const ARROWHEAD_MENU_ORDER = Object.freeze([
  ARROWHEAD_STYLES.NONE,
  ARROWHEAD_STYLES.SOLID_TRIANGLE,
  ARROWHEAD_STYLES.V_SHAPE,
  ARROWHEAD_STYLES.OPEN_CIRCLE,
  ARROWHEAD_STYLES.SQUARE,
  ARROWHEAD_STYLES.HORIZONTAL_LINE
]);

/**
 * Nightly 'line-endings': Drawboard's Endings grid, all ten PDF line endings
 * in its order (two rows of five), for both ends of a Line or an Arrow. The
 * names are the tooltips (Drawboard's tiles have none; ours do).
 */
export const LINE_ENDING_GRID_ORDER = Object.freeze([
  ARROWHEAD_STYLES.NONE,
  ARROWHEAD_STYLES.SLASH,
  ARROWHEAD_STYLES.SQUARE,
  ARROWHEAD_STYLES.V_SHAPE,
  ARROWHEAD_STYLES.R_OPEN_ARROW,
  ARROWHEAD_STYLES.OPEN_CIRCLE,
  ARROWHEAD_STYLES.SOLID_TRIANGLE,
  ARROWHEAD_STYLES.R_CLOSED_ARROW,
  ARROWHEAD_STYLES.DIAMOND,
  ARROWHEAD_STYLES.HORIZONTAL_LINE
]);

export const LINE_ENDING_NAMES = Object.freeze({
  [ARROWHEAD_STYLES.NONE]: 'None',
  [ARROWHEAD_STYLES.SLASH]: 'Slash',
  [ARROWHEAD_STYLES.SQUARE]: 'Square',
  [ARROWHEAD_STYLES.V_SHAPE]: 'Open arrow',
  [ARROWHEAD_STYLES.R_OPEN_ARROW]: 'Reverse open arrow',
  [ARROWHEAD_STYLES.OPEN_CIRCLE]: 'Circle',
  [ARROWHEAD_STYLES.SOLID_TRIANGLE]: 'Closed arrow',
  [ARROWHEAD_STYLES.R_CLOSED_ARROW]: 'Reverse closed arrow',
  [ARROWHEAD_STYLES.DIAMOND]: 'Diamond',
  [ARROWHEAD_STYLES.HORIZONTAL_LINE]: 'Butt',
  // An imported hollow triangle is not in the grid; it keeps its name.
  [ARROWHEAD_STYLES.OPEN_TRIANGLE]: 'Open triangle'
});

/**
 * Leader line-style options (the toolbar's Style picker for callouts).
 * Values match the shared lineBorderStyle vocabulary the shape tools use
 * ('solid' | 'dashed' | 'dotted') so one picker drives both families.
 */
export const CALLOUT_LINE_STYLES = {
  SOLID: 'solid',
  DASHED: 'dashed',
  DOTTED: 'dotted',
};

/**
 * Map a callout style.lineStyle onto the app's canonical dash arrays —
 * the EXACT patterns the shape tools persist in Fabric strokeDashArray
 * (annotationCreationCommit applyBorderStyle: dashed [6,4], dotted [2,4]).
 * Page-unit values: dashes scale with zoom via the SVG viewBox, same as
 * shape dashes (locked zoom convention 2026-07-14 — no non-scaling-stroke).
 *
 * @param {string|null|undefined} lineStyle
 * @returns {number[]|null} dash array, or null for solid/absent (legacy
 *   callouts have no lineStyle field — they stay solid, byte-identical).
 */
export const calloutLineDashArray = (lineStyle) => {
  if (lineStyle === CALLOUT_LINE_STYLES.DASHED) return [6, 4];
  if (lineStyle === CALLOUT_LINE_STYLES.DOTTED) return [2, 4];
  return null;
};

/**
 * Inverse of calloutLineDashArray — recover a lineStyle name from a stored
 * Fabric strokeDashArray (used by the bridge's group→callout fallback reader
 * so a projected dashed callout round-trips its style losslessly).
 *
 * @param {number[]|null|undefined} dash
 * @param {number} [strokeWidth] - the line's width, to read a dash an exported
 *   PDF grew for it (KAL-995)
 * @returns {string} one of CALLOUT_LINE_STYLES values
 */
export const calloutLineStyleFromDash = (dash, strokeWidth) => {
  const style = lineStyleForDash(dash, strokeWidth);
  if (style === 'dashed') return CALLOUT_LINE_STYLES.DASHED;
  if (style === 'dotted') return CALLOUT_LINE_STYLES.DOTTED;
  return CALLOUT_LINE_STYLES.SOLID;
};

/**
 * @typedef {Object} Point
 * @property {number} x
 * @property {number} y
 */

/**
 * @typedef {Object} CalloutStyle
 * @property {string} borderColor - Hex color for border/line
 * @property {number} borderOpacity - 0-1 opacity for border
 * @property {number} lineThickness - Line width in pixels (1-6)
 * @property {string} arrowheadStyle - Arrowhead style (see ARROWHEAD_STYLES)
 * @property {string} fillColor - Hex color for text box fill
 * @property {number} fillOpacity - 0-1 opacity for fill
 * @property {string} fontFamily - Font family name
 * @property {number} fontSize - Font size in pixels
 * @property {string} fontColor - Hex color for text
 * @property {boolean} bold
 * @property {boolean} italic
 * @property {boolean} underline
 * @property {boolean} strikethrough
 * @property {'left'|'center'|'right'} textAlign
 * @property {'top'|'middle'|'bottom'} [verticalAlign] - missing = middle
 */

/**
 * @typedef {Object} Callout
 * @property {string} id - Unique identifier
 * @property {number} pageNumber - 1-indexed page number
 * @property {Point} arrowTip - Arrow endpoint position (percentage of page)
 * @property {Point} knee - Bend point position (percentage of page)
 * @property {Point} textBoxPosition - Top-left of text box (percentage of page)
 * @property {number} textBoxWidth - Width as percentage of page width
 * @property {number} textBoxHeight - Height as percentage of page height
 * @property {string} text - Text content
 * @property {CalloutStyle} style
 * @property {boolean} isSelected
 */

/**
 * @typedef {Object} DragTargetNone
 * @property {'none'} type
 */

/**
 * @typedef {Object} DragTargetArrowTip
 * @property {'arrowTip'} type
 * @property {string} calloutId
 */

/**
 * @typedef {Object} DragTargetKnee
 * @property {'knee'} type
 * @property {string} calloutId
 */

/**
 * @typedef {Object} DragTargetTextBox
 * @property {'textBox'} type
 * @property {string} calloutId
 */

/**
 * @typedef {Object} DragTargetWhole
 * @property {'whole'} type
 * @property {string} calloutId
 */

/**
 * @typedef {Object} DragTargetTextBoxCorner
 * @property {'textBoxCorner'} type
 * @property {string} calloutId
 * @property {'nw'|'ne'|'se'|'sw'} corner
 */

/**
 * @typedef {DragTargetNone|DragTargetArrowTip|DragTargetKnee|DragTargetTextBox|DragTargetWhole|DragTargetTextBoxCorner} DragTarget
 */

/**
 * @typedef {Object} CreationState
 * @property {boolean} isCreating
 * @property {Point|null} arrowTip
 * @property {Point|null} currentMouse
 */

/**
 * Default callout style matching the reference app
 */
export const defaultCalloutStyle = {
  borderColor: '#1e293b',
  borderOpacity: 1,
  lineThickness: 2,
  arrowheadStyle: ARROWHEAD_STYLES.SOLID_TRIANGLE,
  // UX: leader + box border line style — 'solid' | 'dashed' | 'dotted',
  // driven by the same toolbar Style picker the shape tools use. Absent on
  // legacy callouts (all render paths treat missing as solid).
  lineStyle: CALLOUT_LINE_STYLES.SOLID,
  // UX: transparent by default so view mode matches Fabric edit overlay
  // (backgroundColor: '' → transparent on the textbox in calloutEditAdapter
  // toFabricGroup :171). User rule 2026-04-17: "There visually needs to be
  // no difference between edit mode and not edit mode regarding fill, stroke,
  // and line weight." A baked-in white fill made view look opaque while edit
  // looked hollow. A future mini-toolbar (Phase 16+) will control fill as
  // an explicit user choice.
  fillColor: 'transparent',
  fillOpacity: 1,
  // UX: single-name fontFamily prevents Fabric.js Textbox cursor drift
  // when the default style is assigned to an edit-mode Textbox. Fabric
  // measures chars at CACHE_FONT_SIZE=400px and the browser may resolve
  // different fonts in a fallback chain at 400px vs actual display size,
  // producing wrong widths. See CLAUDE.md 2026-04-08 gotcha and
  // Phase 14-RESEARCH.md Pitfall 2.
  fontFamily: 'Arial',
  fontSize: 14,
  fontColor: '#1e293b',
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  textAlign: 'left',
};

/**
 * Generate a unique ID for callouts
 * @returns {string}
 */
export const generateId = () => {
  return 'callout-' + crypto.randomUUID();
};

/**
 * Create a new callout with default values
 * @param {number} pageNumber
 * @param {Point} arrowTip - Position as percentage of page (0-1)
 * @param {Point} knee - Position as percentage of page (0-1)
 * @param {Point} textBoxPosition - Position as percentage of page (0-1)
 * @param {number} textBoxWidth - Width as percentage of page width
 * @param {number} textBoxHeight - Height as percentage of page height
 * @returns {Callout}
 */
export const createCallout = (pageNumber, arrowTip, knee, textBoxPosition, textBoxWidth, textBoxHeight) => {
  return {
    id: generateId(),
    pageNumber,
    arrowTip,
    knee,
    textBoxPosition,
    textBoxWidth,
    textBoxHeight,
    text: '',
    // Beta 'word-wrap': a new callout wraps at spaces (utils/textWrapMode.js).
    style: { ...defaultCalloutStyle, ...(isFeatureOn('word-wrap') ? { wrapWords: true } : {}) },
    isSelected: true,
  };
};
