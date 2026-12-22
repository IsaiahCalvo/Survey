/**
 * Where a View card pop-up (Page grid, Paper, Snapping) stands on a phone.
 * Under the whole View card when it fits, so both can be read; else above its
 * button; else as low as it goes. Never over the top bar or the bottom dock
 * (it opened over Back and undo, and hid the View card it came from).
 * `host` is the button, `card` the View card, both window rects; `ceiling` is
 * the top bar's bottom edge and `floor` the dock's top edge.
 */
export function phoneFlyoutTop({ host, card, height, gap = 8, ceiling = 0, floor }) {
  const below = card.bottom + gap;
  if (below + height <= floor - 8) return below;
  const above = host.top - gap - height;
  if (above >= ceiling + 8) return above;
  return Math.max(ceiling + 8, floor - height - 8);
}
