// Opening a side panel over a fitted page re-fits it to the room left beside
// the panel, around the middle of the view. Near the top of a document that
// move is cut short (there is nothing above the first page), so closing the
// panel used to put the page back higher than it was: 75 px at 1440 wide, its
// top edge out of sight. This keeps where the page was before each re-fit, and
// closing the panel puts it back there, unless the person moved it since.

/** Nothing kept yet. */
export const NO_BAND_RETURN = Object.freeze({ steps: Object.freeze([]), rest: null });

const SAME_SCALE = 1e-3;
const STILL_PX = 2;

/**
 * A re-fit from `fromScale` (at `scrollTop`) to `toScale`.
 * Gives `top`, the scrollTop to go back to (null: keep the middle still), and
 * `next`, what to keep. Set `next.rest` once the page has come to rest.
 */
export function bandReturnStep(kept, { fromScale, toScale, scrollTop }) {
  // No rest yet: turned back within a frame or two, so nobody moved it.
  const still = kept.rest == null || Math.abs(scrollTop - kept.rest) <= STILL_PX;
  const steps = still ? kept.steps : [];
  const at = steps.findIndex((step) => Math.abs(step.scale - toScale) <= SAME_SCALE);
  if (at >= 0) return { top: steps[at].top, next: { steps: steps.slice(0, at), rest: null } };
  return { top: null, next: { steps: [...steps, { scale: fromScale, top: scrollTop }], rest: null } };
}
