/** The least room between a notice and a side panel. */
const ROOM = 12;

/**
 * How far, in px, a notice as wide as `width` moves from the middle of the
 * window so that it lies over neither side panel (`left`, `right`: how far they
 * reach in). With no room for it between them, it stands in the middle there.
 */
export function toastShift({ width, window: whole, left = 0, right = 0 }) {
  const from = left + ROOM;
  const to = whole - right - ROOM;
  if (to - from < width) return Math.round((from + to - whole) / 2);
  const at = (whole - width) / 2;
  if (at < from) return Math.round(from - at);
  if (at + width > to) return Math.round(to - at - width);
  return 0;
}
