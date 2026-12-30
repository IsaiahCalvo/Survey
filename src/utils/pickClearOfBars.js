// A mark picked on a phone comes out from under the bars (KAL-1065, owner
// 2026-12-30). Picking one drops the settings row in at the top and stands the
// mark's own bar on the pinned one at the foot, and both lie over the page: a
// circle picked low had its foot and a corner grabber behind them, where no
// finger could reach. The page glides by just what it takes, once per pick,
// and stays put when everything is already clear or can't all fit.

export const PICK_CLEAR_GAP = 6;
/** Waits out a double tap, so the second tap finds the mark where it was. */
export const PICK_CLEAR_WAIT_MS = 340;

const along = (from, to, start, end) => {
  if (to - from > end - start) return 0; // too big to clear both sides
  if (from < start) return from - start;
  return to > end ? to - end : 0;
};

/** How far to scroll so `box` lies inside `area`: { left, top }, 0 = stay. */
export function scrollToClear(box, area, gap = PICK_CLEAR_GAP) {
  if (!box || !area) return { left: 0, top: 0 };
  return {
    left: Math.round(along(box.left, box.right, area.left + gap, area.right - gap)),
    top: Math.round(along(box.top, box.bottom, area.top + gap, area.bottom - gap)),
  };
}

/** The smallest box round all of `rects`, or null. */
export function boxRound(rects) {
  const real = (rects || []).filter(Boolean);
  if (!real.length) return null;
  return {
    left: Math.min(...real.map((r) => r.left)),
    top: Math.min(...real.map((r) => r.top)),
    right: Math.max(...real.map((r) => r.right)),
    bottom: Math.max(...real.map((r) => r.bottom)),
  };
}
