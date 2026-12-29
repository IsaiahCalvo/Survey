// Opening a side panel over a fitted page re-fits it to the room left beside
// the panel, around the middle of the view. Near the top of a document that
// move is cut short (there is nothing above the first page), so closing the
// panel used to put the page back higher than it was: 75 px at 1440 wide, its
// top edge out of sight. This keeps where the page was before each re-fit, and
// closing the panel puts it back there, unless the person moved it since.
// Turning a phone and turning it back is the same move: around the middle, each
// turn there and back slid the page down (58 px, and four turns made page 2
// page 4).

/** Nothing kept yet. */
export const NO_BAND_RETURN = Object.freeze({ steps: Object.freeze([]), rest: null });

const SAME_SCALE = 1e-3;
const STILL_PX = 2;

/**
 * A re-fit from `fromScale` (at `scrollTop`) to `toScale`.
 * Gives `top`, the scrollTop to go back to (null: keep the middle still), and
 * `next`, what to keep. Set `next.rest` once the page has come to rest.
 * `maxTop` is the end of the scroll range now: a taller view can cut the resting
 * spot short, which is not the person moving it. `sameScale` is how close two
 * zooms must be to count as one; a window's size gives the very same zoom back.
 */
export function bandReturnStep(kept, { fromScale, toScale, scrollTop, maxTop = Infinity, sameScale = SAME_SCALE }) {
  // No rest yet: turned back within a frame or two, so nobody moved it.
  const still = kept.rest == null || Math.abs(scrollTop - Math.min(kept.rest, maxTop)) <= STILL_PX;
  const steps = still ? kept.steps : [];
  const at = steps.findIndex((step) => Math.abs(step.scale - toScale) <= sameScale);
  if (at >= 0) return { top: steps[at].top, next: { steps: steps.slice(0, at), rest: null } };
  return { top: null, next: { steps: [...steps, { scale: fromScale, top: scrollTop }], rest: null } };
}
