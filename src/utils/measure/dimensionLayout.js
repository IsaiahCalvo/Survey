/**
 * dimensionLayout.js — a dimension mark's caption lines, sizes and geometry
 * (Nightly 'measure-plus'). Shared by the SVG renderer, the layer's caption
 * drag target and the canvas painter (thumbnails, zoom proxy, eraser, the
 * flattened print), so every surface draws the same line.
 */
import { buildMeasureLabel } from './measureScale.js';
import {
  DIMENSION_CHEVRON_LENGTH_PT,
  dimensionCaptionOffset,
  dimensionCaptionPlace,
  dimensionCaptionPt,
  dimensionCaptionStyle,
  dimensionCaptionTurn,
  dimensionCaptionWidth,
  dimensionLeader,
  dimensionLineGeometry,
} from './dimensionLine.js';

const INLINE_GAP_PAD_PT = 3;

/** Layout from the mark's endpoints in its own (unturned) frame. */
export function dimensionMarkLayout(obj, { x1, y1, x2, y2 }, options = {}) {
  const label = buildMeasureLabel(obj, obj.data?.measure?.scale || null);
  const rawLines = label ? (Array.isArray(label.lines) ? label.lines : [String(label.text)]) : [];
  const fontPt = dimensionCaptionPt(obj);
  const measureWidth = (text) => {
    const est = dimensionCaptionWidth(text, fontPt);
    if (typeof options?.measureText === 'function') {
      const measured = Number(options.measureText(text, fontPt));
      if (Number.isFinite(measured) && measured > 0) return Math.max(est, measured);
    }
    return est;
  };
  const place = dimensionCaptionPlace(obj);
  const spanLen = Math.hypot(x2 - x1, y2 - y1);
  // Keep a dimension measure's name/label and length side-by-side on one line
  // whenever they fit cleanly between the chevrons (or above the line), rather
  // than stacking two lines across the middle of the dimension line (#1634).
  // The choice uses the shared estimate only, so the screen (no measureText)
  // and the PDF writer (real Helvetica widths) always pick the same lines; the
  // real width still sizes the gap in the line below.
  let lines = rawLines;
  if (rawLines.length === 2 && obj?.data?.measure?.label && !dimensionCaptionTurn(obj)) {
    const joined = `${rawLines[0]} · ${rawLines[1]}`;
    const joinedWidth = dimensionCaptionWidth(joined, fontPt);
    const fitsInline = joinedWidth / 2 + INLINE_GAP_PAD_PT + DIMENSION_CHEVRON_LENGTH_PT < spanLen / 2;
    if (place === 'above' || fitsInline) {
      lines = [joined];
    }
  }
  const captionWidth = Math.max(0, ...lines.map(measureWidth));
  const lineHeight = fontPt * 1.35;
  const captionHeight = lines.length * lineHeight;
  const geo = dimensionLineGeometry({ x1, y1, x2, y2 }, {
    leader: dimensionLeader(obj),
    captionWidth,
    captionHeight,
    place: dimensionCaptionPlace(obj),
    captionOffset: dimensionCaptionOffset(obj),
    turn: obj.angle ?? 0,
    captionTurn: dimensionCaptionTurn(obj),
  });
  // style: { color (null = the stroke), bg (null = none), bgOpacity }.
  return { label, lines, fontPt, lineHeight, captionWidth, captionHeight, geo, style: dimensionCaptionStyle(obj) };
}
