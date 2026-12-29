// Which marks tint the page (KAL-1042).
//
// A highlight tints what is under it. The box that holds a page's marks is a
// layer of its own, so `multiply` inside it never reaches the PDF, and a
// highlight painted there fades the words, or hides them at full strength. A
// second box per page does mix with the PDF (components/PageTint.jsx), and the
// highlights are painted in that one. A highlight that lies on a picture, a
// stamp or a filled shape stays with the marks, or that mark would hide it.
import { paintAlpha } from './shapeFillKnockout.js';

const FILLED_TYPES = new Set(['rect', 'circle', 'ellipse', 'polygon', 'triangle']);

/** A Solid highlight: a page paints these together, under every other mark. */
export const isSolidHighlight = (obj) => obj?.data?.type === 'text-markup'
  && obj.data.markupType === 'highlight' && obj.data.overlapMode === 'uniform';

/** A mark painted with multiply: highlighter ink, a See-through highlight on words. */
export function tintsPage(obj) {
  if (!obj) return false;
  if (obj.data?.type === 'text-markup') return obj.data.markupType === 'highlight' && !isSolidHighlight(obj);
  return obj.globalCompositeOperation === 'multiply';
}

/** A mark that hides the page under it. */
export function hidesPage(obj) {
  if (!obj || obj.globalCompositeOperation === 'multiply') return false;
  const opacity = Number(obj.opacity ?? 1);
  if (!(opacity >= 0.5)) return false;
  if (obj.data?.type === 'text-markup') return obj.data.markupType === 'redact' && obj.data.applied === true;
  const type = String(obj.type || '').toLowerCase();
  if (type === 'image' || obj.data?.type === 'pdf-stamp-proxy' || obj.src) return true;
  const fill = FILLED_TYPES.has(type) ? obj.fill : obj.backgroundColor;
  if (!fill || typeof fill !== 'string' || fill === 'none' || fill === 'transparent') return false;
  return paintAlpha(fill) * opacity >= 0.5;
}

const meet = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width
  && a.top < b.top + b.height && b.top < a.top + a.height;

/** Whether a box lies on one of the marks that hide the page. */
export function liesOnCover(box, covers) {
  return Boolean(box && covers?.some((cover) => meet(cover.box, box)));
}

/** The box round a run of points. */
export function pointsBox(points) {
  if (!points?.length) return null;
  let left = Infinity; let top = Infinity; let right = -Infinity; let bottom = -Infinity;
  for (const { x, y } of points) {
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return { left, top, width: right - left, height: bottom - top };
}

/** A page with no highlight. */
export const NO_PAGE_TINT = Object.freeze({ indices: new Set(), covers: [], key: '' });

/**
 * The page's marks, bottom to top (`{ index, obj, covers? }`), sorted into the
 * highlights the page's own box paints and the marks that hide the page.
 */
export function planPageTint(entries, boxOf) {
  const indices = new Set();
  const covers = [];
  for (const { index, obj, covers: coversPage } of entries) {
    const cover = coversPage ?? hidesPage(obj);
    if (!cover && !tintsPage(obj)) continue;
    const box = boxOf(obj);
    if (!box) continue;
    if (cover) covers.push({ index, box });
    else if (!liesOnCover(box, covers)) indices.add(index);
  }
  const key = `${[...indices].join(',')}|${covers.map(({ box }) => `${box.left},${box.top},${box.width},${box.height}`).join(';')}`;
  return { indices, covers, key };
}

/** A page's marks in two lists, for a small page picture: the highlights that tint the page, then the rest. */
export function splitPageTint(objects, boxOf) {
  if (!objects.some((obj) => tintsPage(obj) || isSolidHighlight(obj))) return { tint: [], rest: objects };
  const { indices } = planPageTint(objects.map((obj, index) => ({ index, obj })), boxOf);
  const tints = objects.map((obj, index) => indices.has(index) || isSolidHighlight(obj));
  return { tint: objects.filter((_, index) => tints[index]), rest: objects.filter((_, index) => !tints[index]) };
}

/** The copies in the page's own box of the highlights inside `element`. */
export function pageTintCopies(element, doc = element?.ownerDocument) {
  if (!element?.querySelectorAll || !doc) return [];
  return [...element.querySelectorAll('[data-tint-source]')]
    .map((source) => doc.getElementById(`${source.getAttribute('data-tint-source')}-copy`))
    .filter(Boolean);
}
