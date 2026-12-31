import { markToolForAnnotation } from './markToolGroup.js';
import { getMeasureKind } from './measure/measureScale.js';

/** The pill's name: its tooltip, and the start of its aria-label. */
export const OPACITY_LABELS = Object.freeze({
  opacity: 'Opacity',
  border: 'Border opacity',
  fill: 'Fill opacity',
});

/** A 0-100 value as a whole percent, or null when there is none. */
export function opacityPercent(value) {
  const number = Number(value);
  if (value == null || value === '' || !Number.isFinite(number)) return null;
  return Math.max(0, Math.min(100, Math.round(number)));
}

/** "63%" (or "Mixed" when the picked marks differ). */
export function opacityPillText(value, { mixed = false } = {}) {
  if (mixed) return 'Mixed';
  const pct = opacityPercent(value);
  return `${pct == null ? 100 : pct}%`;
}

// Fill at zero means "no fill" in the toolbar. Keep the fill slider available
// throughout the gesture without changing that existing no-fill behavior.
export const opacitySliderMinimum = (kind) => kind === 'fill' ? 1 : 0;

export function opacitySliderKey(key, value, minimum, shiftKey) {
  if (key === 'Home') return minimum;
  if (key === 'End') return 100;
  const step = shiftKey ? 10 : 1;
  if (key === 'ArrowLeft' || key === 'ArrowDown') return Math.max(minimum, value - step);
  if (key === 'ArrowRight' || key === 'ArrowUp') return Math.min(100, value + step);
  return null;
}

export function highlighterInkOpacity(strokeOpacity, suiteMatch = false) {
  if (!suiteMatch) return Math.min(Number(strokeOpacity) || 50, 60);
  return opacityPercent(strokeOpacity) ?? 50;
}

const isVisiblePaint = (value) => {
  if (value == null) return false;
  const text = String(value).trim().toLowerCase();
  return text !== '' && text !== 'none' && text !== 'transparent'
    && text !== 'rgba(0,0,0,0)' && text !== 'rgba(0, 0, 0, 0)';
};

const SHAPE_TOOLS = new Set(['rect', 'ellipse', 'polygon']);
/** The Line, Arrow and Polyline tools: one Opacity pill, the stroke's. */
const LINE_TOOLS = new Set(['line', 'arrow', 'polyline']);

/**
 * A picked page mark that is a plain line, arrow or polyline (a picked
 * polyline reports the Line tool's bar), and not a measurement (a Measure
 * rides the Line tool). An older arrow saved as a group counts as an arrow.
 */
export function isPlainLineMark(mark) {
  if (!mark || getMeasureKind(mark)) return false;
  const tool = markToolForAnnotation(mark);
  if (tool === 'arrow') return true;
  return tool === 'line' && ['line', 'polyline'].includes(String(mark.type || '').toLowerCase());
}

/**
 * `api.suiteLinePick`: null when no mark is picked for the bar (the armed
 * tool's own settings show), else whether every picked mark is a plain line,
 * arrow or polyline. A picked callout is never one.
 * @param {{ picking: boolean, marks?: object[]|null, callouts?: number }} pick
 */
export function suiteLinePick({ picking, marks = null, callouts = 0 } = {}) {
  if (!picking) return null;
  if (callouts > 0) return false;
  if (!Array.isArray(marks) || marks.length === 0) return null;
  return marks.every(isPlainLineMark);
}

/**
 * Which opacity pills the formatting row shows, right after the width pill,
 * for the armed tool or the picked mark(s) (`api` is the bottom tool bar
 * API). Pen and highlighter: one Opacity pill. Line, arrow and polyline: one
 * Opacity pill - for picked marks only when every one is one of those
 * (`api.suiteLinePick`: true / false while marks are picked, null when the
 * armed tool's own settings show), and not while a Measure is armed on the
 * Line tool.
 * Rectangle, ellipse, polygon (clouds included): Border opacity, then Fill
 * opacity once the shape has a fill colour. Nothing else gets one.
 *
 * `quickColours` is the 'tool-quick-colours' flag: without it the armed
 * highlighter draws one fixed amber whatever opacity is set, so it gets no
 * pill (a picked highlighter stroke still does: its own colour restyles).
 * @returns {{ slot: string, kind: 'opacity'|'border'|'fill', channel: 'stroke'|'fill',
 *   value: number, mixed: boolean, color: string }[]}
 */
export function suiteOpacityPills(api, { quickColours = true } = {}) {
  if (!api || api.activeTool === 'eraser' || api.richTextEditor) return [];
  const tool = api.contextTool;
  const caps = api.selectionCapabilities || null;
  const mixed = api.selectionMixed || {};
  const stroke = (kind) => ({
    slot: 'opacity',
    kind,
    channel: 'stroke',
    value: tool === 'highlighter' && api.activeTool === 'highlighter'
      ? highlighterInkOpacity(api.strokeOpacity, true)
      : (opacityPercent(api.strokeOpacity) ?? 100),
    mixed: !!mixed.strokeOpacity,
    color: api.strokeColor || '#000000',
  });
  if (tool === 'pen' || tool === 'highlighter') {
    if (caps && caps.stroke === false) return [];
    // The armed highlighter (contextTool 'highlighter'); a picked highlighter
    // stroke reports contextTool 'pen' and always restyles.
    if (tool === 'highlighter' && api.activeTool === 'highlighter' && !quickColours) return [];
    return [stroke('opacity')];
  }
  if (LINE_TOOLS.has(tool)) {
    if (caps && caps.stroke === false) return [];
    if (api.suiteLinePick != null) return api.suiteLinePick ? [stroke('opacity')] : [];
    // The armed Line tool also carries Length (and the other line measures).
    return api.measureMode ? [] : [stroke('opacity')];
  }
  if (!SHAPE_TOOLS.has(tool)) return [];
  const pills = [];
  if (!caps || caps.stroke !== false) {
    const border = stroke('border');
    const visibleFill = !mixed.fillOpacity && !mixed.fillColor
      && isVisiblePaint(api.fillColor) && (opacityPercent(api.fillOpacity) ?? 100) > 0;
    // A shape without a visible fill needs a border. Keep a saved zero
    // representable even if the shape predates that rule.
    pills.push({ ...border, minimum: visibleFill || (!border.mixed && border.value === 0) ? 0 : 1 });
  }
  const hasFill = !!mixed.fillOpacity
    || (isVisiblePaint(api.fillColor) && (opacityPercent(api.fillOpacity) ?? 100) > 0);
  if ((!caps || caps.fill !== false) && hasFill) {
    pills.push({
      slot: 'fill-opacity',
      kind: 'fill',
      channel: 'fill',
      value: opacityPercent(api.fillOpacity) ?? 100,
      mixed: !!mixed.fillOpacity,
      color: api.fillColor,
    });
  }
  return pills;
}
