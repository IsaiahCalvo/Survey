// A text box made narrower from its left / right side rewraps its words onto
// more lines. Drawboard then grows the box downward so no line is cut off
// (docs/research/MULTI-SELECT-RESIZE-2026-10-22.md); Survey does the same for
// a single box and for text in a group. The box only grows: a box the user
// made taller than its words keeps its height.
import { TEXT_PADDING } from './textEditCommit.js';
import { markKindOf } from './markKind.js';

/** Does this grabber only change a text box's width (left / right side)? */
export function isTextSideHandle(handleId) {
  return handleId === 'ml' || handleId === 'mr';
}

/**
 * The box grown to fit its words (or the same box). `naturalInnerHeight` is
 * the measured height of the wrapped words at the box's width; null (no
 * measure, e.g. in Node) leaves the box as it is. A turned box keeps its
 * turned top-left corner in place (same rule as a text edit's commit).
 *
 * @param {object} obj  text mark: left, top, width, height, angle (scale 1)
 * @param {number|null} naturalInnerHeight
 * @returns {{ left:number, top:number, height:number }}
 */
export function growTextBoxToFit(obj, naturalInnerHeight, padding = TEXT_PADDING) {
  const left = Number(obj?.left) || 0;
  const top = Number(obj?.top) || 0;
  const height = Number(obj?.height) || 0;
  const natural = Number(naturalInnerHeight);
  if (!Number.isFinite(natural) || natural <= 0) return { left, top, height };
  const needed = Math.ceil(natural) + 2 * padding;
  if (needed <= height + 0.5) return { left, top, height };
  const dh = needed - height;
  const angle = Number(obj?.angle) || 0;
  if (!angle) return { left, top, height: needed };
  const rad = (angle * Math.PI) / 180;
  return {
    left: left - (dh / 2) * Math.sin(rad),
    top: top - (dh / 2) * (1 - Math.cos(rad)),
    height: needed,
  };
}

/**
 * Nightly 'text-fit-height' (Drawboard PDF Pro trial, t2-tools-deep.md): a
 * side drag fits the box to its words both ways, so widening a box that grew
 * tall when narrowed brings it back down (Drawboard: one line, 20 px). Same
 * corner rule as growTextBoxToFit for a turned box.
 */
export function fitTextBoxToWords(obj, naturalInnerHeight, padding = TEXT_PADDING) {
  const left = Number(obj?.left) || 0;
  const top = Number(obj?.top) || 0;
  const height = Number(obj?.height) || 0;
  const natural = Number(naturalInnerHeight);
  if (!Number.isFinite(natural) || natural <= 0) return { left, top, height };
  const needed = Math.ceil(natural) + 2 * padding;
  if (Math.abs(needed - height) <= 0.5) return { left, top, height };
  const dh = needed - height;
  const angle = Number(obj?.angle) || 0;
  if (!angle) return { left, top, height: needed };
  const rad = (angle * Math.PI) / 180;
  return {
    left: left - (dh / 2) * Math.sin(rad),
    top: top - (dh / 2) * (1 - Math.cos(rad)),
    height: needed,
  };
}

/**
 * A text box as a drag of its grabber leaves it. The live picture and the save
 * both ask here, so the box never jumps on letting go (KAL-1065). A side drag
 * fits the height to the words; a stamp's words sit in a frame of its own
 * size, so it only grows (pulled wider, "APPROVED" lost half its height).
 */
export function textBoxAfterResize(obj, { scaleX, scaleY, left, top }, original, { side = false, fit = false, measure = () => null } = {}) {
  const box = {
    left, top, scaleX: 1, scaleY: 1,
    width: (obj.width || 100) * Math.abs(scaleX / (original?.scaleX || 1)),
    ...(obj.height ? { height: obj.height * Math.abs(scaleY / (original?.scaleY || 1)) } : null),
  };
  if (!box.height || !side) return box;
  const sized = { ...obj, ...box };
  const stamp = markKindOf(obj) === 'stamp';
  return { ...box, ...(fit && !stamp ? fitTextBoxToWords : growTextBoxToFit)(sized, measure(sized)) };
}

// A React style value as a DOM style string: React writes these keys as bare
// numbers (a bold 700 weight must not become "700px"); any other number is px.
const UNITLESS_STYLE_KEYS = new Set(['lineHeight', 'fontWeight', 'opacity', 'zIndex', 'flex', 'flexGrow', 'flexShrink']);
export function probeStyleValue(key, value) {
  return typeof value === 'number' && !UNITLESS_STYLE_KEYS.has(key) ? `${value}px` : String(value);
}
