/*
 * Nightly 'properties-panel': Drawboard PDF's "Expand menu" properties panel
 * (checked live 2026-11-10, /mnt/project-files/drawboard-trial/deep/expand-panel.md).
 * The pure part: what the Transform boxes read and how a typed value turns
 * into a change.
 *
 * Units are page points from the page's top-left, Y down. X and Y are the
 * top-left of the box round the picked marks as they sit on the page (a
 * turned mark's outer box); W and H are one mark's own size before its turn
 * (the group's box for several); R is one mark's turn in degrees, clockwise.
 */
import { isUserLocked } from '../lib/collab/permissionScope.js';
import { getAnnotationBBox, getAnnotationWorldAABB } from './svgBoundingBox.js';
import { markKindOf, markKindTitle } from './markKind.js';
import { parseTypedNumber } from './typedNumber.js';
import { DRAWN_CENTERED_STROKE_CONTRACT } from './shapeCommitGeometry.js';

export const PROPERTIES_PANEL_EVENT = 'survey:properties-panel';
export { TRANSFORM_SELECTION_EVENT } from './transformSelectionEvent.js';
export const MIN_TYPED_SIZE = 1;

/** Up to 2 decimals, no trailing zeros ("300.71", "72", "0.5"). */
export function formatPt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  const rounded = Math.round(n * 100) / 100;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Degrees into 0 to 359.99 (400 reads 40, -30 reads 330). 0 stays 0:
 * Drawboard shows 360 after a typed 0, a slip not to copy.
 */
export function wrapDegrees(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const wrapped = ((n % 360) + 360) % 360;
  return Math.round(wrapped * 100) / 100 === 360 ? 0 : Math.round(wrapped * 100) / 100;
}

/** A typed number, or null when the box holds no number. */
export function parseTyped(text) {
  return parseTypedNumber(text);
}

export function headerCountText(count) {
  const n = Math.max(0, Number(count) || 0);
  return `${n} annotation${n === 1 ? '' : 's'} selected`;
}

/** The kind a picked object reads as in the header (utils/markKind.js). */
export function kindOfObject(object, typeKey = null) {
  if (typeKey === 'callout' || typeKey === 'surveyMarker') return typeKey;
  return object ? markKindOf(object) : null;
}

// Kinds with no line or fill of their own (a preset stamp is a text box, so it
// is not one of them): the paint sections would only change the armed tool.
const NO_PAINT_KINDS = new Set(['image', 'signature', 'equation', 'audioNote', 'surveyMarker']);

/** Whether the pick holds a mark with paint to change. */
export function pickTakesPaint(kinds) {
  return (kinds || []).some((kind) => !NO_PAINT_KINDS.has(kind));
}

/** Whether every picked mark (page objects; a callout by its page object) is locked. */
export function isPickLocked(marks) {
  return Array.isArray(marks) && marks.length > 0 && marks.every((mark) => Boolean(mark) && isUserLocked(mark));
}

/** "Arrow", or "Mixed subjects" when the pick holds several kinds. */
export function kindLabel(kinds) {
  const list = [...new Set((kinds || []).filter(Boolean))];
  if (!list.length) return '';
  if (list.length > 1) return 'Mixed subjects';
  return list[0] === 'mark' ? 'Mark' : markKindTitle(list[0]);
}

/** The box round several page boxes, or null. */
export function unionPageBox(boxes) {
  const list = (boxes || []).filter((b) => b && [b.left, b.top, b.width, b.height].every(Number.isFinite));
  if (!list.length) return null;
  const left = Math.min(...list.map((b) => b.left));
  const top = Math.min(...list.map((b) => b.top));
  const right = Math.max(...list.map((b) => b.left + b.width));
  const bottom = Math.max(...list.map((b) => b.top + b.height));
  return { left, top, width: right - left, height: bottom - top };
}

/** Marks a typed W / H can resize: the ones sized by width x scale. */
const SIZABLE_TYPES = new Set(['rect', 'ellipse', 'image', 'textbox']);
export function canTypeSize(object) {
  if (!object || object.data?.type === 'counter' || object.data?.type === 'text-markup') return false;
  return SIZABLE_TYPES.has(String(object.type || '').toLowerCase());
}

