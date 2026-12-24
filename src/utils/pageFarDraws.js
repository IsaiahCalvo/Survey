// The open viewer's page drawing workers, for whoever else shows that
// document's pages small (the Pages panel, Walkthru's sheet list). They ask
// here first, so a panel opens with the pictures the viewer has and draws none
// of its own on the page's thread.
//
//   preview(doc, index)  → { canvas, scale } | null   the small picture kept now
//   canDraw(doc, index)  → boolean
//   draw(doc, index, { scale, kind, rank, annotations }) → pageDrawPool's draw()
import { getPageViewBase } from './pageViewDocument.js';

const byBase = new WeakMap();

export function setPageFarDraws(doc, api) {
  const base = getPageViewBase(doc);
  if (!base || typeof base !== 'object') return;
  if (api) byBase.set(base, api);
  else byBase.delete(base);
}

export function getPageFarDraws(doc) {
  const base = getPageViewBase(doc);
  return base && typeof base === 'object' ? byBase.get(base) || null : null;
}
