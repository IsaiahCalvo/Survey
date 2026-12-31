/**
 * segmentCaptions.js — Drawboard's segment captions (Nightly 'measure-plus';
 * live check deep/measure-extras.md §6): each side of a Polylength (on by
 * default) or Perimeter (off by default) shows its own length. Inline puts
 * it on the side, turned along it and kept upright; Upright puts it on the
 * side, level; Above turns it along the side and sets it beside it. The
 * total stays in the mark's own caption, and it alone says "(no scale)".
 * An Inline caption with no room on its side goes beside it, as a short
 * Length's does (dimensionLine.js): it used to cover the whole line.
 */
import {
  buildMeasureLabel,
  formatMeasureLength,
  getMeasureKind,
  layoutMeasureLabel,
  measurePolygonWorldPoints,
  polylineLengthPt,
  polylineMidpoint,
  segmentCaptionPlace,
} from './measureScale.js';
import { DIMENSION_CAPTION_PT } from './dimensionLine.js';
import { polySplineStep } from '../polySpline.js';

/** How far beside its side an Above caption sits, in caption heights. */
export const SEGMENT_CAPTION_ABOVE_LIFT = 0.8;

/** About how much line shows at each end of an Inline caption, in caption heights. */
const SEGMENT_CAPTION_ROOM = 0.6;
/** A caption's width, near enough to choose its place (page and PDF alike). */
const captionWidthPt = (text) => (String(text).length * 0.5 + 0.4) * DIMENSION_CAPTION_PT;

/** One caption per side, or [] when the mark shows none. */
export function measureSegmentCaptions(obj, scale) {
  const place = segmentCaptionPlace(obj);
  if (place === 'off') return [];
  const points = measurePolygonWorldPoints(obj);
  if (getMeasureKind(obj) === 'perimeter' && points.length >= 3) points.push(points[0]);
  // A curved Polylength holds its drawn curve: one caption per clicked side,
  // reading that side's length along the curve, on the curve's middle.
  const step = polySplineStep(obj) || 1;
  const out = [];
  for (let end = step; end < points.length; end += step) {
    const side = points.slice(end - step, end + 1);
    const a = side[0];
    const b = side[side.length - 1];
    const len = polylineLengthPt(side);
    if (!(len > 1e-6)) continue;
    const at = polylineMidpoint(side);
    let along = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    // Never upside down; a straight-up-or-down side reads bottom to top.
    if (along >= 90) along -= 180;
    else if (along < -90) along += 180;
    const text = formatMeasureLength(len, scale).replace(' (no scale)', '');
    const fits = Math.hypot(b.x - a.x, b.y - a.y) >= captionWidthPt(text) + 2 * SEGMENT_CAPTION_ROOM * DIMENSION_CAPTION_PT;
    const sits = place === 'inline' && !fits ? 'above' : place;
    let { x, y } = at;
    if (sits === 'above') {
      // Beside the side, on the text's own "up" side, so the line shows.
      const rad = (along * Math.PI) / 180;
      const lift = DIMENSION_CAPTION_PT * SEGMENT_CAPTION_ABOVE_LIFT;
      x += Math.sin(rad) * lift;
      y -= Math.cos(rad) * lift;
    }
    out.push({
      index: end / step - 1,
      x,
      y,
      angle: place === 'upright' ? 0 : along,
      along,
      place: sits,
      text,
      fontPt: DIMENSION_CAPTION_PT,
    });
  }
  return out;
}

/** Does the run a-b pass through the box (half sizes hw, hh, middle cx, cy)? */
function crossesBox(a, b, { cx, cy, hw, hh }) {
  let from = 0;
  let to = 1;
  for (const [p, d, half] of [[a.x - cx, b.x - a.x, hw], [a.y - cy, b.y - a.y, hh]]) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) >= half) return false; continue; }
    const t1 = (-half - p) / d;
    const t2 = (half - p) / d;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from < to;
}

/**
 * Where a Polylength's total goes once its sides carry their own captions:
 * above the last side's middle (Drawboard), level, clear of that side's
 * caption. When it would cover another side or its caption there, it goes
 * past the end, under the last side, past the start, or over the whole mark:
 * the first spot that is free. It is judged at 100%, so the total keeps its
 * side at every zoom and in the PDF. Feeds layoutMeasureLabel's `above`. Null
 * for anything else (a Perimeter's total stays in its middle).
 */
export function polylengthTotalPlace(obj, scale) {
  if (getMeasureKind(obj) !== 'polylength') return null;
  const caps = measureSegmentCaptions(obj, scale);
  const last = caps[caps.length - 1];
  if (!last) return null;
  const extra = last.place === 'above' ? last.fontPt * (SEGMENT_CAPTION_ABOVE_LIFT + 0.5) : last.fontPt / 2;
  const rad = (last.along * Math.PI) / 180;
  // Back on the side for Above (its lift is counted in `extra`).
  const back = last.place === 'above' ? last.fontPt * SEGMENT_CAPTION_ABOVE_LIFT : 0;
  const x = last.x - Math.sin(rad) * back;
  const y = last.y + Math.cos(rad) * back;
  const usual = { x, y, above: { angle: last.along, extra } };

  const points = measurePolygonWorldPoints(obj);
  // Past an end: clear of that side's caption too, when its words are longer.
  const past = (end, before, cap) => ({
    x: end.x,
    y: end.y,
    above: {
      angle: (Math.atan2(end.x - before.x, before.y - end.y) * 180) / Math.PI,
      extra: Math.max(0, captionWidthPt(cap.text) / 2 - Math.hypot(end.x - cap.x, end.y - cap.y)),
    },
  });
  const xs = points.map((p) => p.x);
  const top = Math.min(...points.map((p) => p.y), ...caps.map((c) => c.y));
  const spots = [
    usual,
    past(points[points.length - 1], points[points.length - 2], last),
    { x, y, above: { angle: last.along + 180, extra: last.place === 'above' ? 0 : extra } },
    past(points[0], points[1], caps[0]),
    { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: top, above: { angle: 0, extra: last.fontPt } },
  ];
  const label = buildMeasureLabel(obj, scale);
  if (!label) return usual;
  // Each side, and each caption as the run its words take.
  const runs = points.slice(1).map((p, i) => [points[i], p, 1]);
  caps.forEach((c) => {
    const turn = (c.angle * Math.PI) / 180;
    const half = captionWidthPt(c.text) / 2;
    runs.push([
      { x: c.x - Math.cos(turn) * half, y: c.y - Math.sin(turn) * half },
      { x: c.x + Math.cos(turn) * half, y: c.y + Math.sin(turn) * half },
      c.fontPt / 2,
    ]);
  });
  return spots.find((spot) => {
    const { cx, cy, width, height } = layoutMeasureLabel({ ...label, ...spot }, 1);
    return !runs.some(([a, b, room]) => crossesBox(a, b, { cx, cy, hw: width / 2 + room, hh: height / 2 + room }));
  }) || usual;
}
