/**
 * A button that has only just come up under a finger must not take the end of
 * a press that began on something else. The tick on a shape's last corner ends
 * the shape as the finger lands; the bar over the new mark opens at once, and
 * where the screen is short it opens under that finger, so the lift pressed
 * Delete and the shape was gone (KAL-1018, a phone held sideways).
 *
 * Spread `ownPressOnly` on the root of what opens. A click there runs only if
 * its press began there too. The keyboard's click and a screen reader's own
 * click have no press before them and always run.
 */
const REST_OF_PRESS_MS = 700;

let beganElsewhere = false;
let timer = 0;

/** Exported for its test; the app installs it once, below. */
export function watchPresses(win) {
  const began = (event) => {
    if (event.isPrimary === false) return;
    win.clearTimeout(timer);
    beganElsewhere = true;
  };
  // The click follows the lift by some 50ms on a phone.
  const ended = (event) => {
    if (event.isPrimary === false) return;
    win.clearTimeout(timer);
    timer = win.setTimeout(() => { beganElsewhere = false; }, REST_OF_PRESS_MS);
  };
  win.addEventListener('pointerdown', began, true);
  win.addEventListener('pointerup', ended, true);
  win.addEventListener('pointercancel', ended, true);
  return () => {
    win.clearTimeout(timer);
    beganElsewhere = false;
    win.removeEventListener('pointerdown', began, true);
    win.removeEventListener('pointerup', ended, true);
    win.removeEventListener('pointercancel', ended, true);
  };
}

export const ownPressOnly = Object.freeze({
  // Runs after the window's own listener, which hears every press first.
  onPointerDownCapture: () => { beganElsewhere = false; },
  onClickCapture: (event) => {
    if (!beganElsewhere || !(event.detail > 0)) return;
    beganElsewhere = false;
    event.preventDefault();
    event.stopPropagation();
  },
});

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') watchPresses(window);
