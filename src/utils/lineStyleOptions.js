/*
 * PASS 7 (boards 9-12 + 15): the four LINE STYLES and the drawing each one
 * shows. The drawing is the same glyph in the pill and in the menu row, at two
 * sizes, so what the row promises is what the pill reports back.
 *
 * Shared by the desktop tool bar's Style pill (AppShell) and the selection
 * quick bar's Line popover (components/SelectionQuickBar.jsx), so the two
 * offer the same styles under the same names and drawings.
 */
export const LINE_STYLE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'solid', label: 'Solid' }),
  Object.freeze({ value: 'dashed', label: 'Dashed' }),
  Object.freeze({ value: 'dotted', label: 'Dotted' }),
  Object.freeze({ value: 'cloud', label: 'Cloud' }),
]);

export const LINE_STYLE_SAMPLE_ICONS = Object.freeze({
  solid: 'lineSampleSolid',
  dashed: 'lineSampleDashed',
  dotted: 'lineSampleDotted',
  longDash: 'lineSampleLongDash',
  dashDot: 'lineSampleDashDot',
  cloud: 'lineSampleCloud',
});

/*
 * Nightly 'line-dashes' (Drawboard PDF's five patterns, checked live
 * 2026-11-10): Long dash and Dash-dot join Solid, Dashed and Dotted. Their
 * dash : gap runs follow Drawboard's menu (13 : 6 and 11 : 4 : 2 : 4).
 */
export const MORE_LINE_STYLE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'longDash', label: 'Long dash' }),
  Object.freeze({ value: 'dashDot', label: 'Dash-dot' }),
]);

/** The styles a picker offers: the four, plus the two more with the flag (before Cloud). */
export function lineStyleOptionsWith(more = false) {
  if (!more) return LINE_STYLE_OPTIONS;
  const at = LINE_STYLE_OPTIONS.findIndex((option) => option.value === 'cloud');
  return [...LINE_STYLE_OPTIONS.slice(0, at), ...MORE_LINE_STYLE_OPTIONS, ...LINE_STYLE_OPTIONS.slice(at)];
}

/** Each dashed style's stroke-dasharray, in page units. Solid and Cloud have none. */
export const LINE_STYLE_DASHES = Object.freeze({
  dashed: Object.freeze([6, 4]),
  dotted: Object.freeze([2, 4]),
  longDash: Object.freeze([13, 6]),
  dashDot: Object.freeze([11, 4, 2, 4]),
});

/** A fresh dash array for `style`, or null (solid, cloud, anything else). */
export const dashForLineStyle = (style) => (LINE_STYLE_DASHES[style] ? [...LINE_STYLE_DASHES[style]] : null);

/*
 * KAL-995: a dash is stored at one size, the one a 2 pt line takes, and grows
 * with the line when it is DRAWN. At a fixed 6 on, 4 off, an 8 pt line reads
 * as solid. Up to 2 pt the drawn dash is the stored one, number for number.
 * Only drawing code calls these; nothing saves what they return.
 */
export const DASH_BASE_WIDTH = 2;

/** How much longer than stored a dash is drawn on a line this wide. */
export const dashGrowth = (strokeWidth) => Math.max(1, (Number(strokeWidth) || 0) / DASH_BASE_WIDTH);

const sameRuns = (dash, runs, growth = 1) => dash.length === runs.length
  && dash.every((run, i) => Math.abs(Number(run) - runs[i] * growth) < 0.01);

const styleOfRuns = (dash, growth = 1) => Object.keys(LINE_STYLE_DASHES)
  .find((style) => sameRuns(dash, LINE_STYLE_DASHES[style], growth)) || null;

/** One of the styles' own dash arrays, grown for a line this wide. Any other array comes back as it is. */
export function growDash(dash, strokeWidth) {
  if (!Array.isArray(dash) || dash.length === 0) return null;
  const runs = dash.map((run) => Math.max(0, Number(run) || 0));
  if (!styleOfRuns(runs)) return runs;
  const growth = dashGrowth(strokeWidth);
  return growth === 1 ? runs : runs.map((run) => run * growth);
}

// A mark another maker's PDF brought in keeps the dash that file gave it,
// until someone picks a line style for it here.
const keepsItsOwnDash = (obj) => Boolean(
  (obj?.isPdfImported || obj?.pdfAnnotationId)
  && !obj.appAnnotationId
  && !obj.data?.appAnnotationMetadata
  && !obj.data?.lineStylePicked,
);

/**
 * The dash array to DRAW a mark with (page, canvas, print and PDF), or null
 * for a solid line. `strokeWidth` is the width the line is drawn at.
 */
export function drawnDashArray(obj, strokeWidth = obj?.strokeWidth) {
  return growDash(obj?.strokeDashArray, keepsItsOwnDash(obj) ? 0 : strokeWidth);
}

/** The data a picked line style leaves on a mark from another maker's PDF, so its dash grows too. */
export const pickedLineStyleData = (obj) => (keepsItsOwnDash(obj) ? { lineStylePicked: true } : {});

/**
 * The style a mark's dash array reads as ('solid' when it has none or one we
 * do not know). With `strokeWidth`, a dash that was grown for that width (one
 * read back from an exported PDF) reads as its style too.
 */
export function lineStyleForDash(dash, strokeWidth) {
  if (!Array.isArray(dash) || dash.length < 2) return 'solid';
  const grown = strokeWidth === undefined ? null : styleOfRuns(dash, dashGrowth(strokeWidth));
  if (grown) return grown;
  const first = Number(dash[0]);
  if (dash.length >= 4 && first === 11) return 'dashDot';
  if (first === 13) return 'longDash';
  if (first === 6) return 'dashed';
  if (first === 2) return 'dotted';
  return 'solid';
}

/** The dashed styles a shape line can take (callouts keep the first three). */
export const isDashLineStyle = (style) => Object.prototype.hasOwnProperty.call(LINE_STYLE_DASHES, style);

// The line style the drawing tools share, kept on this device like the arrow
// ends (localStorage). Cloud is never kept: it belongs to the tool it was
// armed on, and a plain Rectangle must not open as a cloud.
export const LAST_LINE_STYLE_KEY = 'lineBorderStyle';

export function readLastLineStyle(store = globalThis.localStorage) {
  try {
    const saved = store.getItem(LAST_LINE_STYLE_KEY);
    return isDashLineStyle(saved) ? saved : 'solid';
  } catch { return 'solid'; }
}

export function writeLastLineStyle(style, store = globalThis.localStorage) {
  if (style !== 'solid' && !isDashLineStyle(style)) return;
  try { store.setItem(LAST_LINE_STYLE_KEY, style); } catch { /* blocked storage */ }
}
