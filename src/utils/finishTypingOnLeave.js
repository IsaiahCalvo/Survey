/**
 * finishTypingOnLeave.js — a reload or a closed window keeps what a field holds.
 *
 * Most fields (a survey answer, a name, a width) save when the focus leaves
 * them. A page that goes away takes no focus from its field, so what was typed
 * last was lost with no word (KAL-1053). Here the focus leaves first, so each
 * field saves the way it always does.
 *
 * A phone ends an app in the background with no word at all, so there going
 * behind counts as leaving. A computer keeps the page, and keeps typing.
 */
import { flushSync } from 'react-dom';
import './leavingPage.js'; // hears the page leave first: its saves are ended by hand

const NOT_TYPED = /^(?:button|checkbox|color|file|image|radio|range|reset|submit)$/;
export const isTypingField = (el) => Boolean(el) && (
  el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NOT_TYPED.test(el.type))
);

export function installFinishTypingOnLeave(win = window) {
  const doc = win.document;
  const finish = () => {
    const field = doc.activeElement;
    if (!isTypingField(field)) return null;
    flushSync(() => field.blur());
    return field;
  };
  // Not in the capture phase: the text box on the page ends its own typing
  // there (TextEditOverlay.jsx), and is gone by now.
  const onUnload = () => {
    const field = finish();
    // The person may answer "Stay" to the browser's question: type on.
    if (field) win.setTimeout(() => { if (field.isConnected && doc.activeElement === doc.body) field.focus({ preventScroll: true }); }, 0);
  };
  const onBehind = () => {
    if (doc.visibilityState === 'hidden' && win.matchMedia?.('(pointer: coarse), (hover: none)')?.matches) finish();
  };
  win.addEventListener('beforeunload', onUnload);
  win.addEventListener('pagehide', finish);
  // On window, first: the savers listen for the same event on the document.
  win.addEventListener('visibilitychange', onBehind, true);
  return () => {
    win.removeEventListener('beforeunload', onUnload);
    win.removeEventListener('pagehide', finish);
    win.removeEventListener('visibilitychange', onBehind, true);
  };
}
