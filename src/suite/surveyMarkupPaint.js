// How a Survey mark is painted, in the job file's words (surveyMarkup.js).
import { pointToPage } from './jobReturn.js';

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
export const round3 = (value) => Math.round(value * 1000) / 1000;
/** The same object without its empty fields. */
export const only = (fields) => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined && value !== null));

const NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00' };

/** Any CSS colour a mark holds as '#rrggbb' and how solid it is; nothing drawn is { alpha: 0 }. */
export function hexAndAlpha(value) {
  const text = NAMED[String(value || '').trim().toLowerCase()] || String(value || '').trim();
  const hex = text.match(/^#([0-9a-f]{3,8})$/i)?.[1];
  if (hex && hex.length !== 5 && hex.length !== 7) {
    const long = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex;
    return { hex: `#${long.slice(0, 6).toLowerCase()}`, alpha: long.length === 8 ? round3(parseInt(long.slice(6), 16) / 255) : 1 };
  }
  const rgb = text.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)$/i);
  if (!rgb) return { hex: undefined, alpha: 0 };
  const two = (n) => Math.max(0, Math.min(255, Math.round(Number(n)))).toString(16).padStart(2, '0');
  const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1);
  return { hex: `#${two(rgb[1])}${two(rgb[2])}${two(rgb[3])}`, alpha: Math.max(0, Math.min(1, alpha)) };
}

/** A line's width, how solid it is and its fill. */
export function look(a) {
  const line = hexAndAlpha(a.stroke);
  const fill = hexAndAlpha(a.fill);
  const solid = num(a.opacity, 1);
  const open = ['line', 'polyline'].includes(String(a.type || '').toLowerCase());
  return only({
    // No line at all is a line with no width.
    width: line.hex ? num(a.strokeWidth, 1) : 0,
    opacity: round3((line.hex ? line.alpha : 1) * solid),
    ...(fill.alpha > 0 && !open ? { fill: fill.hex, fillOpacity: round3(fill.alpha * solid) } : {}),
  });
}

/** A spot on the page as the job file counts it: fractions, before any turn saved in the PDF. */
export const fraction = ({ x, y }, page) => {
  const spot = pointToPage(x, y, page);
  return { x: Number(spot.x.toFixed(8)), y: Number(spot.y.toFixed(8)) };
};