/** Marks a typed R can turn (a counter turns its pointer, not its body). */
export function canTypeTurn(object) {
  if (!object || object.data?.type === 'counter' || object.data?.type === 'text-markup') return false;
  const type = String(object.type || '').toLowerCase();
  return type !== 'path' || object.data?.tape !== true;
}

/**
 * Half the border of a drawn rectangle, circle or ellipse. Its saved box runs
 * down the middle of the border, so a 120 x 80 shape with a 2 pt border is
 * saved as 118 x 78; the panel reads the size it was drawn at.
 */
function borderPad(object) {
  if (object?.data?.strokeRenderContract !== DRAWN_CENTERED_STROKE_CONTRACT) return 0;
  if (!['rect', 'ellipse', 'circle'].includes(String(object.type || '').toLowerCase())) return 0;
  const stroke = String(object.stroke || '').trim().toLowerCase();
  if (!stroke || stroke === 'none' || stroke === 'transparent') return 0;
  return Math.max(0, Number(object.strokeWidth) || 0) / 2;
}

/** The box round a mark on the page, its border counted. */
function drawnPageBox(object) {
  const box = getAnnotationWorldAABB(object);
  const pad = borderPad(object);
  if (!pad) return box;
  const turn = ((Number(getAnnotationBBox(object).angle) || 0) * Math.PI) / 180;
  const grow = pad * (Math.abs(Math.cos(turn)) + Math.abs(Math.sin(turn)));
  return { ...box, left: box.left - grow, top: box.top - grow, width: box.width + grow * 2, height: box.height + grow * 2 };
}

/**
 * What the Transform boxes read for the picked objects (page objects, plus
 * page boxes for picked marks that are not page objects, such as callouts).
 * Returns { x, y, w, h, r, rMixed, single, sizable, turnable } or null.
 */
export function readTransform(objects, extraBoxes = []) {
  const list = (objects || []).filter(Boolean);
  const worldBoxes = list.map((object) => drawnPageBox(object));
  const outer = unionPageBox([...worldBoxes, ...(extraBoxes || [])]);
  if (!outer) return null;
  const count = list.length + (extraBoxes || []).length;
  if (count === 1 && list.length === 1) {
    const local = getAnnotationBBox(list[0]);
    const angle = wrapDegrees(local.angle || 0) ?? 0;
    return {
      x: outer.left,
      y: outer.top,
      w: local.width + borderPad(list[0]) * 2,
      h: local.height + borderPad(list[0]) * 2,
      r: angle,
      rMixed: false,
      single: true,
      sizable: canTypeSize(list[0]),
      turnable: canTypeTurn(list[0]),
    };
  }
  const angles = list.map((object) => wrapDegrees(getAnnotationBBox(object).angle || 0) ?? 0);
  // A callout or Survey Marker (an extra box) never turns: it stands at 0.
  if ((extraBoxes || []).length > 0) angles.push(0);
  const same = angles.every((a) => a === angles[0]);
  return {
    x: outer.left,
    y: outer.top,
    w: outer.width,
    h: outer.height,
    r: same ? angles[0] : null,
    rMixed: !same,
    single: false,
    sizable: false,
    turnable: false,
  };
}

/** A Transform read moved by { dx, dy } (moves sent but not read back yet). */
export function shiftRead(read, offset) {
  if (!read || !offset || (!offset.dx && !offset.dy)) return read;
  return { ...read, x: read.x + (offset.dx || 0), y: read.y + (offset.dy || 0) };
}

/** A typed X or Y as a move: { dx, dy }, or null when nothing changes. */
export function planTypedMove(read, field, value) {
  if (!read || (field !== 'x' && field !== 'y')) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const delta = n - (field === 'x' ? read.x : read.y);
  if (Math.abs(delta) < 0.005) return null;
  return field === 'x' ? { dx: delta, dy: 0 } : { dx: 0, dy: delta };
}

/**
 * A typed W or H on one box mark: the object with its new size, its X and Y
 * held (a turned mark's too). W and H stop at 1.
 */
