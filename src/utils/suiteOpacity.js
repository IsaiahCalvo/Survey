// Nightly 'suite-match' (owner 2026-11-29): opacity menus beside the width
// pill, as Walkthru has them. "If we have a drop down for the pen type and
// the stroke width, we probably should just have a drop down for opacity as
// well" - and the same for the highlighter; shapes get two, Border opacity
// and Fill opacity (Bluebeam has both).
//
// Lines and arrows get one Opacity pill too (owner 2026-11-29: "lines and
// arrows have no opacity pill in either app"), writing the stroke opacity.
//
// Pure helpers, so the rules are unit tested (tests/suiteOpacity.test.mjs).
// The pills write the very same values the colour picker's opacity slider
// writes (strokeOpacity / fillOpacity, 0-100), so the slider and the pill can
// never disagree.

import { markToolForAnnotation } from './markToolGroup.js';
import { getMeasureKind } from './measure/measureScale.js';

/** The menu's quick picks, the same in Walkthru and Survey (percent). */
export const OPACITY_PRESETS = Object.freeze([100, 75, 50, 25, 10]);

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

/**
 * The menu's rows: 100, 75, 50, 25 and 10%. A current value that is none of
 * these (63% from the colour picker's slider) shows as its own row at the
 * top, checked. Picked marks that differ check no row.
 * @returns {{ value: number, label: string, active: boolean, extra: boolean }[]}
 */
export function opacityMenuRows(value, { mixed = false } = {}) {
  const current = mixed ? null : (opacityPercent(value) ?? 100);
  const rows = OPACITY_PRESETS.map((preset) => ({
    value: preset,
    label: `${preset}%`,
    active: preset === current,
    extra: false,
  }));
  if (current != null && !OPACITY_PRESETS.includes(current)) {
    rows.unshift({ value: current, label: `${current}%`, active: true, extra: true });
  }
  return rows;
}

/**
 * The highlighter's ink opacity (percent) for a NEW stroke, from the picked
 * opacity. Today (and with the flag off) the highlighter caps it at 60% and
 * reads an unset or 0% opacity as 50%: its default is 50%, so a highlighter
 * nobody has touched draws as before. With 'suite-match' the Opacity menu's
 * value is what it draws (no 60% cap), still 50% when unset or 0%.
 * Strokes already drawn keep the colour they were saved with, so they render
 * exactly as before either way.
 */
export function highlighterInkOpacity(strokeOpacity, suiteMatch = false) {
  if (!suiteMatch) return Math.min(Number(strokeOpacity) || 50, 60);
  const pct = opacityPercent(strokeOpacity);
  return pct ? pct : 50;
}

const isVisiblePaint = (value) => {
  if (value == null) return false;
  const text = String(value).trim().toLowerCase();
  return text !== '' && text !== 'none' && text !== 'transparent'
    && text !== 'rgba(0,0,0,0)' && text !== 'rgba(0, 0, 0, 0)';
};

const SHAPE_TOOLS = new Set(['rect', 'ellipse', 'polygon']);
/** The Line and Arrow tools: one Opacity pill, the stroke's. */
const LINE_TOOLS = new Set(['line', 'arrow']);

/**
 * A picked page mark that is a plain line or arrow: not a polyline (a picked
 * polyline reports the Line tool's bar too) and not a measurement (a Measure
 * rides the Line tool). An older arrow saved as a group counts as an arrow.
 */
export function isPlainLineMark(mark) {
  if (!mark || getMeasureKind(mark)) return false;
  const tool = markToolForAnnotation(mark);
  if (tool === 'arrow') return true;
  return tool === 'line' && String(mark.type || '').toLowerCase() === 'line';
}

/**
 * `api.suiteLinePick`: null when no mark is picked for the bar (the armed
 * tool's own settings show), else whether every picked mark is a plain line
 * or arrow. A picked callout is never one.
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
 * API). Pen and highlighter: one Opacity pill. Line and arrow: one Opacity
 * pill - for picked marks only when every one is a plain line or arrow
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
    value: opacityPercent(api.strokeOpacity) ?? 100,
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
  if (!caps || caps.stroke !== false) pills.push(stroke('border'));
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
