/**
 * A finger's tap ends in two parts: pointerup, then (some 50ms later) the
 * browser's own mousedown and click at the same spot. Something opened on the
 * pointerup is already there by then, so the second part lands on it: a new
 * comment low on the page became a Task (the click hit that button), and one
 * put on a mark lost the cursor from its box (KAL-1018). Call this on the
 * pointerup to swallow the second part. It ends with the click, with the next
 * press, or after `ms`.
 */
export function swallowRestOfTap(event, { win = window, ms = 700 } = {}) {
  if (event?.pointerType !== 'touch' && event?.pointerType !== 'pen') return;
  const kinds = ['mousedown', 'mouseup', 'click'];
  let timer = 0;
  const stop = () => {
    win.clearTimeout(timer);
    kinds.forEach((kind) => win.removeEventListener(kind, swallow, { capture: true }));
    win.removeEventListener('pointerdown', stop, { capture: true });
  };
  const swallow = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click') stop();
  };
  kinds.forEach((kind) => win.addEventListener(kind, swallow, { capture: true }));
  win.addEventListener('pointerdown', stop, { capture: true });
  timer = win.setTimeout(stop, ms);
}
