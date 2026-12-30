/* End the typing in `field` for a press that began outside it, without moving
 * the thing under the finger. A phone sheet shows its foot again as soon as
 * the field lets go, so a blur on the finger's way DOWN slid the row away and
 * the tap landed on nothing (KAL-1018: the first tap on the paperclip was
 * lost). A finger or pen lets go of the field once its tap has landed; a
 * mouse, which moves no keyboard, at once. */
const TAP_LANDS_MS = 350; // iPhone sends no click for plain content

export function endTypingAfterPress(event, field, win = window) {
  const end = () => { if (field.ownerDocument?.activeElement === field) field.blur(); };
  if (event.pointerType === 'mouse' || !event.pointerType) { end(); return; }
  // Two fingers zoom, and a zoom ends nothing.
  if (event.pointerType === 'touch' && event.isPrimary === false) return;
  let timer = 0;
  const onSecond = (next) => { if (next.pointerType === 'touch' && next.pointerId !== event.pointerId && !timer) stop(); };
  const stop = () => {
    win.clearTimeout(timer);
    win.removeEventListener('pointerdown', onSecond, true);
    win.removeEventListener('click', finish, true);
    win.removeEventListener('pointercancel', finish, true);
    win.removeEventListener('pointerup', onUp, true);
  };
  const finish = () => { stop(); end(); };
  const onUp = () => { timer = win.setTimeout(finish, TAP_LANDS_MS); };
  win.addEventListener('pointerdown', onSecond, true);
  win.addEventListener('click', finish, true);
  win.addEventListener('pointercancel', finish, true);
  win.addEventListener('pointerup', onUp, true);
}

/* Close something for a press outside it: a mouse or pen at once, a finger on
 * the lift, and not at all when a second finger came down (a zoom). */
export function closeUnlessPinch(event, close, win = window) {
  if (event.pointerType !== 'touch') { close(); return; }
  if (event.isPrimary === false) return;
  const stop = () => {
    win.removeEventListener('pointerdown', onSecond, true);
    win.removeEventListener('pointerup', onEnd, true);
    win.removeEventListener('pointercancel', onEnd, true);
  };
  const onSecond = (next) => { if (next.pointerType === 'touch' && next.pointerId !== event.pointerId) stop(); };
  const onEnd = (next) => { if (next.pointerId === event.pointerId) { stop(); close(); } };
  win.addEventListener('pointerdown', onSecond, true);
  win.addEventListener('pointerup', onEnd, true);
  win.addEventListener('pointercancel', onEnd, true);
}

// What keeps the keys once it has focus: letters, Delete and the arrows go to
// it and not to the marks (typingTarget.js).
const KEEPS_KEYS = 'input, textarea, select, [contenteditable="true"], [role="slider"]';

/* A press on the plan ends the typing in a field beside it (a panel's search,
 * a note, a setting). The tools take the press for themselves, so the browser
 * never moved focus: Delete then took letters out of the field and not the
 * mark just picked, and V or P was typed (KAL-1052). An editor on the page
 * ends itself. Returns the way to stop. */
export function endTypingOnPlanPress(plan, win = window) {
  const onDown = (event) => {
    const field = plan.ownerDocument.activeElement;
    if (!field?.matches?.(KEEPS_KEYS) || plan.contains(field) || field.closest('.fabric-hidden-textarea')) return;
    endTypingAfterPress(event, field, win);
  };
  plan.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  return () => plan.removeEventListener('pointerdown', onDown, true);
}
