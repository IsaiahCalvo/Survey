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
  let timer = 0;
  const stop = () => {
    win.clearTimeout(timer);
    win.removeEventListener('click', finish, true);
    win.removeEventListener('pointercancel', finish, true);
    win.removeEventListener('pointerup', onUp, true);
  };
  const finish = () => { stop(); end(); };
  const onUp = () => { timer = win.setTimeout(finish, TAP_LANDS_MS); };
  win.addEventListener('click', finish, true);
  win.addEventListener('pointercancel', finish, true);
  win.addEventListener('pointerup', onUp, true);
}