export function resizeObjectTo(object, field, value) {
  const next = resizeFromOwnCorner(object, field, value);
  if (!next || !getAnnotationBBox(object).angle) return next;
  // Turned, its own corner is not the corner X and Y read.
  const before = getAnnotationWorldAABB(object);
  const after = getAnnotationWorldAABB(next);
  return {
    ...next,
    left: (Number(object.left) || 0) + before.left - after.left,
    top: (Number(object.top) || 0) + before.top - after.top,
  };
}

function resizeFromOwnCorner(object, field, value) {
  if (!canTypeSize(object) || (field !== 'w' && field !== 'h')) return null;
  // The typed size counts the border; the saved one stops at its middle.
  const target = Math.max(MIN_TYPED_SIZE, Number(value) - borderPad(object) * 2);
  if (!Number.isFinite(target)) return null;
  const local = getAnnotationBBox(object);
  const current = field === 'w' ? local.width : local.height;
  if (!(current > 0) || Math.abs(current - target) < 0.005) return null;
  const type = String(object.type || '').toLowerCase();
  const next = { ...object };
  if (type === 'textbox') {
    // A text box reflows: its box takes the size, the words do not stretch.
    const scaleKey = field === 'w' ? 'scaleX' : 'scaleY';
    const sizeKey = field === 'w' ? 'width' : 'height';
    next[sizeKey] = target;
    next[scaleKey] = 1;
    return next;
  }
  const factor = target / current;
  if (field === 'w') next.scaleX = (Number(object.scaleX) || 1) * factor;
  else next.scaleY = (Number(object.scaleY) || 1) * factor;
  return next;
}

/**
 * Nightly 'line-endings': the line with one end's head set from Drawboard's
 * grid. The mark takes Drawboard's sizes from then on (data.lineEndingSet);
 * the other end keeps its head. Null for anything that is not a line.
 */
export function setLineEndingOn(object, side, style) {
  if (!object || !['line', 'polyline'].includes(String(object.type || '').toLowerCase())) return null;
  if (side !== 'start' && side !== 'end') return null;
  const key = side === 'start' ? 'startArrowheadStyle' : 'arrowheadStyle';
  return {
    ...object,
    data: { ...(object.data || {}), [key]: style, lineEndingSet: 'drawboard' },
  };
}

/**
 * Nightly 'turn-scale-keys' (Drawboard Projects KS-01 / KS-02): with a mark
 * picked, Ctrl / Cmd + Left / Right turn it 1° (5° with Shift, measured in
 * the Projects trial) and Ctrl / Cmd + Up / Down make it 10% bigger or
 * smaller. Returns { op: 'turn', by } | { op: 'scale', factor } | null.
 */
export const KEY_TURN_STEP = 1;
export const KEY_TURN_STEP_LARGE = 5;
export const KEY_SCALE_STEP = 1.1;
export function turnScaleKeyStep(event) {
  if (!event || event.altKey) return null;
  if (!(event.ctrlKey || event.metaKey)) return null;
  const turn = event.shiftKey ? KEY_TURN_STEP_LARGE : KEY_TURN_STEP;
  switch (event.key) {
    case 'ArrowLeft': return { op: 'turn', by: -turn };
    case 'ArrowRight': return { op: 'turn', by: turn };
    case 'ArrowUp': return event.shiftKey ? null : { op: 'scale', factor: KEY_SCALE_STEP };
    case 'ArrowDown': return event.shiftKey ? null : { op: 'scale', factor: 1 / KEY_SCALE_STEP };
    default: return null;
  }
}

/**
 * One box mark (the kinds typed W / H can size) made `factor` times bigger
 * about its centre, so it grows or shrinks in place. Text takes the size
 * in its box and its font. Null when nothing would change or it would go
 * under 1 pt.
 */
export function scaleObjectBy(object, factor) {
  const f = Number(factor);
  if (!canTypeSize(object) || !Number.isFinite(f) || f <= 0 || Math.abs(f - 1) < 1e-6) return null;
  const before = getAnnotationBBox(object);
  if (!(before.width > 0) || !(before.height > 0)) return null;
  if (Math.min(before.width, before.height) * f < MIN_TYPED_SIZE) return null;
  const next = { ...object };
  if (String(object.type || '').toLowerCase() === 'textbox') {
    next.width = (Number(object.width) || 0) * f;
    if (Number.isFinite(Number(object.height))) next.height = Number(object.height) * f;
    if (Number.isFinite(Number(object.fontSize))) next.fontSize = Number(object.fontSize) * f;
  } else {
    next.scaleX = (Number(object.scaleX) || 1) * f;
    next.scaleY = (Number(object.scaleY) || 1) * f;
  }
  const after = getAnnotationBBox(next);
  next.left = (Number(object.left) || 0) + (before.left + before.width / 2) - (after.left + after.width / 2);
  next.top = (Number(object.top) || 0) + (before.top + before.height / 2) - (after.top + after.height / 2);
  return next;
}

