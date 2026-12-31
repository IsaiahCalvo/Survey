/** Normalize an annotation size at every persisted/display boundary. */
export const COUNTER_SIZE_MIN = 4;
export const COUNTER_SIZE_MAX = 76;

// UX 2026-09-09: the line Width field keeps ONE decimal place. The Cloud
// border style's approved default is a 2.5-unit line (the revision-cloud
// studio's), and a whole-number field showed it as "3" and, on the next
// commit, drew and remembered 3. Counter Size and Eraser Size stay whole
// numbers (decimals = 0, the default).
export const ANNOTATION_WIDTH_DECIMALS = 1;

const decimalsOf = (decimals) => Math.max(0, Math.min(3, Math.round(Number(decimals) || 0)));

export const normalizeAnnotationSize = (value, min = 1, max = 100, decimals = 0) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return min;
  const factor = 10 ** decimalsOf(decimals);
  const rounded = Math.round(parsed * factor) / factor;
  return Math.min(max, Math.max(min, rounded));
};

/**
 * A width as the size box shows it. A PDF's own mark can carry
 * 2.999999999999999, which reads "3"; a cloud's 2.5 stays "2.5".
 */
export const widthInputText = (width) => (
  Number.isFinite(Number(width)) && width !== ''
    ? String(normalizeAnnotationSize(width, -Infinity, Infinity, ANNOTATION_WIDTH_DECIMALS))
    : String(width)
);

/**
 * Preserve an empty typing draft, accept at most three digits (plus, when the
 * field allows decimals, a decimal point and that many decimal digits), and
 * reject all sign/exponent characters instead of silently changing their
 * value.
 */
export const sanitizeAnnotationSizeDraft = (value, decimals = 0) => {
  const places = decimalsOf(decimals);
  // Half the world types 2,5, and a German phone's number keys have no dot.
  const raw = places > 0 ? String(value ?? '').replace(',', '.') : String(value ?? '');
  const pattern = places > 0
    ? new RegExp(`^\\d{0,3}(\\.\\d{0,${places}})?$`)
    : /^\d{0,3}$/;
  return pattern.test(raw) ? raw : null;
};

/**
 * Scale a real annotation size into a compact preview without flattening large
 * presets into the same thickness. Square-root scaling preserves visible
 * differences while keeping the largest preview inside a menu row.
 */
export const getAnnotationSizePreviewThickness = (
  value,
  min = 1,
  max = 100,
  minPixels = 1,
  maxPixels = 22,
) => {
  const safeMin = Number.isFinite(Number(min)) ? Number(min) : 1;
  const safeMax = Math.max(safeMin, Number.isFinite(Number(max)) ? Number(max) : safeMin);
  const parsed = Number.isFinite(Number(value)) ? Number(value) : safeMin;
  const clamped = Math.min(safeMax, Math.max(safeMin, parsed));
  const lowerPixels = Math.max(1, Number(minPixels) || 1);
  const upperPixels = Math.max(lowerPixels, Number(maxPixels) || lowerPixels);

  if (safeMax === safeMin) return lowerPixels;

  const ratio = (Math.sqrt(clamped) - Math.sqrt(safeMin))
    / (Math.sqrt(safeMax) - Math.sqrt(safeMin));
  return Number((lowerPixels + ratio * (upperPixels - lowerPixels)).toFixed(2));
};

/**
 * The "settings before a pick" snapshot may only capture the bar while it
 * holds the armed tool's own remembered settings. A tool switch made while a
 * mark is still picked leaves the previous tool's values in the bar (the
 * per-tool load waits for the pick to end); snapshotting then would restore
 * them onto the new tool — a Counter armed right after drawing an arrow took
 * the arrow's 2 px width, clamped to a 4 px dot.
 */
export const canSnapshotToolSettings = (loadedTool, activeTool) => (
  loadedTool != null && loadedTool === activeTool
);

/**
 * The numbers a size slider stands on, as under Drawboard's width slider
 * (KAL-965). Owner 2026-12-30 (KAL-1064): "The numbers on the slider are
 * clearly not distributed evenly." On a log scale 2 to 5 took a wider gap
 * than 1 to 2, so each number now takes one equal step of the track.
 */
export const SIZE_SLIDER_MARKS = Object.freeze([1, 2, 5, 10, 20, 50, 100]);

/** The ends of the slider and the marks between them. A mark close to an end gives way to it. */
const sizeSliderStops = (min, max, marks = null) => {
  if (marks?.length > 1) return marks;
  const lo = Math.max(0.1, Number(min) || 1);
  const hi = Math.max(lo, Number(max) || lo);
  if (hi === lo) return [lo];
  return [lo, ...SIZE_SLIDER_MARKS.filter((mark) => mark >= lo * 1.5 && mark <= hi / 1.5), hi];
};

/**
 * Size slider (owner 2026-12-21: "we should be able to use a slider" for the
 * stroke width, not only fixed picks). The marks stand at even gaps and a
 * size between two of them sits in proportion between them, so the thin
 * widths people use most still get most of the track. Values land on a clean
 * step: halves under 10 when the field keeps a decimal, whole numbers
 * otherwise. `marks` gives a slider its own numbers, first and last included
 * (a counter's 4 to 76, a text size's 8 to 72).
 */
export const sizeSliderValueAt = (fraction, min = 1, max = 100, decimals = 0, marks = null) => {
  const stops = sizeSliderStops(min, max, marks);
  const last = stops.length - 1;
  if (last === 0) return stops[0];
  const at = Math.min(1, Math.max(0, Number(fraction) || 0)) * last;
  const i = Math.min(last - 1, Math.floor(at));
  const raw = stops[i] + (stops[i + 1] - stops[i]) * (at - i);
  const step = decimalsOf(decimals) > 0 && raw < 10 ? 0.5 : 1;
  const snapped = Math.round(raw / step) * step;
  return Math.min(stops[last], Math.max(stops[0], snapped));
};

/** Where a size sits on the slider (0..1), or null for no value. */
export const sizeSliderFractionOf = (value, min = 1, max = 100, marks = null) => {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  const stops = sizeSliderStops(min, max, marks);
  const last = stops.length - 1;
  if (last === 0 || parsed <= stops[0]) return 0;
  if (parsed >= stops[last]) return 1;
  const i = stops.findIndex((stop, index) => parsed < stops[index + 1]);
  return (i + (parsed - stops[i]) / (stops[i + 1] - stops[i])) / last;
};

/** The numbers under a size slider, each with its place on it (0..1). */
export const sizeSliderMarks = (min = 1, max = 100, marks = null) => sizeSliderStops(min, max, marks)
  .filter((stop) => marks || SIZE_SLIDER_MARKS.includes(stop))
  .map((mark) => ({ value: mark, fraction: sizeSliderFractionOf(mark, min, max, marks) }));
