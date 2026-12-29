/**
 * markLibraryThumbnail.js — a picture of a library item for its card, drawn
 * with the same canvas painter as page thumbnails (annotationCanvasPainter),
 * so it looks like the marks on the page. Nothing is stored: pictures are
 * drawn on demand and kept per item version in memory.
 */
import { paintAnnotationCanvas } from '../utils/annotationCanvasPainter.js';
import { annotationImagesReady, preloadAnnotationImages } from '../utils/annotationImageCache.js';
import { getAnnotationWorldAABB } from '../utils/svgBoundingBox.js';

const cache = new Map();
const CACHE_MAX = 400;

/** A marker's box as it lies on the page once turned about its middle. */
function markerBox(bounds) {
  const [width, height] = [Number(bounds.width) || 0, Number(bounds.height) || 0];
  const turn = ((Number(bounds.angle) || 0) * Math.PI) / 180;
  const wide = Math.abs(width * Math.cos(turn)) + Math.abs(height * Math.sin(turn));
  const tall = Math.abs(width * Math.sin(turn)) + Math.abs(height * Math.cos(turn));
  return {
    left: Number(bounds.x) + (width - wide) / 2, top: Number(bounds.y) + (height - tall) / 2, width: wide, height: tall,
  };
}

/** The box one item's ink fills: turned as drawn, with half its line outside its edge. */
function inkBox(item) {
  const box = item.kind === 'mark' ? getAnnotationWorldAABB(item.object)
    : item.kind === 'marker' && item.entry?.bounds ? markerBox(item.entry.bounds)
      : null;
  if (!box || ![box.left, box.top, box.width, box.height].every(Number.isFinite)) return null;
  const line = item.kind === 'mark' ? Math.max(0, Number(item.object?.strokeWidth) || 0) / 2 : 0;
  return { left: box.left - line, top: box.top - line, right: box.left + box.width + line, bottom: box.top + box.height + line };
}

/**
 * Page-unit box to draw: the item's box plus room for strokes, arrow heads and
 * labels. The item's box is measured before any turn, so a turned mark or a
 * thick line can reach past it: the room grows on both sides alike, which keeps
 * the item's middle in the middle, where a placed item lands under the pointer.
 */
export function thumbnailFrame(payload) {
  const extent = payload?.extent || { left: 0, top: 0, width: 0, height: 0 };
  const middle = { x: extent.left + extent.width / 2, y: extent.top + extent.height / 2 };
  let halfWidth = extent.width / 2;
  let halfHeight = extent.height / 2;
  for (const item of payload?.items || []) {
    const ink = inkBox(item);
    if (!ink) continue;
    halfWidth = Math.max(halfWidth, middle.x - ink.left, ink.right - middle.x);
    halfHeight = Math.max(halfHeight, middle.y - ink.top, ink.bottom - middle.y);
  }
  const pad = Math.max(4, Math.max(halfWidth, halfHeight) * 0.16);
  return {
    left: middle.x - halfWidth - pad,
    top: middle.y - halfHeight - pad,
    width: (halfWidth + pad) * 2,
    height: (halfHeight + pad) * 2,
  };
}

function drawMarkers(context, payload, scale, frame) {
  for (const item of payload.items || []) {
    if (item.kind !== 'marker') continue;
    const b = item.entry?.bounds;
    if (!b) continue;
    const color = item.entry.entityColor || item.entry.color || '#4A90E2';
    const x = (Number(b.x) - frame.left) * scale;
    const y = (Number(b.y) - frame.top) * scale;
    const w = Math.max(2, Number(b.width) * scale);
    const h = Math.max(2, Number(b.height) * scale);
    context.save();
    const angle = Number(b.angle) || 0;
    if (angle) {
      context.translate(x + w / 2, y + h / 2);
      context.rotate((angle * Math.PI) / 180);
      context.translate(-(x + w / 2), -(y + h / 2));
    }
    context.globalAlpha = Number.isFinite(Number(item.entry.opacity)) ? Math.max(0.2, Number(item.entry.opacity)) : 0.35;
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
    context.globalAlpha = 1;
    context.strokeStyle = color;
    context.lineWidth = Math.max(1, scale);
    context.strokeRect(x, y, w, h);
    context.restore();
  }
}

/**
 * The item's picture as a data URL (PNG), `px` pixels on its longer side.
 * Resolves after any images in the marks have loaded.
 */
export async function libraryThumbnail(item, { px = 160, dpr = (globalThis.devicePixelRatio || 1) } = {}) {
  if (!item?.payload || typeof document === 'undefined') return null;
  const key = `${item.id}:${item.updatedAt || ''}:${px}:${dpr}`;
  if (cache.has(key)) return cache.get(key);
  const payload = item.payload;
  const objects = payload.items.filter((it) => it.kind === 'mark').map((it) => it.object);
  const callouts = payload.items.filter((it) => it.kind === 'callout').map((it) => it.callout);
  if (!annotationImagesReady(objects)) {
    try { await preloadAnnotationImages(objects); } catch { /* draw what loaded */ }
  }
  const frame = thumbnailFrame(payload);
  const longer = Math.max(frame.width, frame.height);
  const backing = Math.round(px * Math.min(2, Math.max(1, dpr)));
  const scale = backing / longer;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(frame.width * scale));
  canvas.height = Math.max(1, Math.round(frame.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  try {
    paintAnnotationCanvas(context, {
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      drawScale: scale,
      displayScale: scale,
      pageWidth: payload.pageWidth,
      pageHeight: payload.pageHeight,
      offsetX: frame.left,
      offsetY: frame.top,
      objects,
      callouts,
    });
    drawMarkers(context, payload, scale, frame);
  } catch (error) {
    console.warn('[markLibrary] thumbnail failed', error?.message || error);
  }
  let url = null;
  try { url = canvas.toDataURL('image/png'); } catch { url = null; }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, url);
  return url;
}
