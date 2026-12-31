/**
 * toolStylePreview.js — Nightly 'tool-style-preview' (Drawboard PDF Pro push
 * 2026-11-12, the pen panel's live preview): what the armed tool (or the
 * picked mark) will draw, for the desktop colour popover. Returns the props
 * of the phone sheet's <SheetPreview> (mobile/ToolSheetSample.jsx),
 * or null for a tool the preview does not draw (text, eraser, text markup).
 * Pure, for tests.
 */

const FILL_SHAPES = new Set(['rect', 'ellipse', 'polygon']);
const STROKES = new Set(['pen', 'highlighter', 'line', 'arrow', 'polyline']);

function hexOf(value, fallback) {
  const source = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(source)) return source;
  if (/^#[0-9a-f]{3}$/i.test(source)) return `#${source.slice(1).split('').map((c) => c + c).join('')}`;
  const rgb = source.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!rgb) return fallback;
  return `#${rgb.slice(1, 4).map((p) => Math.max(0, Math.min(255, Number(p))).toString(16).padStart(2, '0')).join('')}`;
}

/** A colour as the preview takes it: plain hex, its opacity 0 to 1 beside it. */
export function previewPaint(color, opacity, fallback) {
  const share = (Number.isFinite(Number(opacity)) ? Number(opacity) : 100) / 100;
  return { hex: hexOf(color, fallback), opacity: Math.max(0, Math.min(1, share)) };
}

/** `ends`: the { start, end } heads a Line or Arrow will have, when it has its own. */
export function toolStylePreview(api, ends = null) {
  if (!api) return null;
  const tool = api.contextTool || api.activeTool;
  if (!FILL_SHAPES.has(tool) && !STROKES.has(tool) && tool !== 'counter') return null;
  const stroke = previewPaint(api.strokeColor, api.strokeOpacity, '#ff0000');
  const fill = previewPaint(api.fillColor, api.fillOpacity, '#ffffff');
  const drawn = tool === 'pen' || tool === 'highlighter';
  const lineStyle = drawn || (api.lineBorderStyle === 'cloud' && !api.supportsCloudStyle) ? 'solid' : (api.lineBorderStyle || 'solid');
  const paint = { stroke: stroke.hex, strokeOpacity: stroke.opacity, width: api.strokeWidthInputValue };
  const fills = { fill: fill.hex, fillOpacity: fill.opacity };
  if (tool === 'counter') return { kind: 'counter', ...paint, ...fills };
  if (FILL_SHAPES.has(tool)) return { kind: 'shape', shape: tool, ...paint, ...fills, lineStyle, bump: api.cloudIntensity ?? 2 };
  if (drawn) return { kind: tool === 'pen' ? 'stroke' : 'highlight', ...paint, lineStyle };
  if (tool === 'polyline') return { kind: 'polyline', ...paint, lineStyle };
  return {
    kind: 'line',
    ...paint,
    lineStyle,
    ends: ends || { start: 'none', end: tool === 'arrow' ? (api.arrowheadStyle || 'solidTriangle') : 'none' },
  };
}
