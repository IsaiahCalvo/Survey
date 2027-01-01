import { useCallback, useRef } from 'react';
import { LONG_PRESS_MS } from '../utils/touchLongPress.js';

/** A finger still for this long lifts a tab. */
export const TAB_LIFT_MS = 160;

/** Less than this is a finger at rest (the lift's own tolerance is 5). */
const STILL_PX = 6;

/**
 * What a finger that lifted a tab (or a page) and never moved it meant: 'open',
 * 'menu' or null. From the lift on the tab hears no click, so a tap that rested a moment
 * too long did nothing at all. Held on, it is the long press that stands for a
 * right click, which an iPad never sends (KAL-1053, as Walkthru's held-tab.ts).
 */
export function heldTab({ activatorEvent, delta }, liftedFor, lift = TAB_LIFT_MS) {
  if (!activatorEvent?.type?.startsWith('touch')) return null;
  if (Math.hypot(delta?.x || 0, delta?.y || 0) >= STILL_PX) return null;
  return lift + liftedFor < LONG_PRESS_MS ? 'open' : 'menu';
}

/**
 * For a DndContext: `lifted(event, onEnd)` on its drag start, `meant(event)`
 * first thing in its drag end, `onEnd`.
 *
 * A finger that leaves in the very moment of the lift: the drag library starts
 * the drag and ends it before it has measured the tab, and then tells nobody.
 * Its click is swallowed as well, so about one tap in twelve of 160 ms did
 * nothing (KAL-1053, found in Walkthru). So the lift listens for the finger
 * itself, and if no end came from the library, calls `onEnd` in its place.
 */
export function useHeldTab(lift = TAB_LIFT_MS) {
  const at = useRef(0);
  const ended = useRef(true);
  const left = useRef(0);
  const lifted = useCallback((event, onEnd) => {
    at.current = performance.now();
    ended.current = false;
    left.current = 0;
    if (!onEnd || !event?.activatorEvent?.type?.startsWith('touch')) return;
    const { active, activatorEvent } = event;
    const box = activatorEvent.target?.closest?.('[aria-roledescription]')?.getBoundingClientRect?.() ?? null;
    const done = ({ type, timeStamp }) => {
      left.current = timeStamp;
      window.removeEventListener('touchend', done, true);
      window.removeEventListener('touchcancel', done, true);
      // After the library's own handler, which hears the same event.
      if (type === 'touchend') setTimeout(() => {
        if (ended.current) return;
        onEnd({ activatorEvent, active: { ...active, rect: { current: { initial: box, translated: box } } }, over: null, collisions: null, delta: { x: 0, y: 0 } });
      }, 0);
    };
    window.addEventListener('touchend', done, true);
    window.addEventListener('touchcancel', done, true);
  }, []);
  const meant = useCallback((event) => {
    ended.current = true;
    // When the finger really left: a busy app hears of it late, and a tap
    // would pass for a hold.
    const start = event.activatorEvent?.timeStamp;
    const liftedFor = left.current > start && start > 0 ? left.current - start - lift : performance.now() - at.current;
    return heldTab(event, liftedFor, lift);
  }, [lift]);
  return { lifted, meant };
}