// Drawboard's "Selected colors" (Expand menu): a swatch per colour used in
// the pick; picking a new colour for one swatch recolours every use of it.
// One key per colour, however it was written: "#ff0000", "#F00" and
// "rgba(255, 0, 0, 1)" are one swatch, and changing it changes all three.
export function colourKey(c) {
  if (typeof c !== 'string') return '';
  const text = c.trim().toLowerCase();
  const rgb = text.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/);
  if (rgb) {
    const [r, g, b] = rgb.slice(1, 4).map((n) => Math.round(Number(n)));
    return `${r},${g},${b},${Math.round((rgb[4] == null ? 1 : Number(rgb[4])) * 100)}`;
  }
  const hex = text.match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/)?.[1];
  if (!hex) return text;
  const full = hex.length === 3 ? [...hex].map((d) => d + d).join('') : hex;
  const at = (i) => parseInt(full.slice(i, i + 2), 16);
  return `${at(0)},${at(2)},${at(4)},${full.length === 8 ? Math.round((at(6) / 255) * 100) : 100}`;
}
/** The colour itself, see-through or not: a highlighter's yellow reads yellow on a dark panel. */
export function solidColour(c) {
  const [r, g, b] = colourKey(c).split(',');
  return b == null ? c : `rgb(${r}, ${g}, ${b})`;
}
const isVisibleColour = (c) => typeof c === 'string' && c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c);
const isImageMark = (obj) => String(obj?.type || '').toLowerCase() === 'image';
const isRedactTextMarkup = (obj) => obj?.data?.type === 'text-markup'
  && String(obj?.data?.markupType || obj?.exportType || '').toLowerCase() === 'redact';

/** Visible paint colours this mark exposes to "Selected colors". */
export function recolourableColoursOf(obj) {
  if (!obj || isImageMark(obj) || isRedactTextMarkup(obj)) return [];
  if (obj.data?.type === 'note') return isVisibleColour(obj.fill) ? [obj.fill] : [];
  if (obj.data?.type === 'text-markup') {
    const color = isVisibleColour(obj.fill) ? obj.fill : (isVisibleColour(obj.stroke) ? obj.stroke : null);
    return color ? [color] : [];
  }
  // A line paints no fill, but Fabric saves its default black one on it.
  if (String(obj.type || '').toLowerCase() === 'line') return [obj.stroke].filter(isVisibleColour);
  return [obj.stroke, obj.fill].filter(isVisibleColour);
}

/** The mark with every stroke / fill equal to `from` set to `to`, or null when none is. */
export function recolourObject(obj, from, to) {
  const key = colourKey(from);
  if (!obj || !key || typeof to !== 'string' || !to || colourKey(to) === key) return null;
  if (isImageMark(obj) || isRedactTextMarkup(obj)) return null;
  if (obj.data?.type === 'note') {
    return colourKey(obj.fill) === key ? { ...obj, fill: to } : null;
  }
  if (obj.data?.type === 'text-markup') {
    const matches = colourKey(obj.fill) === key || colourKey(obj.stroke) === key;
    return matches ? { ...obj, fill: to, stroke: to } : null;
  }
  let next = null;
  for (const field of ['stroke', 'fill']) {
    if (colourKey(obj[field]) === key) {
      next = next || { ...obj };
      next[field] = to;
    }
  }
  return next;
}

/** A press outside `panel` (a selector) takes the focus out of its box, so the box commits first. */
export function leaveBoxOnPressOutside(event, panel) {
  const focused = event.target?.ownerDocument?.activeElement;
  if (focused?.closest?.(panel) && !event.target.closest?.(panel)) focused.blur();
}
