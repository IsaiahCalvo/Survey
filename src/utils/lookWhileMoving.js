// A card that hangs on something in the page has to go where that goes: in a
// scroll, a zoom, a panel's glide. Looking in every frame for as long as the
// card is open kept a computer working with nobody touching it (an open
// comment took a sixth of a processor, KAL-1053). So: every frame while things
// move, then four times a second, and every frame again at the first sign.

const QUIET_FRAMES = 20;
const REST_MS = 250;
const SIGNS = ['scroll', 'wheel', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'input', 'focusin', 'focusout', 'transitionrun', 'animationstart', 'touchmove'];

/**
 * Calls `look` as above until the returned function is called. `look` says
 * whether anything had moved since the last time.
 */
export function lookWhileMoving(look, win = window) {
  let frame = 0;
  let timer = 0;
  let quiet = 0;
  const step = () => {
    frame = 0;
    quiet = look() ? 0 : quiet + 1;
    if (quiet < QUIET_FRAMES) frame = win.requestAnimationFrame(step);
    else rest();
  };
  const rest = () => { timer = win.setTimeout(() => { timer = 0; if (look()) wake(); else rest(); }, REST_MS); };
  const wake = () => {
    quiet = 0;
    if (timer) { win.clearTimeout(timer); timer = 0; }
    if (!frame) frame = win.requestAnimationFrame(step);
  };
  const options = { capture: true, passive: true };
  SIGNS.forEach((name) => win.addEventListener(name, wake, options));
  win.addEventListener('resize', wake);
  win.visualViewport?.addEventListener('resize', wake);
  look();
  wake();
  return () => {
    if (frame) win.cancelAnimationFrame(frame);
    if (timer) win.clearTimeout(timer);
    SIGNS.forEach((name) => win.removeEventListener(name, wake, options));
    win.removeEventListener('resize', wake);
    win.visualViewport?.removeEventListener('resize', wake);
  };
}
