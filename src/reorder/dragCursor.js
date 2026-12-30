/**
 * dragCursor.js — one cursor for the whole of a drag, over anything.
 *
 * A rule like `body.dragging * { cursor: grabbing }` makes the browser work out
 * the look of every element on the page again, once when the drag starts and
 * once when it ends (`cursor` on `body` alone does it too, as it is inherited): 25 to 35 ms with a big set open, so both frames came late
 * (KAL-1053). Only the element under the pointer decides the cursor, so only
 * that one is marked, and the mark moves with the pointer. states.css draws it.
 */
const MARK = 'data-drag-cursor';

let held = null;
let marked = null;

const mark = (element) => {
  if (marked && (marked !== element || !held)) marked.removeAttribute(MARK);
  marked = held && element?.setAttribute ? element : null;
  if (marked && marked.getAttribute(MARK) !== held) marked.setAttribute(MARK, held);
};
const follow = (event) => mark(event.target);

/** 'grabbing' or 'copy' while a drag is live, null when it ends. */
export function holdDragCursor(cursor, doc = globalThis.document) {
  if (!doc?.documentElement || cursor === held) return;
  held = cursor || null;
  if (!held) {
    doc.removeEventListener('pointerover', follow, true);
    mark(null);
    return;
  }
  doc.addEventListener('pointerover', follow, true);
  const over = doc.querySelectorAll?.(':hover');
  if (over?.length) mark(over[over.length - 1]);
}

/**
 * A reorder is live. Sheets and other gestures read the class on `body` and
 * leave the drag alone (useMobileSheetMotion).
 */
export function setReorderLive(live, doc = globalThis.document) {
  doc?.body?.classList.toggle('drag-rearrange-dragging', live === true);
  holdDragCursor(live ? 'grabbing' : null, doc);
}
