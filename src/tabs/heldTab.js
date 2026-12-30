import { LONG_PRESS_MS } from '../utils/touchLongPress.js';

/** A finger still for this long lifts a tab. */
export const TAB_LIFT_MS = 160;

/** Less than this is a finger at rest (the lift's own tolerance is 5). */
const STILL_PX = 6;

/**
 * What a finger that lifted a tab and never moved it meant: 'open', 'menu' or
 * null. From the lift on the tab hears no click, so a tap that rested a moment
 * too long did nothing at all. Held on, it is the long press that stands for a
 * right click, which an iPad never sends (KAL-1053, as Walkthru's held-tab.ts).
 */
export function heldTab({ activatorEvent, delta }, liftedFor) {
  if (!activatorEvent?.type?.startsWith('touch')) return null;
  if (Math.hypot(delta?.x || 0, delta?.y || 0) >= STILL_PX) return null;
  return TAB_LIFT_MS + liftedFor < LONG_PRESS_MS ? 'open' : 'menu';
}
